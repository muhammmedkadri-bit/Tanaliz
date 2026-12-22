"""Paraşüt → Tanaliz cari senkronu.

Bütçe dostu akış:
1. Müşteri carileri toplu listelenir (25'erli sayfa → ~N/25 istek).
2. Bakiyesi son senkrondan beri değişmeyen cari atlanır (0 istek).
3. Değişen caride ekstre en yeniden geriye doğru, bilinen ilk harekete kadar okunur
   (genelde 1 istek). Hesaplanan bakiye Paraşüt bakiyesini tutmazsa ekstre baştan çekilir.
Paraşüt'e bağlı bir müşterinin hareketleri tamamen API'den gelir; PDF verisi yerine geçer.
"""

from __future__ import annotations

import hashlib
import json
import logging
import threading
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from typing import Any, Callable, Optional

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app import config
from app.core.models import TransactionCategory
from app.core.vkn import is_placeholder_vkn
from app.db.models import (
    Customer,
    LedgerTransaction,
    ParasutConnection,
    ParasutContact,
    ScoreSnapshot,
    StatementUpload,
)
from app.services.parasut_client import (
    BudgetExceeded,
    ParasutClient,
    ParasutError,
    ReauthRequired,
    auto_sync_budget,
    get_connection,
    is_connected,
    manual_sync_budget,
)

log = logging.getLogger("tanaliz.parasut")

ZERO = Decimal("0.00")
PAGE_SIZE = 25
RECHECK_AFTER = timedelta(days=7)
PARASUT_UPLOAD_NAME = "Paraşüt API"

# Hareket türü → (yön, kategori, başlık). Yön: +1 müşterinin borcunu artırır, -1 azaltır, 0 bakiyeden.
TYPE_MAP: dict[str, tuple[int, Optional[TransactionCategory], str]] = {
    "sales_invoice": (1, TransactionCategory.SATIS_FATURASI, "Satış Faturası"),
    "sales_export": (1, TransactionCategory.SATIS_FATURASI, "Satış Faturası"),
    "sales_refund": (-1, TransactionCategory.ALIS_IADE_FIS, "Satış İadesi"),
    "purchase_bill": (-1, TransactionCategory.ALIS_IADE_FIS, "Fiş / Fatura"),
    "purchase_refund": (1, None, "Alış İadesi"),
    "contact_debit": (-1, TransactionCategory.TAHSILAT, "Müşteriden Tahsilat"),
    "check_in": (-1, TransactionCategory.TAHSILAT, "Çek Tahsilatı"),
    "check_cash_in": (-1, TransactionCategory.TAHSILAT, "Çek Tahsilatı"),
    "contact_credit": (1, TransactionCategory.ODEME_AKTARIM, "Müşteriye Ödeme"),
    "purchase_bill_payment": (1, TransactionCategory.ODEME_AKTARIM, "Tedarikçiye Ödeme"),
    "check_out": (1, TransactionCategory.ODEME_AKTARIM, "Çek Ödemesi"),
    "check_cash_out": (1, TransactionCategory.ODEME_AKTARIM, "Çek Ödemesi"),
    "initial_account_balance": (0, TransactionCategory.ODEME_AKTARIM, "Açılış Bakiyesi"),
    "contact_opening_balance_debit": (0, TransactionCategory.ODEME_AKTARIM, "Açılış Bakiyesi"),
    "contact_opening_balance_credit": (0, TransactionCategory.ODEME_AKTARIM, "Açılış Bakiyesi"),
    "contact_opening_balance_advance_debit": (0, TransactionCategory.ODEME_AKTARIM, "Açılış Bakiyesi"),
    "contact_opening_balance_advance_credit": (0, TransactionCategory.ODEME_AKTARIM, "Açılış Bakiyesi"),
    "balance_adjustment": (0, TransactionCategory.ODEME_AKTARIM, "Hesap Eşitleme"),
    "contact_transfer_debit": (0, TransactionCategory.ODEME_AKTARIM, "Cari Virman"),
    "contact_transfer_credit": (0, TransactionCategory.ODEME_AKTARIM, "Cari Virman"),
    "contact_transfer_advance_debit": (0, TransactionCategory.ODEME_AKTARIM, "Cari Virman"),
    "contact_transfer_advance_credit": (0, TransactionCategory.ODEME_AKTARIM, "Cari Virman"),
}
# Bakiye işaretini öğrenmek için yönünden emin olduğumuz türler.
SIGN_ANCHOR_TYPES = {"sales_invoice", "sales_export", "sales_refund"}
SALES_TYPES = {"sales_invoice", "sales_export"}
# ParasutContact.tx_count için işaret: satış faturası olmayan cari (pazaryeri, banka vb.) → müşteri değil.
NOT_A_CUSTOMER = -1


def _dec(value: Any) -> Optional[Decimal]:
    if value is None or value == "":
        return None
    try:
        return Decimal(str(value)).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError):
        return None


def _date(value: Any) -> Optional[date]:
    if not value:
        return None
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _aware(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _norm_name(name: str) -> str:
    from app.services.analysis_service import normalize_name

    return normalize_name(name)


@dataclass
class RawRow:
    tx_id: str
    tx_date: date
    tx_type: str
    amount: Decimal
    description: str
    balance_after: Optional[Decimal]
    invoice_no: Optional[str] = None
    due_date: Optional[date] = None
    doc_description: str = ""


@dataclass
class LedgerRow:
    tx_id: str
    tx_date: date
    due_date: Optional[date]
    title: str
    raw_description: str
    category: TransactionCategory
    invoice_no: Optional[str]
    debit: Decimal
    credit: Decimal


@dataclass
class SyncResult:
    contacts_total: int = 0
    contacts_checked: int = 0
    contacts_skipped: int = 0
    customers_created: int = 0
    customers_updated: int = 0
    tx_added: int = 0
    full_refetches: int = 0
    contacts_not_customer: int = 0
    balance_adjustments: list[str] = field(default_factory=list)
    pdf_uploads_removed: int = 0
    customers_removed: int = 0
    auto_archived: int = 0
    auto_restored: int = 0
    balance_mismatches: list[str] = field(default_factory=list)
    requests_used: int = 0
    stopped_reason: Optional[str] = None

    def as_dict(self) -> dict[str, Any]:
        return {
            "contacts_total": self.contacts_total,
            "contacts_checked": self.contacts_checked,
            "contacts_skipped": self.contacts_skipped,
            "customers_created": self.customers_created,
            "customers_updated": self.customers_updated,
            "tx_added": self.tx_added,
            "full_refetches": self.full_refetches,
            "contacts_not_customer": self.contacts_not_customer,
            "balance_adjustments": self.balance_adjustments[:50],
            "pdf_uploads_removed": self.pdf_uploads_removed,
            "customers_removed": self.customers_removed,
            "auto_archived": self.auto_archived,
            "auto_restored": self.auto_restored,
            "balance_mismatches": self.balance_mismatches[:50],
            "requests_used": self.requests_used,
            "stopped_reason": self.stopped_reason,
        }


# ------------------------------------------------------------- fetching ----

def fetch_customer_contacts(client: ParasutClient) -> list[dict[str, Any]]:
    contacts: list[dict[str, Any]] = []
    page = 1
    while True:
        payload = client.get(
            "contacts",
            {
                "filter[account_type]": "customer",
                "page[number]": page,
                "page[size]": PAGE_SIZE,
                "sort": "id",
            },
        )
        contacts.extend(payload.get("data") or [])
        total_pages = int((payload.get("meta") or {}).get("total_pages") or 1)
        if page >= total_pages or not payload.get("data"):
            return contacts
        page += 1


def _parse_history_page(payload: dict[str, Any]) -> list[RawRow]:
    included: dict[tuple[str, str], dict[str, Any]] = {
        (inc.get("type"), str(inc.get("id"))): inc for inc in payload.get("included") or []
    }
    rows: list[RawRow] = []
    for item in payload.get("data") or []:
        rel = ((item.get("relationships") or {}).get("transaction") or {}).get("data") or {}
        tx_id = str(rel.get("id") or item.get("id"))
        tx = included.get(("transactions", tx_id)) or {}
        attrs = tx.get("attributes") or {}
        tx_date = _date(attrs.get("date"))
        if tx_date is None:
            continue
        amount = _dec(attrs.get("amount_in_trl"))
        if amount is None:
            amount = _dec(attrs.get("debit_amount")) or _dec(attrs.get("credit_amount")) or ZERO
        row = RawRow(
            tx_id=tx_id,
            tx_date=tx_date,
            tx_type=str(attrs.get("transaction_type") or ""),
            amount=abs(amount),
            description=str(attrs.get("description") or "").strip(),
            balance_after=_dec((item.get("attributes") or {}).get("trl_balance")),
        )
        tx_rels = tx.get("relationships") or {}
        for rel_name, inc_type in (("sales_invoice", "sales_invoices"), ("purchase_bill", "purchase_bills")):
            doc_ref = (tx_rels.get(rel_name) or {}).get("data")
            if not doc_ref:
                continue
            doc = (included.get((inc_type, str(doc_ref.get("id")))) or {}).get("attributes") or {}
            series = str(doc.get("invoice_series") or "").strip()
            number = str(doc.get("invoice_id") or doc.get("invoice_no") or "").strip()
            if doc.get("invoice_no"):
                row.invoice_no = str(doc["invoice_no"]).strip()[:64]
            elif series or number:
                row.invoice_no = f"{series}{number}"[:64]
            row.due_date = _date(doc.get("due_date"))
            row.doc_description = str(doc.get("description") or "").strip()
        rows.append(row)
    return rows


def fetch_contact_history(
    client: ParasutClient,
    contact_id: str,
    known_tx_ids: Optional[set[str]] = None,
    max_pages: Optional[int] = None,
) -> tuple[list[RawRow], Optional[Decimal], bool]:
    """Ekstreyi en yeniden geriye okur.

    known_tx_ids verilirse bilinen ilk harekette durur. Dönüş: (yeni hareketler en yeni
    başta, durulan bilinen hareketin bakiyesi, ekstre baştan sona okundu mu).
    """
    new_rows: list[RawRow] = []
    page = 1
    while True:
        payload = client.get(
            f"contacts/{contact_id}/transaction_history_items",
            {
                "page[number]": page,
                "page[size]": PAGE_SIZE,
                "include": "transaction,transaction.sales_invoice,transaction.purchase_bill",
            },
        )
        for row in _parse_history_page(payload):
            if known_tx_ids is not None and row.tx_id in known_tx_ids:
                return new_rows, row.balance_after, False
            new_rows.append(row)
        total_pages = int((payload.get("meta") or {}).get("total_pages") or 1)
        if page >= total_pages or not payload.get("data"):
            return new_rows, None, True
        if max_pages is not None and page >= max_pages:
            return new_rows, None, False
        page += 1


# -------------------------------------------------------------- mapping ----

def learn_balance_sign(rows_chrono: list[RawRow], prev_balance: Optional[Decimal]) -> int:
    """Satış faturalarında bakiye artıyorsa +1, azalıyorsa -1; karar yoksa 0."""
    votes = 0
    prev = prev_balance
    for row in rows_chrono:
        if row.tx_type in SIGN_ANCHOR_TYPES and prev is not None and row.balance_after is not None:
            delta = row.balance_after - prev
            if delta != ZERO and row.amount > ZERO:
                expected = TYPE_MAP[row.tx_type][0]
                votes += 1 if (delta > ZERO) == (expected > 0) else -1
        prev = row.balance_after if row.balance_after is not None else prev
    return (votes > 0) - (votes < 0)


def to_ledger_rows(
    rows_chrono: list[RawRow], prev_balance: Optional[Decimal], balance_sign: int
) -> list[LedgerRow]:
    """Bakiye farkı varsa onu (gerçek etki), yoksa hareket türünün yönünü kullanır."""
    sign = balance_sign or 1
    out: list[LedgerRow] = []
    prev = prev_balance
    for row in rows_chrono:
        direction, category, base_title = TYPE_MAP.get(row.tx_type, (0, None, "Cari Hareket"))
        signed: Optional[Decimal] = None
        if prev is not None and row.balance_after is not None:
            delta = (row.balance_after - prev) * sign
            if delta != ZERO:
                signed = delta
        if signed is None and direction != 0:
            signed = row.amount * direction
        if signed is None:
            signed = ZERO
        if row.balance_after is not None:
            prev = row.balance_after
        elif prev is not None:
            prev = prev + signed * sign

        if category is None:
            category = TransactionCategory.DIGER_BORC if signed > ZERO else TransactionCategory.DIGER_ALACAK
        detail = row.doc_description or row.description
        if category == TransactionCategory.TAHSILAT and "iskonto" in detail.lower():
            category = TransactionCategory.ISKONTO
        title = base_title
        if detail and detail.lower() != base_title.lower():
            title = f"{base_title} — {detail}"
        out.append(
            LedgerRow(
                tx_id=row.tx_id,
                tx_date=row.tx_date,
                due_date=row.due_date,
                title=title[:500],
                raw_description=" | ".join(p for p in (row.tx_type, row.description, row.doc_description) if p),
                category=category,
                invoice_no=row.invoice_no,
                debit=signed if signed > ZERO else ZERO,
                credit=-signed if signed < ZERO else ZERO,
            )
        )
    return out


def _dedup_key(tx_id: str) -> str:
    return f"parasut:{tx_id}"


ADJUSTMENT_KEY = "parasut:adj"


def _tx_order_key(tx_id: str) -> tuple[int, str]:
    # Eşitleme satırı aynı günün en sonunda dursun.
    return (int(tx_id), tx_id) if tx_id.isdigit() else (10**18, tx_id)


# ------------------------------------------------------------ persisting ----

def _parasut_upload(db: Session, customer: Customer, contact_id: str) -> StatementUpload:
    source_hash = hashlib.sha256(
        f"parasut:{config.PARASUT_COMPANY_ID}:{contact_id}".encode("utf-8")
    ).hexdigest()
    upload = db.execute(
        select(StatementUpload).where(StatementUpload.source_hash == source_hash)
    ).scalar_one_or_none()
    if upload is not None and upload.customer_id != customer.id:
        upload.customer_id = customer.id
    if upload is None:
        upload = StatementUpload(
            customer_id=customer.id,
            uploaded_by_id=None,
            filename=PARASUT_UPLOAD_NAME,
            source_hash=source_hash,
            page_count=0,
            reconciliation_passed=True,
            opening_balance=ZERO,
            total_debit=ZERO,
            total_credit=ZERO,
            closing_balance=ZERO,
            warnings_json="[]",
        )
        db.add(upload)
        db.flush()
    return upload


def _drop_non_parasut_data(db: Session, customer: Customer, keep_upload_id: int) -> None:
    """Bağlanan müşterinin PDF'ten gelen hareketleri API verisiyle değiştirilir."""
    other_ids = [
        uid
        for uid in db.execute(
            select(StatementUpload.id).where(
                StatementUpload.customer_id == customer.id, StatementUpload.id != keep_upload_id
            )
        ).scalars()
    ]
    db.execute(
        delete(LedgerTransaction).where(
            LedgerTransaction.customer_id == customer.id,
            ~LedgerTransaction.dedup_key.startswith("parasut:"),
        )
    )
    if other_ids:
        db.execute(
            update(ScoreSnapshot).where(ScoreSnapshot.upload_id.in_(other_ids)).values(upload_id=None)
        )
        db.execute(delete(StatementUpload).where(StatementUpload.id.in_(other_ids)))


def _renumber_and_close(db: Session, customer: Customer, upload: StatementUpload) -> Decimal:
    rows = list(
        db.execute(select(LedgerTransaction).where(LedgerTransaction.customer_id == customer.id)).scalars()
    )
    rows.sort(key=lambda r: (r.tx_date, _tx_order_key(r.dedup_key.removeprefix("parasut:"))))
    running = ZERO
    total_debit = ZERO
    total_credit = ZERO
    for idx, r in enumerate(rows, start=1):
        running += Decimal(r.debit) - Decimal(r.credit)
        total_debit += Decimal(r.debit)
        total_credit += Decimal(r.credit)
        r.line_order = idx
        r.running_balance = running
    upload.opening_balance = ZERO
    upload.total_debit = total_debit
    upload.total_credit = total_credit
    upload.closing_balance = running
    upload.period_start = rows[0].tx_date if rows else None
    upload.period_end = date.today()
    upload.prepared_date = date.today()
    upload.new_tx_added = len(rows)
    return running


def _equalize_to_parasut(
    db: Session, customer: Customer, upload: StatementUpload, expected: Decimal
) -> tuple[Decimal, Decimal]:
    """Hareketlerden çıkan bakiye Paraşüt'ün bakiyesini tutmuyorsa farkı bugünkü tarihli
    tek bir 'Paraşüt Bakiye Eşitlemesi' satırıyla kapatır. Dönüş: (yeni kapanış, fark)."""
    db.execute(
        delete(LedgerTransaction).where(
            LedgerTransaction.customer_id == customer.id,
            LedgerTransaction.dedup_key == ADJUSTMENT_KEY,
        )
    )
    db.flush()
    base = _renumber_and_close(db, customer, upload)
    diff = expected - base
    if diff == ZERO:
        return base, ZERO
    db.add(
        LedgerTransaction(
            customer_id=customer.id,
            upload_id=upload.id,
            tx_date=date.today(),
            due_date=None,
            line_order=0,
            title="Paraşüt Bakiye Eşitlemesi",
            raw_description="Hareketlerden hesaplanan bakiye ile Paraşüt cari bakiyesi arasındaki fark",
            items_json="[]",
            category=TransactionCategory.ODEME_AKTARIM.value,
            invoice_no=None,
            debit=diff if diff > ZERO else ZERO,
            credit=-diff if diff < ZERO else ZERO,
            running_balance=ZERO,
            dedup_key=ADJUSTMENT_KEY,
        )
    )
    db.flush()
    return _renumber_and_close(db, customer, upload), diff


def _insert_rows(db: Session, customer: Customer, upload: StatementUpload, rows: list[LedgerRow]) -> int:
    existing = set(
        db.execute(
            select(LedgerTransaction.dedup_key).where(LedgerTransaction.customer_id == customer.id)
        ).scalars()
    )
    added = 0
    for r in rows:
        key = _dedup_key(r.tx_id)
        if key in existing:
            continue
        existing.add(key)
        db.add(
            LedgerTransaction(
                customer_id=customer.id,
                upload_id=upload.id,
                tx_date=r.tx_date,
                due_date=r.due_date,
                line_order=0,
                title=r.title,
                raw_description=r.raw_description,
                items_json="[]",
                category=r.category.value,
                invoice_no=r.invoice_no,
                debit=r.debit,
                credit=r.credit,
                running_balance=ZERO,
                dedup_key=key,
            )
        )
        added += 1
    db.flush()
    return added


def _match_or_create_customer(db: Session, attrs: dict[str, Any]) -> tuple[Customer, bool]:
    from app.services.analysis_service import detect_turkish_city

    name = str(attrs.get("name") or "").strip() or "İsimsiz Cari"
    norm = _norm_name(name)
    linked_ids = select(ParasutContact.customer_id).where(ParasutContact.customer_id.is_not(None))
    customer = (
        db.execute(
            select(Customer).where(Customer.normalized_name == norm, Customer.id.not_in(linked_ids))
        )
        .scalars()
        .first()
    )
    created = customer is None
    vkn = str(attrs.get("tax_number") or "").strip() or None
    if vkn and is_placeholder_vkn(vkn):
        vkn = None
    address = " ".join(
        p for p in (attrs.get("address"), attrs.get("district"), attrs.get("city")) if p
    ).strip() or None
    city = attrs.get("city") or detect_turkish_city(address, name)
    if customer is None:
        customer = Customer(
            name=name, normalized_name=norm, vkn=vkn, address=address, city=city, currency="TRY"
        )
        db.add(customer)
        db.flush()
    else:
        customer.vkn = customer.vkn or vkn
        customer.address = customer.address or address
        customer.city = customer.city or city
    return customer, created


def _rescore(db: Session, customer: Customer, upload: StatementUpload) -> None:
    from app.services.analysis_service import build_customer_analytics, save_score_snapshot

    _, fifo, stats, score = build_customer_analytics(db, customer, as_of_date=date.today())
    save_score_snapshot(db, customer, fifo, stats, score, upload_id=upload.id)


def _mirror_name(db: Session, pc: ParasutContact, customer: Customer, attrs: dict[str, Any]) -> None:
    """Paraşüt'te değişen cari ismini müşteriye yansıtır (eşleşme cari numarasıyla, ek istek yok)."""
    name = str(attrs.get("name") or "").strip()[:255]
    if not name or (customer.name == name and pc.name == name):
        return
    customer.name = name
    customer.normalized_name = _norm_name(name)
    pc.name = name
    db.commit()


def sync_contact(
    db: Session,
    client: ParasutClient,
    contact: dict[str, Any],
    conn: ParasutConnection,
    result: SyncResult,
    force_full: bool = False,
) -> None:
    contact_id = str(contact.get("id"))
    attrs = contact.get("attributes") or {}
    balance = _dec(attrs.get("trl_balance"))
    if balance is None:
        balance = _dec(attrs.get("balance")) or ZERO
    pc = db.get(ParasutContact, contact_id)
    customer = db.get(Customer, pc.customer_id) if pc and pc.customer_id else None

    if pc is not None and customer is not None:
        _mirror_name(db, pc, customer, attrs)

    if pc is not None and pc.tx_count == NOT_A_CUSTOMER and customer is None and not force_full:
        if pc.last_balance == balance:
            result.contacts_skipped += 1
            return
        # Bakiye değişmiş: ilk faturası kesilmiş olabilir (ör. önce avans ödeyen yeni müşteri).
        # Tek istekle son hareketlere bak; satış yoksa ekstrenin kalanını okuma.
        recent, _, _ = fetch_contact_history(client, contact_id, None, max_pages=1)
        if not any(r.tx_type in SALES_TYPES for r in recent):
            result.contacts_checked += 1
            pc.last_balance = balance
            pc.last_synced_at = _utcnow()
            db.commit()
            return
    if pc is not None and pc.tx_count > 0 and customer is None:
        # Müşteri Tanaliz'de bilerek silinmiş: geri getirme.
        result.contacts_skipped += 1
        return
    synced = _aware(pc.last_synced_at) if pc else None
    if (
        not force_full
        and pc is not None
        and synced is not None
        and pc.last_balance == balance
        and not pc.balance_mismatch
        and _utcnow() - synced < RECHECK_AFTER
    ):
        result.contacts_skipped += 1
        return
    if pc is None and attrs.get("archived"):
        result.contacts_skipped += 1
        return

    result.contacts_checked += 1
    known: Optional[set[str]] = None
    if customer is not None and not force_full:
        keys = db.execute(
            select(LedgerTransaction.dedup_key).where(
                LedgerTransaction.customer_id == customer.id,
                LedgerTransaction.dedup_key.startswith("parasut:"),
            )
        ).scalars()
        known = {k.removeprefix("parasut:") for k in keys} or None

    new_raw, boundary_balance, complete = fetch_contact_history(client, contact_id, known)

    counted = False

    def apply(raw_newest_first: list[RawRow], prev_balance: Optional[Decimal], full: bool) -> Decimal:
        nonlocal customer, counted
        chrono = list(reversed(raw_newest_first))
        learned = learn_balance_sign(chrono, prev_balance if not full else ZERO)
        if learned and learned != conn.balance_sign:
            conn.balance_sign = learned
        ledger = to_ledger_rows(chrono, ZERO if full else prev_balance, conn.balance_sign)
        if customer is None:
            customer, created = _match_or_create_customer(db, attrs)
            if created:
                result.customers_created += 1
                counted = True
        if not counted:
            result.customers_updated += 1
            counted = True
        upload = _parasut_upload(db, customer, contact_id)
        if full:
            db.execute(delete(LedgerTransaction).where(LedgerTransaction.customer_id == customer.id))
            _drop_non_parasut_data(db, customer, upload.id)
        result.tx_added += _insert_rows(db, customer, upload, ledger)
        return _renumber_and_close(db, customer, upload)

    not_a_customer = customer is None and not any(r.tx_type in SALES_TYPES for r in new_raw)
    if not_a_customer:
        # Hiç hareketi ya da hiç satış faturası olmayan cari (ör. pazaryeri tahsilat hesabı):
        # müşteri olarak alma; bakiyesi değişirse sync_contact başında tek istekle yeniden bakılır.
        if new_raw:
            result.contacts_not_customer += 1
        closing: Optional[Decimal] = None
    elif complete or known is None:
        closing = apply(new_raw, ZERO, full=True)
    else:
        closing = apply(new_raw, boundary_balance, full=False) if new_raw else None
        if closing is None and customer is not None:
            closing = _renumber_and_close(db, customer, _parasut_upload(db, customer, contact_id))

    expected = balance * (conn.balance_sign or 1)
    if closing is not None and closing != expected and not complete:
        # Eski bir hareket değişmiş/silinmiş olabilir: ekstreyi baştan çek.
        result.full_refetches += 1
        full_raw, _, _ = fetch_contact_history(client, contact_id, None)
        closing = apply(full_raw, ZERO, full=True)
    expected = balance * (conn.balance_sign or 1)
    if closing is not None and customer is not None and closing != expected:
        # Paraşüt bakiyesi esas alınır: aradaki farkı tek bir eşitleme satırıyla kapat.
        closing, diff = _equalize_to_parasut(
            db, customer, _parasut_upload(db, customer, contact_id), expected
        )
        if diff != ZERO:
            result.balance_adjustments.append(
                f"{attrs.get('name')}: {diff:+,.2f} ₺ fark Paraşüt bakiyesine eşitlendi"
                .replace(",", "X").replace(".", ",").replace("X", ".")
            )
    mismatch = closing is not None and closing != expected
    if mismatch:
        result.balance_mismatches.append(f"{attrs.get('name')}: Tanaliz {closing} / Paraşüt {balance}")

    if customer is not None and closing is not None:
        _rescore(db, customer, _parasut_upload(db, customer, contact_id))

    if pc is None:
        pc = ParasutContact(contact_id=contact_id, name=str(attrs.get("name") or "")[:255])
        db.add(pc)
    pc.name = str(attrs.get("name") or pc.name)[:255]
    pc.customer_id = customer.id if customer is not None else None
    pc.last_balance = balance
    pc.last_synced_at = _utcnow()
    pc.balance_mismatch = mismatch
    if not_a_customer and new_raw:
        pc.tx_count = NOT_A_CUSTOMER
    elif customer is not None:
        pc.tx_count = db.execute(
            select(func.count(LedgerTransaction.id)).where(LedgerTransaction.customer_id == customer.id)
        ).scalar_one()
    db.commit()


def prune_non_sales_customers(db: Session) -> int:
    """Senkronun oluşturduğu ama hiç satış faturası olmayan müşterileri kaldır (pazaryeri, banka vb.).

    Sadece verisinin tamamı Paraşüt'ten gelen müşterilere dokunur; PDF geçmişi olanlar kalır.
    """
    removed = 0
    links = list(db.execute(select(ParasutContact).where(ParasutContact.customer_id.is_not(None))).scalars())
    for pc in links:
        customer = db.get(Customer, pc.customer_id)
        if customer is None:
            continue
        has_sales = db.execute(
            select(func.count(LedgerTransaction.id)).where(
                LedgerTransaction.customer_id == customer.id,
                LedgerTransaction.category == TransactionCategory.SATIS_FATURASI.value,
            )
        ).scalar_one()
        if has_sales:
            continue
        foreign_uploads = db.execute(
            select(func.count(StatementUpload.id)).where(
                StatementUpload.customer_id == customer.id,
                StatementUpload.filename != PARASUT_UPLOAD_NAME,
            )
        ).scalar_one()
        if foreign_uploads:
            continue
        db.delete(customer)
        pc.customer_id = None
        pc.tx_count = NOT_A_CUSTOMER
        removed += 1
    db.commit()
    return removed


def purge_pdf_data(db: Session) -> int:
    """PDF yüklemelerinden gelen tüm hareketleri ve yükleme kayıtlarını siler.

    Tanaliz'de silinmiş carilerin 'geri getirme' işaretini de kaldırır ki baştan çekmede dönsünler.
    Dönüş: silinen PDF yükleme sayısı.
    """
    pdf_upload_ids = list(
        db.execute(
            select(StatementUpload.id).where(StatementUpload.filename != PARASUT_UPLOAD_NAME)
        ).scalars()
    )
    db.execute(delete(LedgerTransaction).where(~LedgerTransaction.dedup_key.startswith("parasut:")))
    if pdf_upload_ids:
        db.execute(
            update(ScoreSnapshot).where(ScoreSnapshot.upload_id.in_(pdf_upload_ids)).values(upload_id=None)
        )
        db.execute(delete(StatementUpload).where(StatementUpload.id.in_(pdf_upload_ids)))
    for pc in db.execute(select(ParasutContact)).scalars():
        if pc.customer_id is not None and db.get(Customer, pc.customer_id) is None:
            pc.customer_id = None
        if pc.customer_id is None and pc.tx_count > 0:
            pc.tx_count = 0
    db.commit()
    return len(pdf_upload_ids)


def remove_empty_unlinked_customers(db: Session) -> int:
    """Hiç hareketi kalmamış ve Paraşüt'te karşılığı olmayan (yalnızca PDF'ten gelmiş) carileri siler."""
    linked = select(ParasutContact.customer_id).where(ParasutContact.customer_id.is_not(None))
    with_rows = select(LedgerTransaction.customer_id).distinct()
    empties = list(
        db.execute(
            select(Customer).where(Customer.id.not_in(linked), Customer.id.not_in(with_rows))
        ).scalars()
    )
    for c in empties:
        db.delete(c)
    db.commit()
    return len(empties)


def run_sync(
    db: Session,
    budget_limit: int,
    force_full: bool = False,
    client_factory: Optional[Callable[[Session, int], ParasutClient]] = None,
    rebuild: bool = False,
) -> SyncResult:
    result = SyncResult()
    if rebuild:
        force_full = True
    conn = get_connection(db)
    conn.sync_status = "running"
    conn.sync_started_at = _utcnow()
    conn.sync_finished_at = None
    conn.sync_message = "Paraşüt cari listesi alınıyor…"
    conn.sync_done = 0
    conn.sync_total = 0
    db.commit()

    if rebuild:
        result.pdf_uploads_removed = purge_pdf_data(db)

    try:
        result.contacts_not_customer += prune_non_sales_customers(db)
    except Exception:
        db.rollback()
        log.exception("Satışsız cari temizliği başarısız")

    client = (client_factory or (lambda s, b: ParasutClient(s, b)))(db, budget_limit)
    status = "idle"
    try:
        contacts = fetch_customer_contacts(client)
        result.contacts_total = len(contacts)
        conn = get_connection(db)
        conn.sync_total = len(contacts)
        conn.sync_message = None
        db.commit()
        for idx, contact in enumerate(contacts, start=1):
            try:
                sync_contact(db, client, contact, get_connection(db), result, force_full=force_full)
            except (BudgetExceeded, ReauthRequired):
                db.rollback()
                raise
            except Exception as exc:  # tek bir cari tüm senkronu durdurmasın
                db.rollback()
                name = (contact.get("attributes") or {}).get("name")
                result.balance_mismatches.append(f"{name}: aktarılamadı ({str(exc).splitlines()[0][:160]})")
                log.warning("Paraşüt cari senkronu başarısız: %s (%s)", name, exc)
            conn = get_connection(db)
            conn.sync_done = idx
            db.commit()
    except BudgetExceeded as exc:
        db.rollback()
        result.stopped_reason = str(exc)
    except ReauthRequired as exc:
        db.rollback()
        result.stopped_reason = str(exc)
        status = "error"
    except ParasutError as exc:
        db.rollback()
        result.stopped_reason = str(exc)
        status = "error"
    except Exception as exc:  # beklenmeyen hata: durumu kilitli bırakma
        db.rollback()
        log.exception("Paraşüt senkronu çöktü")
        result.stopped_reason = f"Beklenmeyen hata: {exc}"
        status = "error"
    finally:
        client.close()

    if rebuild and result.stopped_reason is None:
        result.customers_removed = remove_empty_unlinked_customers(db)

    try:
        from app.services.auto_archive import apply_auto_archive

        result.auto_archived, result.auto_restored = apply_auto_archive(db)
    except Exception:
        db.rollback()
        log.exception("Otomatik arşivleme başarısız")

    result.requests_used = client.requests_made
    conn = get_connection(db)
    conn.sync_status = status
    conn.sync_finished_at = _utcnow()
    conn.sync_message = result.stopped_reason
    if status == "idle" and result.stopped_reason is None:
        conn.last_success_at = conn.sync_finished_at
    conn.last_result_json = json.dumps(result.as_dict(), ensure_ascii=False)
    db.commit()
    return result


# ------------------------------------------------------------ background ----

_sync_lock = threading.Lock()


def sync_running() -> bool:
    return _sync_lock.locked()


def start_background_sync(
    session_factory: Callable[[], Session], manual: bool, force_full: bool = False, rebuild: bool = False
) -> bool:
    """Arka planda senkron başlatır; zaten çalışıyorsa False döner."""
    if not _sync_lock.acquire(blocking=False):
        return False

    def worker() -> None:
        try:
            with session_factory() as db:
                run_sync(
                    db,
                    budget_limit=manual_sync_budget() if manual else auto_sync_budget(),
                    force_full=force_full,
                    rebuild=rebuild,
                )
        except Exception:
            log.exception("Paraşüt arka plan senkronu başarısız")
        finally:
            _sync_lock.release()

    threading.Thread(target=worker, name="parasut-sync", daemon=True).start()
    return True


def maybe_start_auto_sync(db: Session, session_factory: Callable[[], Session]) -> bool:
    if not config.parasut_configured() or not is_connected(db) or sync_running():
        return False
    conn = get_connection(db)
    if conn.usage_count >= auto_sync_budget():
        return False
    last = _aware(conn.last_success_at)
    if last is not None and _utcnow() - last < timedelta(hours=config.PARASUT_AUTO_SYNC_HOURS):
        return False
    # Hata sonrası her sayfa açılışında tekrar denememek için 1 saat bekle.
    finished = _aware(conn.sync_finished_at)
    if conn.sync_status == "error" and finished is not None and _utcnow() - finished < timedelta(hours=1):
        return False
    return start_background_sync(session_factory, manual=False)


def linked_customer_ids(db: Session) -> set[int]:
    return {
        cid
        for cid in db.execute(
            select(ParasutContact.customer_id).where(ParasutContact.customer_id.is_not(None))
        ).scalars()
    }


def reset_stale_running_state(db: Session) -> None:
    conn = db.get(ParasutConnection, 1)
    if conn is not None and conn.sync_status == "running":
        conn.sync_status = "error"
        conn.sync_message = "Önceki senkron sunucu yeniden başlarken yarıda kaldı."
        db.commit()

