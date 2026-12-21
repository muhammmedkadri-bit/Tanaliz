from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Optional

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(32), default="analyst", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    uploads: Mapped[list["StatementUpload"]] = relationship(back_populates="uploaded_by")


class Customer(Base):
    __tablename__ = "customers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    normalized_name: Mapped[str] = mapped_column(String(255), index=True, nullable=False)
    vkn: Mapped[Optional[str]] = mapped_column(String(32), index=True, nullable=True)
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    city: Mapped[Optional[str]] = mapped_column(String(80), index=True, nullable=True)
    currency: Mapped[str] = mapped_column(String(8), default="TRY", nullable=False)
    credit_limit: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 2), nullable=True)
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    # 120 gün hareketsiz + sıfır bakiye kuralıyla sistemin arşivlediği cari
    auto_archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Kullanıcı otomatik arşivden elle çıkardı: tekrar hareket görene kadar kural dokunmaz
    keep_active: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False)

    uploads: Mapped[list["StatementUpload"]] = relationship(
        back_populates="customer", cascade="all, delete-orphan"
    )
    transactions: Mapped[list["LedgerTransaction"]] = relationship(
        back_populates="customer", cascade="all, delete-orphan"
    )
    score_snapshots: Mapped[list["ScoreSnapshot"]] = relationship(
        back_populates="customer", cascade="all, delete-orphan"
    )


class StatementUpload(Base):
    __tablename__ = "statement_uploads"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"), index=True, nullable=False)
    uploaded_by_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    source_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    period_start: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    period_end: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    prepared_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    page_count: Mapped[int] = mapped_column(Integer, nullable=False)
    reconciliation_passed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    opening_balance: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    total_debit: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    total_credit: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    closing_balance: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    new_tx_added: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    duplicate_tx_skipped: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    warnings_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    customer: Mapped["Customer"] = relationship(back_populates="uploads")
    uploaded_by: Mapped[Optional["User"]] = relationship(back_populates="uploads")


class LedgerTransaction(Base):
    __tablename__ = "ledger_transactions"
    __table_args__ = (
        UniqueConstraint("customer_id", "dedup_key", name="uq_customer_dedup_key"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"), index=True, nullable=False)
    upload_id: Mapped[int] = mapped_column(ForeignKey("statement_uploads.id"), index=True, nullable=False)
    tx_date: Mapped[date] = mapped_column(Date, index=True, nullable=False)
    due_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    line_order: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    raw_description: Mapped[str] = mapped_column(Text, nullable=False)
    items_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    category: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    invoice_no: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    debit: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    credit: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    running_balance: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    dedup_key: Mapped[str] = mapped_column(String(64), nullable=False)

    customer: Mapped["Customer"] = relationship(back_populates="transactions")


class ScoreSnapshot(Base):
    __tablename__ = "score_snapshots"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"), index=True, nullable=False)
    upload_id: Mapped[Optional[int]] = mapped_column(ForeignKey("statement_uploads.id"), nullable=True)
    as_of_date: Mapped[date] = mapped_column(Date, nullable=False)
    score_out_of_10: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    raw_score_out_of_100: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    risk_grade: Mapped[str] = mapped_column(String(4), nullable=False)
    data_confidence: Mapped[str] = mapped_column(String(16), nullable=False)
    credit_limit: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 2), nullable=True)
    credit_limit_status: Mapped[str] = mapped_column(String(16), nullable=False)
    net_balance: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    blended_debt_days: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    brut_borc_kapatma_orani: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    net_tahsilat_orani: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    satis_faturasi_tutari: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    tahsilat_tutari: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    components_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    customer: Mapped["Customer"] = relationship(back_populates="score_snapshots")


class ParasutConnection(Base):
    """Tek satırlık Paraşüt bağlantı durumu: tokenlar, aylık istek sayacı, senkron durumu."""

    __tablename__ = "parasut_connection"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    access_token: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    access_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    refresh_token: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    connected_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    connected_by_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    oauth_state: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    oauth_verifier: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    oauth_started_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    usage_month: Mapped[Optional[str]] = mapped_column(String(7), nullable=True)
    usage_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    sync_status: Mapped[str] = mapped_column(String(16), default="idle", nullable=False)
    sync_started_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    sync_finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_success_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    sync_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    sync_done: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    sync_total: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_result_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    # Paraşüt ekstresindeki yürüyen bakiyenin işareti: +1 borç pozitif, -1 borç negatif, 0 bilinmiyor
    balance_sign: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class ParasutContact(Base):
    """Paraşüt carisi ↔ Tanaliz müşterisi eşlemesi ve artımlı senkron durumu."""

    __tablename__ = "parasut_contacts"

    contact_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    customer_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("customers.id", ondelete="SET NULL"), index=True, nullable=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    last_balance: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 2), nullable=True)
    last_synced_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    tx_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    balance_mismatch: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
