from __future__ import annotations

import json
from decimal import Decimal
from typing import Optional
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.security import get_current_user, require_roles
from app.db.database import get_db
from app.db.models import (
    Customer,
    ScoreSnapshot,
    StatementUpload,
    User,
)
from app.services.analysis_service import (
    build_customer_analytics,
    normalize_name,
    save_score_snapshot,
)
from app.services.export_service import build_customer_excel_bytes

router = APIRouter(prefix="/api", tags=["customers"])


class UpdateCustomerRequest(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=255)
    vkn: Optional[str] = Field(None, max_length=32)
    credit_limit: Optional[Decimal] = Field(None, ge=0)
    clear_credit_limit: bool = False
    notes: Optional[str] = None


def _customer_summary_dict(db: Session, customer: Customer) -> dict:
    statement, fifo, stats, score = build_customer_analytics(db, customer)
    return {
        "id": customer.id,
        "name": customer.name,
        "vkn": customer.vkn,
        "address": customer.address,
        "currency": customer.currency,
        "credit_limit": float(customer.credit_limit) if customer.credit_limit is not None else None,
        "credit_limit_status": score.credit_limit_status,
        "credit_limit_utilization_pct": (
            float(score.credit_limit_utilization_pct)
            if score.credit_limit_utilization_pct is not None
            else None
        ),
        "notes": customer.notes,
        "tx_count": len(statement.transactions),
        "net_balance": float(fifo.net_balance),
        "open_debt_amount": float(fifo.open_debt_amount),
        "unapplied_credit": float(fifo.unapplied_credit),
        "satis_faturasi_tutari": float(stats.satis_faturasi_tutari),
        "tahsilat_tutari": float(stats.tahsilat_tutari),
        "brut_borc_kapatma_orani": float(stats.brut_borc_kapatma_orani),
        "blended_debt_days": float(fifo.blended_debt_days),
        "oldest_open_age_days": fifo.oldest_open_age_days,
        "son_tahsilattan_gecen_gun": stats.son_tahsilattan_gecen_gun,
        "score_out_of_10": float(score.score_out_of_10),
        "risk_grade": score.risk_grade,
        "data_confidence": score.data_confidence,
        "period_start": statement.period_start.isoformat() if statement.period_start else None,
        "period_end": statement.period_end.isoformat() if statement.period_end else None,
        "updated_at": customer.updated_at.isoformat() if customer.updated_at else None,
    }


@router.get("/dashboard/summary")
def dashboard_summary(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    customers = db.execute(select(Customer).order_by(Customer.name.asc())).scalars().all()
    summaries = [_customer_summary_dict(db, c) for c in customers]

    total_open = sum(s["open_debt_amount"] for s in summaries)
    total_sales = sum(s["satis_faturasi_tutari"] for s in summaries)
    total_collections = sum(s["tahsilat_tutari"] for s in summaries)
    limit_exceeded = sum(1 for s in summaries if s["credit_limit_status"] == "ASILDI")
    limit_warning = sum(1 for s in summaries if s["credit_limit_status"] == "UYARI")
    avg_score = (
        round(sum(s["score_out_of_10"] for s in summaries) / len(summaries), 2)
        if summaries
        else 0.0
    )

    grade_counts = {"A": 0, "B": 0, "C": 0, "D": 0, "E": 0}
    for s in summaries:
        g = s["risk_grade"]
        if g in grade_counts:
            grade_counts[g] += 1

    recent_uploads = (
        db.execute(
            select(StatementUpload)
            .order_by(StatementUpload.created_at.desc(), StatementUpload.id.desc())
            .limit(8)
        )
        .scalars()
        .all()
    )
    customer_names = {c.id: c.name for c in customers}

    risk_Watchlist = sorted(
        summaries,
        key=lambda x: (x["score_out_of_10"], -x["open_debt_amount"]),
    )[:5]

    return {
        "total_customers": len(summaries),
        "total_open_receivable": round(total_open, 2),
        "total_sales": round(total_sales, 2),
        "total_collections": round(total_collections, 2),
        "avg_score_out_of_10": avg_score,
        "limit_exceeded_count": limit_exceeded,
        "limit_warning_count": limit_warning,
        "grade_distribution": grade_counts,
        "risk_watchlist": risk_Watchlist,
        "recent_uploads": [
            {
                "id": u.id,
                "customer_id": u.customer_id,
                "customer_name": customer_names.get(u.customer_id, "-"),
                "filename": u.filename,
                "new_tx_added": u.new_tx_added,
                "duplicate_tx_skipped": u.duplicate_tx_skipped,
                "closing_balance": float(u.closing_balance),
                "created_at": u.created_at.isoformat(),
            }
            for u in recent_uploads
        ],
    }


@router.get("/customers")
def list_customers(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    customers = db.execute(select(Customer).order_by(Customer.name.asc())).scalars().all()
    return [_customer_summary_dict(db, c) for c in customers]


@router.get("/customers/{customer_id}")
def get_customer_detail(
    customer_id: int,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    customer = db.get(Customer, customer_id)
    if customer is None:
        raise HTTPException(status_code=404, detail="Müşteri bulunamadı.")

    statement, fifo, stats, score = build_customer_analytics(db, customer)

    snapshots = (
        db.execute(
            select(ScoreSnapshot)
            .where(ScoreSnapshot.customer_id == customer.id)
            .order_by(ScoreSnapshot.created_at.asc(), ScoreSnapshot.id.asc())
        )
        .scalars()
        .all()
    )
    uploads = (
        db.execute(
            select(StatementUpload)
            .where(StatementUpload.customer_id == customer.id)
            .order_by(StatementUpload.created_at.desc(), StatementUpload.id.desc())
        )
        .scalars()
        .all()
    )

    return {
        "customer": {
            "id": customer.id,
            "name": customer.name,
            "vkn": customer.vkn,
            "address": customer.address,
            "currency": customer.currency,
            "credit_limit": (
                float(customer.credit_limit)
                if customer.credit_limit is not None
                else None
            ),
            "notes": customer.notes,
            "created_at": customer.created_at.isoformat(),
        },
        "reconciliation": statement.reconciliation.model_dump(mode="json"),
        "statistics": stats.model_dump(mode="json"),
        "fifo": {
            "as_of_date": fifo.as_of_date.isoformat(),
            "total_debit": float(fifo.total_debit),
            "total_credit": float(fifo.total_credit),
            "net_balance": float(fifo.net_balance),
            "unapplied_credit": float(fifo.unapplied_credit),
            "closed_debt_amount": float(fifo.closed_debt_amount),
            "open_debt_amount": float(fifo.open_debt_amount),
            "weighted_avg_closure_days": (
                float(fifo.weighted_avg_closure_days)
                if fifo.weighted_avg_closure_days is not None
                else None
            ),
            "max_closure_days": fifo.max_closure_days,
            "weighted_avg_open_age_days": float(fifo.weighted_avg_open_age_days),
            "oldest_open_age_days": fifo.oldest_open_age_days,
            "blended_debt_days": float(fifo.blended_debt_days),
            "open_lots": [lot.model_dump(mode="json") for lot in fifo.open_lots],
            "aging_buckets": [b.model_dump(mode="json") for b in fifo.aging_buckets],
            "recent_allocations": [
                a.model_dump(mode="json") for a in fifo.allocations[-30:]
            ],
        },
        "score": score.model_dump(mode="json"),
        "score_history": [
            {
                "id": s.id,
                "as_of_date": s.as_of_date.isoformat(),
                "score_out_of_10": float(s.score_out_of_10),
                "risk_grade": s.risk_grade,
                "net_balance": float(s.net_balance),
                "blended_debt_days": float(s.blended_debt_days),
                "brut_borc_kapatma_orani": float(s.brut_borc_kapatma_orani),
                "credit_limit_status": s.credit_limit_status,
                "created_at": s.created_at.isoformat(),
            }
            for s in snapshots
        ],
        "uploads": [
            {
                "id": u.id,
                "filename": u.filename,
                "period_start": u.period_start.isoformat() if u.period_start else None,
                "period_end": u.period_end.isoformat() if u.period_end else None,
                "prepared_date": u.prepared_date.isoformat() if u.prepared_date else None,
                "page_count": u.page_count,
                "opening_balance": float(u.opening_balance),
                "total_debit": float(u.total_debit),
                "total_credit": float(u.total_credit),
                "closing_balance": float(u.closing_balance),
                "new_tx_added": u.new_tx_added,
                "duplicate_tx_skipped": u.duplicate_tx_skipped,
                "warnings": json.loads(u.warnings_json or "[]"),
                "created_at": u.created_at.isoformat(),
            }
            for u in uploads
        ],
        "transactions": [t.model_dump(mode="json") for t in statement.transactions],
    }


@router.patch("/customers/{customer_id}")
def update_customer(
    customer_id: int,
    payload: UpdateCustomerRequest,
    _: User = Depends(require_roles("admin", "analyst")),
    db: Session = Depends(get_db),
):
    customer = db.get(Customer, customer_id)
    if customer is None:
        raise HTTPException(status_code=404, detail="Müşteri bulunamadı.")

    limit_changed = False
    if payload.name is not None:
        customer.name = payload.name.strip()
        customer.normalized_name = normalize_name(customer.name)
    if payload.vkn is not None:
        clean_vkn = payload.vkn.strip() or None
        customer.vkn = clean_vkn
    if payload.notes is not None:
        customer.notes = payload.notes
    if payload.clear_credit_limit:
        if customer.credit_limit is not None:
            limit_changed = True
        customer.credit_limit = None
    elif payload.credit_limit is not None:
        new_limit = payload.credit_limit.quantize(Decimal("0.01"))
        if customer.credit_limit != new_limit:
            limit_changed = True
        customer.credit_limit = new_limit

    db.flush()
    if limit_changed:
        _, fifo, stats, score = build_customer_analytics(db, customer)
        save_score_snapshot(db, customer, fifo, stats, score, upload_id=None)

    db.commit()
    db.refresh(customer)
    return _customer_summary_dict(db, customer)


@router.delete("/customers/{customer_id}", status_code=204)
def delete_customer(
    customer_id: int,
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    customer = db.get(Customer, customer_id)
    if customer is None:
        raise HTTPException(status_code=404, detail="Müşteri bulunamadı.")
    db.delete(customer)
    db.commit()
    return Response(status_code=204)


@router.get("/customers/{customer_id}/export.xlsx")
def export_customer_excel(
    customer_id: int,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    customer = db.get(Customer, customer_id)
    if customer is None:
        raise HTTPException(status_code=404, detail="Müşteri bulunamadı.")

    statement, fifo, stats, score = build_customer_analytics(db, customer)
    xlsx_bytes = build_customer_excel_bytes(customer, statement, fifo, stats, score)
    safe_name = quote(f"{customer.name}-cari-analiz.xlsx")
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{safe_name}"},
    )
