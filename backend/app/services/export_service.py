from __future__ import annotations

from datetime import date
from decimal import Decimal
import html
from io import BytesIO
from pathlib import Path
from typing import Optional

import pymupdf
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

from app.core.models import (
    FifoAnalysis,
    ParsedStatement,
    ScoreResult,
    StatementStatistics,
)
from app.db.models import Customer


def build_customer_excel_bytes(
    customer: Customer,
    statement: ParsedStatement,
    fifo: FifoAnalysis,
    stats: StatementStatistics,
    score: ScoreResult,
) -> bytes:
    """Create a multi-sheet Turkish Excel report for a customer's cari analysis."""
    wb = Workbook()
    header_fill = PatternFill("solid", fgColor="0F172A")
    header_font = Font(bold=True, color="FFFFFF")
    bold_font = Font(bold=True)

    # Sheet 1: Özet ve Puan
    ws1 = wb.active
    ws1.title = "Özet ve Puan"
    ws1.append(["Müşteri Cari Analiz Raporu", ""])
    ws1["A1"].font = Font(bold=True, size=14)
    ws1.append(["Müşteri Ünvanı", customer.name])
    ws1.append(["VKN / TCKN", customer.vkn or "-"])
    ws1.append(["Para Birimi", customer.currency])
    ws1.append(["Analiz Tarihi", str(fifo.as_of_date)])
    ws1.append(["10 Üzerinden Puan", float(score.score_out_of_10)])
    ws1.append(["Risk Sınıfı", score.risk_grade])
    ws1.append(["Veri Güveni", score.data_confidence])
    ws1.append(["Kredi Risk Limiti", float(customer.credit_limit) if customer.credit_limit else "Tanımsız"])
    ws1.append(["Limit Durumu", score.credit_limit_status])
    ws1.append([])
    ws1.append(["Finansal Özet", "Tutar / Değer"])
    for cell in ws1[ws1.max_row]:
        cell.fill = header_fill
        cell.font = header_font

    rows_summary = [
        ("Toplam Satış Faturası", float(stats.satis_faturasi_tutari)),
        ("Ödeme / Program Aktarımı (Borç)", float(stats.odeme_aktarim_tutari)),
        ("Toplam Tahsilat (Hizmet/Mahsup dahil)", float(stats.tahsilat_tutari)),
        ("Alış / İade Fiş-Fatura (Alacak)", float(stats.alis_iade_fis_tutari)),
        ("İskonto", float(stats.iskonto_tutari)),
        ("Net Güncel Bakiye", float(fifo.net_balance)),
        ("Brüt Borç Kapatma Oranı (%)", float(stats.brut_borc_kapatma_orani)),
        ("Net Tahsilat Oranı (%)", float(stats.net_tahsilat_orani)),
        ("Kapanan Borç Ort. Eritme Süresi (gün)", float(fifo.weighted_avg_closure_days) if fifo.weighted_avg_closure_days is not None else 0),
        ("Açık Borç Ort. Yaşı (gün)", float(fifo.weighted_avg_open_age_days)),
        ("Efektif Borç Eritme Süresi (gün)", float(fifo.blended_debt_days)),
    ]
    for label, val in rows_summary:
        ws1.append([label, val])

    ws1.append([])
    ws1.append(["Puan Kırılımı", "Alınan Puan", "Ağırlık", "Açıklama"])
    for cell in ws1[ws1.max_row]:
        cell.fill = header_fill
        cell.font = header_font
    for comp in score.components:
        ws1.append([comp.label, float(comp.earned_points), float(comp.weight_points), comp.explanation])

    ws1.column_dimensions["A"].width = 42
    ws1.column_dimensions["B"].width = 22
    ws1.column_dimensions["C"].width = 14
    ws1.column_dimensions["D"].width = 64

    # Sheet 2: Açık Borçlar (FIFO)
    ws2 = wb.create_sheet("Açık Borçlar (FIFO)")
    ws2.append(["İşlem Tarihi", "İşlem Açıklaması", "Kategori", "Orijinal Tutar", "Kalan Açık Borç", "Yaş (Gün)"])
    for cell in ws2[1]:
        cell.fill = header_fill
        cell.font = header_font
    for lot in fifo.open_lots:
        ws2.append([
            str(lot.tx_date),
            lot.title,
            lot.category.value,
            float(lot.original_amount),
            float(lot.remaining_amount),
            lot.age_days,
        ])
    ws2.column_dimensions["A"].width = 14
    ws2.column_dimensions["B"].width = 52
    ws2.column_dimensions["C"].width = 20
    ws2.column_dimensions["D"].width = 18
    ws2.column_dimensions["E"].width = 18
    ws2.column_dimensions["F"].width = 12

    # Sheet 3: Tüm Hareketler
    ws3 = wb.create_sheet("Tüm Hareketler")
    ws3.append(["#", "İşlem Tarihi", "Kategori", "Fatura No", "Açıklama", "Borç", "Alacak", "Bakiye"])
    for cell in ws3[1]:
        cell.fill = header_fill
        cell.font = header_font
    for tx in statement.transactions:
        ws3.append([
            tx.line_index,
            str(tx.tx_date),
            tx.category.value,
            tx.invoice_no or "",
            tx.title,
            float(tx.debit),
            float(tx.credit),
            float(tx.running_balance),
        ])
    for col, width in [("A", 8), ("B", 14), ("C", 20), ("D", 18), ("E", 54), ("F", 16), ("G", 16), ("H", 16)]:
        ws3.column_dimensions[col].width = width
    ws3["E1"].alignment = Alignment(horizontal="left")
    ws1["A1"].font = bold_font

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


ASSETS_DIR = Path(__file__).resolve().parents[1] / "assets"
LOGO_FILE = "tantex-logo.png"

_CATEGORY_LABELS_TR = {
    "SATIS_FATURASI": "Satış Faturası",
    "ODEME_AKTARIM": "Ödeme / Aktarım",
    "TAHSILAT": "Tahsilat",
    "ISKONTO": "İskonto",
    "ALIS_IADE_FIS": "Alış / İade Fişi",
    "DIGER_BORC": "Diğer Borç",
    "DIGER_ALACAK": "Diğer Alacak",
}


def _fmt_tr_money(amount: Decimal | float, currency: str = "TRY") -> str:
    val = float(amount)
    formatted = f"{val:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    if currency == "TRY":
        return f"₺{formatted}"
    return f"{formatted} {html.escape(currency)}"


def _fmt_tr_date(d: Optional[date]) -> str:
    if d is None:
        return "-"
    return d.strftime("%d.%m.%Y")


def build_customer_report_pdf_bytes(
    customer: Customer,
    statement: ParsedStatement,
    fifo: FifoAnalysis,
    stats: StatementStatistics,
    score: ScoreResult,
) -> bytes:
    """Render a clean, client-presentable enterprise A4 PDF status report."""
    cur = customer.currency or "TRY"
    net_bal = fifo.net_balance
    balance_label = (
        "Avans / Alacak Bakiyesi"
        if net_bal < Decimal("0.00")
        else ("Bakiye Kapalı" if net_bal == Decimal("0.00") else "Güncel Borç Bakiyesi")
    )
    balance_color = "#047857" if net_bal <= Decimal("0.00") else "#111827"

    period_str = (
        f"{_fmt_tr_date(statement.period_start)} – {_fmt_tr_date(statement.period_end)}"
        if statement.period_start and statement.period_end
        else f"Analiz Tarihi: {_fmt_tr_date(fifo.as_of_date)}"
    )

    aging_rows_html = ""
    if fifo.open_debt_amount > Decimal("0.00"):
        for b in fifo.aging_buckets:
            pct_val = float(b.percentage)
            bar_color = (
                "#e60000"
                if b.label == "90+ gün"
                else ("#ff6262" if b.label == "61-90 gün" else "#3f3f46")
            )
            aging_rows_html += f"""
            <tr>
              <td style="padding:5px 8px; border-bottom:1px solid #f1f5f9;">{html.escape(b.label)}</td>
              <td style="padding:5px 8px; border-bottom:1px solid #f1f5f9; text-align:right; font-weight:bold;">{_fmt_tr_money(b.amount, cur)}</td>
              <td style="padding:5px 8px; border-bottom:1px solid #f1f5f9; text-align:right;">%{pct_val:.1f}</td>
              <td style="padding:5px 8px; border-bottom:1px solid #f1f5f9; width:110px;">
                <div style="background:#f1f5f9; height:6px; width:100%;">
                  <div style="background:{bar_color}; height:6px; width:{min(100, pct_val):.1f}%;"></div>
                </div>
              </td>
            </tr>
            """
        aging_section = f"""
        <table class="section-title"><tr><td style="width:22px;"><img src="icons/hourglass.png" width="16"/></td><td>Açık Bakiye Yaşlandırma Özeti</td></tr></table>
        <table class="data-table">
          <thead>
            <tr>
              <th>Vade / Yaş Aralığı</th>
              <th style="text-align:right;">Tutar</th>
              <th style="text-align:right;">Oran</th>
              <th>Dağılım</th>
            </tr>
          </thead>
          <tbody>{aging_rows_html}</tbody>
        </table>
        """
    else:
        aging_section = """
        <table class="section-title"><tr><td style="width:22px;"><img src="icons/hourglass.png" width="16"/></td><td>Açık Bakiye Durumu</td></tr></table>
        <div style="background:#ecfdf5; border:1px solid #a7f3d0; color:#065f46; padding:10px 14px; font-size:10pt; font-weight:bold;">
          Dönem içi tüm borçlar kapatılmıştır; açık bakiye bulunmamaktadır.
        </div>
        """

    recent_txs = sorted(
        statement.transactions,
        key=lambda t: (t.tx_date, t.line_index),
        reverse=True,
    )[:10]

    tx_rows_html = ""
    for tx in recent_txs:
        cat_label = _CATEGORY_LABELS_TR.get(tx.category.value, tx.category.value)
        debit_str = _fmt_tr_money(tx.debit, cur) if tx.debit > Decimal("0.00") else "—"
        credit_str = _fmt_tr_money(tx.credit, cur) if tx.credit > Decimal("0.00") else "—"
        tx_rows_html += f"""
        <tr>
          <td style="padding:5px 6px; border-bottom:1px solid #f1f5f9; white-space:nowrap;">{_fmt_tr_date(tx.tx_date)}</td>
          <td style="padding:5px 6px; border-bottom:1px solid #f1f5f9;">{html.escape(cat_label)}</td>
          <td style="padding:5px 6px; border-bottom:1px solid #f1f5f9;">{html.escape(tx.title[:62])}</td>
          <td style="padding:5px 6px; border-bottom:1px solid #f1f5f9; text-align:right;">{debit_str}</td>
          <td style="padding:5px 6px; border-bottom:1px solid #f1f5f9; text-align:right; color:#047857;">{credit_str}</td>
          <td style="padding:5px 6px; border-bottom:1px solid #f1f5f9; text-align:right; font-weight:bold;">{_fmt_tr_money(tx.running_balance, cur)}</td>
        </tr>
        """

    if not tx_rows_html:
        tx_rows_html = '<tr><td colspan="6" style="padding:10px; text-align:center; color:#64748b;">Hareket kaydı bulunmuyor.</td></tr>'

    # ── İnfografik kutular ────────────────────────────────────────────────
    RED = "#e60000"
    score_val = float(score.score_out_of_10)
    grade = score.risk_grade
    grade_text = {
        "A": "Çok iyi",
        "B": "İyi",
        "C": "Orta / yakın takip",
        "D": "Riskli",
        "E": "Yüksek risk",
    }.get(grade, "")
    ciro = float(stats.satis_faturasi_tutari)
    odenen = float(stats.toplam_odenen)
    tahsil_pct = min(100.0, odenen / ciro * 100) if ciro > 0 else 0.0
    open_bal = float(net_bal)
    open_pct = min(100.0, max(0.0, open_bal / ciro * 100)) if ciro > 0 else 0.0
    avg_pay = float(stats.ortalama_odeme_gunu) if stats.ortalama_odeme_gunu is not None else None
    birakilan = float(stats.birakilan_borc_ortalamasi)
    tepe = float(stats.tepe_borc_bakiyesi)
    birakilan_pct = min(100.0, birakilan / tepe * 100) if tepe > 0 else 0.0
    gecen = stats.son_odemeden_gecen_gun

    def bar(pct: float, color: str = RED) -> str:
        pct = max(0.0, min(100.0, pct))
        return (
            '<div style="background:#f1f1f3; height:6px; width:100%;">'
            f'<div style="background:{color}; height:6px; width:{pct:.1f}%;"></div>'
            "</div>"
        )

    GRADE_COLORS = {"A": "#059669", "B": "#0d9488", "C": "#d97706", "D": "#ea580c", "E": RED}
    grade_color = GRADE_COLORS.get(grade, RED)

    def card(
        icon: str,
        label: str,
        value: str,
        sub: str,
        pct: float,
        color: str = RED,
        value_color: str = "#18181b",
        border: str = "#e4e4e7",
        border_w: str = "1px",
    ) -> str:
        return f"""
        <td class="kpi" style="border:{border_w} solid {border};">
          <div class="kpi-accent" style="background:{color};"></div>
          <table class="kpi-head"><tr>
            <td style="width:30px;"><img src="icons/{icon}.png" width="24"/></td>
            <td class="kpi-label">{html.escape(label)}</td>
          </tr></table>
          <div class="kpi-value" style="color:{value_color};">{value}</div>
          {bar(pct, color)}
          <div class="kpi-sub">{sub}</div>
        </td>"""

    pay_color = RED if avg_pay is not None and avg_pay > 45 else "#18181b"
    gecen_color = RED if gecen is not None and gecen > 35 and net_bal > 0 else "#18181b"

    # Geniş açık bakiye kutusu (son ödemeden geçen süre de içinde)
    hero = f"""
    <table class="hero">
      <tr>
        <td class="hero-main">
          <table class="kpi-head"><tr>
            <td style="width:40px;"><img src="icons/wallet.png" width="32"/></td>
            <td>
              <div class="kpi-label">Açık Bakiye</div>
              <div class="hero-sub">{html.escape(balance_label)} · tüm zamanlar cirosunun %{open_pct:.1f}'i</div>
            </td>
          </tr></table>
          <div class="hero-value" style="color:{balance_color};">{_fmt_tr_money(net_bal, cur)}</div>
          {bar(open_pct)}
        </td>
        <td class="hero-side">
          <table class="kpi-head"><tr>
            <td style="width:30px;"><img src="icons/calendar-clock.png" width="24"/></td>
            <td class="kpi-label">{"Yeni Borçtan Geçen Süre" if stats.yeni_borc_baslangici else "Son Ödemeden Geçen Süre"}</td>
          </tr></table>
          <div class="side-value" style="color:{gecen_color};">{f'{gecen} <span class="kpi-unit">gün</span>' if gecen is not None else "—"}</div>
          <div class="kpi-sub">{f"Son ödeme: {_fmt_tr_date(stats.son_odeme_tarihi)}" if stats.son_odeme_tarihi else "Ödeme kaydı yok"}</div>
        </td>
      </tr>
    </table>"""

    cards_row = (
        card(
            f"gauge-{grade}" if grade in GRADE_COLORS else "gauge",
            "10 Üzerinden Puan",
            f'{score_val:.2f} <span class="kpi-unit">/ 10</span>',
            f'<b style="color:{grade_color};">Sınıf {html.escape(grade)}</b> · {html.escape(grade_text)}',
            score_val * 10,
            color=grade_color,
            value_color=grade_color,
            border=grade_color,
            border_w="1.5px",
        )
        + card(
            "clock",
            "Ortalama Ödeme Günü",
            f'{avg_pay:.1f} <span class="kpi-unit">gün</span>' if avg_pay is not None else "—",
            "Riskli eşiği 45 gün" if avg_pay is not None else "Ödeme kaydı yok",
            (avg_pay / 90 * 100) if avg_pay is not None else 0,
            value_color=pay_color,
        )
        + card(
            "trending-up",
            "Tüm Zamanlar Cirosu",
            _fmt_tr_money(stats.satis_faturasi_tutari, cur),
            f"{stats.satis_faturasi_adedi} fatura · %{tahsil_pct:.1f} tahsil",
            tahsil_pct,
        )
        + card(
            "scale",
            "Bırakılan Ort. Borç",
            _fmt_tr_money(stats.birakilan_borc_ortalamasi, cur),
            f"Tepe borç {_fmt_tr_money(stats.tepe_borc_bakiyesi, cur)}",
            birakilan_pct,
        )
    )

    html_content = f"""
    <html>
    <head>
      <style>
        body {{
          font-family: sans-serif;
          color: #18181b;
          font-size: 9.5pt;
          line-height: 1.45;
          margin: 0;
          padding: 0;
        }}
        .top-line {{ background: {RED}; height: 5px; margin-bottom: 14px; }}
        .head {{ width: 100%; border-collapse: collapse; margin-bottom: 14px; }}
        .head td {{ vertical-align: middle; }}
        .info {{
          border: 1px solid #e4e4e7;
          border-left: 4px solid {RED};
          background: #ffffff;
          padding: 10px 14px;
        }}
        .doc-title {{ font-size: 7.5pt; font-weight: bold; color: {RED}; letter-spacing: 1px; text-transform: uppercase; }}
        .cust-name {{ font-size: 13.5pt; font-weight: bold; color: #18181b; margin: 2px 0 6px 0; }}
        .info-table {{ width: 100%; border-collapse: collapse; font-size: 8.3pt; }}
        .info-table td {{ padding: 1.5px 0; vertical-align: top; }}
        .info-k {{ color: #71717a; width: 78px; }}
        .info-v {{ color: #27272a; font-weight: bold; }}
        .hero {{ width: 100%; border-collapse: collapse; border: 1px solid #e4e4e7; border-top: 3px solid {RED}; margin-bottom: 8px; }}
        .hero td {{ vertical-align: top; }}
        .hero-main {{ width: 64%; padding: 12px 16px 14px 14px; }}
        .hero-side {{ width: 36%; padding: 12px 14px 14px 16px; border-left: 1px solid #e4e4e7; background: #fafafa; }}
        .hero-value {{ font-size: 24pt; font-weight: bold; margin: 8px 0 8px 0; }}
        .hero-sub {{ font-size: 7.5pt; color: #71717a; }}
        .side-value {{ font-size: 18pt; font-weight: bold; margin: 8px 0 4px 0; }}
        .kpis {{ width: 100%; border-collapse: separate; border-spacing: 7px 0; margin: 0 -7px 4px -7px; }}
        .kpi {{
          width: 25%;
          background: #ffffff;
          padding: 0 10px 10px 10px;
          vertical-align: top;
        }}
        .kpi-accent {{ height: 3px; margin: 0 -10px 8px -10px; }}
        .kpi-head {{ width: 100%; border-collapse: collapse; }}
        .kpi-head td {{ vertical-align: middle; padding: 0; }}
        .kpi-label {{ font-size: 7.3pt; font-weight: bold; color: #52525b; }}
        .kpi-value {{ font-size: 13pt; font-weight: bold; margin: 6px 0 6px 0; }}
        .kpi-unit {{ font-size: 8.5pt; font-weight: normal; color: #71717a; }}
        .kpi-sub {{ font-size: 7.5pt; color: #71717a; margin-top: 6px; }}
        .bar {{ width: 100%; border-collapse: collapse; }}
        .bar td {{ padding: 0; font-size: 1pt; }}
        .section-title {{
          width: 100%;
          border-collapse: collapse;
          font-size: 10pt;
          font-weight: bold;
          color: #18181b;
          border-bottom: 2px solid {RED};
          margin: 14px 0 8px 0;
        }}
        .section-title td {{ vertical-align: middle; padding: 0 0 4px 0; }}
        .data-table {{ width: 100%; border-collapse: collapse; font-size: 8.5pt; }}
        .data-table thead th {{
          background: #fafafa;
          color: #3f3f46;
          font-weight: bold;
          text-align: left;
          padding: 6px 6px;
          border-bottom: 1.5px solid #d4d4d8;
          font-size: 8pt;
        }}
        .footer {{
          margin-top: 18px;
          padding-top: 8px;
          border-top: 1px solid #e4e4e7;
          font-size: 7.5pt;
          color: #a1a1aa;
          text-align: center;
        }}
      </style>
    </head>
    <body>
      <div class="top-line"></div>
      <table class="head">
        <tr>
          <td style="width:40%; padding-right:16px;">
            <img src="{LOGO_FILE}" width="200"/>
          </td>
          <td style="width:60%;">
            <div class="info">
              <div class="doc-title">Müşteri Cari Durum Raporu</div>
              <div class="cust-name">{html.escape(customer.name)}</div>
              <table class="info-table">
                <tr><td class="info-k">VKN / TCKN</td><td class="info-v">{html.escape(customer.vkn or 'Belirtilmemiş')}</td></tr>
                <tr><td class="info-k">Şehir</td><td class="info-v">{html.escape(customer.city or 'Belirtilmemiş')}</td></tr>
                <tr><td class="info-k">Adres</td><td class="info-v">{html.escape(customer.address or 'Adres belirtilmemiş')}</td></tr>
                <tr><td class="info-k">Dönem</td><td class="info-v">{html.escape(period_str)}</td></tr>
                <tr><td class="info-k">Rapor Tarihi</td><td class="info-v">{_fmt_tr_date(fifo.as_of_date)} · {len(statement.transactions)} işlem</td></tr>
              </table>
            </div>
          </td>
        </tr>
      </table>

      {hero}
      <table class="kpis">
        <tr>{cards_row}</tr>
      </table>

      {aging_section}

      <table class="section-title"><tr><td style="width:22px;"><img src="icons/list.png" width="16"/></td><td>Son Cari Hareketler (En Yeni {len(recent_txs)} İşlem)</td></tr></table>
      <table class="data-table">
        <thead>
          <tr>
            <th>Tarih</th>
            <th>Tür</th>
            <th>Açıklama</th>
            <th style="text-align:right;">Borç</th>
            <th style="text-align:right;">Alacak</th>
            <th style="text-align:right;">Bakiye</th>
          </tr>
        </thead>
        <tbody>{tx_rows_html}</tbody>
      </table>

      <div class="footer">
        Bu cari durum raporu {html.escape(customer.name)} için {_fmt_tr_date(fifo.as_of_date)} tarihinde Tantex Otomotiv tarafından hazırlanmıştır.
      </div>
    </body>
    </html>
    """

    archive = pymupdf.Archive(str(ASSETS_DIR)) if ASSETS_DIR.is_dir() else None
    story = pymupdf.Story(html=html_content, archive=archive)
    pdf_buf = BytesIO()
    writer = pymupdf.DocumentWriter(pdf_buf)
    mediabox = pymupdf.paper_rect("a4")
    margin = 32
    content = pymupdf.Rect(0, 0, mediabox.width - 2 * margin, mediabox.height - 2 * margin)
    # Tek sayfa: içerik sığmazsa orantılı küçültülür
    fit = story.fit_scale(content, scale_min=1, scale_max=3)
    scale = fit.parameter if fit.big_enough else 3
    story.reset()
    story.place(content * scale)
    dev = writer.begin_page(mediabox)
    story.draw(dev, pymupdf.Matrix(1 / scale, 0, 0, 1 / scale, margin, margin))
    writer.end_page()
    writer.close()

    # Yalnızca kullanılan harfleri göm: ~2,7 MB → ~0,2 MB (WhatsApp ile rahat gönderilir)
    doc = pymupdf.open("pdf", pdf_buf.getvalue())
    try:
        doc.subset_fonts()
    except Exception:  # alt kümeleme başarısız olsa da rapor üretilsin
        pass
    out = doc.tobytes(garbage=4, deflate=True)
    doc.close()
    return out
