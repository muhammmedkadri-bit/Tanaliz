from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP
from typing import Optional

from .models import (
    FifoAnalysis,
    ParsedStatement,
    ScoreComponent,
    ScoreResult,
    StatementStatistics,
)

ZERO = Decimal("0.00")
TWO_PLACES = Decimal("0.01")


def _q2(val: Decimal) -> Decimal:
    return val.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def _piecewise_linear(
    value: float, breakpoints: list[tuple[float, float]]
) -> float:
    """Evaluate a decreasing/piecewise linear curve given sorted (x, y) pairs."""
    if value <= breakpoints[0][0]:
        return breakpoints[0][1]
    for i in range(1, len(breakpoints)):
        x0, y0 = breakpoints[i - 1]
        x1, y1 = breakpoints[i]
        if value <= x1:
            ratio = (value - x0) / (x1 - x0)
            return y0 + ratio * (y1 - y0)
    return breakpoints[-1][1]


def compute_customer_score(
    statement: ParsedStatement,
    fifo: FifoAnalysis,
    stats: StatementStatistics,
    credit_limit: Optional[Decimal] = None,
) -> ScoreResult:
    """Compute a transparent 0-10 customer reliability score and risk status."""
    warnings: list[str] = []
    if not statement.reconciliation.passed:
        warnings.append(
            "DİKKAT: PDF bakiye mutabakatı başarısız; skor güvenilir değil."
        )

    tx_count = len(statement.transactions)
    debit_events = stats.satis_faturasi_adedi + stats.odeme_aktarim_adedi
    if tx_count < 3 or debit_events < 2:
        data_confidence = "YETERSIZ"
        warnings.append(
            f"Hareket sayısı az ({tx_count} işlem); puan geçici/ön gösterim niteliğindedir."
        )
    elif tx_count < 8:
        data_confidence = "ORTA"
    else:
        data_confidence = "YUKSEK"

    # 1. Borç Eritme Hızı & Açık Bakiye Yaşı (35 pts)
    blended_days = float(fifo.blended_debt_days)
    speed_factor = _piecewise_linear(
        blended_days,
        [
            (7.0, 1.00),
            (15.0, 0.90),
            (30.0, 0.72),
            (45.0, 0.52),
            (60.0, 0.35),
            (90.0, 0.15),
            (180.0, 0.00),
        ],
    )
    blended_pts = Decimal(str(24.5 * speed_factor))

    if fifo.open_debt_amount == ZERO:
        aging_factor = 1.0
    else:
        aging_factor = _piecewise_linear(
            float(fifo.oldest_open_age_days),
            [
                (15.0, 1.00),
                (30.0, 0.85),
                (60.0, 0.60),
                (90.0, 0.35),
                (180.0, 0.10),
                (365.0, 0.00),
            ],
        )
    aging_pts = Decimal(str(10.5 * aging_factor))
    speed_total_pts = _q2(blended_pts + aging_pts)

    avg_closed_str = (
        f"{fifo.weighted_avg_closure_days} gün"
        if fifo.weighted_avg_closure_days is not None
        else "kapanan borç yok"
    )
    speed_expl = (
        f"Efektif borç eritme süresi: {fifo.blended_debt_days} gün "
        f"(kapanan ort: {avg_closed_str}, en eski açık borç: {fifo.oldest_open_age_days} gün)."
    )

    # 2. Tahsilat / Borç Oranı (30 pts)
    if fifo.total_debit > ZERO:
        coll_ratio = min(Decimal("1.0"), fifo.total_credit / fifo.total_debit)
    else:
        coll_ratio = Decimal("1.0")
    ratio_pts = _q2(coll_ratio * Decimal("30.0"))
    ratio_expl = (
        f"Toplam alacak / toplam borç oranı: %{stats.brut_borc_kapatma_orani} "
        f"({fifo.total_credit:,.2f} / {fifo.total_debit:,.2f} {statement.currency})."
    )

    # 3. Ödeme Düzenliliği, Güncellik & Ödeme Gücü (15 pts = 5 + 5 + 5)
    credit_events = stats.tahsilat_adedi + stats.iskonto_adedi + stats.alis_iade_fis_adedi
    if fifo.open_debt_amount == ZERO and credit_events > 0:
        freq_pts = Decimal("5.00")
        recency_pts = Decimal("5.00")
        power_pts = Decimal("5.00")
        reg_expl = "Açık borç yok; tüm dönem borçları kapatılmış."
    else:
        freq_ratio = min(1.0, credit_events / max(1, debit_events))
        freq_pts = Decimal(str(5.0 * freq_ratio))
        if stats.son_tahsilattan_gecen_gun is None:
            recency_factor = 0.0
            recency_note = "hiç tahsilat kaydı yok"
        else:
            recency_factor = _piecewise_linear(
                float(stats.son_tahsilattan_gecen_gun),
                [
                    (15.0, 1.00),
                    (30.0, 0.80),
                    (60.0, 0.47),
                    (90.0, 0.20),
                    (180.0, 0.00),
                ],
            )
            recency_note = f"son tahsilattan {stats.son_tahsilattan_gecen_gun} gün geçmiş"
        recency_pts = Decimal(str(5.0 * recency_factor))

        if stats.ortalama_odeme_bakiye_orani is not None:
            cov_float = float(stats.ortalama_odeme_bakiye_orani)
            power_factor = _piecewise_linear(
                cov_float,
                [
                    (5.0, 0.00),
                    (15.0, 0.20),
                    (30.0, 0.60),
                    (50.0, 1.00),
                ],
            )
            power_note = f"ödeme gücü ort. %{stats.ortalama_odeme_bakiye_orani}"
        else:
            power_factor = 0.0
            power_note = "ödeme gücü hesaplanamadı"
        # Scale payment power by recency so 180+ day dormant debtors don't get full marks from old payments
        power_pts = Decimal(str(5.0 * power_factor * (0.35 + 0.65 * recency_factor)))
        reg_expl = (
            f"{credit_events} alacak / {debit_events} borç hareketi; "
            f"{recency_note}; {power_note}."
        )
    regularity_pts = _q2(freq_pts + recency_pts + power_pts)

    # 4. İşlem Hacmi & İlişki Derinliği (5 pts — intentionally low weight)
    count_pts = min(2.5, (tx_count / 10.0) * 2.5)
    vol = float(stats.satis_faturasi_tutari)
    if vol >= 100000:
        vol_pts = 2.5
    elif vol >= 50000:
        vol_pts = 2.0
    elif vol >= 10000:
        vol_pts = 1.5
    elif vol > 0:
        vol_pts = 1.0
    else:
        vol_pts = 0.0
    volume_pts = _q2(Decimal(str(count_pts + vol_pts)))
    volume_expl = (
        f"{tx_count} işlem, {stats.satis_faturasi_tutari:,.2f} {statement.currency} satış hacmi "
        "(skora etkisi %5 ile sınırlandırıldı)."
    )

    # 5. Kredi Risk Limiti Uyumu (15 pts)
    components = [
        ScoreComponent(
            key="borc_eritme_hizi",
            label="Borç Eritme Hızı ve Açık Bakiye Yaşı",
            weight_points=Decimal("35.00"),
            earned_points=speed_total_pts,
            explanation=speed_expl,
        ),
        ScoreComponent(
            key="tahsilat_orani",
            label="Tahsilat / Borç Kapatma Oranı",
            weight_points=Decimal("30.00"),
            earned_points=ratio_pts,
            explanation=ratio_expl,
        ),
        ScoreComponent(
            key="odeme_duzenliligi",
            label="Ödeme Düzenliliği ve Güncellik",
            weight_points=Decimal("15.00"),
            earned_points=regularity_pts,
            explanation=reg_expl,
        ),
        ScoreComponent(
            key="islem_hacmi",
            label="İşlem Hacmi ve Çalışma Geçmişi",
            weight_points=Decimal("5.00"),
            earned_points=volume_pts,
            explanation=volume_expl,
        ),
    ]

    earned_85 = speed_total_pts + ratio_pts + regularity_pts + volume_pts

    utilization_pct: Optional[Decimal] = None
    if credit_limit is not None and credit_limit > ZERO:
        open_bal = max(ZERO, fifo.net_balance)
        utilization_pct = _q2((open_bal / credit_limit) * Decimal("100"))
        util_float = float(utilization_pct)
        if util_float > 100.0:
            limit_status = "ASILDI"
            warnings.append(
                f"Kredi risk limiti aşıldı: %{utilization_pct} kullanım "
                f"({open_bal:,.2f} / {credit_limit:,.2f} {statement.currency})."
            )
        elif util_float >= 80.0:
            limit_status = "UYARI"
            warnings.append(
                f"Kredi risk limiti kritik seviyede: %{utilization_pct} kullanım."
            )
        else:
            limit_status = "NORMAL"

        limit_factor = _piecewise_linear(
            util_float,
            [
                (50.0, 1.00),
                (80.0, 0.73),
                (100.0, 0.40),
                (125.0, 0.00),
            ],
        )
        limit_pts = _q2(Decimal(str(15.0 * limit_factor)))
        limit_expl = (
            f"Risk limiti kullanımı: %{utilization_pct} "
            f"({open_bal:,.2f} / {credit_limit:,.2f} {statement.currency})."
        )
        components.insert(
            3,
            ScoreComponent(
                key="risk_limiti",
                label="Kredi Risk Limiti Uyumu",
                weight_points=Decimal("15.00"),
                earned_points=limit_pts,
                explanation=limit_expl,
            ),
        )
        raw_100 = _q2(earned_85 + limit_pts)
    else:
        limit_status = "TANIMSIZ"
        warnings.append(
            "Müşteri için kredi risk limiti tanımlanmadığından skor 85 puan üzerinden normalize edildi."
        )
        raw_100 = _q2((earned_85 / Decimal("85.00")) * Decimal("100.00"))
        components.insert(
            3,
            ScoreComponent(
                key="risk_limiti",
                label="Kredi Risk Limiti Uyumu",
                weight_points=Decimal("0.00"),
                earned_points=ZERO,
                explanation="Limit tanımlanmadı (skordan düşülmedi, diğer kriterler normalize edildi).",
            ),
        )

    if (
        fifo.net_balance > ZERO
        and stats.ortalama_odeme_bakiye_orani is not None
        and stats.ortalama_odeme_bakiye_orani < Decimal("30.00")
    ):
        cov_pct = float(stats.ortalama_odeme_bakiye_orani)
        # Proportional penalty: 0 pts at 30%, up to 10 raw pts (1.00/10) at 0%
        sinsi_penalty = _q2(Decimal(str(((30.0 - cov_pct) / 30.0) * 10.0)))
        raw_100 = max(ZERO, _q2(raw_100 - sinsi_penalty))
        warnings.append(
            f"Sinsi borçlanma eğilimi: Ödemeler ortalama %{stats.ortalama_odeme_bakiye_orani} "
            f"bakiye kapatıyor (eşik: %30; -{sinsi_penalty / Decimal('10'):.2f} puan)."
        )

    score_10 = _q2(raw_100 / Decimal("10.0"))
    score_10 = max(ZERO, min(Decimal("10.00"), score_10))

    if score_10 >= Decimal("8.50"):
        grade = "A"
    elif score_10 >= Decimal("7.00"):
        grade = "B"
    elif score_10 >= Decimal("5.00"):
        grade = "C"
    elif score_10 >= Decimal("3.00"):
        grade = "D"
    else:
        grade = "E"

    return ScoreResult(
        score_out_of_10=score_10,
        raw_score_out_of_100=raw_100,
        risk_grade=grade,
        data_confidence=data_confidence,
        credit_limit=credit_limit,
        credit_limit_utilization_pct=utilization_pct,
        credit_limit_status=limit_status,
        components=components,
        warnings=warnings,
    )
