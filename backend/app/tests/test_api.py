from __future__ import annotations

from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from app.core.models import (
    ParsedStatement,
    ParsedTransaction,
    ReconciliationReport,
    TransactionCategory,
)
from app.db.database import Base, get_db
from app.main import app

ROOT_DIR = Path(__file__).resolve().parents[3]
PDF_FILES = [
    ROOT_DIR / "16-12-Mert Oto ci-Ekstre.pdf",
    ROOT_DIR / "16-12-ELEKTRA 21 -Ekstre.pdf",
    ROOT_DIR / "16-12-TATAR OTO A-Ekstre.pdf",
]


@pytest.fixture()
def client(tmp_path: Path):
    db_path = tmp_path / "test_api.db"
    engine = create_engine(
        f"sqlite:///{db_path}", connect_args={"check_same_thread": False}
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()


def test_full_multi_user_upload_and_scoring_flow(client: TestClient):
    # 1. Setup status & initial admin creation
    res = client.get("/api/auth/setup-status")
    assert res.status_code == 200
    assert res.json()["needs_setup"] is True

    res = client.post(
        "/api/auth/setup",
        json={
            "email": "admin@tantex.com",
            "full_name": "Yönetici",
            "password": "StrongPassword123!",
        },
    )
    assert res.status_code == 201
    admin_token = res.json()["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    # Second setup call must be forbidden
    res2 = client.post(
        "/api/auth/setup",
        json={
            "email": "hacker@tantex.com",
            "full_name": "Hacker",
            "password": "Password123!",
        },
    )
    assert res2.status_code == 403

    # 2. Admin creates analyst & viewer users
    r_analyst = client.post(
        "/api/users",
        headers=admin_headers,
        json={
            "email": "analist@tantex.com",
            "full_name": "Finans Analisti",
            "password": "AnalystPass123!",
            "role": "analyst",
        },
    )
    assert r_analyst.status_code == 201

    r_viewer = client.post(
        "/api/users",
        headers=admin_headers,
        json={
            "email": "izleyici@tantex.com",
            "full_name": "İzleyici",
            "password": "ViewerPass123!",
            "role": "viewer",
        },
    )
    assert r_viewer.status_code == 201

    viewer_token = client.post(
        "/api/auth/login",
        json={"email": "izleyici@tantex.com", "password": "ViewerPass123!"},
    ).json()["access_token"]
    viewer_headers = {"Authorization": f"Bearer {viewer_token}"}

    analyst_token = client.post(
        "/api/auth/login",
        json={"email": "analist@tantex.com", "password": "AnalystPass123!"},
    ).json()["access_token"]
    analyst_headers = {"Authorization": f"Bearer {analyst_token}"}

    # Viewer cannot upload PDFs
    with open(PDF_FILES[0], "rb") as fh:
        r_forbidden = client.post(
            "/api/statements/upload",
            headers=viewer_headers,
            files=[("files", (PDF_FILES[0].name, fh, "application/pdf"))],
        )
    assert r_forbidden.status_code == 403

    # 3. Analyst batch-uploads all 3 real PDFs
    opened = []
    try:
        upload_files = []
        for p in PDF_FILES:
            fh = open(p, "rb")
            opened.append(fh)
            upload_files.append(("files", (p.name, fh, "application/pdf")))
        r_up = client.post(
            "/api/statements/upload",
            headers=analyst_headers,
            files=upload_files,
        )
    finally:
        for fh in opened:
            fh.close()

    assert r_up.status_code == 200
    body = r_up.json()
    assert body["success_count"] == 3
    assert body["error_count"] == 0

    # Duplicate upload must be rejected per-file cleanly
    with open(PDF_FILES[0], "rb") as fh:
        r_dup = client.post(
            "/api/statements/upload",
            headers=analyst_headers,
            files=[("files", (PDF_FILES[0].name, fh, "application/pdf"))],
        )
    assert r_dup.status_code == 200
    assert r_dup.json()["error_count"] == 1
    assert r_dup.json()["results"][0]["code"] == "DUPLICATE_FILE"

    # 4. Viewer sees the exact same shared company data
    r_dash = client.get("/api/dashboard/summary", headers=viewer_headers)
    assert r_dash.status_code == 200
    dash = r_dash.json()
    assert dash["total_customers"] == 3

    customers = client.get("/api/customers", headers=viewer_headers).json()
    assert len(customers) == 3
    elektra = next(c for c in customers if "ELEKTRA" in c["name"])

    # 5. Analyst sets credit limit below current open balance -> ASILDI & new snapshot
    r_patch = client.patch(
        f"/api/customers/{elektra['id']}",
        headers=analyst_headers,
        json={"credit_limit": 180000, "notes": "Risk limiti güncellendi"},
    )
    assert r_patch.status_code == 200
    updated = r_patch.json()
    assert updated["credit_limit_status"] == "ASILDI"

    detail = client.get(
        f"/api/customers/{elektra['id']}", headers=viewer_headers
    ).json()
    assert len(detail["score_history"]) == 2
    assert len(detail["transactions"]) == 85

    # 6. Excel & PDF report exports work
    r_xlsx = client.get(
        f"/api/customers/{elektra['id']}/export.xlsx", headers=viewer_headers
    )
    assert r_xlsx.status_code == 200
    assert (
        r_xlsx.headers["content-type"]
        == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    assert len(r_xlsx.content) > 5000

    r_pdf = client.get(
        f"/api/customers/{elektra['id']}/report.pdf", headers=viewer_headers
    )
    assert r_pdf.status_code == 200
    assert r_pdf.headers["content-type"] == "application/pdf"
    assert r_pdf.content.startswith(b"%PDF-")
    assert len(r_pdf.content) > 3000

    # 7. City selection & city averages
    assert elektra["city"] == "Diyarbakır"
    assert detail["city_benchmark"]["city"] == "Diyarbakır"
    r_city = client.patch(
        f"/api/customers/{elektra['id']}",
        headers=analyst_headers,
        json={"city": "İstanbul"},
    )
    assert r_city.status_code == 200
    assert r_city.json()["city"] == "İstanbul"

    dash_after_city = client.get("/api/dashboard/summary", headers=viewer_headers).json()
    assert any(ca["city"] == "İstanbul" for ca in dash_after_city["city_averages"])

    # 8. Bulk archive, unarchive, and delete permissions
    mert = next(c for c in customers if "Mert" in c["name"])
    r_arch = client.post(
        "/api/customers/bulk-action",
        headers=analyst_headers,
        json={"customer_ids": [mert["id"]], "action": "archive"},
    )
    assert r_arch.status_code == 200
    assert r_arch.json()["affected_count"] == 1

    dash_arch = client.get("/api/dashboard/summary", headers=viewer_headers).json()
    assert dash_arch["total_customers"] == 2
    assert dash_arch["archived_count"] == 1

    # Analyst cannot bulk delete
    r_del_forbidden = client.post(
        "/api/customers/bulk-action",
        headers=analyst_headers,
        json={"customer_ids": [mert["id"]], "action": "delete"},
    )
    assert r_del_forbidden.status_code == 403

    # Admin can bulk delete
    r_del_ok = client.post(
        "/api/customers/bulk-action",
        headers=admin_headers,
        json={"customer_ids": [mert["id"]], "action": "delete"},
    )
    assert r_del_ok.status_code == 200
    assert r_del_ok.json()["affected_count"] == 1

    # 9. Same shared VKN with different customer names must stay separate customers
    from datetime import date
    from decimal import Decimal

    fake_branch_1 = ParsedStatement(
        customer_name="X OTOMOTİV MERKEZ",
        customer_vkn="3216549870",
        currency="TRY",
        page_count=1,
        source_hash="branch_1_hash",
        transactions=[
            ParsedTransaction(
                line_index=1,
                page_number=1,
                tx_date=date(2026, 12, 1),
                title="Satış Faturası",
                raw_description="Satış Faturası",
                category=TransactionCategory.SATIS_FATURASI,
                debit=Decimal("5000.00"),
                credit=Decimal("0.00"),
                running_balance=Decimal("5000.00"),
            )
        ],
        reconciliation=ReconciliationReport(
            passed=True,
            computed_total_debit=Decimal("5000.00"),
            computed_total_credit=Decimal("0.00"),
            computed_closing_balance=Decimal("5000.00"),
        ),
    )
    fake_branch_2 = ParsedStatement(
        customer_name="Y OTOMOTİV ŞUBE",
        customer_vkn="3216549870",
        currency="TRY",
        page_count=1,
        source_hash="branch_2_hash",
        transactions=[
            ParsedTransaction(
                line_index=1,
                page_number=1,
                tx_date=date(2026, 12, 2),
                title="Satış Faturası",
                raw_description="Satış Faturası",
                category=TransactionCategory.SATIS_FATURASI,
                debit=Decimal("9000.00"),
                credit=Decimal("0.00"),
                running_balance=Decimal("9000.00"),
            )
        ],
        reconciliation=ReconciliationReport(
            passed=True,
            computed_total_debit=Decimal("9000.00"),
            computed_total_credit=Decimal("0.00"),
            computed_closing_balance=Decimal("9000.00"),
        ),
    )

    with patch("app.services.analysis_service.parse_parasut_pdf_bytes", side_effect=[fake_branch_1, fake_branch_2]):
        r_b = client.post(
            "/api/statements/upload",
            headers=analyst_headers,
            files=[
                ("files", ("b1.pdf", b"%PDF-1.4-b1", "application/pdf")),
                ("files", ("b2.pdf", b"%PDF-1.4-b2", "application/pdf")),
            ],
        )
    assert r_b.status_code == 200
    assert r_b.json()["success_count"] == 2
    all_after_branches = client.get("/api/customers", headers=viewer_headers).json()
    b1 = next(c for c in all_after_branches if c["name"] == "X OTOMOTİV MERKEZ")
    b2 = next(c for c in all_after_branches if c["name"] == "Y OTOMOTİV ŞUBE")
    assert b1["id"] != b2["id"]
    assert b1["net_balance"] == 5000.0
    assert b2["net_balance"] == 9000.0

    # Mismatched customer_id override must be rejected without mixing ledgers
    fake_branch_2_v2 = fake_branch_2.model_copy(update={"source_hash": "branch_2_v2_hash"})
    with patch("app.services.analysis_service.parse_parasut_pdf_bytes", return_value=fake_branch_2_v2):
        r_mismatch = client.post(
            "/api/statements/upload",
            headers=analyst_headers,
            data={"customer_id": str(b1["id"])},
            files=[("files", ("wrong.pdf", b"%PDF-1.4-wrong", "application/pdf"))],
        )
    assert r_mismatch.status_code == 200
    assert r_mismatch.json()["error_count"] == 1
    assert r_mismatch.json()["results"][0]["code"] == "CUSTOMER_MISMATCH"
    b1_detail = client.get(f"/api/customers/{b1['id']}", headers=viewer_headers).json()
    assert len(b1_detail["transactions"]) == 1
