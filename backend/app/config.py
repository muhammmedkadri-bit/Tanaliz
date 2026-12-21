from __future__ import annotations

import os
import secrets
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]
DATA_DIR = Path(os.getenv("TANALIZ_DATA_DIR", str(BASE_DIR / "data")))
DATA_DIR.mkdir(parents=True, exist_ok=True)


def _load_or_create_jwt_secret() -> str:
    env_secret = os.getenv("JWT_SECRET_KEY")
    if env_secret:
        return env_secret
    secret_file = DATA_DIR / ".jwt_secret"
    if secret_file.exists():
        return secret_file.read_text(encoding="utf-8").strip()
    generated = secrets.token_urlsafe(48)
    secret_file.write_text(generated, encoding="utf-8")
    return generated


DATABASE_URL = os.getenv(
    "DATABASE_URL", f"sqlite:///{(DATA_DIR / 'tanaliz.db').as_posix()}"
)
# Normalize postgres:// to postgresql+psycopg:// for SQLAlchemy 2
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql+psycopg://", 1)
elif DATABASE_URL.startswith("postgresql://") and "+psycopg" not in DATABASE_URL:
    DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+psycopg://", 1)

JWT_SECRET_KEY = _load_or_create_jwt_secret()
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_HOURS = int(os.getenv("JWT_EXPIRE_HOURS", "24"))

CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000",
    ).split(",")
    if origin.strip()
]

BOOTSTRAP_ADMIN_EMAIL = os.getenv("BOOTSTRAP_ADMIN_EMAIL")
BOOTSTRAP_ADMIN_PASSWORD = os.getenv("BOOTSTRAP_ADMIN_PASSWORD")
BOOTSTRAP_ADMIN_NAME = os.getenv("BOOTSTRAP_ADMIN_NAME", "Sistem Yöneticisi")

# --- Paraşüt API entegrasyonu ---
PARASUT_CLIENT_ID = os.getenv("PARASUT_CLIENT_ID", "").strip()
PARASUT_CLIENT_SECRET = os.getenv("PARASUT_CLIENT_SECRET", "").strip()
PARASUT_COMPANY_ID = os.getenv("PARASUT_COMPANY_ID", "").strip()
PARASUT_REDIRECT_URI = os.getenv(
    "PARASUT_REDIRECT_URI", "http://localhost:8000/api/parasut/callback"
).strip()
PARASUT_AUTH_BASE = os.getenv(
    "PARASUT_AUTH_BASE", "https://id.parasut.com/realms/parasut/protocol/openid-connect"
).rstrip("/")
PARASUT_API_BASE = os.getenv("PARASUT_API_BASE", "https://api.parasut.com/v4").rstrip("/")
# Paket sınırı (aylık istek). Otomatik senkron %80'de, elle senkron limit - 500'de durur.
PARASUT_MONTHLY_LIMIT = int(os.getenv("PARASUT_MONTHLY_LIMIT", "25000"))
PARASUT_AUTO_SYNC_HOURS = int(os.getenv("PARASUT_AUTO_SYNC_HOURS", "24"))


def parasut_configured() -> bool:
    return bool(PARASUT_CLIENT_ID and PARASUT_CLIENT_SECRET and PARASUT_COMPANY_ID)
