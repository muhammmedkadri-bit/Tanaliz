from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.database import Base, get_db
from app.main import app
from app.services import parasut_client as pc
from app.services import parasut_sync as ps
from app.tests.fake_parasut import FakeParasut

engine_holder: dict = {}


def _seed_from_parasut(engine) -> None:
    """Müşterileri gerçek akıştaki gibi Paraşüt senkronuyla oluştur."""
    fake = FakeParasut()
    fake.add_contact("10", "Mert Oto cizre", city="Şırnak")
    fake.add_tx("10", "2026-11-01", "sales_invoice", "11850")
    fake.add_tx("10", "2026-11-20", "contact_debit", "7150")
    fake.add_contact("11", "ELEKTRA 21 SANAYİ", city="Diyarbakır")
    for i in range(8):
        fake.add_tx("11", f"2026-{6 + i // 2:02d}-{5 + (i % 2) * 10:02d}", "sales_invoice", "30000")
    for i in range(4):
        fake.add_tx("11", f"2026-{7 + i:02d}-25", "contact_debit", "12000")
    fake.add_contact("12", "TATAR OTO AKSESUAR", city="Siirt")
    fake.add_tx("12", "2026-09-01", "sales_invoice", "5000")
    fake.add_tx("12", "2026-09-10", "contact_debit", "5000")
    fake.add_contact("13", "X OTOMOTİV MERKEZ", city="Van")
    fake.contacts["13"]["tax_number"] = "3216549870"
    fake.add_tx("13", "2026-12-01", "sales_invoice", "5000")
    fake.add_contact("14", "Y OTOMOTİV ŞUBE", city="Van")
    fake.contacts["14"]["tax_number"] = "3216549870"
    fake.add_tx("14", "2026-12-02", "sales_invoice", "9000")

    http = httpx.Client(transport=httpx.MockTransport(fake.handler))
    Session = sessionmaker(bind=engine, autoflush=False)
    with Session() as db:
        conn = pc.get_connection(db)
        conn.refresh_token = "r1"
        conn.access_token = "tok"
        conn.access_expires_at = datetime.now(timezone.utc) + timedelta(minutes=5)
        db.commit()
        res = ps.run_sync(
            db,
            budget_limit=1000,
            client_factory=lambda s, b: pc.ParasutClient(s, b, http=http, sleep=lambda _: None),
        )
        assert res.stopped_reason is None, res.stopped_reason
        assert res.customers_created == 5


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
    engine_holder["engine"] = engine
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()


def test_full_multi_user_sync_and_scoring_flow(client: TestClient):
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

    # Viewer cannot trigger a Paraşüt sync
    r_forbidden = client.post("/api/parasut/sync", headers=viewer_headers, json={})
    assert r_forbidden.status_code == 403

    # 3. Customers arrive through the Paraşüt sync
    _seed_from_parasut(engine_holder["engine"])

    # 4. Viewer sees the exact same shared company data
    r_dash = client.get("/api/dashboard/summary", headers=viewer_headers)
    assert r_dash.status_code == 200
    dash = r_dash.json()
    assert dash["total_customers"] == 5

    customers = client.get("/api/customers", headers=viewer_headers).json()
    assert len(customers) == 5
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
    assert len(detail["transactions"]) == 12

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
    assert dash_arch["total_customers"] == 4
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
    all_after_branches = client.get("/api/customers", headers=viewer_headers).json()
    b1 = next(c for c in all_after_branches if c["name"] == "X OTOMOTİV MERKEZ")
    b2 = next(c for c in all_after_branches if c["name"] == "Y OTOMOTİV ŞUBE")
    assert b1["id"] != b2["id"]
    assert b1["net_balance"] == 5000.0
    assert b2["net_balance"] == 9000.0
