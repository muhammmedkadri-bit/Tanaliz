from __future__ import annotations

import json
import re
from collections import defaultdict
from datetime import date
from decimal import Decimal
from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.fifo import compute_fifo_analysis, compute_statement_statistics
from app.core.models import (
    FifoAnalysis,
    ParsedStatement,
    ParsedTransaction,
    ReconciliationReport,
    ScoreResult,
    StatementStatistics,
    TransactionCategory,
)
from app.core.scoring import compute_customer_score
from app.db.models import (
    Customer,
    LedgerTransaction,
    ScoreSnapshot,
    StatementUpload,
)


TURKISH_PROVINCES = [
    "Adana", "Adıyaman", "Afyonkarahisar", "Ağrı", "Aksaray", "Amasya", "Ankara",
    "Antalya", "Ardahan", "Artvin", "Aydın", "Balıkesir", "Bartın", "Batman",
    "Bayburt", "Bilecik", "Bingöl", "Bitlis", "Bolu", "Burdur", "Bursa",
    "Çanakkale", "Çankırı", "Çorum", "Denizli", "Diyarbakır", "Düzce", "Edirne",
    "Elazığ", "Erzincan", "Erzurum", "Eskişehir", "Gaziantep", "Giresun",
    "Gümüşhane", "Hakkari", "Hatay", "Iğdır", "Isparta", "İstanbul", "İzmir",
    "Kahramanmaraş", "Karabük", "Karaman", "Kars", "Kastamonu", "Kayseri",
    "Kırıkkale", "Kırklareli", "Kırşehir", "Kilis", "Kocaeli", "Konya", "Kütahya",
    "Malatya", "Manisa", "Mardin", "Mersin", "Muğla", "Muş", "Nevşehir", "Niğde",
    "Ordu", "Osmaniye", "Rize", "Sakarya", "Samsun", "Siirt", "Sinop", "Sivas",
    "Şanlıurfa", "Şırnak", "Tekirdağ", "Tokat", "Trabzon", "Tunceli", "Uşak",
    "Van", "Yalova", "Yozgat", "Zonguldak",
]


def normalize_name(name: str) -> str:
    cleaned = name.strip().lower()
    tr_map = str.maketrans("çğıöşüı", "cgiosui")
    cleaned = cleaned.translate(tr_map)
    return re.sub(r"\s+", " ", cleaned)


def detect_turkish_city(*texts: Optional[str]) -> Optional[str]:
    """Detect an exact Turkish province name from address or customer name."""
    combined = " ".join(t for t in texts if t)
    if not combined:
        return None
    norm_combined = f" {normalize_name(re.sub(r'[^0-9A-Za-zÇĞİÖŞÜçğıöşüIı]+', ' ', combined))} "
    for prov in sorted(TURKISH_PROVINCES, key=len, reverse=True):
        norm_prov = normalize_name(prov)
        if f" {norm_prov} " in norm_combined:
            return prov
    return None


def compute_customer_analytics_from_records(
    customer: Customer,
    rows: list[LedgerTransaction],
    uploads: list[StatementUpload],
    as_of_date: Optional[date] = None,
) -> tuple[ParsedStatement, FifoAnalysis, StatementStatistics, ScoreResult]:
    """Run deterministic FIFO, stats, and scoring from preloaded DB records."""
    first_upload = uploads[0] if uploads else None
    latest_upload = uploads[-1] if uploads else None
    opening_balance = (
        Decimal(first_upload.opening_balance) if first_upload else Decimal("0.00")
    )

    parsed_txs = [
        ParsedTransaction(
            line_index=idx + 1,
            page_number=1,
            tx_date=r.tx_date,
            due_date=r.due_date,
            title=r.title,
            raw_description=r.raw_description,
            items_text=json.loads(r.items_json or "[]"),
            category=TransactionCategory(r.category),
            invoice_no=r.invoice_no,
            debit=Decimal(r.debit),
            credit=Decimal(r.credit),
            running_balance=Decimal(r.running_balance),
        )
        for idx, r in enumerate(rows)
    ]

    total_debit = sum((t.debit for t in parsed_txs), Decimal("0.00"))
    total_credit = sum((t.credit for t in parsed_txs), Decimal("0.00"))
    closing_balance = opening_balance + total_debit - total_credit

    synthetic_statement = ParsedStatement(
        customer_name=customer.name,
        customer_vkn=customer.vkn,
        customer_address=customer.address,
        currency=customer.currency,
        period_start=first_upload.period_start if first_upload else None,
        period_end=latest_upload.period_end if latest_upload else None,
        prepared_date=latest_upload.prepared_date if latest_upload else None,
        page_count=sum(u.page_count for u in uploads) if uploads else 0,
        source_hash=latest_upload.source_hash if latest_upload else "",
        transactions=parsed_txs,
        reconciliation=ReconciliationReport(
            passed=all(u.reconciliation_passed for u in uploads) if uploads else True,
            opening_balance=opening_balance,
            computed_total_debit=total_debit,
            computed_total_credit=total_credit,
            computed_closing_balance=closing_balance,
        ),
    )

    effective_as_of = as_of_date or date.today()
    fifo = compute_fifo_analysis(
        parsed_txs,
        as_of_date=effective_as_of,
        opening_balance=opening_balance,
        opening_date=first_upload.period_start if first_upload else None,
    )
    stats = compute_statement_statistics(synthetic_statement, as_of_date=effective_as_of)
    credit_limit = (
        Decimal(customer.credit_limit) if customer.credit_limit is not None else None
    )
    score = compute_customer_score(
        synthetic_statement, fifo, stats, credit_limit=credit_limit
    )
    return synthetic_statement, fifo, stats, score


def build_customer_analytics(
    db: Session,
    customer: Customer,
    as_of_date: Optional[date] = None,
) -> tuple[ParsedStatement, FifoAnalysis, StatementStatistics, ScoreResult]:
    """Reconstruct customer ledger from DB and run deterministic FIFO + scoring."""
    rows = (
        db.execute(
            select(LedgerTransaction)
            .where(LedgerTransaction.customer_id == customer.id)
            .order_by(
                LedgerTransaction.tx_date.asc(),
                LedgerTransaction.line_order.asc(),
                LedgerTransaction.id.asc(),
            )
        )
        .scalars()
        .all()
    )

    uploads = (
        db.execute(
            select(StatementUpload)
            .where(StatementUpload.customer_id == customer.id)
            .order_by(StatementUpload.created_at.asc(), StatementUpload.id.asc())
        )
        .scalars()
        .all()
    )
    return compute_customer_analytics_from_records(
        customer, list(rows), list(uploads), as_of_date=as_of_date
    )


def build_batch_customer_analytics(
    db: Session,
    customers: list[Customer],
    as_of_date: Optional[date] = None,
) -> dict[int, tuple[ParsedStatement, FifoAnalysis, StatementStatistics, ScoreResult]]:
    """Preload all transactions and uploads in 2 queries to avoid N+1 round-trips."""
    if not customers:
        return {}
    customer_ids = [c.id for c in customers]
    all_rows = (
        db.execute(
            select(LedgerTransaction)
            .where(LedgerTransaction.customer_id.in_(customer_ids))
            .order_by(
                LedgerTransaction.tx_date.asc(),
                LedgerTransaction.line_order.asc(),
                LedgerTransaction.id.asc(),
            )
        )
        .scalars()
        .all()
    )
    all_uploads = (
        db.execute(
            select(StatementUpload)
            .where(StatementUpload.customer_id.in_(customer_ids))
            .order_by(StatementUpload.created_at.asc(), StatementUpload.id.asc())
        )
        .scalars()
        .all()
    )

    rows_by_cid: dict[int, list[LedgerTransaction]] = defaultdict(list)
    for r in all_rows:
        rows_by_cid[r.customer_id].append(r)

    uploads_by_cid: dict[int, list[StatementUpload]] = defaultdict(list)
    for u in all_uploads:
        uploads_by_cid[u.customer_id].append(u)

    return {
        c.id: compute_customer_analytics_from_records(
            c, rows_by_cid[c.id], uploads_by_cid[c.id], as_of_date=as_of_date
        )
        for c in customers
    }


def _fit_numeric(value: Decimal, precision: int, scale: int = 2) -> Decimal:
    """Değeri Numeric(precision, scale) sütununa sığacak şekilde sınırla (ör. %25.000 kapatma oranı)."""
    limit = Decimal(10) ** (precision - scale) - Decimal(1) / (Decimal(10) ** scale)
    return max(-limit, min(limit, Decimal(value)))


def save_score_snapshot(
    db: Session,
    customer: Customer,
    fifo: FifoAnalysis,
    stats: StatementStatistics,
    score: ScoreResult,
    upload_id: Optional[int] = None,
) -> ScoreSnapshot:
    snapshot = ScoreSnapshot(
        customer_id=customer.id,
        upload_id=upload_id,
        as_of_date=fifo.as_of_date,
        score_out_of_10=score.score_out_of_10,
        raw_score_out_of_100=_fit_numeric(score.raw_score_out_of_100, 6),
        risk_grade=score.risk_grade,
        data_confidence=score.data_confidence,
        credit_limit=customer.credit_limit,
        credit_limit_status=score.credit_limit_status,
        net_balance=fifo.net_balance,
        blended_debt_days=_fit_numeric(fifo.blended_debt_days, 8),
        brut_borc_kapatma_orani=_fit_numeric(stats.brut_borc_kapatma_orani, 6),
        net_tahsilat_orani=_fit_numeric(stats.net_tahsilat_orani, 6),
        satis_faturasi_tutari=stats.satis_faturasi_tutari,
        tahsilat_tutari=stats.tahsilat_tutari,
        components_json=json.dumps(
            [c.model_dump(mode="json") for c in score.components],
            ensure_ascii=False,
        ),
    )
    db.add(snapshot)
    return snapshot
