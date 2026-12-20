"""Bakiye bazlı (FIFO'suz) cari metrikleri.

Paraşüt'te müşteriler fatura bazında değil cari hesaba ödeme yapar. Bu modül,
faturaları ödemelerle eşleştirmek yerine tüm zamanların günlük bakiye serisi ve
toplam tahsilatlar üzerinden çalışır.

Tahsilat sayılanlar: "Müşteriden Tahsilat" (iskonto hariç) ve alış faturaları
("Fiş / Fatura"). İskonto, iade ve garanti kayıtları bakiyeyi düşürür ama
ödeme sayılmaz.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import Optional

from .models import BalanceMetrics, ParsedStatement, ParsedTransaction, TransactionCategory

ZERO = Decimal("0.00")
TWO_PLACES = Decimal("0.01")
BAKIYE_TOLERANS = Decimal("1.00")  # 1 TL altı bakiye "kapalı" sayılır

VADE_GUN = 35  # Bakiye eritme ortalaması bunu aşarsa RISKLI
KARA_LISTE_GUN = 45  # Bakiye eritme ortalaması bu ve üzeriyse KARA_LISTE


def _q2(val: Decimal) -> Decimal:
    return val.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def _norm(text: str) -> str:
    return text.replace("İ", "i").replace("I", "ı").lower()


def is_real_payment(tx: ParsedTransaction) -> bool:
    """Gerçek ödeme mi? Tahsilat veya alış faturası; iskonto/iade/garanti değil."""
    if tx.credit <= ZERO:
        return False
    if tx.category == TransactionCategory.TAHSILAT:
        return True
    if tx.category == TransactionCategory.ALIS_IADE_FIS:
        text = _norm(" ".join([tx.title, tx.raw_description, *tx.items_text]))
        return "garanti" not in text and "iade" not in text
    return False


def gecikme_durumu(bakiye_eritme_gun: Optional[Decimal]) -> str:
    if bakiye_eritme_gun is None:
        return "NORMAL"
    if bakiye_eritme_gun >= KARA_LISTE_GUN:
        return "KARA_LISTE"
    if bakiye_eritme_gun > VADE_GUN:
        return "RISKLI"
    return "NORMAL"


def compute_balance_metrics(statement: ParsedStatement, as_of_date: date) -> BalanceMetrics:
    ordered = sorted(statement.transactions, key=lambda t: (t.tx_date, t.line_index))
    opening = statement.reconciliation.opening_balance
    start = statement.period_start or (ordered[0].tx_date if ordered else as_of_date)
    if ordered and ordered[0].tx_date < start:
        start = ordered[0].tx_date

    toplam_borc = max(ZERO, opening)
    gercek_tahsilat = ZERO
    diger_alacak = abs(min(ZERO, opening))

    by_day: dict[date, list[ParsedTransaction]] = defaultdict(list)
    for tx in ordered:
        by_day[tx.tx_date].append(tx)
        toplam_borc += tx.debit
        if is_real_payment(tx):
            gercek_tahsilat += tx.credit
        else:
            diger_alacak += tx.credit

    # Günlük bakiye serisi: olay günlerinde değişir, aralarda sabit kalır.
    bal = opening
    weighted = ZERO
    son_odeme: Optional[date] = None
    coverage: list[Decimal] = []
    prev_day = start
    for d in sorted(by_day):
        if d > as_of_date:
            break
        weighted += max(ZERO, bal) * Decimal((d - prev_day).days)
        day_txs = by_day[d]
        day_debit = sum((t.debit for t in day_txs), ZERO)
        day_credit = sum((t.credit for t in day_txs), ZERO)
        day_real = sum((t.credit for t in day_txs if is_real_payment(t)), ZERO)
        pre_pay = bal + day_debit
        if day_real > ZERO:
            son_odeme = d
            if pre_pay > ZERO:
                coverage.append(min(Decimal("1"), day_real / pre_pay) * Decimal("100"))
        bal = pre_pay - day_credit
        prev_day = d
    # Son olaydan bugüne (bugün dahil)
    weighted += max(ZERO, bal) * Decimal(max(1, (as_of_date - prev_day).days + 1))

    gun_sayisi = max(1, (as_of_date - start).days + 1)
    ortalama_bakiye = _q2(weighted / Decimal(gun_sayisi))
    gunluk_satis = _q2(toplam_borc / Decimal(gun_sayisi))
    gunluk_tahsilat = gercek_tahsilat / Decimal(gun_sayisi)
    net_bakiye = _q2(bal)

    dso = _q2(ortalama_bakiye / gunluk_satis) if gunluk_satis > ZERO else None

    # Bakiye eritme ortalaması: ortalama borç, müşterinin ortalama ödeme hızıyla kaç günde erir?
    # Ödemeler arasındaki boşluklar değil, uzun vadeli ödeme hızı önemlidir.
    if ortalama_bakiye <= ZERO:
        eritme: Optional[Decimal] = ZERO
    elif gunluk_tahsilat > ZERO:
        eritme = _q2(ortalama_bakiye / gunluk_tahsilat)
    else:
        eritme = Decimal(gun_sayisi)  # Hiç ödeme yok: borç ilişkinin tamamı boyunca erimedi

    if net_bakiye <= BAKIYE_TOLERANS:
        borc_yuku: Optional[Decimal] = ZERO
    elif gunluk_satis > ZERO:
        borc_yuku = _q2(net_bakiye / (gunluk_satis * Decimal("30.44")))
    else:
        borc_yuku = None

    tahsilat_orani = (
        _q2(gercek_tahsilat / toplam_borc * Decimal("100")) if toplam_borc > ZERO else Decimal("100.00")
    )
    odeme_gucu = _q2(sum(coverage, ZERO) / Decimal(len(coverage))) if coverage else None

    return BalanceMetrics(
        toplam_borc=_q2(toplam_borc),
        gercek_tahsilat=_q2(gercek_tahsilat),
        diger_alacak=_q2(diger_alacak),
        tahsilat_orani=tahsilat_orani,
        net_bakiye=net_bakiye,
        ortalama_bakiye=ortalama_bakiye,
        gunluk_ortalama_satis=gunluk_satis,
        gunluk_ortalama_tahsilat=_q2(gunluk_tahsilat),
        ortalama_tahsil_suresi_gun=dso,
        bakiye_eritme_gun=eritme,
        borc_yuku_ay=borc_yuku,
        son_gercek_odeme_tarihi=son_odeme,
        son_odemeden_gecen_gun=(as_of_date - son_odeme).days if son_odeme else None,
        odeme_gucu_orani=odeme_gucu,
        gecikme_durumu=gecikme_durumu(eritme),
    )
