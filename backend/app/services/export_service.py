from __future__ import annotations

from datetime import date
from decimal import Decimal
import html
from io import BytesIO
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

    m = score.bakiye_metrikleri
    rows_summary = [
        ("Toplam Satış Faturası", float(stats.satis_faturasi_tutari)),
        ("Ödeme / Program Aktarımı (Borç)", float(stats.odeme_aktarim_tutari)),
        ("Toplam Tahsilat (Hizmet/Mahsup dahil)", float(stats.tahsilat_tutari)),
        ("Alış / İade Fiş-Fatura (Alacak)", float(stats.alis_iade_fis_tutari)),
        ("İskonto", float(stats.iskonto_tutari)),
        ("Net Güncel Bakiye", float(fifo.net_balance)),
        ("Gerçek Tahsilat (Tahsilat + Alış Faturası)", float(m.gercek_tahsilat) if m else 0),
        ("Tahsilat Oranı (%)", float(m.tahsilat_orani) if m else 0),
        ("Ortalama Bakiye (tüm zamanlar)", float(m.ortalama_bakiye) if m else 0),
        ("Ortalama Tahsil Süresi (gün)", float(m.ortalama_tahsil_suresi_gun) if m and m.ortalama_tahsil_suresi_gun is not None else "-"),
        ("Borç Yükü (aylık satış katı)", float(m.borc_yuku_ay) if m and m.borc_yuku_ay is not None else "-"),
        ("Bakiye Eritme Ortalaması (gün)", float(m.bakiye_eritme_gun) if m and m.bakiye_eritme_gun is not None else "-"),
        ("Son Ödemeden Geçen Gün", m.son_odemeden_gecen_gun if m and m.son_odemeden_gecen_gun is not None else "-"),
        ("Risk Durumu (eritme bazlı)", m.gecikme_durumu if m else "-"),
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
    avg_freq_str = (
        f"{float(stats.ortalama_odeme_sikligi_gun):.1f} günde bir"
        if stats.ortalama_odeme_sikligi_gun is not None
        else ("Tek ödeme" if stats.odeme_gun_sayisi == 1 else "Ödeme kaydı yok")
    )
    bm = score.bakiye_metrikleri
    if bm is not None and bm.son_gercek_odeme_tarihi is not None:
        last_payment_str = (
            f"{_fmt_tr_date(bm.son_gercek_odeme_tarihi)} ({bm.son_odemeden_gecen_gun} gün önce)"
        )
    else:
        last_payment_str = "Ödeme kaydı yok"

    aging_rows_html = ""
    if fifo.open_debt_amount > Decimal("0.00"):
        for b in fifo.aging_buckets:
            pct_val = float(b.percentage)
            bar_color = (
                "#e60000"
                if b.label == "90+ gün"
                else ("#ea580c" if b.label == "61-90 gün" else "#1f2937")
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
        <div class="section-title">Açık Bakiye Yaşlandırma Özeti</div>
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
        <div class="section-title">Açık Bakiye Durumu</div>
        <div style="background:#ecfdf5; border:1px solid #a7f3d0; color:#065f46; padding:10px 14px; font-size:10pt; font-weight:bold;">
          Dönem içi tüm borçlar kapatılmıştır; açık bakiye bulunmamaktadır.
        </div>
        """

    recent_txs = sorted(
        statement.transactions,
        key=lambda t: (t.tx_date, t.line_index),
        reverse=True,
    )[:20]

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

    html_content = f"""
    <html>
    <head>
      <style>
        body {{
          font-family: sans-serif;
          color: #111827;
          font-size: 9.5pt;
          line-height: 1.45;
          margin: 0;
          padding: 0;
        }}
        .brand-bar {{
          border-top: 4px solid #e60000;
          border-bottom: 1px solid #e5e7eb;
          padding: 10px 0 12px 0;
          margin-bottom: 14px;
        }}
        .brand-table {{ width: 100%; border-collapse: collapse; }}
        .brand-title {{ font-size: 16pt; font-weight: bold; color: #e60000; letter-spacing: 0.5px; }}
        .brand-sub {{ font-size: 8.5pt; color: #6b7280; margin-top: 2px; }}
        .meta-right {{ text-align: right; font-size: 8.5pt; color: #4b5563; }}
        .customer-box {{
          background: #fafafa;
          border: 1px solid #e5e7eb;
          border-left: 4px solid #e60000;
          padding: 10px 14px;
          margin-bottom: 14px;
        }}
        .customer-name {{ font-size: 13pt; font-weight: bold; color: #111827; margin-bottom: 4px; }}
        .customer-meta {{ font-size: 8.5pt; color: #4b5563; }}
        .kpi-table {{ width: 100%; border-collapse: separate; border-spacing: 8px 0; margin: 0 -8px 16px -8px; }}
        .kpi-card {{
          width: 25%;
          background: #ffffff;
          border: 1px solid #e5e7eb;
          padding: 10px;
          vertical-align: top;
        }}
        .kpi-label {{ font-size: 7.5pt; font-weight: bold; text-transform: uppercase; color: #6b7280; letter-spacing: 0.4px; }}
        .kpi-value {{ font-size: 12pt; font-weight: bold; color: #111827; margin-top: 4px; }}
        .kpi-sub {{ font-size: 7.5pt; color: #6b7280; margin-top: 3px; }}
        .section-title {{
          font-size: 10pt;
          font-weight: bold;
          text-transform: uppercase;
          color: #111827;
          letter-spacing: 0.4px;
          border-bottom: 1.5px solid #e60000;
          padding-bottom: 4px;
          margin: 14px 0 8px 0;
        }}
        .data-table {{ width: 100%; border-collapse: collapse; font-size: 8.5pt; }}
        .data-table thead th {{
          background: #f8fafc;
          color: #374151;
          font-weight: bold;
          text-align: left;
          padding: 6px 6px;
          border-bottom: 1.5px solid #cbd5e1;
          font-size: 8pt;
        }}
        .footer {{
          margin-top: 18px;
          padding-top: 8px;
          border-top: 1px solid #e5e7eb;
          font-size: 7.5pt;
          color: #9ca3af;
          text-align: center;
        }}
      </style>
    </head>
    <body>
      <div class="brand-bar">
        <table class="brand-table">
          <tr>
            <td>
              <div class="brand-title">TANALİZ</div>
              <div class="brand-sub">Müşteri Cari Durum Raporu</div>
            </td>
            <td class="meta-right">
              <div><strong>Rapor Tarihi:</strong> {_fmt_tr_date(fifo.as_of_date)}</div>
              <div><strong>Dönem:</strong> {html.escape(period_str)}</div>
              <div><strong>Para Birimi:</strong> {html.escape(cur)}</div>
            </td>
          </tr>
        </table>
      </div>

      <div class="customer-box">
        <div class="customer-name">{html.escape(customer.name)}</div>
        <div class="customer-meta">
          <strong>VKN / TCKN:</strong> {html.escape(customer.vkn or 'Belirtilmemiş')} &nbsp;|&nbsp;
          <strong>Şehir:</strong> {html.escape(customer.city or 'Belirtilmemiş')} &nbsp;|&nbsp;
          <strong>Toplam İşlem:</strong> {len(statement.transactions)} adet<br/>
          <strong>Adres:</strong> {html.escape(customer.address or 'Adres belirtilmemiş')}
        </div>
      </div>

      <table class="kpi-table">
        <tr>
          <td class="kpi-card">
            <div class="kpi-label">Güncel Net Bakiye</div>
            <div class="kpi-value" style="color:{balance_color};">{_fmt_tr_money(net_bal, cur)}</div>
            <div class="kpi-sub">{html.escape(balance_label)}</div>
          </td>
          <td class="kpi-card">
            <div class="kpi-label">Tüm Zamanlar Cirosu</div>
            <div class="kpi-value">{_fmt_tr_money(stats.satis_faturasi_tutari, cur)}</div>
            <div class="kpi-sub">{stats.satis_faturasi_adedi} adet satış faturası</div>
          </td>
          <td class="kpi-card">
            <div class="kpi-label">Tüm Zamanlar Ödeme</div>
            <div class="kpi-value" style="color:#047857;">{_fmt_tr_money(stats.toplam_odenen, cur)}</div>
            <div class="kpi-sub">Borç kapatma: %{float(stats.brut_borc_kapatma_orani):.1f}</div>
          </td>
          <td class="kpi-card">
            <div class="kpi-label">Ödeme Düzeni</div>
            <div class="kpi-value">{html.escape(avg_freq_str)}</div>
            <div class="kpi-sub">Son ödeme: {html.escape(last_payment_str)}</div>
          </td>
        </tr>
      </table>

      {aging_section}

      <div class="section-title">Son Cari Hareketler (En Yeni {len(recent_txs)} İşlem)</div>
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
        Bu cari durum raporu {html.escape(customer.name)} için {_fmt_tr_date(fifo.as_of_date)} tarihinde TANALİZ platformu üzerinden hazırlanmıştır.
      </div>
    </body>
    </html>
    """

    story = pymupdf.Story(html=html_content)
    pdf_buf = BytesIO()
    writer = pymupdf.DocumentWriter(pdf_buf)
    mediabox = pymupdf.paper_rect("a4")
    where = mediabox + (32, 32, -32, -32)
    more = True
    while more:
        dev = writer.begin_page(mediabox)
        more, _ = story.place(where)
        story.draw(dev, pymupdf.Identity)
        writer.end_page()
    writer.close()
    return pdf_buf.getvalue()
