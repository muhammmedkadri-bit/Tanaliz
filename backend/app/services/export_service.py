from __future__ import annotations

from io import BytesIO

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
