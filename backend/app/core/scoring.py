"""Tanaliz müşteri puanlama — v3 (bakiye bazlı, tüm zamanlar).

FIFO eşleştirmesi kullanılmaz: puan, cari hesabın tüm zamanlardaki günlük
bakiye serisi ve gerçek tahsilatlar üzerinden hesaplanır (bkz. balance.py).

    A. Ortalama tahsil süresi        (35) — Ortalama bakiye kaç günlük satışa denk? (DSO)
    B. Ödemesiz borçlu gün           (30) — Borçluyken en son ne zaman ödeme yaptı?
    C. Borç yükü                     (20) — Bugünkü bakiye kaç aylık satışa denk?
    D. Ödeme gücü                    (15) — Ödemeler bakiyenin ne kadarını kapatıyor?

Vade herkes için 35 gündür. Borçluyken 35 günü aşan ödemesizlik RISKLI (puan
en fazla 6,99), 45 gün ve üzeri KARA_LISTE sayılır (puan en fazla 4,99; 90 günde
2,99'a, 180 günde 0,99'a iner).
Az hareketli müşteri cezalandırılmaz: bir alış + zamanında bir ödeme 10 puan alabilir.
"""

from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP
from typing import Optional

from .balance import KARA_LISTE_GUN, VADE_GUN, compute_balance_metrics
from .models import (
    FifoAnalysis,
    ParsedStatement,
    ScoreComponent,
    ScoreResult,
    StatementStatistics,
)

ZERO = Decimal("0.00")
TWO_PLACES = Decimal("0.01")

RISKLI_TAVAN = Decimal("6.99")
KARA_LISTE_TAVAN = Decimal("4.99")
# Kara Liste tavanı ödemesiz gün arttıkça kademeli düşer: 45g → 4,99 · 90g → 2,99 · 180g → 0,99
KARA_LISTE_TAVAN_EGRISI = [(45.0, 4.99), (90.0, 2.99), (180.0, 0.99)]

# Eğriler (x, çarpan) — parçalı doğrusal, keskin sıçrama yok
TAHSIL_SURESI_EGRISI = [(35.0, 1.00), (45.0, 0.70), (60.0, 0.45), (90.0, 0.20), (180.0, 0.00)]
ODEMESIZ_GUN_EGRISI = [(35.0, 1.00), (45.0, 0.50), (60.0, 0.20), (90.0, 0.00)]
BORC_YUKU_EGRISI = [(1.15, 1.00), (2.0, 0.60), (3.0, 0.30), (6.0, 0.00)]  # 1,15 ay ≈ 35 gün
ODEME_GUCU_EGRISI = [(5.0, 0.00), (15.0, 0.25), (30.0, 0.60), (50.0, 1.00)]


def _q2(val: Decimal) -> Decimal:
    return val.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def _d(val: float) -> Decimal:
    return _q2(Decimal(str(val)))


def _piecewise_linear(value: float, breakpoints: list[tuple[float, float]]) -> float:
    """Evaluate a piecewise linear curve given (x, y) pairs sorted by x."""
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
    """Compute a transparent 0-10 customer reliability score (v3) and risk status."""
    warnings: list[str] = []
    cur = statement.currency
    m = compute_balance_metrics(statement, as_of_date=fifo.as_of_date)
    borclu = m.net_bakiye > Decimal("1.00")

    if not statement.reconciliation.passed:
        warnings.append("DİKKAT: PDF bakiye mutabakatı başarısız; skor güvenilir değil.")

    # A. Ortalama tahsil süresi (35)
    if m.ortalama_tahsil_suresi_gun is None:
        dso_factor = 1.0
        dso_expl = "Satış hareketi yok."
    else:
        dso = float(m.ortalama_tahsil_suresi_gun)
        dso_factor = _piecewise_linear(dso, TAHSIL_SURESI_EGRISI)
        dso_expl = (
            f"Tüm zamanlar ortalama bakiye {m.ortalama_bakiye:,.2f} {cur} ≈ {dso:.0f} günlük satış "
            f"(vade {VADE_GUN} gün)."
        )
    dso_pts = _d(35.0 * dso_factor)

    # B. Ödemesiz borçlu gün (30)
    gun = m.odemesiz_borclu_gun
    if not borclu:
        gun_factor = 1.0
        gun_expl = "Açık bakiye yok."
    else:
        gun_factor = _piecewise_linear(float(gun), ODEMESIZ_GUN_EGRISI)
        son = m.son_gercek_odeme_tarihi.strftime("%d.%m.%Y") if m.son_gercek_odeme_tarihi else "hiç"
        gun_expl = f"Borçluyken {gun} gündür anlamlı ödeme yok (son ödeme: {son})."
        if (
            m.son_gercek_odeme_tarihi is not None
            and m.son_gercek_odeme_tarihi != m.son_anlamli_odeme_tarihi
            and (m.borclanma_baslangici is None or m.son_gercek_odeme_tarihi > m.borclanma_baslangici)
        ):
            gun_expl += " Sonraki küçük ödemeler bakiyenin %20'sine ulaşmadığı için sayacı sıfırlamadı."
            warnings.append(
                f"Sembolik ödeme: {son} tarihli ödeme(ler) bakiyenin %20'sinin altında kaldığı için "
                "ödemesiz gün sayacı sıfırlanmadı."
            )
    gun_pts = _d(30.0 * gun_factor)

    # C. Borç yükü (20)
    if not borclu:
        load_factor = 1.0
        load_expl = f"Açık bakiye yok. Tahsilat oranı %{m.tahsilat_orani}."
    elif m.borc_yuku_ay is None:
        load_factor = 0.0
        load_expl = f"Satış yok ama {m.net_bakiye:,.2f} {cur} açık bakiye var."
    else:
        load_factor = _piecewise_linear(float(m.borc_yuku_ay), BORC_YUKU_EGRISI)
        load_expl = (
            f"Açık bakiye {m.net_bakiye:,.2f} {cur} ≈ {m.borc_yuku_ay} aylık ortalama satış. "
            f"Tahsilat oranı %{m.tahsilat_orani} ({m.gercek_tahsilat:,.2f} / {m.toplam_borc:,.2f} {cur})."
        )
    load_pts = _d(20.0 * load_factor)

    # D. Ödeme gücü (15)
    if not borclu:
        power_factor = 1.0
        power_expl = "Açık bakiye yok."
    elif m.odeme_gucu_orani is None:
        power_factor = 0.0
        power_expl = "Borç var ama hiç gerçek ödeme yok."
    else:
        cov = float(m.odeme_gucu_orani)
        power_factor = _piecewise_linear(cov, ODEME_GUCU_EGRISI)
        power_expl = f"Ödemeler bakiyenin ortalama %{m.odeme_gucu_orani} kadarını kapatıyor."
        if cov < 30.0:
            warnings.append(
                f"Sinsi borçlanma eğilimi: ödemeler ortalama %{m.odeme_gucu_orani} bakiye kapatıyor (eşik %30)."
            )
    power_pts = _d(15.0 * power_factor)

    components = [
        ScoreComponent(
            key="tahsil_suresi",
            label="Ortalama Tahsil Süresi",
            weight_points=Decimal("35.00"),
            earned_points=dso_pts,
            explanation=dso_expl,
        ),
        ScoreComponent(
            key="odemesiz_gun",
            label="Ödemesiz Borçlu Gün",
            weight_points=Decimal("30.00"),
            earned_points=gun_pts,
            explanation=gun_expl,
        ),
        ScoreComponent(
            key="borc_yuku",
            label="Borç Yükü ve Tahsilat Oranı",
            weight_points=Decimal("20.00"),
            earned_points=load_pts,
            explanation=load_expl,
        ),
        ScoreComponent(
            key="odeme_gucu",
            label="Ödeme Gücü",
            weight_points=Decimal("15.00"),
            earned_points=power_pts,
            explanation=power_expl,
        ),
    ]
    raw_100 = _q2(dso_pts + gun_pts + load_pts + power_pts)
    score_10 = _q2(raw_100 / Decimal("10"))

    # Vade kuralı: puan, Riskli / Kara Liste kategorisiyle her zaman uyumlu olur.
    kara_tavan = _d(_piecewise_linear(float(gun), KARA_LISTE_TAVAN_EGRISI))
    if m.gecikme_durumu == "KARA_LISTE" and score_10 > kara_tavan:
        score_10 = kara_tavan
        warnings.append(
            f"Kara Liste: borçluyken {gun} gündür ödeme yok ({KARA_LISTE_GUN}+ gün); puan en fazla {kara_tavan}."
        )
    elif m.gecikme_durumu == "RISKLI" and score_10 > RISKLI_TAVAN:
        score_10 = RISKLI_TAVAN
        warnings.append(
            f"Riskli: borçluyken {gun} gündür ödeme yok ({VADE_GUN} günlük vade aşıldı); puan en fazla {RISKLI_TAVAN}."
        )
    score_10 = max(ZERO, min(Decimal("10.00"), score_10))
    raw_100 = min(raw_100, _q2(score_10 * Decimal("10")))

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

    # Bilgi amaçlı veri miktarı etiketi — puanı etkilemez.
    tx_count = len(statement.transactions)
    data_confidence = "YETERSIZ" if tx_count < 3 else ("ORTA" if tx_count < 8 else "YUKSEK")

    # Kredi risk limiti puanı etkilemez; yalnızca izlenir.
    utilization_pct: Optional[Decimal] = None
    if credit_limit is not None and credit_limit > ZERO:
        open_bal = max(ZERO, m.net_bakiye)
        utilization_pct = _q2((open_bal / credit_limit) * Decimal("100"))
        if utilization_pct > Decimal("100"):
            limit_status = "ASILDI"
            warnings.append(
                f"Kredi risk limiti aşıldı: %{utilization_pct} kullanım "
                f"({open_bal:,.2f} / {credit_limit:,.2f} {cur})."
            )
        elif utilization_pct >= Decimal("80"):
            limit_status = "UYARI"
            warnings.append(f"Kredi risk limiti kritik seviyede: %{utilization_pct} kullanım.")
        else:
            limit_status = "NORMAL"
    else:
        limit_status = "TANIMSIZ"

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
        bakiye_metrikleri=m,
    )
