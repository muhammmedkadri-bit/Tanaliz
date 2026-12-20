from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

from app.core.fifo import compute_fifo_analysis, compute_statement_statistics
from app.core.models import (
    ParsedStatement,
    ParsedTransaction,
    ReconciliationReport,
    TransactionCategory,
)
from app.core.parser import (
    is_placeholder_vkn,
    parse_parasut_pdf_file,
    _reconcile_transactions,
)
from app.core.scoring import compute_customer_score

ROOT_DIR = Path(__file__).resolve().parents[3]
MERT_PDF = ROOT_DIR / "16-12-Mert Oto ci-Ekstre.pdf"
ELEKTRA_PDF = ROOT_DIR / "16-12-ELEKTRA 21 -Ekstre.pdf"
TATAR_PDF = ROOT_DIR / "16-12-TATAR OTO A-Ekstre.pdf"


def test_parse_and_reconcile_mert_oto():
    st = parse_parasut_pdf_file(MERT_PDF)
    assert st.customer_name == "Mert Oto cizre"
    assert st.customer_vkn is None
    assert st.page_count == 1
    assert len(st.transactions) == 8
    assert st.reconciliation.passed is True
    assert st.reconciliation.computed_total_debit == Decimal("11850.00")
    assert st.reconciliation.computed_total_credit == Decimal("7150.00")
    assert st.reconciliation.computed_closing_balance == Decimal("4700.00")

    as_of = st.prepared_date or date(2026, 12, 16)
    fifo = compute_fifo_analysis(st.transactions, as_of_date=as_of)
    stats = compute_statement_statistics(st, as_of_date=as_of)
    assert stats.satis_faturasi_tutari == Decimal("9600.00")
    assert stats.odeme_aktarim_tutari == Decimal("2250.00")
    assert stats.tahsilat_tutari == Decimal("6400.00")
    assert stats.alis_iade_fis_tutari == Decimal("750.00")
    assert stats.toplam_odenen == Decimal("7150.00")
    assert stats.son_satis_tarihi == date(2025, 11, 6)
    assert stats.son_odeme_tarihi == date(2024, 9, 30)
    assert stats.son_odemeden_gecen_gun == 807
    assert fifo.open_debt_amount == Decimal("4700.00")
    assert len(fifo.open_lots) == 2

    score = compute_customer_score(st, fifo, stats)
    assert score.risk_grade == "E"
    assert score.score_out_of_10 < Decimal("4.00")


def test_parse_and_reconcile_elektra_21():
    st = parse_parasut_pdf_file(ELEKTRA_PDF)
    assert st.customer_name == "ELEKTRA 21 DİYARBAKIR 4. SANAYİ"
    assert st.customer_vkn is None  # 11111111111 is a placeholder VKN
    assert is_placeholder_vkn("11111111111") is True
    assert is_placeholder_vkn("12789073052") is False
    assert st.page_count == 10
    assert len(st.transactions) == 85
    assert st.reconciliation.passed is True
    assert st.reconciliation.computed_total_debit == Decimal("825915.00")
    assert st.reconciliation.computed_total_credit == Decimal("621560.00")
    assert st.reconciliation.computed_closing_balance == Decimal("204355.00")

    as_of = st.prepared_date or date(2026, 12, 16)
    fifo = compute_fifo_analysis(st.transactions, as_of_date=as_of)
    stats = compute_statement_statistics(st, as_of_date=as_of)
    assert stats.satis_faturasi_tutari == Decimal("822745.00")
    assert stats.odeme_aktarim_tutari == Decimal("3170.00")
    assert stats.tahsilat_tutari == Decimal("620450.00")
    assert stats.iskonto_tutari == Decimal("1110.00")
    assert fifo.open_debt_amount == Decimal("204355.00")

    # Test with and without credit limits
    score_no_limit = compute_customer_score(st, fifo, stats, credit_limit=None)
    assert score_no_limit.credit_limit_status == "TANIMSIZ"
    assert score_no_limit.risk_grade == "B"

    score_warning = compute_customer_score(
        st, fifo, stats, credit_limit=Decimal("250000.00")
    )
    assert score_warning.credit_limit_status == "UYARI"

    score_exceeded = compute_customer_score(
        st, fifo, stats, credit_limit=Decimal("180000.00")
    )
    assert score_exceeded.credit_limit_status == "ASILDI"
    # Credit limit is tracked operationally and does not alter the 10-point score
    assert score_exceeded.score_out_of_10 == score_no_limit.score_out_of_10


def test_reconciliation_catches_row_mismatch():
    txs = [
        ParsedTransaction(
            line_index=1,
            page_number=1,
            tx_date=date(2026, 1, 10),
            title="Satış Faturası",
            raw_description="Satış Faturası",
            category=TransactionCategory.SATIS_FATURASI,
            debit=Decimal("1000.00"),
            credit=Decimal("0.00"),
            running_balance=Decimal("1000.00"),
        ),
        ParsedTransaction(
            line_index=2,
            page_number=1,
            tx_date=date(2026, 1, 15),
            title="Müşteriden Tahsilat",
            raw_description="Müşteriden Tahsilat",
            category=TransactionCategory.TAHSILAT,
            debit=Decimal("0.00"),
            credit=Decimal("400.00"),
            # Wrong running balance (should be 600.00)
            running_balance=Decimal("500.00"),
        ),
    ]
    report = _reconcile_transactions(
        txs,
        pdf_total_debit=Decimal("1000.00"),
        pdf_total_credit=Decimal("400.00"),
        pdf_closing_balance=Decimal("500.00"),
    )
    assert report.passed is False
    assert len(report.row_mismatches) == 1


def test_fifo_advance_credit_and_stale_debt_trap():
    # Scenario: Customer pays 1000 TL advance on Jan 1, gets 600 TL invoice on Jan 11 -> 0 delay days!
    txs_adv = [
        ParsedTransaction(
            line_index=1,
            page_number=1,
            tx_date=date(2026, 1, 1),
            title="Müşteriden Tahsilat — avans",
            raw_description="Müşteriden Tahsilat — avans",
            category=TransactionCategory.TAHSILAT,
            debit=Decimal("0.00"),
            credit=Decimal("1000.00"),
            running_balance=Decimal("-1000.00"),
        ),
        ParsedTransaction(
            line_index=2,
            page_number=1,
            tx_date=date(2026, 1, 11),
            title="Satış Faturası",
            raw_description="Satış Faturası",
            category=TransactionCategory.SATIS_FATURASI,
            debit=Decimal("600.00"),
            credit=Decimal("0.00"),
            running_balance=Decimal("-400.00"),
        ),
    ]
    fifo_adv = compute_fifo_analysis(txs_adv, as_of_date=date(2026, 1, 20))
    assert fifo_adv.closed_debt_amount == Decimal("600.00")
    assert fifo_adv.unapplied_credit == Decimal("400.00")
    assert fifo_adv.open_debt_amount == Decimal("0.00")
    assert fifo_adv.weighted_avg_closure_days == Decimal("0.00")

    # Scenario: 1 small invoice paid in 2 days, 1 huge invoice unpaid for 120 days -> blended catches it
    txs_trap = [
        ParsedTransaction(
            line_index=1,
            page_number=1,
            tx_date=date(2026, 1, 1),
            title="Satış Faturası",
            raw_description="Satış Faturası",
            category=TransactionCategory.SATIS_FATURASI,
            debit=Decimal("1000.00"),
            credit=Decimal("0.00"),
            running_balance=Decimal("1000.00"),
        ),
        ParsedTransaction(
            line_index=2,
            page_number=1,
            tx_date=date(2026, 1, 3),
            title="Müşteriden Tahsilat",
            raw_description="Müşteriden Tahsilat",
            category=TransactionCategory.TAHSILAT,
            debit=Decimal("0.00"),
            credit=Decimal("1000.00"),
            running_balance=Decimal("0.00"),
        ),
        ParsedTransaction(
            line_index=3,
            page_number=1,
            tx_date=date(2026, 1, 5),
            title="Satış Faturası",
            raw_description="Satış Faturası",
            category=TransactionCategory.SATIS_FATURASI,
            debit=Decimal("100000.00"),
            credit=Decimal("0.00"),
            running_balance=Decimal("100000.00"),
        ),
    ]
    as_of = date(2026, 5, 5)  # 120 days after Jan 5
    fifo_trap = compute_fifo_analysis(txs_trap, as_of_date=as_of)
    assert fifo_trap.weighted_avg_closure_days == Decimal("2.00")
    assert fifo_trap.oldest_open_age_days == 120
    assert fifo_trap.blended_debt_days > Decimal("118.00")

    dummy_st = ParsedStatement(
        customer_name="Test",
        page_count=1,
        source_hash="x",
        transactions=txs_trap,
        reconciliation=ReconciliationReport(
            passed=True,
            computed_total_debit=Decimal("101000.00"),
            computed_total_credit=Decimal("1000.00"),
            computed_closing_balance=Decimal("100000.00"),
        ),
    )
    stats_trap = compute_statement_statistics(dummy_st, as_of_date=as_of)
    score_trap = compute_customer_score(dummy_st, fifo_trap, stats_trap)
    assert score_trap.score_out_of_10 < Decimal("3.00")


def test_parse_and_reconcile_tatar_oto_with_negative_balances():
    st = parse_parasut_pdf_file(TATAR_PDF)
    assert st.customer_name == "TATAR OTO AKSESUAR ŞIRNAK"
    assert st.customer_vkn == "12789073052"
    assert st.page_count == 10
    assert len(st.transactions) == 117
    assert st.reconciliation.passed is True
    assert st.reconciliation.computed_total_debit == Decimal("451288.00")
    assert st.reconciliation.computed_total_credit == Decimal("435038.00")
    assert st.reconciliation.computed_closing_balance == Decimal("16250.00")
    assert any(t.running_balance < Decimal("0.00") for t in st.transactions)

    as_of = st.prepared_date or date(2026, 12, 16)
    fifo = compute_fifo_analysis(st.transactions, as_of_date=as_of)
    stats = compute_statement_statistics(st, as_of_date=as_of)
    assert stats.alis_iade_fis_tutari == Decimal("43425.00")
    assert stats.alis_iade_fis_adedi == 4
    assert fifo.open_debt_amount == Decimal("16250.00")
    assert fifo.unapplied_credit == Decimal("0.00")

    score = compute_customer_score(st, fifo, stats)
    assert score.risk_grade == "B"
    assert score.score_out_of_10 > Decimal("7.50")


def test_closing_negative_balance_advance_credit():
    txs = [
        ParsedTransaction(
            line_index=1,
            page_number=1,
            tx_date=date(2026, 11, 1),
            title="Satış Faturası",
            raw_description="Satış Faturası",
            category=TransactionCategory.SATIS_FATURASI,
            debit=Decimal("5000.00"),
            credit=Decimal("0.00"),
            running_balance=Decimal("5000.00"),
        ),
        ParsedTransaction(
            line_index=2,
            page_number=1,
            tx_date=date(2026, 11, 5),
            title="Müşteriden Tahsilat",
            raw_description="Müşteriden Tahsilat",
            category=TransactionCategory.TAHSILAT,
            debit=Decimal("0.00"),
            credit=Decimal("8000.00"),
            running_balance=Decimal("-3000.00"),
        ),
    ]
    as_of = date(2026, 12, 1)
    fifo = compute_fifo_analysis(txs, as_of_date=as_of)
    assert fifo.open_debt_amount == Decimal("0.00")
    assert fifo.unapplied_credit == Decimal("3000.00")
    assert fifo.net_balance == Decimal("-3000.00")

    st = ParsedStatement(
        customer_name="Avanslı Müşteri",
        page_count=1,
        source_hash="adv",
        transactions=txs,
        reconciliation=ReconciliationReport(
            passed=True,
            computed_total_debit=Decimal("5000.00"),
            computed_total_credit=Decimal("8000.00"),
            computed_closing_balance=Decimal("-3000.00"),
        ),
    )
    stats = compute_statement_statistics(st, as_of_date=as_of)
    score = compute_customer_score(st, fifo, stats, credit_limit=Decimal("20000.00"))
    assert score.credit_limit_status == "NORMAL"
    assert score.credit_limit_utilization_pct == Decimal("0.00")
    assert score.score_out_of_10 >= Decimal("9.00")


def test_time_weighted_avg_debt_and_payment_frequency():
    txs = [
        ParsedTransaction(
            line_index=1,
            page_number=1,
            tx_date=date(2026, 1, 1),
            title="Satış Faturası",
            raw_description="Satış Faturası",
            category=TransactionCategory.SATIS_FATURASI,
            debit=Decimal("50000.00"),
            credit=Decimal("0.00"),
            running_balance=Decimal("50000.00"),
        ),
        ParsedTransaction(
            line_index=2,
            page_number=1,
            tx_date=date(2026, 1, 16),
            title="Müşteriden Tahsilat",
            raw_description="Müşteriden Tahsilat",
            category=TransactionCategory.TAHSILAT,
            debit=Decimal("0.00"),
            credit=Decimal("20000.00"),
            running_balance=Decimal("30000.00"),
        ),
        ParsedTransaction(
            line_index=3,
            page_number=1,
            tx_date=date(2026, 1, 16),
            title="İkinci Aynı Gün Tahsilat",
            raw_description="İkinci Aynı Gün Tahsilat",
            category=TransactionCategory.TAHSILAT,
            debit=Decimal("0.00"),
            credit=Decimal("10000.00"),
            running_balance=Decimal("20000.00"),
        ),
        ParsedTransaction(
            line_index=4,
            page_number=1,
            tx_date=date(2026, 1, 31),
            title="Müşteriden Tahsilat",
            raw_description="Müşteriden Tahsilat",
            category=TransactionCategory.TAHSILAT,
            debit=Decimal("0.00"),
            credit=Decimal("20000.00"),
            running_balance=Decimal("0.00"),
        ),
    ]
    st = ParsedStatement(
        customer_name="Düzenli Ödeyen",
        page_count=1,
        source_hash="freq",
        transactions=txs,
        reconciliation=ReconciliationReport(
            passed=True,
            computed_total_debit=Decimal("50000.00"),
            computed_total_credit=Decimal("50000.00"),
            computed_closing_balance=Decimal("0.00"),
        ),
    )
    stats = compute_statement_statistics(st, as_of_date=date(2026, 1, 31))
    # Two same-day collections on Jan 16 collapse to 1 distinct payment day;
    # Jan 16 -> Jan 31 = 15 days across 2 distinct payment dates
    assert stats.odeme_gun_sayisi == 2
    assert stats.ortalama_odeme_sikligi_gun == Decimal("15.00")
    assert stats.tepe_borc_bakiyesi == Decimal("50000.00")
    # Jan 1..Jan 15 (15 days * 50000 = 750000) + Jan 16..Jan 30 (15 days * 20000 = 300000) + Jan 31 (1 day * 0) = 1050000 / 31
    assert stats.ortalama_borc_bakiyesi == Decimal("33870.97")
    assert stats.birakilan_borc_medyani == Decimal("10000.00")
    # Day 1 payment: 30000/50000 = 60%, Day 2 payment: 20000/20000 = 100% -> avg 80%
    assert stats.ortalama_odeme_bakiye_orani == Decimal("80.00")


def test_sneaky_debt_and_post_payment_median():
    # Customer repeatedly buys 25k and pays only 5k, leaving ~20k..25k debt
    txs = [
        ParsedTransaction(
            line_index=1,
            page_number=1,
            tx_date=date(2026, 1, 1),
            title="Satış Faturası",
            raw_description="Satış Faturası",
            category=TransactionCategory.SATIS_FATURASI,
            debit=Decimal("25000.00"),
            credit=Decimal("0.00"),
            running_balance=Decimal("25000.00"),
        ),
        ParsedTransaction(
            line_index=2,
            page_number=1,
            tx_date=date(2026, 1, 5),
            title="Müşteriden Tahsilat",
            raw_description="Müşteriden Tahsilat",
            category=TransactionCategory.TAHSILAT,
            debit=Decimal("0.00"),
            credit=Decimal("5000.00"),
            running_balance=Decimal("20000.00"),
        ),
        ParsedTransaction(
            line_index=3,
            page_number=1,
            tx_date=date(2026, 2, 1),
            title="Satış Faturası",
            raw_description="Satış Faturası",
            category=TransactionCategory.SATIS_FATURASI,
            debit=Decimal("10000.00"),
            credit=Decimal("0.00"),
            running_balance=Decimal("30000.00"),
        ),
        ParsedTransaction(
            line_index=4,
            page_number=1,
            tx_date=date(2026, 2, 5),
            title="Müşteriden Tahsilat",
            raw_description="Müşteriden Tahsilat",
            category=TransactionCategory.TAHSILAT,
            debit=Decimal("0.00"),
            credit=Decimal("5000.00"),
            running_balance=Decimal("25000.00"),
        ),
        ParsedTransaction(
            line_index=5,
            page_number=1,
            tx_date=date(2026, 3, 1),
            title="Satış Faturası",
            raw_description="Satış Faturası",
            category=TransactionCategory.SATIS_FATURASI,
            debit=Decimal("5000.00"),
            credit=Decimal("0.00"),
            running_balance=Decimal("30000.00"),
        ),
        ParsedTransaction(
            line_index=6,
            page_number=1,
            tx_date=date(2026, 3, 5),
            title="Müşteriden Tahsilat",
            raw_description="Müşteriden Tahsilat",
            category=TransactionCategory.TAHSILAT,
            debit=Decimal("0.00"),
            credit=Decimal("5000.00"),
            running_balance=Decimal("25000.00"),
        ),
    ]
    st = ParsedStatement(
        customer_name="Sinsi Borçlanan",
        page_count=1,
        source_hash="sneaky",
        transactions=txs,
        reconciliation=ReconciliationReport(
            passed=True,
            computed_total_debit=Decimal("40000.00"),
            computed_total_credit=Decimal("15000.00"),
            computed_closing_balance=Decimal("25000.00"),
        ),
    )
    as_of = date(2026, 3, 10)
    fifo = compute_fifo_analysis(txs, as_of_date=as_of)
    stats = compute_statement_statistics(st, as_of_date=as_of)
    assert stats.birakilan_borc_medyani == Decimal("25000.00")
    assert stats.ortalama_odeme_bakiye_orani is not None
    assert stats.ortalama_odeme_bakiye_orani < Decimal("30.00")

    score = compute_customer_score(st, fifo, stats)
    assert any("Sinsi borçlanma eğilimi" in w for w in score.warnings)


def test_average_payment_day_measures_time_to_pay_not_payment_frequency():
    # Buys every 46 days and always pays within 7 days: payments are 46 days apart,
    # but the customer clears the debt in a week.
    txs, i = [], 1
    for k in range(6):
        d = date(2026, 1, 1) + timedelta(days=46 * k)
        for is_debit in (True, False):
            txs.append(
                ParsedTransaction(
                    line_index=i,
                    page_number=1,
                    tx_date=d if is_debit else d + timedelta(days=7),
                    title="Satış Faturası" if is_debit else "Müşteriden Tahsilat",
                    raw_description="",
                    category=TransactionCategory.SATIS_FATURASI if is_debit else TransactionCategory.TAHSILAT,
                    debit=Decimal("10000") if is_debit else Decimal("0"),
                    credit=Decimal("0") if is_debit else Decimal("10000"),
                    running_balance=Decimal("0"),
                )
            )
            i += 1
    st = ParsedStatement(
        customer_name="Hızlı Ödeyen",
        page_count=1,
        source_hash="fast",
        transactions=txs,
        reconciliation=ReconciliationReport(passed=True),
    )
    stats = compute_statement_statistics(st, as_of_date=date(2026, 12, 21))
    assert stats.ortalama_odeme_sikligi_gun == Decimal("46.00")  # frequency (old, misleading)
    assert stats.ortalama_odeme_gunu == Decimal("7.00")  # actual average days to pay


def test_ortalama_odeme_gunu_counts_open_balance_at_its_age():
    """21.10 alış 175.025, 15.12 ödeme 30.000, bugün 20.12 → ≈59,1 gün (349,9 değil)."""
    txs = [
        ParsedTransaction(
            line_index=1, page_number=1, tx_date=date(2026, 10, 21), title="Satış Faturası",
            raw_description="", category=TransactionCategory.SATIS_FATURASI,
            debit=Decimal("175025"), credit=Decimal("0"), running_balance=Decimal("175025"),
        ),
        ParsedTransaction(
            line_index=2, page_number=1, tx_date=date(2026, 12, 15), title="Müşteriden Tahsilat",
            raw_description="", category=TransactionCategory.TAHSILAT,
            debit=Decimal("0"), credit=Decimal("30000"), running_balance=Decimal("145025"),
        ),
    ]
    st = ParsedStatement(
        customer_name="Nesa", page_count=1, source_hash="nesa", transactions=txs,
        reconciliation=ReconciliationReport(passed=True),
    )
    stats = compute_statement_statistics(st, as_of_date=date(2026, 12, 20))
    assert stats.ortalama_odeme_gunu == Decimal("59.14")
