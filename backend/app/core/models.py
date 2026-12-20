from __future__ import annotations

from datetime import date
from decimal import Decimal
from enum import Enum
from typing import Optional

from pydantic import BaseModel, Field


class TransactionCategory(str, Enum):
    """Normalized transaction categories extracted from Paraşüt statements."""

    SATIS_FATURASI = "SATIS_FATURASI"
    ODEME_AKTARIM = "ODEME_AKTARIM"
    TAHSILAT = "TAHSILAT"
    ISKONTO = "ISKONTO"
    ALIS_IADE_FIS = "ALIS_IADE_FIS"
    DIGER_BORC = "DIGER_BORC"
    DIGER_ALACAK = "DIGER_ALACAK"


class ParsedTransaction(BaseModel):
    """Single ledger entry parsed from a Paraşüt customer statement."""

    line_index: int
    page_number: int
    tx_date: date
    due_date: Optional[date] = None
    title: str
    raw_description: str
    items_text: list[str] = Field(default_factory=list)
    category: TransactionCategory
    invoice_no: Optional[str] = None
    debit: Decimal = Decimal("0.00")
    credit: Decimal = Decimal("0.00")
    running_balance: Decimal = Decimal("0.00")


class ReconciliationReport(BaseModel):
    """Mathematical verification of parsed rows against running balances and PDF totals."""

    passed: bool
    opening_balance: Decimal = Decimal("0.00")
    computed_total_debit: Decimal = Decimal("0.00")
    computed_total_credit: Decimal = Decimal("0.00")
    computed_closing_balance: Decimal = Decimal("0.00")
    pdf_total_debit: Optional[Decimal] = None
    pdf_total_credit: Optional[Decimal] = None
    pdf_closing_balance: Optional[Decimal] = None
    row_mismatches: list[str] = Field(default_factory=list)
    summary_mismatches: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class ParsedStatement(BaseModel):
    """Complete structured output of a parsed Paraşüt PDF statement."""

    seller_name: Optional[str] = None
    customer_name: str
    customer_vkn: Optional[str] = None
    customer_address: Optional[str] = None
    currency: str = "TRY"
    period_start: Optional[date] = None
    period_end: Optional[date] = None
    prepared_date: Optional[date] = None
    page_count: int
    source_hash: str
    transactions: list[ParsedTransaction]
    reconciliation: ReconciliationReport


class FifoAllocation(BaseModel):
    """Single FIFO match between a debit lot and a credit/collection event."""

    debit_line_index: int
    credit_line_index: int
    debit_date: date
    credit_date: date
    debit_title: str
    credit_title: str
    amount: Decimal
    days_to_close: int


class OpenDebtLot(BaseModel):
    """Unpaid portion of a debit entry as of the analysis date."""

    line_index: int
    tx_date: date
    title: str
    category: TransactionCategory
    original_amount: Decimal
    remaining_amount: Decimal
    age_days: int


class AgingBucket(BaseModel):
    """Open debt grouped by age bucket."""

    label: str
    amount: Decimal
    percentage: Decimal


class FifoAnalysis(BaseModel):
    """Complete deterministic FIFO & aging metrics for a statement."""

    as_of_date: date
    total_debit: Decimal
    total_credit: Decimal
    net_balance: Decimal
    unapplied_credit: Decimal
    closed_debt_amount: Decimal
    open_debt_amount: Decimal
    weighted_avg_closure_days: Optional[Decimal] = None
    max_closure_days: Optional[int] = None
    weighted_avg_open_age_days: Decimal
    oldest_open_age_days: int
    blended_debt_days: Decimal
    allocations: list[FifoAllocation] = Field(default_factory=list)
    open_lots: list[OpenDebtLot] = Field(default_factory=list)
    aging_buckets: list[AgingBucket] = Field(default_factory=list)


class StatementStatistics(BaseModel):
    """Financial breakdown separating sales, transfers, collections, discounts, and slips."""

    satis_faturasi_tutari: Decimal
    satis_faturasi_adedi: int
    odeme_aktarim_tutari: Decimal
    odeme_aktarim_adedi: int
    tahsilat_tutari: Decimal  # Includes cash, POS, transfers, and service/expense offsets
    tahsilat_adedi: int
    toplam_odenen: Decimal  # All credits combined: collections, offsets, discounts, purchase/return slips
    iskonto_tutari: Decimal
    iskonto_adedi: int
    alis_iade_fis_tutari: Decimal
    alis_iade_fis_adedi: int
    brut_borc_kapatma_orani: Decimal  # (total_credit / total_debit) * 100
    net_tahsilat_orani: Decimal  # (tahsilat_tutari / net_sales_after_returns) * 100
    ortalama_fatura_tutari: Decimal
    ortalama_tahsilat_tutari: Decimal
    aktif_ay_sayisi: int
    son_islem_tarihi: Optional[date] = None
    son_satis_tarihi: Optional[date] = None
    son_tahsilat_tarihi: Optional[date] = None
    son_odeme_tarihi: Optional[date] = None
    son_tahsilattan_gecen_gun: Optional[int] = None
    son_odemeden_gecen_gun: Optional[int] = None
    ortalama_borc_bakiyesi: Decimal = Decimal("0.00")
    birakilan_borc_medyani: Decimal = Decimal("0.00")
    birakilan_borc_ortalamasi: Decimal = Decimal("0.00")
    tepe_borc_bakiyesi: Decimal = Decimal("0.00")
    ortalama_odeme_sikligi_gun: Optional[Decimal] = None
    ortalama_odeme_bakiye_orani: Optional[Decimal] = None
    odeme_gun_sayisi: int = 0


class BalanceMetrics(BaseModel):
    """All-time, balance-based (non-FIFO) collection metrics used by scoring v3."""

    toplam_borc: Decimal  # All debits incl. positive opening balance
    gercek_tahsilat: Decimal  # Collections + purchase invoices offset (excl. discount/return/warranty)
    diger_alacak: Decimal  # Discounts, returns, warranty slips and other credits
    tahsilat_orani: Decimal  # gercek_tahsilat / toplam_borc * 100
    net_bakiye: Decimal
    ortalama_bakiye: Decimal  # Time-weighted average positive balance, all-time
    gunluk_ortalama_satis: Decimal  # toplam_borc / days of relationship
    ortalama_tahsil_suresi_gun: Optional[Decimal] = None  # ortalama_bakiye / gunluk_ortalama_satis (DSO)
    borc_yuku_ay: Optional[Decimal] = None  # net_bakiye / monthly average sales
    son_gercek_odeme_tarihi: Optional[date] = None
    son_anlamli_odeme_tarihi: Optional[date] = None  # Last payment >= 20% of balance (or cumulative)
    borclanma_baslangici: Optional[date] = None  # Day the balance last turned from <=0 to >0
    odemesiz_borclu_gun: int = 0  # Days in debt without a real payment (0 when balance <= 0)
    odeme_gucu_orani: Optional[Decimal] = None  # Avg share of balance each real payment closes (%)
    gecikme_durumu: str = "NORMAL"  # NORMAL, RISKLI (>35 gün), KARA_LISTE (>=45 gün)


class ScoreComponent(BaseModel):
    """Transparent single criterion contribution to the 10-point score."""

    key: str
    label: str
    weight_points: Decimal
    earned_points: Decimal
    explanation: str


class ScoreResult(BaseModel):
    """Final 0-10 score, breakdown, risk limit status, and data confidence."""

    score_out_of_10: Decimal
    raw_score_out_of_100: Decimal
    risk_grade: str  # A, B, C, D, E
    data_confidence: str  # YETERSIZ, ORTA, YUKSEK
    credit_limit: Optional[Decimal] = None
    credit_limit_utilization_pct: Optional[Decimal] = None
    credit_limit_status: str  # TANIMSIZ, NORMAL, UYARI, ASILDI
    components: list[ScoreComponent]
    warnings: list[str] = Field(default_factory=list)
    bakiye_metrikleri: Optional[BalanceMetrics] = None
