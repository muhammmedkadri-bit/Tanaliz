from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.database import Base
from app.db.models import Customer, LedgerTransaction, StatementUpload
from app.services.auto_archive import apply_auto_archive, mark_manual_archive_change

TODAY = date(2026, 12, 21)


@pytest.fixture()
def db():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine, autoflush=False)()
    yield session
    session.close()


_n = [0]


def _customer(db, name: str, txs: list[tuple[date, str, str]], key_prefix: str = "parasut:") -> Customer:
    c = Customer(name=name, normalized_name=name.lower(), currency="TRY")
    db.add(c)
    db.flush()
    up = StatementUpload(
        customer_id=c.id, filename="Paraşüt API", source_hash=f"{c.id:064d}", page_count=0,
        reconciliation_passed=True, total_debit=Decimal("0"), total_credit=Decimal("0"),
        closing_balance=Decimal("0"),
    )
    db.add(up)
    db.flush()
    for d, debit, credit in txs:
        _n[0] += 1
        db.add(LedgerTransaction(
            customer_id=c.id, upload_id=up.id, tx_date=d, line_order=_n[0], title="x",
            raw_description="", category="SATIS_FATURASI" if Decimal(debit) else "TAHSILAT",
            debit=Decimal(debit), credit=Decimal(credit), running_balance=Decimal("0"),
            dedup_key=f"{key_prefix}{_n[0]}",
        ))
    db.commit()
    return c


def test_dormant_zero_balance_customer_is_archived_others_are_not(db):
    gone = _customer(db, "uzaklaşan", [(date(2026, 3, 1), "1000", "0"), (date(2026, 6, 1), "0", "1000")])
    owes = _customer(db, "borçlu", [(date(2026, 3, 1), "1000", "0")])  # eski ama bakiyesi var
    recent = _customer(db, "yeni", [(date(2026, 11, 1), "500", "0"), (date(2026, 11, 20), "0", "500")])
    archived, restored = apply_auto_archive(db, today=TODAY)
    assert (archived, restored) == (1, 0)
    assert gone.is_archived and gone.auto_archived
    assert not owes.is_archived and not recent.is_archived


def test_exactly_120_days_counts_and_119_does_not(db):
    at_120 = _customer(db, "a", [(date(2026, 8, 23), "100", "100")])
    at_119 = _customer(db, "b", [(date(2026, 8, 24), "100", "100")])
    apply_auto_archive(db, today=TODAY)
    assert at_120.is_archived and not at_119.is_archived


def test_new_activity_restores_auto_archived_customer(db):
    c = _customer(db, "döndü", [(date(2026, 3, 1), "1000", "1000")])
    apply_auto_archive(db, today=TODAY)
    assert c.is_archived
    db.add(LedgerTransaction(
        customer_id=c.id, upload_id=c.uploads[0].id, tx_date=date(2026, 12, 20), line_order=99,
        title="x", raw_description="", category="SATIS_FATURASI", debit=Decimal("300"),
        credit=Decimal("0"), running_balance=Decimal("300"), dedup_key="parasut:new",
    ))
    db.commit()
    archived, restored = apply_auto_archive(db, today=TODAY)
    assert (archived, restored) == (0, 1)
    assert not c.is_archived and not c.auto_archived


def test_manual_unarchive_is_respected_and_manual_archive_never_undone(db):
    c = _customer(db, "elle çıkarılan", [(date(2026, 3, 1), "1000", "1000")])
    apply_auto_archive(db, today=TODAY)
    mark_manual_archive_change(c, False)
    db.commit()
    apply_auto_archive(db, today=TODAY)
    assert not c.is_archived and c.keep_active

    m = _customer(db, "elle arşivlenen", [(date(2026, 12, 1), "1000", "0")])
    mark_manual_archive_change(m, True)
    db.commit()
    apply_auto_archive(db, today=TODAY)
    assert m.is_archived and not m.auto_archived


def test_balance_adjustment_row_is_not_activity(db):
    c = _customer(db, "eşitlenen", [(date(2026, 3, 1), "1000", "1000")])
    db.add(LedgerTransaction(
        customer_id=c.id, upload_id=c.uploads[0].id, tx_date=TODAY, line_order=99, title="Paraşüt Bakiye Eşitlemesi",
        raw_description="", category="ODEME_AKTARIM", debit=Decimal("0.40"), credit=Decimal("0"),
        running_balance=Decimal("0.40"), dedup_key="parasut:adj",
    ))
    db.commit()
    apply_auto_archive(db, today=TODAY)
    assert c.is_archived  # 0,40 ₺ kuruş farkı sıfır sayılır, eşitleme satırı hareket sayılmaz
