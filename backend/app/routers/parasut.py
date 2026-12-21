from __future__ import annotations

import json
import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import config
from app.auth.security import require_roles
from app.db.database import SessionLocal, get_db
from app.db.models import ParasutContact, User
from app.services import parasut_client as pc
from app.services import parasut_sync as ps

log = logging.getLogger("tanaliz.parasut")
router = APIRouter(prefix="/api/parasut", tags=["parasut"])


def _iso(dt) -> Optional[str]:
    return dt.isoformat() if dt else None


def _status_payload(db: Session) -> dict:
    conn = pc.get_connection(db)
    db.commit()
    linked = db.execute(
        select(func.count(ParasutContact.contact_id)).where(ParasutContact.customer_id.is_not(None))
    ).scalar_one()
    running = ps.sync_running()
    try:
        last_result = json.loads(conn.last_result_json or "{}")
    except ValueError:
        last_result = {}
    return {
        "configured": config.parasut_configured(),
        "connected": bool(conn.refresh_token),
        "connected_at": _iso(conn.connected_at),
        "company_id": config.PARASUT_COMPANY_ID or None,
        "sync_status": "running" if running else (conn.sync_status if conn.sync_status != "running" else "idle"),
        "sync_message": conn.sync_message,
        "sync_done": conn.sync_done,
        "sync_total": conn.sync_total,
        "sync_started_at": _iso(conn.sync_started_at),
        "sync_finished_at": _iso(conn.sync_finished_at),
        "last_success_at": _iso(conn.last_success_at),
        "last_result": last_result,
        "linked_customers": linked,
        "usage": {
            "month": conn.usage_month,
            "used": conn.usage_count,
            "limit": config.PARASUT_MONTHLY_LIMIT,
            "auto_stop_at": pc.auto_sync_budget(),
            "manual_stop_at": pc.manual_sync_budget(),
        },
        "auto_sync_hours": config.PARASUT_AUTO_SYNC_HOURS,
    }


@router.get("/status")
def parasut_status(
    _: User = Depends(require_roles("admin", "analyst", "viewer")),
    db: Session = Depends(get_db),
):
    # Uygulama her açıldığında çağrılır: son başarılı senkron 24 saati geçtiyse arka planda güncelle.
    ps.maybe_start_auto_sync(db, SessionLocal)
    return _status_payload(db)


@router.post("/connect")
def parasut_connect(
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    if not config.parasut_configured():
        raise HTTPException(
            status_code=400,
            detail="Paraşüt bilgileri sunucuda tanımlı değil (PARASUT_CLIENT_ID, PARASUT_CLIENT_SECRET, PARASUT_COMPANY_ID).",
        )
    return {"authorize_url": pc.build_authorize_url(db)}


@router.get("/callback")
def parasut_callback(
    code: Optional[str] = None,
    state: Optional[str] = None,
    error: Optional[str] = None,
    db: Session = Depends(get_db),
):
    if error or not code or not state:
        return RedirectResponse("/?parasut=denied", status_code=303)
    try:
        pc.exchange_code(db, code, state, user_id=None)
    except pc.ParasutError as exc:
        log.warning("Paraşüt bağlantısı kurulamadı: %s", exc)
        return RedirectResponse("/?parasut=error", status_code=303)
    ps.start_background_sync(SessionLocal, manual=True)
    return RedirectResponse("/?parasut=connected", status_code=303)


class SyncRequest(BaseModel):
    full: bool = False
    # PDF verisini sil + tüm carileri baştan çek (yalnızca yönetici)
    rebuild: bool = False


@router.post("/sync")
def parasut_sync(
    payload: SyncRequest,
    user: User = Depends(require_roles("admin", "analyst")),
    db: Session = Depends(get_db),
):
    if (payload.full or payload.rebuild) and user.role != "admin":
        raise HTTPException(status_code=403, detail="Baştan çekme yalnızca yönetici yetkisiyle yapılabilir.")
    if not config.parasut_configured() or not pc.is_connected(db):
        raise HTTPException(status_code=400, detail="Paraşüt bağlantısı yok.")
    conn = pc.get_connection(db)
    db.commit()
    if conn.usage_count >= pc.manual_sync_budget():
        raise HTTPException(status_code=429, detail="Bu ayın Paraşüt istek bütçesi doldu.")
    started = ps.start_background_sync(
        SessionLocal, manual=True, force_full=payload.full, rebuild=payload.rebuild
    )
    if not started:
        raise HTTPException(status_code=409, detail="Senkron zaten çalışıyor.")
    return _status_payload(db)


@router.post("/disconnect")
def parasut_disconnect(
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    if ps.sync_running():
        raise HTTPException(status_code=409, detail="Senkron bitince tekrar deneyin.")
    pc.disconnect(db)
    return _status_payload(db)
