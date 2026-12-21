from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, inspect, select, text

from app.auth.security import hash_password
from app.config import (
    BOOTSTRAP_ADMIN_EMAIL,
    BOOTSTRAP_ADMIN_NAME,
    BOOTSTRAP_ADMIN_PASSWORD,
    CORS_ORIGINS,
)
from app.core.vkn import is_placeholder_vkn
from app.db.database import Base, SessionLocal, engine
from app.db.models import User
from app.services.parasut_sync import reset_stale_running_state
from app.routers import auth, customers, parasut


def _ensure_schema_migrations() -> None:
    """Safely migrate existing SQLite/PostgreSQL databases without data loss."""
    inspector = inspect(engine)
    if "customers" not in inspector.get_table_names():
        return
    existing_cols = {col["name"] for col in inspector.get_columns("customers")}
    dialect = engine.dialect.name

    with engine.begin() as conn:
        if "city" not in existing_cols:
            conn.execute(text("ALTER TABLE customers ADD COLUMN city VARCHAR(80)"))
        if "is_archived" not in existing_cols:
            conn.execute(
                text(
                    "ALTER TABLE customers ADD COLUMN is_archived BOOLEAN NOT NULL DEFAULT FALSE"
                )
            )

        # Drop legacy UNIQUE constraint/index on customers.vkn so shared/branch VKNs never block or mix
        if dialect == "postgresql":
            for uq in inspector.get_unique_constraints("customers"):
                if uq.get("column_names") == ["vkn"] and uq.get("name"):
                    conn.execute(
                        text(f'ALTER TABLE customers DROP CONSTRAINT IF EXISTS "{uq["name"]}"')
                    )
            for idx in inspector.get_indexes("customers"):
                if idx.get("unique") and idx.get("column_names") == ["vkn"] and idx.get("name"):
                    conn.execute(text(f'DROP INDEX IF EXISTS "{idx["name"]}"'))
            conn.execute(
                text("CREATE INDEX IF NOT EXISTS ix_customers_vkn ON customers (vkn)")
            )
        elif dialect == "sqlite":
            has_unique_vkn = any(
                idx.get("unique") and idx.get("column_names") == ["vkn"]
                for idx in inspector.get_indexes("customers")
            )
            if has_unique_vkn:
                table_sql = conn.execute(
                    text("SELECT sql FROM sqlite_master WHERE type='table' AND name='customers'")
                ).scalar_one_or_none()
                if table_sql and "UNIQUE" in table_sql.upper():
                    conn.execute(text("PRAGMA foreign_keys=OFF"))
                    conn.execute(
                        text(
                            """
                            CREATE TABLE customers_new (
                                id INTEGER PRIMARY KEY,
                                name VARCHAR(255) NOT NULL,
                                normalized_name VARCHAR(255) NOT NULL,
                                vkn VARCHAR(32),
                                address TEXT,
                                city VARCHAR(80),
                                currency VARCHAR(8) NOT NULL DEFAULT 'TRY',
                                credit_limit NUMERIC(14, 2),
                                is_archived BOOLEAN NOT NULL DEFAULT 0,
                                notes TEXT,
                                created_at DATETIME NOT NULL,
                                updated_at DATETIME NOT NULL
                            )
                            """
                        )
                    )
                    conn.execute(
                        text(
                            """
                            INSERT INTO customers_new
                                (id, name, normalized_name, vkn, address, city, currency, credit_limit, is_archived, notes, created_at, updated_at)
                            SELECT
                                id, name, normalized_name, vkn, address, city, currency, credit_limit, is_archived, notes, created_at, updated_at
                            FROM customers
                            """
                        )
                    )
                    conn.execute(text("DROP TABLE customers"))
                    conn.execute(text("ALTER TABLE customers_new RENAME TO customers"))
                    conn.execute(
                        text("CREATE INDEX IF NOT EXISTS ix_customers_normalized_name ON customers (normalized_name)")
                    )
                    conn.execute(
                        text("CREATE INDEX IF NOT EXISTS ix_customers_vkn ON customers (vkn)")
                    )
                    conn.execute(
                        text("CREATE INDEX IF NOT EXISTS ix_customers_city ON customers (city)")
                    )
                    conn.execute(
                        text("CREATE INDEX IF NOT EXISTS ix_customers_is_archived ON customers (is_archived)")
                    )
                    conn.execute(text("PRAGMA foreign_keys=ON"))

        # Clear any previously stored placeholder VKNs (e.g. 11111111111)
        rows = conn.execute(
            text("SELECT id, vkn FROM customers WHERE vkn IS NOT NULL")
        ).fetchall()
        for row_id, raw_vkn in rows:
            if is_placeholder_vkn(raw_vkn):
                conn.execute(
                    text("UPDATE customers SET vkn = NULL WHERE id = :cid"),
                    {"cid": row_id},
                )


def _ensure_auto_archive_columns() -> None:
    inspector = inspect(engine)
    if "customers" not in inspector.get_table_names():
        return
    cols = {col["name"] for col in inspector.get_columns("customers")}
    with engine.begin() as conn:
        for name in ("auto_archived", "keep_active"):
            if name not in cols:
                conn.execute(
                    text(f"ALTER TABLE customers ADD COLUMN {name} BOOLEAN NOT NULL DEFAULT FALSE")
                )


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
    _ensure_schema_migrations()
    _ensure_auto_archive_columns()
    _bootstrap_admin_from_env()
    with SessionLocal() as db:
        reset_stale_running_state(db)
    yield


app = FastAPI(
    title="Tanaliz Cari Analiz Motoru",
    description="Paraşüt API cari senkronu, FIFO ve 10 Üzerinden Risk Puanlama API",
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
app.include_router(parasut.router)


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
