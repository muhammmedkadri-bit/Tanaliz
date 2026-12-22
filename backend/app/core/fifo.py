from __future__ import annotations

from collections import defaultdict, deque
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from statistics import median
from typing import Optional

from .models import (
    AgingBucket,
    FifoAllocation,
    FifoAnalysis,
    OpenDebtLot,
    ParsedStatement,
    ParsedTransaction,
    StatementStatistics,
    TransactionCategory,
)

TWO_PLACES = Decimal("0.01")
ZERO = Decimal("0.00")
# Bu tutara kadar kalan kuruş farkı "borç sıfırlandı" sayılır
SETTLED_TOLERANCE = Decimal("1.00")


@dataclass
class _WorkingLot:
    line_index: int
    tx_date: date
    title: str
    category: TransactionCategory
    original_amount: Decimal
    remaining_amount: Decimal


@dataclass
class _AdvanceCreditLot:
    line_index: int
    tx_date: date
    title: str
    remaining_amount: Decimal


def _is_real_payment(tx: ParsedTransaction) -> bool:
    """Gerçek ödeme: tahsilat veya alış faturası. İskonto, iade ve garanti sayılmaz."""
    if tx.credit <= ZERO:
        return False
    if tx.category == TransactionCategory.TAHSILAT:
        return True
    if tx.category == TransactionCategory.ALIS_IADE_FIS:
        text = " ".join([tx.title, tx.raw_description, *tx.items_text])
        text = text.replace("İ", "i").replace("I", "ı").lower()
        return "garanti" not in text and "iade" not in text
    return False


def _q2(val: Decimal) -> Decimal:
    return val.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def compute_fifo_analysis(
    transactions: list[ParsedTransaction],
    as_of_date: date,
    opening_balance: Decimal = ZERO,
    opening_date: Optional[date] = None,
) -> FifoAnalysis:
    """Run deterministic FIFO matching over chronological ledger entries."""
    ordered = sorted(transactions, key=lambda t: (t.tx_date, t.line_index))
    open_debits: deque[_WorkingLot] = deque()
    advance_credits: deque[_AdvanceCreditLot] = deque()
    allocations: list[FifoAllocation] = []

    total_debit = ZERO
    total_credit = ZERO

    effective_opening_date = opening_date or (
        ordered[0].tx_date if ordered else as_of_date
    )

    if opening_balance > ZERO:
        total_debit += opening_balance
        open_debits.append(
            _WorkingLot(
                line_index=0,
                tx_date=effective_opening_date,
                title="Önceki Dönem Devir Borç",
                category=TransactionCategory.ODEME_AKTARIM,
                original_amount=opening_balance,
                remaining_amount=opening_balance,
            )
        )
    elif opening_balance < ZERO:
        adv = abs(opening_balance)
        total_credit += adv
        advance_credits.append(
            _AdvanceCreditLot(
                line_index=0,
                tx_date=effective_opening_date,
                title="Önceki Dönem Devir Alacak",
                remaining_amount=adv,
            )
        )

    for tx in ordered:
        if tx.debit > ZERO:
            total_debit += tx.debit
            remaining_debit = tx.debit

            # Consume any pre-existing advance credits first (0 delay days)
            while remaining_debit > ZERO and advance_credits:
                adv = advance_credits[0]
                matched = min(remaining_debit, adv.remaining_amount)
                allocations.append(
                    FifoAllocation(
                        debit_line_index=tx.line_index,
                        credit_line_index=adv.line_index,
                        debit_date=tx.tx_date,
                        credit_date=adv.tx_date,
                        debit_title=tx.title,
                        credit_title=adv.title,
                        amount=matched,
                        days_to_close=0,
                    )
                )
                remaining_debit -= matched
                adv.remaining_amount -= matched
                if adv.remaining_amount == ZERO:
                    advance_credits.popleft()

            if remaining_debit > ZERO:
                open_debits.append(
                    _WorkingLot(
                        line_index=tx.line_index,
                        tx_date=tx.tx_date,
                        title=tx.title,
                        category=tx.category,
                        original_amount=tx.debit,
                        remaining_amount=remaining_debit,
                    )
                )

        if tx.credit > ZERO:
            total_credit += tx.credit
            remaining_credit = tx.credit

            while remaining_credit > ZERO and open_debits:
                lot = open_debits[0]
                matched = min(remaining_credit, lot.remaining_amount)
                days = max(0, (tx.tx_date - lot.tx_date).days)
                allocations.append(
                    FifoAllocation(
                        debit_line_index=lot.line_index,
                        credit_line_index=tx.line_index,
                        debit_date=lot.tx_date,
                        credit_date=tx.tx_date,
                        debit_title=lot.title,
                        credit_title=tx.title,
                        amount=matched,
                        days_to_close=days,
                    )
                )
                remaining_credit -= matched
                lot.remaining_amount -= matched
                if lot.remaining_amount == ZERO:
                    open_debits.popleft()

            if remaining_credit > ZERO:
                advance_credits.append(
                    _AdvanceCreditLot(
                        line_index=tx.line_index,
                        tx_date=tx.tx_date,
                        title=tx.title,
                        remaining_amount=remaining_credit,
                    )
                )

    closed_debt_amount = sum((a.amount for a in allocations), ZERO)
    open_debt_amount = sum((l.remaining_amount for l in open_debits), ZERO)
    unapplied_credit = sum((c.remaining_amount for c in advance_credits), ZERO)
    net_balance = total_debit - total_credit

    weighted_closure_num = sum(
        (a.amount * Decimal(a.days_to_close) for a in allocations), ZERO
    )
    weighted_avg_closure_days: Optional[Decimal] = (
        _q2(weighted_closure_num / closed_debt_amount)
        if closed_debt_amount > ZERO
        else None
    )
    max_closure_days: Optional[int] = (
        max((a.days_to_close for a in allocations), default=None)
    )

    open_lots: list[OpenDebtLot] = []
    bucket_totals = {
        "0-15 gün": ZERO,
        "16-30 gün": ZERO,
        "31-60 gün": ZERO,
        "61-90 gün": ZERO,
        "90+ gün": ZERO,
    }
    weighted_open_num = ZERO
    oldest_open_age = 0

    for lot in open_debits:
        age = max(0, (as_of_date - lot.tx_date).days)
        oldest_open_age = max(oldest_open_age, age)
        weighted_open_num += lot.remaining_amount * Decimal(age)
        open_lots.append(
            OpenDebtLot(
                line_index=lot.line_index,
                tx_date=lot.tx_date,
                title=lot.title,
                category=lot.category,
                original_amount=lot.original_amount,
                remaining_amount=lot.remaining_amount,
                age_days=age,
            )
        )
        if age <= 15:
            bucket_totals["0-15 gün"] += lot.remaining_amount
        elif age <= 30:
            bucket_totals["16-30 gün"] += lot.remaining_amount
        elif age <= 60:
            bucket_totals["31-60 gün"] += lot.remaining_amount
        elif age <= 90:
            bucket_totals["61-90 gün"] += lot.remaining_amount
        else:
            bucket_totals["90+ gün"] += lot.remaining_amount

    weighted_avg_open_age = (
        _q2(weighted_open_num / open_debt_amount)
        if open_debt_amount > ZERO
        else ZERO
    )

    total_tracked_debt = closed_debt_amount + open_debt_amount
    blended_debt_days = (
        _q2((weighted_closure_num + weighted_open_num) / total_tracked_debt)
        if total_tracked_debt > ZERO
        else ZERO
    )

    aging_buckets = [
        AgingBucket(
            label=label,
            amount=amount,
            percentage=(
                _q2((amount / open_debt_amount) * Decimal("100"))
                if open_debt_amount > ZERO
                else ZERO
            ),
        )
        for label, amount in bucket_totals.items()
    ]

    return FifoAnalysis(
        as_of_date=as_of_date,
        total_debit=total_debit,
        total_credit=total_credit,
        net_balance=net_balance,
        unapplied_credit=unapplied_credit,
        closed_debt_amount=closed_debt_amount,
        open_debt_amount=open_debt_amount,
        weighted_avg_closure_days=weighted_avg_closure_days,
        max_closure_days=max_closure_days,
        weighted_avg_open_age_days=weighted_avg_open_age,
        oldest_open_age_days=oldest_open_age,
        blended_debt_days=blended_debt_days,
        allocations=allocations,
        open_lots=open_lots,
        aging_buckets=aging_buckets,
    )


def compute_statement_statistics(
    statement: ParsedStatement,
    as_of_date: date,
) -> StatementStatistics:
    """Compute categorized revenue, collection, return, and activity metrics."""
    satis_tutari = ZERO
    satis_adedi = 0
    odeme_tutari = ZERO
    odeme_adedi = 0
    tahsilat_tutari = ZERO
    tahsilat_adedi = 0
    iskonto_tutari = ZERO
    iskonto_adedi = 0
    fis_alacak_tutari = ZERO
    fis_alacak_adedi = 0
    diger_borc = ZERO
    diger_alacak = ZERO

    active_months: set[tuple[int, int]] = set()
    last_tx_date: Optional[date] = None
    last_sale_date: Optional[date] = None
    last_collection_date: Optional[date] = None
    last_payment_date: Optional[date] = None
    payment_dates: set[date] = set()

    ordered_txs = sorted(statement.transactions, key=lambda t: (t.tx_date, t.line_index))
    opening_balance = statement.reconciliation.opening_balance
    running_bal = opening_balance
    tepe_borc = max(ZERO, opening_balance)
    end_of_day_balances: dict[date, Decimal] = {}
    if opening_balance != ZERO and statement.period_start is not None:
        if not ordered_txs or statement.period_start < ordered_txs[0].tx_date:
            end_of_day_balances[statement.period_start] = opening_balance

    for tx in ordered_txs:
        active_months.add((tx.tx_date.year, tx.tx_date.month))
        running_bal += tx.debit - tx.credit
        if running_bal > tepe_borc:
            tepe_borc = running_bal
        end_of_day_balances[tx.tx_date] = running_bal

        if last_tx_date is None or tx.tx_date > last_tx_date:
            last_tx_date = tx.tx_date
        if tx.credit > ZERO:
            payment_dates.add(tx.tx_date)
            if last_payment_date is None or tx.tx_date > last_payment_date:
                last_payment_date = tx.tx_date

        if tx.category == TransactionCategory.SATIS_FATURASI:
            satis_tutari += tx.debit
            if tx.debit > ZERO:
                satis_adedi += 1
                if last_sale_date is None or tx.tx_date > last_sale_date:
                    last_sale_date = tx.tx_date
        elif tx.category == TransactionCategory.ODEME_AKTARIM:
            odeme_tutari += tx.debit
            if tx.debit > ZERO:
                odeme_adedi += 1
        elif tx.category == TransactionCategory.TAHSILAT:
            tahsilat_tutari += tx.credit
            if tx.credit > ZERO:
                tahsilat_adedi += 1
                if last_collection_date is None or tx.tx_date > last_collection_date:
                    last_collection_date = tx.tx_date
        elif tx.category == TransactionCategory.ISKONTO:
            iskonto_tutari += tx.credit
            if tx.credit > ZERO:
                iskonto_adedi += 1
        elif tx.category == TransactionCategory.ALIS_IADE_FIS:
            if tx.credit > ZERO:
                fis_alacak_tutari += tx.credit
                fis_alacak_adedi += 1
            elif tx.debit > ZERO:
                diger_borc += tx.debit
        elif tx.category == TransactionCategory.DIGER_BORC:
            diger_borc += tx.debit
        elif tx.category == TransactionCategory.DIGER_ALACAK:
            diger_alacak += tx.credit

    total_debit = statement.reconciliation.computed_total_debit + max(
        ZERO, statement.reconciliation.opening_balance
    )
    total_credit = statement.reconciliation.computed_total_credit + abs(
        min(ZERO, statement.reconciliation.opening_balance)
    )

    brut_kapatma = (
        _q2((total_credit / total_debit) * Decimal("100"))
        if total_debit > ZERO
        else Decimal("100.00")
    )

    # Net collectible base: all debit obligations minus returns/discounts
    net_collectible_base = (
        satis_tutari + odeme_tutari + diger_borc - fis_alacak_tutari - iskonto_tutari
    )
    if net_collectible_base > ZERO:
        net_tahsilat_orani = _q2(
            ((tahsilat_tutari + diger_alacak) / net_collectible_base) * Decimal("100")
        )
    elif tahsilat_tutari > ZERO:
        net_tahsilat_orani = Decimal("100.00")
    else:
        net_tahsilat_orani = ZERO

    ortalama_fatura = (
        _q2(satis_tutari / Decimal(satis_adedi)) if satis_adedi > 0 else ZERO
    )
    ortalama_tahsilat = (
        _q2(tahsilat_tutari / Decimal(tahsilat_adedi)) if tahsilat_adedi > 0 else ZERO
    )
    son_tahsilat_gun = (
        max(0, (as_of_date - last_collection_date).days)
        if last_collection_date is not None
        else None
    )
    # Borçsuz geçen süre gecikme değildir: bakiye sıfırlandıktan sonra yeni borç
    # oluştuysa sayaç son ödemeden değil, o borcun başladığı günden işler.
    debt_start: Optional[date] = None
    if opening_balance > SETTLED_TOLERANCE:
        debt_start = statement.period_start or (ordered_txs[0].tx_date if ordered_txs else None)
    for d in sorted(end_of_day_balances):
        if end_of_day_balances[d] <= SETTLED_TOLERANCE:
            debt_start = None
        elif debt_start is None:
            debt_start = d
    yeni_borc_baslangici = (
        debt_start
        if debt_start is not None
        and last_payment_date is not None
        and debt_start > last_payment_date
        else None
    )
    sayac_baslangici = yeni_borc_baslangici or last_payment_date
    son_odeme_gun = (
        max(0, (as_of_date - sayac_baslangici).days)
        if sayac_baslangici is not None
        else None
    )

    if end_of_day_balances:
        sorted_bal_dates = sorted(end_of_day_balances.keys())
        weighted_bal_sum = ZERO
        total_span_days = 0
        for idx, d in enumerate(sorted_bal_dates):
            pos_bal = max(ZERO, end_of_day_balances[d])
            if idx + 1 < len(sorted_bal_dates):
                seg_days = max(0, (sorted_bal_dates[idx + 1] - d).days)
            else:
                end_ref = max(as_of_date, d)
                seg_days = max(1, (end_ref - d).days + 1)
            weighted_bal_sum += pos_bal * Decimal(seg_days)
            total_span_days += seg_days
        ortalama_borc = (
            _q2(weighted_bal_sum / Decimal(total_span_days))
            if total_span_days > 0
            else ZERO
        )
    else:
        ortalama_borc = ZERO
        total_span_days = 0

    # Ortalama ödeme günü: her satış lirasının ödenmesi kaç gün sürdü? (tutar ağırlıklı)
    # Ödenen kısım alıştan ödemeye geçen günle, hâlâ açık kısım bugünkü yaşıyla sayılır.
    # Örn. 21.10'da 175.025 ₺ alış, 15.12'de 30.000 ₺ ödeme, bugün 20.12:
    # (30.000 × 55 + 145.025 × 60) ÷ 175.025 ≈ 59,1 gün.
    if ordered_txs or statement.reconciliation.opening_balance:
        _fifo = compute_fifo_analysis(
            statement.transactions,
            as_of_date=as_of_date,
            opening_balance=statement.reconciliation.opening_balance,
            opening_date=statement.period_start,
        )
        _tracked = _fifo.closed_debt_amount + _fifo.open_debt_amount
        ortalama_odeme_gunu: Optional[Decimal] = (
            _fifo.blended_debt_days if _tracked > ZERO else None
        )
    else:
        ortalama_odeme_gunu = None

    sorted_payment_dates = sorted(payment_dates)
    odeme_gun_sayisi = len(sorted_payment_dates)
    if odeme_gun_sayisi >= 2:
        payment_span_days = (sorted_payment_dates[-1] - sorted_payment_dates[0]).days
        ortalama_odeme_sikligi: Optional[Decimal] = _q2(
            Decimal(payment_span_days) / Decimal(odeme_gun_sayisi - 1)
        )
    else:
        ortalama_odeme_sikligi = None

    # Post-payment remaining balance (where customer leaves debt) & payment coverage ratio
    txs_by_date: dict[date, list[ParsedTransaction]] = defaultdict(list)
    for tx in ordered_txs:
        txs_by_date[tx.tx_date].append(tx)

    post_payment_balances: list[Decimal] = []
    payment_coverage_ratios: list[Decimal] = []
    sim_bal = opening_balance
    for d in sorted(txs_by_date.keys()):
        day_txs = txs_by_date[d]
        day_debit = sum((t.debit for t in day_txs), ZERO)
        day_credit = sum((t.credit for t in day_txs), ZERO)
        day_real_credit = sum(
            (t.credit for t in day_txs if t.category != TransactionCategory.ISKONTO),
            ZERO,
        )
        pre_pay_bal = sim_bal + day_debit
        post_day_bal = pre_pay_bal - day_credit
        if day_real_credit > ZERO:
            post_payment_balances.append(max(ZERO, post_day_bal))
            if pre_pay_bal > ZERO:
                cov_ratio = min(Decimal("1.0"), day_real_credit / pre_pay_bal) * Decimal("100")
                payment_coverage_ratios.append(cov_ratio)
        sim_bal = post_day_bal

    if post_payment_balances:
        birakilan_borc_medyani = _q2(Decimal(str(median([float(x) for x in post_payment_balances]))))
        birakilan_borc_ortalamasi = _q2(
            sum(post_payment_balances, ZERO) / Decimal(len(post_payment_balances))
        )
    else:
        birakilan_borc_medyani = ortalama_borc
        birakilan_borc_ortalamasi = ortalama_borc

    ortalama_odeme_bakiye_orani: Optional[Decimal] = (
        _q2(sum(payment_coverage_ratios, ZERO) / Decimal(len(payment_coverage_ratios)))
        if payment_coverage_ratios
        else None
    )

    return StatementStatistics(
        satis_faturasi_tutari=satis_tutari,
        satis_faturasi_adedi=satis_adedi,
        odeme_aktarim_tutari=odeme_tutari,
        odeme_aktarim_adedi=odeme_adedi,
        tahsilat_tutari=tahsilat_tutari,
        tahsilat_adedi=tahsilat_adedi,
        toplam_odenen=total_credit,
        iskonto_tutari=iskonto_tutari,
        iskonto_adedi=iskonto_adedi,
        alis_iade_fis_tutari=fis_alacak_tutari,
        alis_iade_fis_adedi=fis_alacak_adedi,
        brut_borc_kapatma_orani=brut_kapatma,
        net_tahsilat_orani=net_tahsilat_orani,
        ortalama_fatura_tutari=ortalama_fatura,
        ortalama_tahsilat_tutari=ortalama_tahsilat,
        aktif_ay_sayisi=len(active_months),
        son_islem_tarihi=last_tx_date,
        son_satis_tarihi=last_sale_date,
        son_tahsilat_tarihi=last_collection_date,
        son_odeme_tarihi=last_payment_date,
        son_tahsilattan_gecen_gun=son_tahsilat_gun,
        son_odemeden_gecen_gun=son_odeme_gun,
        yeni_borc_baslangici=yeni_borc_baslangici,
        ortalama_borc_bakiyesi=ortalama_borc,
        birakilan_borc_medyani=birakilan_borc_medyani,
        birakilan_borc_ortalamasi=birakilan_borc_ortalamasi,
        tepe_borc_bakiyesi=tepe_borc,
        ortalama_odeme_sikligi_gun=ortalama_odeme_sikligi,
        ortalama_odeme_gunu=ortalama_odeme_gunu,
        ortalama_odeme_bakiye_orani=ortalama_odeme_bakiye_orani,
        odeme_gun_sayisi=odeme_gun_sayisi,
    )
