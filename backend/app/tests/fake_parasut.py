"""Testler için sahte Paraşüt API'si (httpx.MockTransport ile)."""

from __future__ import annotations

from decimal import Decimal

import httpx

from app.services import parasut_sync as ps


class FakeParasut:
    """Paraşüt API'sini taklit eder: cari listesi + yeniden eskiye ekstre (yürüyen bakiyeli)."""

    def __init__(self) -> None:
        self.contacts: dict[str, dict] = {}
        self.txs: dict[str, list[dict]] = {}  # eskiden yeniye
        self.calls: list[str] = []
        self.next_id = 1000
        self.balance_offset: dict[str, Decimal] = {}

    def add_contact(self, cid: str, name: str, city: str = "Iğdır") -> None:
        self.contacts[cid] = {"name": name, "city": city, "tax_number": "1234567890"}
        self.txs[cid] = []

    def add_tx(self, cid: str, day: str, ttype: str, amount: str, desc: str = "") -> str:
        self.next_id += 1
        tid = str(self.next_id)
        self.txs[cid].append(
            {"id": tid, "date": day, "type": ttype, "amount": Decimal(amount), "desc": desc}
        )
        return tid

    def balance(self, cid: str) -> Decimal:
        bal = Decimal("0")
        for t in self.txs[cid]:
            bal += t["amount"] * ps.TYPE_MAP[t["type"]][0]
        return bal

    def handler(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        self.calls.append(path)
        if path.endswith("/token"):
            return httpx.Response(200, json={"access_token": "tok", "expires_in": 300, "refresh_token": "r2"})
        page = int(request.url.params.get("page[number]", "1"))
        size = int(request.url.params.get("page[size]", "25"))
        if path.endswith("/contacts"):
            ids = sorted(self.contacts)
            chunk = ids[(page - 1) * size : page * size]
            data = [
                {
                    "id": cid,
                    "type": "contacts",
                    "attributes": {
                        **self.contacts[cid],
                        "trl_balance": str(self.balance(cid) + self.balance_offset.get(cid, Decimal("0"))),
                    },
                }
                for cid in chunk
            ]
            return httpx.Response(200, json={"data": data, "meta": {"total_pages": max(1, -(-len(ids) // size))}})
        if path.endswith("/transaction_history_items"):
            cid = path.split("/")[-2]
            rows = []
            bal = Decimal("0")
            for t in self.txs[cid]:
                bal += t["amount"] * ps.TYPE_MAP[t["type"]][0]
                rows.append((t, bal))
            rows.sort(key=lambda r: (r[0]["date"], int(r[0]["id"])), reverse=True)
            chunk = rows[(page - 1) * size : page * size]
            data, included = [], []
            for t, b in chunk:
                data.append(
                    {
                        "id": t["id"],
                        "type": "transaction_history_items",
                        "attributes": {"trl_balance": str(b)},
                        "relationships": {"transaction": {"data": {"id": t["id"], "type": "transactions"}}},
                    }
                )
                rels = {}
                if t["type"] == "sales_invoice":
                    rels["sales_invoice"] = {"data": {"id": "inv" + t["id"], "type": "sales_invoices"}}
                    included.append(
                        {
                            "id": "inv" + t["id"],
                            "type": "sales_invoices",
                            "attributes": {"invoice_no": "TNT" + t["id"], "due_date": t["date"], "description": t["desc"]},
                        }
                    )
                included.append(
                    {
                        "id": t["id"],
                        "type": "transactions",
                        "attributes": {
                            "date": t["date"],
                            "transaction_type": t["type"],
                            "amount_in_trl": str(t["amount"]),
                            "description": t["desc"],
                        },
                        "relationships": rels,
                    }
                )
            total_pages = max(1, -(-len(rows) // size))
            return httpx.Response(200, json={"data": data, "included": included, "meta": {"total_pages": total_pages}})
        return httpx.Response(404)

    def history_calls(self) -> int:
        return sum(1 for c in self.calls if c.endswith("/transaction_history_items"))
