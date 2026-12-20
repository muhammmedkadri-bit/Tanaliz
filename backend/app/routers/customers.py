from __future__ import annotations

import json
from collections import defaultdict
from decimal import Decimal
from typing import Literal, Optional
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
    build_batch_customer_analytics,
    build_customer_analytics,
    normalize_name,
    save_score_snapshot,
)
from app.services.export_service import (
    build_customer_excel_bytes,
    build_customer_report_pdf_bytes,
)

router = APIRouter(prefix="/api", tags=["customers"])


class UpdateCustomerRequest(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=255)
    vkn: Optional[str] = Field(None, max_length=32)
    city: Optional[str] = Field(None, max_length=80)
    clear_city: bool = False
    is_archived: Optional[bool] = None
    credit_limit: Optional[Decimal] = Field(None, ge=0)
    clear_credit_limit: bool = False
    notes: Optional[str] = None


class BulkActionRequest(BaseModel):
    customer_ids: list[int] = Field(..., min_length=1)
    action: Literal["archive", "unarchive", "delete"]


def _f(val) -> Optional[float]:
    return float(val) if val is not None else None


def _format_summary_dict(
    customer: Customer,
    statement,
    fifo,
    stats,
    score,
) -> dict:
    m = score.bakiye_metrikleri
    return {
        "id": customer.id,
        "name": customer.name,
        "vkn": customer.vkn,
        "address": customer.address,
        "city": customer.city,
        "is_archived": bool(customer.is_archived),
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
        "toplam_odenen": float(stats.toplam_odenen),
        "brut_borc_kapatma_orani": float(stats.brut_borc_kapatma_orani),
        "blended_debt_days": float(fifo.blended_debt_days),
        "oldest_open_age_days": fifo.oldest_open_age_days,
        "son_satis_tarihi": stats.son_satis_tarihi.isoformat() if stats.son_satis_tarihi else None,
        "son_odeme_tarihi": stats.son_odeme_tarihi.isoformat() if stats.son_odeme_tarihi else None,
        "son_tahsilattan_gecen_gun": stats.son_tahsilattan_gecen_gun,
        "son_odemeden_gecen_gun": stats.son_odemeden_gecen_gun,
        "ortalama_borc_bakiyesi": float(stats.ortalama_borc_bakiyesi),
        "birakilan_borc_medyani": float(stats.birakilan_borc_medyani),
        "birakilan_borc_ortalamasi": float(stats.birakilan_borc_ortalamasi),
        "tepe_borc_bakiyesi": float(stats.tepe_borc_bakiyesi),
        "ortalama_odeme_sikligi_gun": (
            float(stats.ortalama_odeme_sikligi_gun)
            if stats.ortalama_odeme_sikligi_gun is not None
            else None
        ),
        "ortalama_odeme_bakiye_orani": (
            float(stats.ortalama_odeme_bakiye_orani)
            if stats.ortalama_odeme_bakiye_orani is not None
            else None
        ),
        "odeme_gun_sayisi": stats.odeme_gun_sayisi,
        # v3 bakiye bazlı metrikler (tüm zamanlar)
        "ortalama_tahsil_suresi_gun": _f(m.ortalama_tahsil_suresi_gun) if m else None,
        "odemesiz_borclu_gun": m.odemesiz_borclu_gun if m else 0,
        "gecikme_durumu": m.gecikme_durumu if m else "NORMAL",
        "gercek_tahsilat_tutari": _f(m.gercek_tahsilat) if m else 0.0,
        "tahsilat_orani": _f(m.tahsilat_orani) if m else 0.0,
        "borc_yuku_ay": _f(m.borc_yuku_ay) if m else None,
        "odeme_gucu_orani": _f(m.odeme_gucu_orani) if m else None,
        "son_gercek_odeme_tarihi": (
            m.son_gercek_odeme_tarihi.isoformat() if m and m.son_gercek_odeme_tarihi else None
        ),
        "son_anlamli_odeme_tarihi": (
            m.son_anlamli_odeme_tarihi.isoformat() if m and m.son_anlamli_odeme_tarihi else None
        ),
        "score_out_of_10": float(score.score_out_of_10),
        "risk_grade": score.risk_grade,
        "data_confidence": score.data_confidence,
        "period_start": statement.period_start.isoformat() if statement.period_start else None,
        "period_end": statement.period_end.isoformat() if statement.period_end else None,
        "updated_at": customer.updated_at.isoformat() if customer.updated_at else None,
    }


def _customer_summary_dict(db: Session, customer: Customer) -> dict:
    statement, fifo, stats, score = build_customer_analytics(db, customer)
    return _format_summary_dict(customer, statement, fifo, stats, score)


def _batch_summary_dicts(db: Session, customers: list[Customer]) -> list[dict]:
    analytics_map = build_batch_customer_analytics(db, customers)
    return [
        _format_summary_dict(c, *analytics_map[c.id])
        for c in customers
    ]


def _compute_city_averages(summaries: list[dict]) -> list[dict]:
    grouped: dict[str, list[dict]] = defaultdict(list)
    for s in summaries:
        city_name = s.get("city") or "Belirtilmemiş"
        grouped[city_name].append(s)

    result: list[dict] = []
    for city_name, items in grouped.items():
        cnt = len(items)
        avg_score = round(sum(x["score_out_of_10"] for x in items) / cnt, 2)
        dso_vals = [x["ortalama_tahsil_suresi_gun"] for x in items if x["ortalama_tahsil_suresi_gun"] is not None]
        avg_days = round(sum(dso_vals) / len(dso_vals), 1) if dso_vals else 0.0
        total_open = round(sum(x["open_debt_amount"] for x in items), 2)
        total_sales = round(sum(x["satis_faturasi_tutari"] for x in items), 2)
        total_paid = round(sum(x["toplam_odenen"] for x in items), 2)
        result.append(
            {
                "city": city_name,
                "customer_count": cnt,
                "avg_score_out_of_10": avg_score,
                "avg_tahsil_suresi_gun": avg_days,
                "total_open_receivable": total_open,
                "total_sales": total_sales,
                "total_paid": total_paid,
            }
        )
    result.sort(key=lambda r: (-r["customer_count"], r["city"]))
    return result


@router.get("/dashboard/summary")
def dashboard_summary(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    all_customers = db.execute(select(Customer).order_by(Customer.name.asc())).scalars().all()
    active_customers = [c for c in all_customers if not c.is_archived]
    archived_count = len(all_customers) - len(active_customers)

    summaries = _batch_summary_dicts(db, active_customers)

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
    customer_names = {c.id: c.name for c in all_customers}

    risk_watchlist = sorted(
        summaries,
        key=lambda x: (x["score_out_of_10"], -x["open_debt_amount"]),
    )[:5]

    return {
        "total_customers": len(summaries),
        "archived_count": archived_count,
        "total_open_receivable": round(total_open, 2),
        "total_sales": round(total_sales, 2),
        "total_collections": round(total_collections, 2),
        "avg_score_out_of_10": avg_score,
        "limit_exceeded_count": limit_exceeded,
        "limit_warning_count": limit_warning,
        "grade_distribution": grade_counts,
        "city_averages": _compute_city_averages(summaries),
        "risk_watchlist": risk_watchlist,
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
    include_archived: bool = True,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Customer).order_by(Customer.name.asc())
    if not include_archived:
        stmt = stmt.where(Customer.is_archived == False)  # noqa: E712
    customers = list(db.execute(stmt).scalars().all())
    return _batch_summary_dicts(db, customers)


@router.post("/customers/bulk-action")
def bulk_customer_action(
    payload: BulkActionRequest,
    user: User = Depends(require_roles("admin", "analyst")),
    db: Session = Depends(get_db),
):
    if payload.action == "delete" and user.role != "admin":
        raise HTTPException(
            status_code=403,
            detail="Müşteri silme işlemi yalnızca yönetici yetkisiyle yapılabilir.",
        )

    targets = (
        db.execute(select(Customer).where(Customer.id.in_(payload.customer_ids)))
        .scalars()
        .all()
    )
    if not targets:
        raise HTTPException(status_code=404, detail="Seçili müşteriler bulunamadı.")

    affected = 0
    for c in targets:
        if payload.action == "archive":
            c.is_archived = True
            affected += 1
        elif payload.action == "unarchive":
            c.is_archived = False
            affected += 1
        elif payload.action == "delete":
            db.delete(c)
            affected += 1

    db.commit()
    return {"action": payload.action, "affected_count": affected}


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

    city_benchmark = None
    if customer.city:
        peers = (
            db.execute(
                select(Customer).where(
                    Customer.city == customer.city,
                    Customer.is_archived == False,  # noqa: E712
                )
            )
            .scalars()
            .all()
        )
        if peers:
            peer_summaries = _batch_summary_dicts(db, list(peers))
            city_benchmark = {
                "city": customer.city,
                "customer_count": len(peer_summaries),
                "avg_score_out_of_10": round(
                    sum(x["score_out_of_10"] for x in peer_summaries)
                    / len(peer_summaries),
                    2,
                ),
                "avg_tahsil_suresi_gun": round(
                    sum(x["ortalama_tahsil_suresi_gun"] or 0 for x in peer_summaries)
                    / len(peer_summaries),
                    1,
                ),
                "total_open_receivable": round(
                    sum(x["open_debt_amount"] for x in peer_summaries), 2
                ),
            }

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
            "city": customer.city,
            "is_archived": bool(customer.is_archived),
            "currency": customer.currency,
            "credit_limit": (
                float(customer.credit_limit)
                if customer.credit_limit is not None
                else None
            ),
            "notes": customer.notes,
            "created_at": customer.created_at.isoformat(),
        },
        "city_benchmark": city_benchmark,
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
    if payload.clear_city:
        customer.city = None
    elif payload.city is not None:
        customer.city = payload.city.strip() or None
    if payload.is_archived is not None:
        customer.is_archived = payload.is_archived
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


@router.get("/customers/{customer_id}/report.pdf")
def export_customer_pdf_report(
    customer_id: int,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    customer = db.get(Customer, customer_id)
    if customer is None:
        raise HTTPException(status_code=404, detail="Müşteri bulunamadı.")

    statement, fifo, stats, score = build_customer_analytics(db, customer)
    pdf_bytes = build_customer_report_pdf_bytes(customer, statement, fifo, stats, score)
    safe_name = quote(f"{customer.name}-durum-raporu.pdf")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{safe_name}"},
    )
