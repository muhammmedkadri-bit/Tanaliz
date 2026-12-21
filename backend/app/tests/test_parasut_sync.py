from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import httpx
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import config
from app.db.database import Base
from app.db.models import Customer, LedgerTransaction, ParasutContact, StatementUpload
from app.services import parasut_client as pc
from app.services import parasut_sync as ps


class FakeParasut:
    """Paraşüt API'sini taklit eder: cari listesi + yeniden eskiye ekstre (yürüyen bakiyeli)."""

    def __init__(self) -> None:
        self.contacts: dict[str, dict] = {}
        self.txs: dict[str, list[dict]] = {}  # eskiden yeniye
        self.calls: list[str] = []
        self.next_id = 1000

    def add_contact(self, cid: str, name: str, city: str = "Iğdır") -> None:
        self.contacts[cid] = {"name": name, "city": city, "tax_number": "1234567890"}
        self.txs[cid] = []

    def add_tx(self, cid: str, day: str, ttype: str, amount: str, desc: str = "") -> str:
        self.next_id += 1
        tid = str(self.next_id)
        self.txs[cid].append(
            {"id": tid, "date": day, "type": ttype, "amount": Decimal(amount), "desc": desc}
        )
        return tid

    def balance(self, cid: str) -> Decimal:
        bal = Decimal("0")
        for t in self.txs[cid]:
            bal += t["amount"] * ps.TYPE_MAP[t["type"]][0]
        return bal

    def handler(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        self.calls.append(path)
        if path.endswith("/token"):
            return httpx.Response(200, json={"access_token": "tok", "expires_in": 300, "refresh_token": "r2"})
        page = int(request.url.params.get("page[number]", "1"))
        size = int(request.url.params.get("page[size]", "25"))
        if path.endswith("/contacts"):
            ids = sorted(self.contacts)
            chunk = ids[(page - 1) * size : page * size]
            data = [
                {
                    "id": cid,
                    "type": "contacts",
                    "attributes": {**self.contacts[cid], "trl_balance": str(self.balance(cid))},
                }
                for cid in chunk
            ]
            return httpx.Response(200, json={"data": data, "meta": {"total_pages": max(1, -(-len(ids) // size))}})
        if path.endswith("/transaction_history_items"):
            cid = path.split("/")[-2]
            rows = []
            bal = Decimal("0")
            for t in self.txs[cid]:
                bal += t["amount"] * ps.TYPE_MAP[t["type"]][0]
                rows.append((t, bal))
            rows.sort(key=lambda r: (r[0]["date"], int(r[0]["id"])), reverse=True)
            chunk = rows[(page - 1) * size : page * size]
            data, included = [], []
            for t, b in chunk:
                data.append(
                    {
                        "id": t["id"],
                        "type": "transaction_history_items",
                        "attributes": {"trl_balance": str(b)},
                        "relationships": {"transaction": {"data": {"id": t["id"], "type": "transactions"}}},
                    }
                )
                rels = {}
                if t["type"] == "sales_invoice":
                    rels["sales_invoice"] = {"data": {"id": "inv" + t["id"], "type": "sales_invoices"}}
                    included.append(
                        {
                            "id": "inv" + t["id"],
                            "type": "sales_invoices",
                            "attributes": {"invoice_no": "TNT" + t["id"], "due_date": t["date"], "description": t["desc"]},
                        }
                    )
                included.append(
                    {
                        "id": t["id"],
                        "type": "transactions",
                        "attributes": {
                            "date": t["date"],
                            "transaction_type": t["type"],
                            "amount_in_trl": str(t["amount"]),
                            "description": t["desc"],
                        },
                        "relationships": rels,
                    }
                )
            total_pages = max(1, -(-len(rows) // size))
            return httpx.Response(200, json={"data": data, "included": included, "meta": {"total_pages": total_pages}})
        return httpx.Response(404)

    def history_calls(self) -> int:
        return sum(1 for c in self.calls if c.endswith("/transaction_history_items"))


@pytest.fixture()
def env(monkeypatch):
    monkeypatch.setattr(config, "PARASUT_CLIENT_ID", "cid")
    monkeypatch.setattr(config, "PARASUT_CLIENT_SECRET", "secret")
    monkeypatch.setattr(config, "PARASUT_COMPANY_ID", "777")
    monkeypatch.setattr(config, "PARASUT_MONTHLY_LIMIT", 25000)
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, autoflush=False)
    db = Session()
    conn = pc.get_connection(db)
    conn.refresh_token = "r1"
    conn.access_token = "tok"
    conn.access_expires_at = datetime.now(timezone.utc) + timedelta(minutes=5)
    db.commit()
    fake = FakeParasut()
    http = httpx.Client(transport=httpx.MockTransport(fake.handler))

    def run(budget: int = 25000, full: bool = False):
        return ps.run_sync(
            db,
            budget_limit=budget,
            force_full=full,
            client_factory=lambda s, b: pc.ParasutClient(s, b, http=http, sleep=lambda _: None),
        )

    yield db, fake, run
    db.close()


def _ledger(db, customer_id):
    return list(
        db.execute(
            select(LedgerTransaction)
            .where(LedgerTransaction.customer_id == customer_id)
            .order_by(LedgerTransaction.line_order)
        ).scalars()
    )


def test_initial_sync_imports_full_history_and_matches_balance(env):
    db, fake, run = env
    fake.add_contact("1", "ENES OTO AKSESUAR")
    fake.add_tx("1", "2026-10-01", "sales_invoice", "119000", "Ekim sevkiyatı")
    fake.add_tx("1", "2026-10-15", "contact_debit", "20600")
    fake.add_tx("1", "2026-10-20", "contact_debit", "500", "iskonto")
    fake.add_tx("1", "2026-11-02", "sales_invoice", "50000")
    for i in range(30):  # 2 sayfa ekstre
        fake.add_tx("1", f"2026-11-{3 + i // 2:02d}", "contact_debit", "100")

    res = run()

    assert res.stopped_reason is None
    assert res.customers_created == 1
    customer = db.execute(select(Customer)).scalar_one()
    assert customer.name == "ENES OTO AKSESUAR" and customer.city == "Iğdır"
    rows = _ledger(db, customer.id)
    assert len(rows) == 34
    assert rows[0].category == "SATIS_FATURASI" and rows[0].debit == Decimal("119000.00")
    assert rows[0].invoice_no.startswith("TNT") and rows[0].title == "Satış Faturası — Ekim sevkiyatı"
    assert rows[1].category == "TAHSILAT" and rows[1].credit == Decimal("20600.00")
    assert rows[2].category == "ISKONTO"
    assert rows[-1].running_balance == fake.balance("1")
    assert db.get(ParasutContact, "1").balance_mismatch is False
    # 1 cari listesi + 2 ekstre sayfası
    assert res.requests_used == 3
    assert pc.get_connection(db).usage_count == 3
    assert pc.get_connection(db).balance_sign == 1


def test_unchanged_balance_costs_no_history_request(env):
    db, fake, run = env
    fake.add_contact("1", "A CARİ")
    fake.add_tx("1", "2026-10-01", "sales_invoice", "1000")
    run()
    before = fake.history_calls()
    res = run()
    assert fake.history_calls() == before
    assert res.requests_used == 1 and res.contacts_skipped == 1


def test_new_payment_reads_only_first_page(env):
    db, fake, run = env
    fake.add_contact("1", "A CARİ")
    for i in range(60):
        fake.add_tx("1", f"2026-0{1 + i // 10}-10", "sales_invoice", "100")
    run()
    before = fake.history_calls()
    fake.add_tx("1", "2026-12-20", "contact_debit", "2500")
    res = run()
    assert fake.history_calls() - before == 1
    assert res.tx_added == 1 and res.full_refetches == 0
    customer = db.execute(select(Customer)).scalar_one()
    rows = _ledger(db, customer.id)
    assert rows[-1].credit == Decimal("2500.00")
    assert rows[-1].running_balance == fake.balance("1") == Decimal("3500")


def test_edited_old_transaction_triggers_full_refetch(env):
    db, fake, run = env
    fake.add_contact("1", "A CARİ")
    fake.add_tx("1", "2026-10-01", "sales_invoice", "1000")
    fake.add_tx("1", "2026-10-05", "sales_invoice", "2000")
    run()
    fake.txs["1"][0]["amount"] = Decimal("1500")  # eski fatura düzeltildi
    fake.add_tx("1", "2026-12-01", "contact_debit", "100")
    res = run()
    assert res.full_refetches == 1
    customer = db.execute(select(Customer)).scalar_one()
    rows = _ledger(db, customer.id)
    assert rows[-1].running_balance == fake.balance("1") == Decimal("3400")
    assert db.get(ParasutContact, "1").balance_mismatch is False


def test_budget_stops_sync_and_resumes_later(env):
    db, fake, run = env
    for cid in ("1", "2", "3"):
        fake.add_contact(cid, f"CARİ {cid}")
        fake.add_tx(cid, "2026-10-01", "sales_invoice", "1000")
    res = run(budget=2)  # liste + 1 ekstre
    assert res.stopped_reason and "bütçe" in res.stopped_reason
    assert db.execute(select(Customer)).scalars().all().__len__() == 1
    res2 = run(budget=100)
    assert res2.stopped_reason is None
    assert len(db.execute(select(Customer)).scalars().all()) == 3


def test_pdf_customer_is_replaced_by_api_data_and_pdf_upload_blocked(env):
    from fastapi import HTTPException

    from app.services.analysis_service import normalize_name

    db, fake, run = env
    cust = Customer(name="Tatar Oto", normalized_name=normalize_name("Tatar Oto"), currency="TRY")
    db.add(cust)
    db.flush()
    up = StatementUpload(
        customer_id=cust.id, filename="x.pdf", source_hash="h" * 64, page_count=1,
        reconciliation_passed=True, total_debit=Decimal("5"), total_credit=Decimal("0"),
        closing_balance=Decimal("5"),
    )
    db.add(up)
    db.flush()
    db.add(LedgerTransaction(
        customer_id=cust.id, upload_id=up.id, tx_date=date(2026, 1, 1), line_order=1,
        title="Satış Faturası", raw_description="", category="SATIS_FATURASI",
        debit=Decimal("5"), credit=Decimal("0"), running_balance=Decimal("5"), dedup_key="pdfkey",
    ))
    db.commit()
    up_id, cust_id = up.id, cust.id

    fake.add_contact("9", "TATAR OTO")
    fake.add_tx("9", "2026-10-01", "sales_invoice", "1000")
    res = run()
    assert res.customers_created == 0 and res.customers_updated == 1
    rows = _ledger(db, cust_id)
    assert rows and [r.dedup_key for r in rows] == [r.dedup_key for r in rows if r.dedup_key.startswith("parasut:")]
    assert db.get(StatementUpload, up_id) is None

    from app.services import analysis_service as an

    def fake_parse(_bytes):
        class R:
            passed = True
        class P:
            customer_name = "Tatar Oto"
            customer_vkn = None
            customer_address = None
            reconciliation = R()
            source_hash = "z" * 64
        return P()

    orig = an.parse_parasut_pdf_bytes
    an.parse_parasut_pdf_bytes = fake_parse
    try:
        with pytest.raises(HTTPException) as exc:
            an.ingest_statement_pdf(db, b"%PDF", "y.pdf", user=None)
        assert exc.value.status_code == 409
        assert exc.value.detail["code"] == "PARASUT_LINKED"
    finally:
        an.parse_parasut_pdf_bytes = orig


def test_deleted_customer_is_not_recreated(env):
    db, fake, run = env
    fake.add_contact("1", "A CARİ")
    fake.add_tx("1", "2026-10-01", "sales_invoice", "1000")
    run()
    customer = db.execute(select(Customer)).scalar_one()
    db.delete(customer)
    db.commit()
    fake.add_tx("1", "2026-12-01", "contact_debit", "100")
    run()
    assert db.execute(select(Customer)).scalars().all() == []


def test_authorize_url_uses_pkce_and_state(env):
    db, _, _ = env
    url = pc.build_authorize_url(db)
    assert url.startswith(config.PARASUT_AUTH_BASE + "/auth?")
    assert "code_challenge_method=S256" in url and "offline_access" in url
    conn = pc.get_connection(db)
    assert conn.oauth_state and conn.oauth_verifier and len(conn.oauth_verifier) >= 43
    with pytest.raises(pc.ParasutError):
        pc.exchange_code(db, "code", "wrong-state", user_id=None)


def test_contact_without_sales_is_not_imported_and_not_refetched(env):
    db, fake, run = env
    fake.add_contact("1", "TRENDYOL PAZARYERİ")
    for i in range(30):
        fake.add_tx("1", f"2026-11-{1 + i % 28:02d}", "contact_debit", "50000")
    fake.add_contact("2", "GERÇEK MÜŞTERİ")
    fake.add_tx("2", "2026-10-01", "sales_invoice", "1000")
    res = run()
    assert res.contacts_not_customer == 1
    names = [c.name for c in db.execute(select(Customer)).scalars()]
    assert names == ["GERÇEK MÜŞTERİ"]
    fake.add_tx("1", "2026-12-20", "contact_debit", "10")  # bakiye değişti
    before = fake.history_calls()
    run()
    assert fake.history_calls() == before


def test_previously_imported_non_sales_customer_is_pruned(env):
    db, fake, run = env
    fake.add_contact("1", "BANKA CARİ")
    fake.add_tx("1", "2026-10-01", "contact_debit", "1000")
    # Eski sürümün yaptığı gibi elle müşteri + bağlantı oluştur
    c = Customer(name="BANKA CARİ", normalized_name="banka cari", currency="TRY")
    db.add(c)
    db.flush()
    db.add(ParasutContact(contact_id="1", customer_id=c.id, name="BANKA CARİ", tx_count=1))
    db.commit()
    res = run()
    assert res.contacts_not_customer >= 1
    assert db.execute(select(Customer)).scalars().all() == []


def test_huge_ratio_does_not_overflow_snapshot(env):
    db, fake, run = env
    fake.add_contact("1", "AZ SATIŞ ÇOK TAHSİLAT")
    fake.add_tx("1", "2026-10-01", "sales_invoice", "10")
    fake.add_tx("1", "2026-10-02", "contact_debit", "2500000")
    res = run()
    assert res.stopped_reason is None and not res.balance_mismatches
    from app.db.models import ScoreSnapshot

    snap = db.execute(select(ScoreSnapshot)).scalars().first()
    assert snap is not None and Decimal(snap.brut_borc_kapatma_orani) <= Decimal("9999.99")
