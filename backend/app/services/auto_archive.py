"""Unutulmuş/uzaklaşmış müşterileri otomatik arşivleme.

Kural: son cari hareketinin üzerinden 120 gün geçmiş VE bakiyesi sıfır olan müşteri arşive alınır.
Otomatik arşivlenen müşteride yeniden hareket olur ya da bakiye oluşursa arşivden kendiliğinden çıkar.
Kullanıcı otomatik arşivden elle çıkardığı müşteriye, yeni bir hareket görülene kadar dokunulmaz.
Elle arşivlenen müşteriler hiçbir zaman otomatik olarak arşivden çıkarılmaz.
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import Customer, LedgerTransaction

DORMANT_DAYS = 120
# Kuruş farkları "sıfır" sayılır
ZERO_TOLERANCE = Decimal("1.00")
# Paraşüt bakiye eşitleme satırı gerçek bir hareket değildir
_ADJUSTMENT_KEY = "parasut:adj"


def apply_auto_archive(db: Session, today: Optional[date] = None) -> tuple[int, int]:
    """Kuralı tüm müşterilere uygular. Dönüş: (arşive alınan, arşivden çıkarılan)."""
    today = today or date.today()
    cutoff = today - timedelta(days=DORMANT_DAYS)

    last_dates = dict(
        db.execute(
            select(LedgerTransaction.customer_id, func.max(LedgerTransaction.tx_date))
            .where(LedgerTransaction.dedup_key != _ADJUSTMENT_KEY)
            .group_by(LedgerTransaction.customer_id)
        ).all()
    )
    balances = dict(
        db.execute(
            select(
                LedgerTransaction.customer_id,
                func.sum(LedgerTransaction.debit) - func.sum(LedgerTransaction.credit),
            ).group_by(LedgerTransaction.customer_id)
        ).all()
    )

    archived = restored = 0
    for customer in db.execute(select(Customer)).scalars():
        last = last_dates.get(customer.id)
        if last is None:
            continue
        balance = Decimal(balances.get(customer.id) or 0)
        dormant = last <= cutoff and abs(balance) < ZERO_TOLERANCE
        if dormant:
            if not customer.is_archived and not customer.keep_active:
                customer.is_archived = True
                customer.auto_archived = True
                archived += 1
        else:
            if customer.is_archived and customer.auto_archived:
                customer.is_archived = False
                restored += 1
            customer.auto_archived = False
            customer.keep_active = False
    db.commit()
    return archived, restored


def mark_manual_archive_change(customer: Customer, archive: bool) -> None:
    """Kullanıcının elle yaptığı arşiv değişikliğini kurala bildir."""
    if archive:
        customer.auto_archived = False
        customer.keep_active = False
    else:
        if customer.auto_archived:
            customer.keep_active = True
        customer.auto_archived = False
    customer.is_archived = archive
