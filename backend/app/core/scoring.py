"""Tanaliz müşteri puanlama — v2.

Tüm sistem tek bir ana kavrama dayanır: **vadeden sonraki gecikme günü**.
Her bileşen farklı bir soruyu cevaplar ve aynı kusur birden fazla kez
cezalandırılmaz:

    A. Ödeme dakikliği          (35) — Geçmişte vadeye ne kadar uydu? (yakın geçmiş daha ağır)
    B. Vadesi geçmiş açık borç  (25) — Şu an vadesi geçmiş ne kadar borcu var?
    C. Borç yükü                (20) — Açık bakiye kaç aylık ciroya denk?
    D. Ödeme davranışı          (20) — Gecikmedeyken ödüyor mu, ödemeleri borcu eritiyor mu?

Ardından az veriye sahip müşterilerin yüksek ham puanı nötr değere (50/100)
çekilir (asimetrik: kötü puan yukarı çekilmez) ve ağır gecikmeler için şeffaf
tavan kuralları uygulanır.
"""

from __future__ import annotations

from datetime import date, timedelta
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

# --- Ayarlanabilir politika parametreleri ---------------------------------
VARSAYILAN_VADE_GUN = 30  # Paraşüt PDF'lerindeki vade alanı genelde fatura günüyle aynı; güvenilmez.
YARI_OMUR_GUN = 180.0  # Geçmiş bir ödeme olayının ağırlığı her 180 günde yarıya iner.
NOTR_PUAN_100 = 50.0  # Veri yetersizken puanın çekildiği nötr değer (5,00 / 10).
TAM_GUVEN_BORC_HAREKETI = 8  # Bu kadar borç hareketinden sonra puan tamamen kendi verisine dayanır.

# Tavan kuralları
AGIR_GECIKME_GUN = 90  # Vadeden sonra bu kadar gün geçmiş borç "ağır gecikme" sayılır.
AGIR_GECIKME_PAY_ESIGI = 30.0  # Açık borcun %30'undan fazlası ağır gecikmedeyse...
AGIR_GECIKME_TAVAN = Decimal("4.99")  # ...puan en fazla D sınıfı olabilir.
SESSIZLIK_GUN = 120  # Vadesi geçmiş borç varken bu kadar gün hiç ödeme yoksa...
SESSIZLIK_TAVAN = Decimal("2.99")  # ...puan en fazla E sınıfı olabilir.

# --- Eğriler (x, çarpan) — tamamı parçalı doğrusal, keskin sıçrama yok ------
DAKIKLIK_EGRISI = [(0.0, 1.00), (7.0, 0.90), (15.0, 0.75), (30.0, 0.50), (60.0, 0.25), (90.0, 0.10), (150.0, 0.00)]
GECIKME_SIDDETI_EGRISI = [(0.0, 0.00), (15.0, 0.30), (30.0, 0.60), (60.0, 0.85), (90.0, 1.00)]
BORC_YUKU_EGRISI = [(1.0, 1.00), (2.0, 0.75), (3.0, 0.45), (4.0, 0.20), (6.0, 0.00)]
SESSIZLIK_EGRISI = [(15.0, 1.00), (30.0, 0.80), (60.0, 0.40), (90.0, 0.15), (120.0, 0.00)]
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


def _decay(event_date: date, as_of: date, half_life: float) -> float:
    age = max(0, (as_of - event_date).days)
    return 0.5 ** (age / half_life)


def _avg_monthly_sales(statement: ParsedStatement, as_of: date) -> float:
    """Average monthly debit volume over the last 12 months (or the shorter history)."""
    if not statement.transactions:
        return 0.0
    first = min(t.tx_date for t in statement.transactions)
    window_start = as_of - timedelta(days=365)
    recent = sum(
        (float(t.debit) for t in statement.transactions if t.debit > ZERO and t.tx_date > window_start),
        0.0,
    )
    span_days = min(365, max(0, (as_of - first).days))
    months = max(1.0, span_days / 30.44)
    return recent / months


def compute_customer_score(
    statement: ParsedStatement,
    fifo: FifoAnalysis,
    stats: StatementStatistics,
    credit_limit: Optional[Decimal] = None,
    vade_gun: int = VARSAYILAN_VADE_GUN,
    yari_omur_gun: float = YARI_OMUR_GUN,
) -> ScoreResult:
    """Compute a transparent 0-10 customer reliability score (v2) and risk status."""
    warnings: list[str] = []
    as_of = fifo.as_of_date
    cur = statement.currency

    if not statement.reconciliation.passed:
        warnings.append("DİKKAT: PDF bakiye mutabakatı başarısız; skor güvenilir değil.")

    # ------------------------------------------------------------------
    # A. Ödeme dakikliği (35) — tutar ve zaman ağırlıklı ortalama gecikme
    # ------------------------------------------------------------------
    w_sum = 0.0
    late_sum = 0.0
    for a in fifo.allocations:
        late = max(0, a.days_to_close - vade_gun)
        w = float(a.amount) * _decay(max(a.credit_date, a.debit_date), as_of, yari_omur_gun)
        w_sum += w
        late_sum += w * late
    for lot in fifo.open_lots:
        late = max(0, lot.age_days - vade_gun)
        w = float(lot.remaining_amount)  # açık borç bugüne ait: ağırlık tam
        w_sum += w
        late_sum += w * late

    if w_sum > 0:
        avg_late = late_sum / w_sum
        punctuality_factor = _piecewise_linear(avg_late, DAKIKLIK_EGRISI)
        punctuality_expl = (
            f"Vadeden ({vade_gun} gün) sonra ağırlıklı ortalama gecikme: {avg_late:.1f} gün "
            f"(yakın tarihli ödemeler daha ağır sayılır, yarı-ömür {yari_omur_gun:.0f} gün)."
        )
    else:
        avg_late = 0.0
        punctuality_factor = 1.0
        punctuality_expl = "Değerlendirilecek borç hareketi yok."
    punctuality_pts = _d(35.0 * punctuality_factor)

    # ------------------------------------------------------------------
    # B. Vadesi geçmiş açık borç (25)
    # ------------------------------------------------------------------
    monthly_sales = _avg_monthly_sales(statement, as_of)
    open_debt = float(fifo.open_debt_amount)
    overdue_amount = 0.0
    overdue_weighted = 0.0
    heavy_overdue = 0.0
    oldest_overdue_late = 0
    for lot in fifo.open_lots:
        late = lot.age_days - vade_gun
        if late <= 0:
            continue
        amt = float(lot.remaining_amount)
        overdue_amount += amt
        overdue_weighted += amt * _piecewise_linear(float(late), GECIKME_SIDDETI_EGRISI)
        oldest_overdue_late = max(oldest_overdue_late, late)
        if late > AGIR_GECIKME_GUN:
            heavy_overdue += amt

    if overdue_amount == 0:
        overdue_factor = 1.0
        overdue_expl = "Vadesi geçmiş açık borç yok."
    else:
        # Payda: açık borç veya aylık ciro (hangisi büyükse) — küçük kuruş gecikmeleri orantılı kalır.
        denom = max(open_debt, monthly_sales, 1.0)
        overdue_factor = max(0.0, 1.0 - min(1.0, overdue_weighted / denom))
        overdue_expl = (
            f"Vadesi geçmiş açık borç: {overdue_amount:,.2f} {cur} "
            f"(en eski {oldest_overdue_late} gün gecikmede); gecikme şiddetine göre ağırlıklandırıldı."
        )
    overdue_pts = _d(25.0 * overdue_factor)

    # ------------------------------------------------------------------
    # C. Borç yükü (20) — açık bakiye kaç aylık ciroya denk?
    # ------------------------------------------------------------------
    net_balance = float(fifo.net_balance)
    if net_balance <= 0:
        load_factor = 1.0
        load_expl = "Açık bakiye yok (veya müşteri alacaklı)."
    elif monthly_sales <= 0:
        load_factor = 0.0
        load_expl = (
            f"Son 12 ayda satış yok ama {net_balance:,.2f} {cur} açık bakiye duruyor."
        )
    else:
        load_months = net_balance / monthly_sales
        load_factor = _piecewise_linear(load_months, BORC_YUKU_EGRISI)
        load_expl = (
            f"Açık bakiye {net_balance:,.2f} {cur} ≈ {load_months:.1f} aylık ciro "
            f"(aylık ort. {monthly_sales:,.2f} {cur})."
        )
    load_pts = _d(20.0 * load_factor)

    # ------------------------------------------------------------------
    # D. Ödeme davranışı (20 = 10 sessizlik + 10 ödeme gücü)
    # ------------------------------------------------------------------
    if overdue_amount == 0:
        silence_factor = 1.0
        silence_note = "gecikmede borç olmadığı için sessizlik cezası yok"
    elif stats.son_tahsilattan_gecen_gun is None:
        silence_factor = 0.0
        silence_note = "vadesi geçmiş borç var ve hiç tahsilat kaydı yok"
    else:
        silence_factor = _piecewise_linear(float(stats.son_tahsilattan_gecen_gun), SESSIZLIK_EGRISI)
        silence_note = f"gecikmede borç varken son tahsilattan {stats.son_tahsilattan_gecen_gun} gün geçmiş"

    if fifo.open_debt_amount == ZERO:
        power_factor = 1.0
        power_note = "açık borç yok"
    elif stats.ortalama_odeme_bakiye_orani is None:
        power_factor = 0.5
        power_note = "ödeme gücü hesaplanamadı (nötr)"
    else:
        cov = float(stats.ortalama_odeme_bakiye_orani)
        power_factor = _piecewise_linear(cov, ODEME_GUCU_EGRISI)
        power_note = f"ödemeler bakiyenin ort. %{stats.ortalama_odeme_bakiye_orani} kadarını kapatıyor"
        if net_balance > 0 and cov < 30.0:
            warnings.append(
                f"Sinsi borçlanma eğilimi: ödemeler ortalama %{stats.ortalama_odeme_bakiye_orani} "
                "bakiye kapatıyor (eşik %30). Etkisi 'Ödeme Davranışı' bileşenine yansıtıldı."
            )
    behaviour_pts = _d(10.0 * silence_factor + 10.0 * power_factor)
    behaviour_expl = f"{silence_note.capitalize()}; {power_note}."

    components = [
        ScoreComponent(
            key="odeme_dakikligi",
            label="Ödeme Dakikliği (Vadeye Uyum)",
            weight_points=Decimal("35.00"),
            earned_points=punctuality_pts,
            explanation=punctuality_expl,
        ),
        ScoreComponent(
            key="vadesi_gecmis_borc",
            label="Vadesi Geçmiş Açık Borç",
            weight_points=Decimal("25.00"),
            earned_points=overdue_pts,
            explanation=overdue_expl,
        ),
        ScoreComponent(
            key="borc_yuku",
            label="Borç Yükü (Açık Bakiye / Aylık Ciro)",
            weight_points=Decimal("20.00"),
            earned_points=load_pts,
            explanation=load_expl,
        ),
        ScoreComponent(
            key="odeme_davranisi",
            label="Ödeme Davranışı (Süreklilik ve Güç)",
            weight_points=Decimal("20.00"),
            earned_points=behaviour_pts,
            explanation=behaviour_expl,
        ),
    ]
    behaviour_raw = float(punctuality_pts + overdue_pts + load_pts + behaviour_pts)

    # ------------------------------------------------------------------
    # Veri güveni: az veride puan nötr değere çekilir
    # ------------------------------------------------------------------
    tx_count = len(statement.transactions)
    debit_events = sum(1 for t in statement.transactions if t.debit > ZERO)
    confidence_w = min(1.0, debit_events / TAM_GUVEN_BORC_HAREKETI)
    if tx_count < 3 or debit_events < 2:
        data_confidence = "YETERSIZ"
    elif confidence_w < 1.0:
        data_confidence = "ORTA"
    else:
        data_confidence = "YUKSEK"
    # Asimetrik: az veriyle yüksek puan "kazanılamaz", ama kötü davranış tam ağırlıkla sayılır.
    # (399 gündür ödenmeyen borç, hareket sayısı az olsa da güçlü bir kanıttır.)
    if confidence_w < 1.0 and behaviour_raw > NOTR_PUAN_100:
        warnings.append(
            f"Veri güveni %{confidence_w * 100:.0f} ({debit_events} borç hareketi): "
            f"puan, kanıt azlığı nedeniyle nötr {NOTR_PUAN_100 / 10:.2f} değerine doğru çekildi."
        )
        raw_100 = _d(confidence_w * behaviour_raw + (1.0 - confidence_w) * NOTR_PUAN_100)
    else:
        raw_100 = _d(behaviour_raw)

    score_10 = _q2(raw_100 / Decimal("10"))

    # ------------------------------------------------------------------
    # Şeffaf tavan kuralları
    # ------------------------------------------------------------------
    if open_debt > 0 and (heavy_overdue / open_debt) * 100.0 > AGIR_GECIKME_PAY_ESIGI:
        if score_10 > AGIR_GECIKME_TAVAN:
            score_10 = AGIR_GECIKME_TAVAN
            warnings.append(
                f"Tavan: açık borcun %{heavy_overdue / open_debt * 100:.0f}'i vadeden "
                f"{AGIR_GECIKME_GUN}+ gün sonra hâlâ ödenmemiş; puan en fazla {AGIR_GECIKME_TAVAN} (D)."
            )
    if overdue_amount > 0 and (
        stats.son_tahsilattan_gecen_gun is None or stats.son_tahsilattan_gecen_gun >= SESSIZLIK_GUN
    ):
        if score_10 > SESSIZLIK_TAVAN:
            score_10 = SESSIZLIK_TAVAN
            warnings.append(
                f"Tavan: vadesi geçmiş borç varken {SESSIZLIK_GUN}+ gündür tahsilat yok; "
                f"puan en fazla {SESSIZLIK_TAVAN} (E)."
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

    # Kredi risk limiti puanı etkilemez; yalnızca izlenir.
    utilization_pct: Optional[Decimal] = None
    if credit_limit is not None and credit_limit > ZERO:
        open_bal = max(ZERO, fifo.net_balance)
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
    )
