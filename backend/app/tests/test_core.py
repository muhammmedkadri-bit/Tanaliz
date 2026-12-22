from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from app.core.fifo import compute_fifo_analysis, compute_statement_statistics
from app.core.models import (
    ParsedStatement,
    ParsedTransaction,
    ReconciliationReport,
    TransactionCategory,
)
from app.core.vkn import is_placeholder_vkn
from app.core.scoring import compute_customer_score



def _stats(moves, as_of):
    """moves: (tarih, borç, alacak)"""
    txs, bal = [], Decimal("0")
    for i, (d, debit, credit) in enumerate(moves, start=1):
        debit, credit = Decimal(debit), Decimal(credit)
        bal += debit - credit
        txs.append(
            ParsedTransaction(
                line_index=i, page_number=1, tx_date=d, title="x", raw_description="x",
                category=TransactionCategory.SATIS_FATURASI if debit else TransactionCategory.TAHSILAT,
                debit=debit, credit=credit, running_balance=bal,
            )
        )
    total_d = sum((t.debit for t in txs), Decimal("0"))
    total_c = sum((t.credit for t in txs), Decimal("0"))
    st = ParsedStatement(
        customer_name="X", page_count=1, source_hash="x", transactions=txs, period_start=txs[0].tx_date, period_end=txs[-1].tx_date,
        reconciliation=ReconciliationReport(
            opening_balance=Decimal("0"), computed_total_debit=total_d, computed_total_credit=total_c,
            computed_closing_balance=bal, passed=True,
        ),
    )
    return compute_statement_statistics(st, as_of)


def test_overdue_counter_restarts_after_balance_is_settled():
    today = date(2026, 12, 22)
    old = [(date(2025, 12, 26), "50000", "0"), (date(2026, 2, 13), "0", "50000")]
    # Borcu sıfırladı, dün yeni mal aldı
    s = _stats(old + [(date(2026, 12, 21), "9700", "0")], today)
    assert s.son_odemeden_gecen_gun == 1 and s.yeni_borc_baslangici == date(2026, 12, 21)
    assert s.son_odeme_tarihi == date(2026, 2, 13)
    assert s.son_tahsilattan_gecen_gun == 312  # puanın kullandığı alan değişmedi
    # Sonraki alışlar sayacı sıfırlamaz: ilk alıştan işler
    s = _stats(old + [(date(2026, 11, 1), "100", "0"), (date(2026, 12, 21), "9700", "0")], today)
    assert s.son_odemeden_gecen_gun == 51
    # Kuruş farkı kalmışsa da sıfırlanmış sayılır
    s = _stats([old[0], (date(2026, 2, 13), "0", "49999.50"), (date(2026, 12, 21), "9700", "0")], today)
    assert s.son_odemeden_gecen_gun == 1
    # Fazla ödeme (avans) sonrası alış
    s = _stats([old[0], (date(2026, 2, 13), "0", "51000"), (date(2026, 12, 21), "9700", "0")], today)
    assert s.son_odemeden_gecen_gun == 1


def test_overdue_counter_keeps_running_while_debt_is_open():
    today = date(2026, 12, 22)
    s = _stats(
        [(date(2025, 12, 26), "50000", "0"), (date(2026, 2, 13), "0", "40000"), (date(2026, 12, 21), "9700", "0")],
        today,
    )
    assert s.son_odemeden_gecen_gun == 312 and s.yeni_borc_baslangici is None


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


def test_placeholder_vkn_detection():
    assert is_placeholder_vkn("11111111111") is True
    assert is_placeholder_vkn("12789073052") is False
