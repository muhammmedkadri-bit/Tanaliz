from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select

from app.auth.security import hash_password
from app.config import (
    BOOTSTRAP_ADMIN_EMAIL,
    BOOTSTRAP_ADMIN_NAME,
    BOOTSTRAP_ADMIN_PASSWORD,
    CORS_ORIGINS,
)
from app.db.database import Base, SessionLocal, engine
from app.db.models import User
from app.routers import auth, customers, statements


def _bootstrap_admin_from_env() -> None:
    if not BOOTSTRAP_ADMIN_EMAIL or not BOOTSTRAP_ADMIN_PASSWORD:
        return
    with SessionLocal() as db:
        count = db.execute(select(func.count(User.id))).scalar_one()
        if count == 0:
            admin = User(
                email=BOOTSTRAP_ADMIN_EMAIL.strip().lower(),
                full_name=BOOTSTRAP_ADMIN_NAME.strip(),
                password_hash=hash_password(BOOTSTRAP_ADMIN_PASSWORD),
                role="admin",
                is_active=True,
            )
            db.add(admin)
            db.commit()


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    _bootstrap_admin_from_env()
    yield


app = FastAPI(
    title="Tanaliz Cari Analiz Motoru",
    description="Paraşüt PDF Cari Ekstre Doğrulama, FIFO ve 10 Üzerinden Risk Puanlama API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(customers.router)
app.include_router(statements.router)


@app.get("/api/health")
def health():
    return {"status": "ok"}


# Serve built frontend static files in production / Docker
STATIC_DIR = Path(__file__).resolve().parents[1] / "static"
if STATIC_DIR.exists():
    assets_dir = STATIC_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        candidate = STATIC_DIR / full_path
        if full_path and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(STATIC_DIR / "index.html"))
