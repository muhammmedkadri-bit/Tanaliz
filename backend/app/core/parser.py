from __future__ import annotations

import hashlib
import re
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Optional

import pymupdf

from .models import (
    ParsedStatement,
    ParsedTransaction,
    ReconciliationReport,
    TransactionCategory,
)

TURKISH_MONTHS = {
    "ocak": 1,
    "şubat": 2,
    "subat": 2,
    "mart": 3,
    "nisan": 4,
    "mayıs": 5,
    "mayis": 5,
    "haziran": 6,
    "temmuz": 7,
    "ağustos": 8,
    "agustos": 8,
    "eylül": 9,
    "eylul": 9,
    "ekim": 10,
    "kasım": 11,
    "kasim": 11,
    "aralık": 12,
    "aralik": 12,
}

TR_DATE_RE = re.compile(
    r"^(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)\s+(\d{4})$"
)
NUM_DATE_RE = re.compile(r"(\d{2})\.(\d{2})\.(\d{4})")
AMOUNT_RE = re.compile(r"^(?:-\s*)?\d{1,3}(?:\.\d{3})*,\d{2}(?:\s*[₺$€£])?$")
PERIOD_RE = re.compile(
    r"(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü]+\s+\d{4})\s*[—–-]\s*(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü]+\s+\d{4})"
)
INVOICE_NO_RE = re.compile(r"^([A-ZÇĞİÖŞÜ]{0,4}\s*\d{5,})$")
PUA_RE = re.compile(r"[\ue000-\uf8ff]")


class StatementParseError(Exception):
    """Raised when a PDF is unreadable or does not match Paraşüt statement layout."""


def is_placeholder_vkn(vkn: Optional[str]) -> bool:
    """Return True for dummy/generic Turkish VKN/TCKN numbers (e.g. 11111111111)."""
    if not vkn:
        return True
    digits = re.sub(r"\D", "", vkn)
    if len(digits) not in (10, 11):
        return True
    if len(set(digits)) == 1:
        return True
    if digits in {
        "1234567890",
        "12345678901",
        "0123456789",
        "01234567890",
        "9876543210",
        "98765432109",
    }:
        return True
    return False


def _clean_text(text: str) -> str:
    cleaned = PUA_RE.sub("", text)
    return re.sub(r"\s+", " ", cleaned).strip()


def _parse_tr_date(text: str) -> Optional[date]:
    cleaned = _clean_text(text)
    m = TR_DATE_RE.match(cleaned)
    if m:
        day = int(m.group(1))
        month_name = m.group(2).lower()
        year = int(m.group(3))
        month = TURKISH_MONTHS.get(month_name)
        if month:
            try:
                return date(year, month, day)
            except ValueError:
                return None
    m_num = NUM_DATE_RE.fullmatch(cleaned)
    if m_num:
        try:
            return date(int(m_num.group(3)), int(m_num.group(2)), int(m_num.group(1)))
        except ValueError:
            return None
    return None


def _parse_tr_amount(text: str) -> Optional[Decimal]:
    cleaned = _clean_text(text)
    if not AMOUNT_RE.match(cleaned):
        return None
    numeric = re.sub(r"[^\d,.-]", "", cleaned)
    numeric = numeric.replace(".", "").replace(",", ".")
    try:
        return Decimal(numeric).quantize(Decimal("0.01"))
    except InvalidOperation:
        return None


def _detect_currency(text: str) -> str:
    if "$" in text:
        return "USD"
    if "€" in text:
        return "EUR"
    if "£" in text:
        return "GBP"
    return "TRY"


def _classify_transaction(
    title: str, debit: Decimal, credit: Decimal
) -> tuple[TransactionCategory, Optional[str]]:
    lower_title = title.lower()
    invoice_no: Optional[str] = None

    parts = [p.strip() for p in re.split(r"\s+[—–-]\s+", title)]
    if len(parts) >= 2:
        candidate = parts[1]
        if INVOICE_NO_RE.match(candidate):
            invoice_no = candidate

    if lower_title.startswith("satış faturası") or lower_title.startswith("satis faturasi"):
        return TransactionCategory.SATIS_FATURASI, invoice_no

    if lower_title.startswith("müşteriden tahsilat") or lower_title.startswith("musteriden tahsilat"):
        # Check for explicit discount segment (e.g. "Müşteriden Tahsilat — iskonto")
        if any(p.strip().lower() == "iskonto" for p in parts[1:]):
            return TransactionCategory.ISKONTO, invoice_no
        return TransactionCategory.TAHSILAT, invoice_no

    if (
        lower_title.startswith("fiş / fatura")
        or lower_title.startswith("fis / fatura")
        or lower_title.startswith("alış faturası")
        or lower_title.startswith("alis faturasi")
        or "iade" in parts[0].lower()
    ):
        return TransactionCategory.ALIS_IADE_FIS, invoice_no

    if (
        lower_title.startswith("tedarikçiye ödeme")
        or lower_title.startswith("tedarikciye odeme")
        or "program aktarımı" in lower_title
        or "hesap eşitleme" in lower_title
        or lower_title.startswith("açılış")
        or lower_title.startswith("devir")
    ):
        return TransactionCategory.ODEME_AKTARIM, invoice_no

    if debit > Decimal("0.00"):
        return TransactionCategory.DIGER_BORC, invoice_no
    return TransactionCategory.DIGER_ALACAK, invoice_no


def _extract_page_spans(page: pymupdf.Page) -> list[dict]:
    spans: list[dict] = []
    page_dict = page.get_text("dict")
    for block in page_dict.get("blocks", []):
        if "lines" not in block:
            continue
        for line in block["lines"]:
            for span in line.get("spans", []):
                raw_text = span.get("text", "")
                cleaned = PUA_RE.sub("", raw_text)
                if not cleaned.strip():
                    continue
                x0, y0, x1, y1 = span["bbox"]
                spans.append(
                    {
                        "x0": x0,
                        "y0": y0,
                        "x1": x1,
                        "y1": y1,
                        "size": float(span.get("size", 8.0)),
                        "text": cleaned,
                    }
                )
    spans.sort(key=lambda s: (round(s["y0"], 1), round(s["x0"], 1)))
    return spans


def _cluster_rows(spans: list[dict], y_tol: float = 3.0) -> list[list[dict]]:
    if not spans:
        return []
    rows: list[list[dict]] = []
    current_row: list[dict] = [spans[0]]
    current_y = spans[0]["y0"]
    for sp in spans[1:]:
        if abs(sp["y0"] - current_y) <= y_tol:
            current_row.append(sp)
        else:
            current_row.sort(key=lambda s: s["x0"])
            rows.append(current_row)
            current_row = [sp]
            current_y = sp["y0"]
    current_row.sort(key=lambda s: s["x0"])
    rows.append(current_row)
    return rows


def _find_table_columns(rows: list[list[dict]]) -> Optional[dict]:
    for row in rows:
        joined = " ".join(_clean_text(s["text"]) for s in row).upper()
        if "İŞLEM TARİHİ" in joined and "AÇIKLAMA" in joined and "BAKİYE" in joined:
            cols: dict[str, float] = {}
            header_y = max(s["y1"] for s in row)
            for s in row:
                txt = _clean_text(s["text"]).upper()
                if "İŞLEM TARİHİ" in txt:
                    cols["date_x0"] = s["x0"]
                elif "AÇIKLAMA" in txt:
                    cols["desc_x0"] = s["x0"]
                elif "VADE TARİHİ" in txt:
                    cols["due_x0"] = s["x0"]
                    cols["due_x1"] = s["x1"]
                elif txt == "BORÇ":
                    cols["borc_x1"] = s["x1"]
                elif txt == "ALACAK":
                    cols["alacak_x1"] = s["x1"]
                elif "BAKİYE" in txt:
                    cols["bakiye_x1"] = s["x1"]
                    cols["currency"] = _detect_currency(s["text"])
            if {"desc_x0", "borc_x1", "alacak_x1", "bakiye_x1"}.issubset(cols.keys()):
                cols["header_y1"] = header_y
                return cols
    return None


def _extract_header_metadata(
    first_page_rows: list[list[dict]], header_y1: float
) -> dict:
    seller_lines: list[str] = []
    customer_lines: list[str] = []
    period_start: Optional[date] = None
    period_end: Optional[date] = None
    in_customer_block = False

    for row in first_page_rows:
        y0 = min(s["y0"] for s in row)
        if y0 >= header_y1 - 15:
            continue

        left_texts = [_clean_text(s["text"]) for s in row if s["x0"] < 260]
        mid_texts = [_clean_text(s["text"]) for s in row if 260 <= s["x0"] < 415]
        right_texts = [_clean_text(s["text"]) for s in row if s["x0"] >= 415]

        left_line = " ".join(t for t in left_texts if t)
        mid_line = " ".join(t for t in mid_texts if t)
        right_line = " ".join(t for t in right_texts if t)

        if mid_line:
            seller_lines.append(mid_line)

        if right_line:
            if right_line.upper() == "İLGİLİ FİRMA":
                in_customer_block = True
            elif in_customer_block:
                customer_lines.append(right_line)

        if left_line:
            m_period = PERIOD_RE.search(left_line)
            if m_period:
                period_start = _parse_tr_date(m_period.group(1))
                period_end = _parse_tr_date(m_period.group(2))

    customer_vkn: Optional[str] = None
    filtered_customer_lines: list[str] = []
    for line in customer_lines:
        m_vkn = re.match(r"^(?:VKN|TCKN)\s*[:\s]?\s*(\d{10,11})$", line, re.IGNORECASE)
        if m_vkn:
            raw_vkn = m_vkn.group(1)
            customer_vkn = None if is_placeholder_vkn(raw_vkn) else raw_vkn
        else:
            filtered_customer_lines.append(line)

    customer_name = filtered_customer_lines[0] if filtered_customer_lines else ""
    customer_address = (
        ", ".join(filtered_customer_lines[1:]) if len(filtered_customer_lines) > 1 else None
    )
    seller_name = " ".join(seller_lines) if seller_lines else None

    return {
        "seller_name": seller_name,
        "customer_name": customer_name,
        "customer_vkn": customer_vkn,
        "customer_address": customer_address,
        "period_start": period_start,
        "period_end": period_end,
    }


def _group_amount_spans(spans: list[dict], max_gap: float = 12.0) -> list[dict]:
    """Merge adjacent numeric spans belonging to the same amount (e.g. '7.000' + ',00' + ' ₺')."""
    if not spans:
        return []
    ordered = sorted(spans, key=lambda s: s["x0"])
    groups: list[dict] = [
        {
            "x0": ordered[0]["x0"],
            "x1": ordered[0]["x1"],
            "text": ordered[0]["text"],
        }
    ]
    for sp in ordered[1:]:
        prev = groups[-1]
        if sp["x0"] - prev["x1"] <= max_gap:
            prev["x1"] = max(prev["x1"], sp["x1"])
            prev["text"] += sp["text"]
        else:
            groups.append({"x0": sp["x0"], "x1": sp["x1"], "text": sp["text"]})
    return groups


def _assign_amount_column(
    x1: float, borc_x1: float, alacak_x1: float, bakiye_x1: float
) -> Optional[str]:
    targets = {
        "borc": abs(x1 - borc_x1),
        "alacak": abs(x1 - alacak_x1),
        "bakiye": abs(x1 - bakiye_x1),
    }
    best_col, best_dist = min(targets.items(), key=lambda kv: kv[1])
    if best_dist <= 18.0:
        return best_col
    return None


def parse_parasut_pdf_bytes(pdf_bytes: bytes) -> ParsedStatement:
    """Parse and mathematically reconcile a Paraşüt customer statement PDF."""
    source_hash = hashlib.sha256(pdf_bytes).hexdigest()
    try:
        doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    except Exception as exc:
        raise StatementParseError(f"PDF dosyası açılamadı: {exc}") from exc

    try:
        return _parse_open_pdf_doc(doc, source_hash)
    finally:
        doc.close()


def _parse_open_pdf_doc(doc: pymupdf.Document, source_hash: str) -> ParsedStatement:
    if len(doc) == 0:
        raise StatementParseError("PDF dosyası boş (0 sayfa).")

    first_spans = _extract_page_spans(doc[0])
    first_rows = _cluster_rows(first_spans)
    first_cols = _find_table_columns(first_rows)
    if not first_cols:
        raise StatementParseError(
            "Paraşüt tablo başlıkları (İŞLEM TARİHİ, AÇIKLAMA, BAKİYE) bulunamadı."
        )

    meta = _extract_header_metadata(first_rows, first_cols["header_y1"])
    if not meta["customer_name"]:
        raise StatementParseError(
            "PDF başlığından müşteri ünvanı (İLGİLİ FİRMA) okunamadı."
        )
    currency = str(first_cols.get("currency", "TRY"))
    prepared_date: Optional[date] = None

    transactions: list[ParsedTransaction] = []
    current_tx: Optional[ParsedTransaction] = None
    last_desc_x1: float = 0.0

    pdf_total_credit: Optional[Decimal] = None
    pdf_total_debit: Optional[Decimal] = None
    pdf_closing_balance: Optional[Decimal] = None

    active_cols = first_cols

    for page_idx, page in enumerate(doc):
        page_num = page_idx + 1
        spans = first_spans if page_idx == 0 else _extract_page_spans(page)
        rows = first_rows if page_idx == 0 else _cluster_rows(spans)
        page_cols = first_cols if page_idx == 0 else (_find_table_columns(rows) or active_cols)
        active_cols = page_cols

        header_y1 = float(page_cols["header_y1"])
        desc_x0 = float(page_cols["desc_x0"])
        due_x0 = float(page_cols.get("due_x0", desc_x0 + 210))
        borc_x1 = float(page_cols["borc_x1"])
        alacak_x1 = float(page_cols["alacak_x1"])
        bakiye_x1 = float(page_cols["bakiye_x1"])

        for row in rows:
            y0 = min(s["y0"] for s in row)
            if y0 <= header_y1:
                continue

            row_text_full = _clean_text(" ".join(s["text"] for s in row))
            if not row_text_full:
                continue

            # Footer detection
            if "tarihinde hazırlanmıştır" in row_text_full.lower():
                m_prep = NUM_DATE_RE.search(row_text_full)
                if m_prep and prepared_date is None:
                    prepared_date = _parse_tr_date(m_prep.group(0))
                continue
            if re.match(r"^SAYFA\s+\d+\s*/\s*\d+$", row_text_full, re.IGNORECASE):
                continue

            # Summary totals detection
            upper_full = row_text_full.upper()
            if (
                upper_full.startswith("TOPLAM ALACAK")
                or upper_full.startswith("TOPLAM BORÇ")
                or upper_full.startswith("BAKİYE ")
            ):
                amt_groups = _group_amount_spans([s for s in row if s["x0"] >= borc_x1])
                for grp in reversed(amt_groups):
                    val = _parse_tr_amount(grp["text"])
                    if val is not None:
                        if upper_full.startswith("TOPLAM ALACAK"):
                            pdf_total_credit = val
                        elif upper_full.startswith("TOPLAM BORÇ"):
                            pdf_total_debit = val
                        elif upper_full.startswith("BAKİYE"):
                            pdf_closing_balance = val
                        break
                continue

            # Split row spans by column coordinates
            date_spans = [s for s in row if s["x0"] < desc_x0 - 1.5]
            desc_spans = [
                s for s in row if (desc_x0 - 4.0) <= s["x0"] < (due_x0 - 4.0)
            ]
            due_spans = [
                s for s in row if (due_x0 - 4.0) <= s["x0"] < (borc_x1 - 65.0)
            ]
            num_spans = [s for s in row if s["x0"] >= (borc_x1 - 65.0)]

            date_text = _clean_text(" ".join(s["text"] for s in date_spans))
            parsed_tx_date = _parse_tr_date(date_text) if date_text else None

            if parsed_tx_date is not None:
                # Start of a new ledger transaction
                desc_text = _clean_text(" ".join(s["text"] for s in desc_spans))
                last_desc_x1 = max((s["x1"] for s in desc_spans), default=0.0)
                due_text = _clean_text(" ".join(s["text"] for s in due_spans))
                parsed_due = _parse_tr_date(due_text) if due_text else None

                debit = Decimal("0.00")
                credit = Decimal("0.00")
                balance = Decimal("0.00")
                found_balance = False

                for grp in _group_amount_spans(num_spans):
                    val = _parse_tr_amount(grp["text"])
                    if val is None:
                        continue
                    col_name = _assign_amount_column(
                        grp["x1"], borc_x1, alacak_x1, bakiye_x1
                    )
                    if col_name == "borc":
                        debit = val
                    elif col_name == "alacak":
                        credit = val
                    elif col_name == "bakiye":
                        balance = val
                        found_balance = True

                if not found_balance:
                    raise StatementParseError(
                        f"Sayfa {page_num}, tarih {parsed_tx_date}: Bakiye sütunu okunamadı ({row_text_full})."
                    )

                category, invoice_no = _classify_transaction(desc_text, debit, credit)
                tx = ParsedTransaction(
                    line_index=len(transactions) + 1,
                    page_number=page_num,
                    tx_date=parsed_tx_date,
                    due_date=parsed_due,
                    title=desc_text,
                    raw_description=desc_text,
                    items_text=[],
                    category=category,
                    invoice_no=invoice_no,
                    debit=debit,
                    credit=credit,
                    running_balance=balance,
                )
                transactions.append(tx)
                current_tx = tx
            else:
                # Continuation of previous transaction (wrapped title or product sub-items)
                if current_tx is None or not desc_spans:
                    continue
                avg_size = sum(s["size"] for s in desc_spans) / len(desc_spans)
                cont_text = _clean_text(" ".join(s["text"] for s in desc_spans))
                if not cont_text:
                    continue

                if avg_size >= 7.2:
                    # Wrapped main description line
                    joiner = "" if last_desc_x1 >= (due_x0 - 17.0) else " "
                    current_tx.title = f"{current_tx.title}{joiner}{cont_text}".strip()
                    current_tx.raw_description = current_tx.title
                    last_desc_x1 = max(s["x1"] for s in desc_spans)
                    # Re-classify now that full title is assembled
                    cat, inv = _classify_transaction(
                        current_tx.title, current_tx.debit, current_tx.credit
                    )
                    current_tx.category = cat
                    current_tx.invoice_no = inv
                else:
                    # Product line-item sub-row
                    if (
                        current_tx.items_text
                        and "×" in current_tx.items_text[-1]
                        and "×" not in cont_text
                        and re.match(r"^\d[\d.,]*\s*[₺$€£]?$", cont_text)
                    ):
                        current_tx.items_text[-1] = (
                            f"{current_tx.items_text[-1]} {cont_text}"
                        )
                    else:
                        current_tx.items_text.append(cont_text)

    if not transactions:
        raise StatementParseError("PDF içinde hiç cari işlem satırı bulunamadı.")

    reconciliation = _reconcile_transactions(
        transactions, pdf_total_debit, pdf_total_credit, pdf_closing_balance
    )

    return ParsedStatement(
        seller_name=meta["seller_name"],
        customer_name=meta["customer_name"],
        customer_vkn=meta["customer_vkn"],
        customer_address=meta["customer_address"],
        currency=currency,
        period_start=meta["period_start"],
        period_end=meta["period_end"],
        prepared_date=prepared_date,
        page_count=len(doc),
        source_hash=source_hash,
        transactions=transactions,
        reconciliation=reconciliation,
    )


def _reconcile_transactions(
    transactions: list[ParsedTransaction],
    pdf_total_debit: Optional[Decimal],
    pdf_total_credit: Optional[Decimal],
    pdf_closing_balance: Optional[Decimal],
) -> ReconciliationReport:
    row_mismatches: list[str] = []
    summary_mismatches: list[str] = []
    warnings: list[str] = []

    computed_debit = sum((t.debit for t in transactions), Decimal("0.00"))
    computed_credit = sum((t.credit for t in transactions), Decimal("0.00"))

    first = transactions[0]
    implied_opening = first.running_balance - (first.debit - first.credit)
    opening_balance = Decimal("0.00")
    if implied_opening != Decimal("0.00"):
        opening_balance = implied_opening
        warnings.append(
            f"İlk satır öncesi devir bakiye tespit edildi: {opening_balance} TL"
        )

    prev_balance = opening_balance
    for tx in transactions:
        expected = prev_balance + tx.debit - tx.credit
        if expected != tx.running_balance:
            row_mismatches.append(
                f"Satır #{tx.line_index} ({tx.tx_date} - {tx.title}): "
                f"Beklenen bakiye {expected}, PDF bakiyesi {tx.running_balance}"
            )
        prev_balance = tx.running_balance

    computed_closing = transactions[-1].running_balance

    if pdf_total_debit is not None and computed_debit != pdf_total_debit:
        summary_mismatches.append(
            f"Toplam Borç uyuşmuyor: Hesaplanan {computed_debit}, PDF {pdf_total_debit}"
        )
    if pdf_total_credit is not None and computed_credit != pdf_total_credit:
        summary_mismatches.append(
            f"Toplam Alacak uyuşmuyor: Hesaplanan {computed_credit}, PDF {pdf_total_credit}"
        )
    if pdf_closing_balance is not None and computed_closing != pdf_closing_balance:
        summary_mismatches.append(
            f"Kapanış Bakiyesi uyuşmuyor: Hesaplanan {computed_closing}, PDF {pdf_closing_balance}"
        )

    if pdf_total_debit is None or pdf_total_credit is None or pdf_closing_balance is None:
        warnings.append("PDF alt özet satırlarından biri okunamadı.")

    # If implied opening exists AND summary totals don't match, treat implied opening as a mismatch
    if implied_opening != Decimal("0.00") and summary_mismatches:
        row_mismatches.insert(
            0,
            f"Satır #1 mutabakat hatası: Beklenen bakiye {first.debit - first.credit}, "
            f"PDF bakiyesi {first.running_balance}",
        )

    passed = len(row_mismatches) == 0 and len(summary_mismatches) == 0
    return ReconciliationReport(
        passed=passed,
        opening_balance=opening_balance,
        computed_total_debit=computed_debit,
        computed_total_credit=computed_credit,
        computed_closing_balance=computed_closing,
        pdf_total_debit=pdf_total_debit,
        pdf_total_credit=pdf_total_credit,
        pdf_closing_balance=pdf_closing_balance,
        row_mismatches=row_mismatches,
        summary_mismatches=summary_mismatches,
        warnings=warnings,
    )


def parse_parasut_pdf_file(path: str | Path) -> ParsedStatement:
    return parse_parasut_pdf_bytes(Path(path).read_bytes())
