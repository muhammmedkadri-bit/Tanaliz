from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.auth.security import require_roles
from app.core.fifo import compute_fifo_analysis, compute_statement_statistics
from app.core.parser import StatementParseError, parse_parasut_pdf_bytes
from app.core.scoring import compute_customer_score
from app.db.database import get_db
from app.db.models import (
    Customer,
    LedgerTransaction,
    ScoreSnapshot,
    StatementUpload,
    User,
)
from app.services.analysis_service import (
    build_customer_analytics,
    ingest_statement_pdf,
    save_score_snapshot,
)

router = APIRouter(prefix="/api/statements", tags=["statements"])


@router.post("/preview")
async def preview_statement_pdf(
    file: UploadFile = File(...),
    credit_limit: Optional[Decimal] = Form(None),
    _: User = Depends(require_roles("admin", "analyst")),
):
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Lütfen geçerli bir PDF dosyası yükleyin.")
    pdf_bytes = await file.read()
    try:
        parsed = parse_parasut_pdf_bytes(pdf_bytes)
    except StatementParseError as exc:
        raise HTTPException(status_code=422, detail={"message": str(exc), "code": "PARSE_ERROR"}) from exc

    as_of = parsed.prepared_date or parsed.period_end or date.today()
    fifo = compute_fifo_analysis(
        parsed.transactions,
        as_of_date=as_of,
        opening_balance=parsed.reconciliation.opening_balance,
        opening_date=parsed.period_start,
    )
    stats = compute_statement_statistics(parsed, as_of_date=as_of)
    score = compute_customer_score(parsed, fifo, stats, credit_limit=credit_limit)
    return {
        "filename": file.filename,
        "customer_name": parsed.customer_name,
        "customer_vkn": parsed.customer_vkn,
        "currency": parsed.currency,
        "page_count": parsed.page_count,
        "tx_count": len(parsed.transactions),
        "reconciliation": parsed.reconciliation.model_dump(mode="json"),
        "statistics": stats.model_dump(mode="json"),
        "fifo": {
            "net_balance": float(fifo.net_balance),
            "open_debt_amount": float(fifo.open_debt_amount),
            "unapplied_credit": float(fifo.unapplied_credit),
            "blended_debt_days": float(fifo.blended_debt_days),
            "weighted_avg_closure_days": (
                float(fifo.weighted_avg_closure_days)
                if fifo.weighted_avg_closure_days is not None
                else None
            ),
            "oldest_open_age_days": fifo.oldest_open_age_days,
        },
        "score": score.model_dump(mode="json"),
    }


@router.post("/upload")
async def upload_statements(
    files: list[UploadFile] = File(...),
    customer_id: Optional[int] = Form(None),
    user: User = Depends(require_roles("admin", "analyst")),
    db: Session = Depends(get_db),
):
    if not files:
        raise HTTPException(status_code=400, detail="En az bir PDF dosyası seçilmelidir.")

    results: list[dict] = []
    for f in files:
        fname = f.filename or "ekstre.pdf"
        if not fname.lower().endswith(".pdf"):
            results.append(
                {
                    "filename": fname,
                    "status": "error",
                    "error": "Sadece PDF dosyaları yüklenebilir.",
                }
            )
            continue

        pdf_bytes = await f.read()
        await f.close()
        try:
            res = ingest_statement_pdf(
                db=db,
                pdf_bytes=pdf_bytes,
                filename=fname,
                user=user,
                customer_id_override=customer_id,
            )
            results.append({"filename": fname, "status": "ok", **res})
        except HTTPException as exc:
            db.rollback()
            detail = exc.detail
            if isinstance(detail, dict):
                results.append(
                    {
                        "filename": fname,
                        "status": "error",
                        "error": detail.get("message", "Yükleme hatası"),
                        "code": detail.get("code"),
                        "details": detail,
                    }
                )
            else:
                results.append({"filename": fname, "status": "error", "error": str(detail)})
        finally:
            del pdf_bytes

    success_count = sum(1 for r in results if r["status"] == "ok")
    return {
        "total_files": len(files),
        "success_count": success_count,
        "error_count": len(files) - success_count,
        "results": results,
    }


@router.delete("/uploads/{upload_id}", status_code=204)
def delete_upload(
    upload_id: int,
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    upload = db.get(StatementUpload, upload_id)
    if upload is None:
        raise HTTPException(status_code=404, detail="Yükleme kaydı bulunamadı.")

    customer = db.get(Customer, upload.customer_id)
    db.execute(delete(LedgerTransaction).where(LedgerTransaction.upload_id == upload_id))
    db.execute(delete(ScoreSnapshot).where(ScoreSnapshot.upload_id == upload_id))
    db.delete(upload)
    db.flush()

    if customer is not None:
        remaining_uploads = (
            db.execute(
                select(StatementUpload).where(StatementUpload.customer_id == customer.id)
            )
            .scalars()
            .all()
        )
        if remaining_uploads:
            _, fifo, stats, score = build_customer_analytics(db, customer)
            save_score_snapshot(db, customer, fifo, stats, score, upload_id=None)

    db.commit()
    return Response(status_code=204)
