"""Paraşüt API v4 istemcisi: OAuth2 (Authorization Code + PKCE), token yenileme,
aylık istek bütçesi sayacı ve hız sınırına (429) saygılı GET istekleri.

Her HTTP isteği (token yenileme dahil) aylık sayaca yazılır; sayaç bütçeyi aşacaksa
istek hiç gönderilmez ve BudgetExceeded fırlatılır.
"""

from __future__ import annotations

import base64
import hashlib
import secrets
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional
from urllib.parse import urlencode

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import config
from app.db.models import ParasutConnection

ISTANBUL = timezone(timedelta(hours=3))
# Paraşüt'ün 10 saniyelik sınırına takılmamak için iki istek arası en az bu kadar bekle.
MIN_REQUEST_INTERVAL_S = 0.4
OAUTH_STATE_TTL = timedelta(minutes=15)


class ParasutError(Exception):
    pass


class NotConnected(ParasutError):
    pass


class ReauthRequired(ParasutError):
    """Refresh token geçersiz: kullanıcı yeniden 'Paraşüt'e Bağlan' demeli."""


class BudgetExceeded(ParasutError):
    pass


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _aware(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def current_month_key(now: Optional[datetime] = None) -> str:
    """Paraşüt kotası Türkiye saatiyle takvim ayı başında sıfırlanır."""
    return (now or _utcnow()).astimezone(ISTANBUL).strftime("%Y-%m")


def get_connection(db: Session) -> ParasutConnection:
    conn = db.get(ParasutConnection, 1)
    if conn is None:
        conn = ParasutConnection(id=1, usage_count=0, sync_status="idle", last_result_json="{}")
        db.add(conn)
        db.flush()
    if conn.usage_month != current_month_key():
        conn.usage_month = current_month_key()
        conn.usage_count = 0
    return conn


def monthly_usage(db: Session) -> int:
    return get_connection(db).usage_count


def auto_sync_budget() -> int:
    """Otomatik senkron bu sayıya ulaşınca durur (%80)."""
    return int(config.PARASUT_MONTHLY_LIMIT * 0.8)


def manual_sync_budget() -> int:
    """Elle senkron bile bu sayıda durur; kalan pay acil durum içindir."""
    return max(0, config.PARASUT_MONTHLY_LIMIT - 500)


# ---------------------------------------------------------------- OAuth ----

def _pkce_pair() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(64)[:96]
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest())
        .decode("ascii")
        .rstrip("=")
    )
    return verifier, challenge


def build_authorize_url(db: Session) -> str:
    conn = get_connection(db)
    state = secrets.token_urlsafe(32)
    verifier, challenge = _pkce_pair()
    conn.oauth_state = state
    conn.oauth_verifier = verifier
    conn.oauth_started_at = _utcnow()
    db.commit()
    params = {
        "client_id": config.PARASUT_CLIENT_ID,
        "redirect_uri": config.PARASUT_REDIRECT_URI,
        "response_type": "code",
        "scope": "openid offline_access",
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "kc_idp_hint": "parasut",
    }
    return f"{config.PARASUT_AUTH_BASE}/auth?{urlencode(params)}"


def _store_tokens(conn: ParasutConnection, payload: dict[str, Any]) -> None:
    access = payload.get("access_token")
    if not access:
        raise ParasutError("Paraşüt token yanıtında access_token yok.")
    conn.access_token = access
    expires_in = int(payload.get("expires_in") or 300)
    # Süresi dolmadan 30 sn önce yenile.
    conn.access_expires_at = _utcnow() + timedelta(seconds=max(30, expires_in - 30))
    if payload.get("refresh_token"):
        conn.refresh_token = payload["refresh_token"]


def _record_request(db: Session, limit: int) -> None:
    """İsteği göndermeden önce sayaca yaz; bütçe doluysa gönderme."""
    conn = get_connection(db)
    if conn.usage_count + 1 > limit:
        db.commit()
        raise BudgetExceeded(
            f"Aylık Paraşüt istek bütçesi doldu ({conn.usage_count}/{config.PARASUT_MONTHLY_LIMIT})."
        )
    conn.usage_count += 1
    db.commit()


def exchange_code(
    db: Session,
    code: str,
    state: str,
    user_id: Optional[int],
    http: Optional[httpx.Client] = None,
) -> None:
    conn = get_connection(db)
    started = _aware(conn.oauth_started_at)
    if (
        not conn.oauth_state
        or not secrets.compare_digest(conn.oauth_state, state or "")
        or started is None
        or _utcnow() - started > OAUTH_STATE_TTL
    ):
        raise ParasutError("Bağlantı isteği geçersiz ya da süresi dolmuş. Lütfen tekrar deneyin.")
    verifier = conn.oauth_verifier or ""
    conn.oauth_state = None
    conn.oauth_verifier = None
    _record_request(db, config.PARASUT_MONTHLY_LIMIT)
    client = http or httpx.Client(timeout=30)
    try:
        resp = client.post(
            f"{config.PARASUT_AUTH_BASE}/token",
            data={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": config.PARASUT_REDIRECT_URI,
                "code_verifier": verifier,
            },
            auth=(config.PARASUT_CLIENT_ID, config.PARASUT_CLIENT_SECRET),
        )
    finally:
        if http is None:
            client.close()
    if resp.status_code != 200:
        raise ParasutError(f"Paraşüt yetkilendirme kodu kabul etmedi (HTTP {resp.status_code}).")
    conn = get_connection(db)
    _store_tokens(conn, resp.json())
    conn.connected_at = _utcnow()
    conn.connected_by_id = user_id
    conn.sync_message = None
    db.commit()


def disconnect(db: Session) -> None:
    conn = get_connection(db)
    conn.access_token = None
    conn.refresh_token = None
    conn.access_expires_at = None
    conn.connected_at = None
    conn.connected_by_id = None
    db.commit()


# ---------------------------------------------------------------- API ------

class ParasutClient:
    """Senkron sırasında kullanılan, bütçe sayaçlı GET istemcisi."""

    def __init__(
        self,
        db: Session,
        budget_limit: int,
        http: Optional[httpx.Client] = None,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self.db = db
        self.budget_limit = budget_limit
        self._own_http = http is None
        self.http = http or httpx.Client(timeout=45)
        self.sleep = sleep
        self._last_request_at = 0.0
        self.requests_made = 0

    def close(self) -> None:
        if self._own_http:
            self.http.close()

    def _throttle(self) -> None:
        wait = MIN_REQUEST_INTERVAL_S - (time.monotonic() - self._last_request_at)
        if wait > 0:
            self.sleep(wait)
        self._last_request_at = time.monotonic()

    def _refresh_access_token(self) -> None:
        conn = get_connection(self.db)
        if not conn.refresh_token:
            raise NotConnected("Paraşüt bağlantısı yok.")
        _record_request(self.db, self.budget_limit)
        self.requests_made += 1
        self._throttle()
        resp = self.http.post(
            f"{config.PARASUT_AUTH_BASE}/token",
            data={"grant_type": "refresh_token", "refresh_token": conn.refresh_token},
            auth=(config.PARASUT_CLIENT_ID, config.PARASUT_CLIENT_SECRET),
        )
        if resp.status_code in (400, 401):
            # invalid_grant: refresh token iptal/süresi dolmuş → yeniden bağlanmak gerekir.
            conn = get_connection(self.db)
            conn.access_token = None
            conn.refresh_token = None
            conn.connected_at = None
            self.db.commit()
            raise ReauthRequired("Paraşüt oturumu sona erdi. Lütfen tekrar bağlanın.")
        if resp.status_code != 200:
            # 5xx/timeout: refresh token'ı silme, sonra tekrar denenir.
            raise ParasutError(f"Paraşüt token yenilenemedi (HTTP {resp.status_code}).")
        conn = get_connection(self.db)
        _store_tokens(conn, resp.json())
        self.db.commit()

    def _access_token(self) -> str:
        conn = get_connection(self.db)
        expires = _aware(conn.access_expires_at)
        if not conn.access_token or expires is None or expires <= _utcnow():
            self._refresh_access_token()
            conn = get_connection(self.db)
        assert conn.access_token
        return conn.access_token

    def get(self, path: str, params: Optional[dict[str, Any]] = None) -> dict[str, Any]:
        url = f"{config.PARASUT_API_BASE}/{config.PARASUT_COMPANY_ID}/{path.lstrip('/')}"
        token_retry_done = False
        for attempt in range(4):
            token = self._access_token()
            _record_request(self.db, self.budget_limit)
            self.requests_made += 1
            self._throttle()
            try:
                resp = self.http.get(
                    url,
                    params=params,
                    headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
                )
            except httpx.TransportError as exc:
                if attempt == 3:
                    raise ParasutError(f"Paraşüt'e ulaşılamadı: {exc}") from exc
                self.sleep(5 * (attempt + 1))
                continue
            if resp.status_code == 200:
                return resp.json()
            if resp.status_code == 401 and not token_retry_done:
                token_retry_done = True
                conn = get_connection(self.db)
                conn.access_expires_at = None
                self.db.commit()
                continue
            if resp.status_code == 429:
                retry_after = resp.headers.get("Retry-After")
                try:
                    wait = float(retry_after) if retry_after else 10.0
                except ValueError:
                    wait = 10.0
                self.sleep(min(max(wait, 2.0), 60.0))
                continue
            if resp.status_code in (500, 502, 503, 504) and attempt < 3:
                self.sleep(5 * (attempt + 1))
                continue
            if resp.status_code == 403:
                raise ParasutError(
                    "Paraşüt erişimi reddetti (403). Paraşüt'te Ayarlar › Kullanıcılar bölümünden "
                    "bağlanan kullanıcıya 'Uygulama Entegrasyonları: Yetki Var' verilmeli."
                )
            if resp.status_code == 402:
                raise ParasutError("Paraşüt aboneliği aktif görünmüyor (402).")
            raise ParasutError(f"Paraşüt isteği başarısız: {path} (HTTP {resp.status_code}).")
        raise ParasutError(f"Paraşüt isteği tekrar denemelere rağmen başarısız: {path}.")


def is_connected(db: Session) -> bool:
    conn = db.execute(select(ParasutConnection).where(ParasutConnection.id == 1)).scalar_one_or_none()
    return bool(conn and conn.refresh_token)
