import json
import os
import sqlite3
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
from forecaster import evaluate_medicine_record, CONTEXT_PROFILES
from optimizer import compute_lateral_transfers, answer_supply_query

DB_PATH = os.environ.get("MEDGUARD_DB", "medguard.db")


def init_db(db_path: str = DB_PATH) -> None:
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS inventory (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            clinic_id TEXT NOT NULL,
            name TEXT NOT NULL,
            stock INTEGER NOT NULL,
            daily_usage REAL NOT NULL,
            criticality REAL NOT NULL,
            cold_chain INTEGER NOT NULL DEFAULT 0,
            substitute TEXT,
            history_json TEXT NOT NULL
        )
    """)
    cur.execute("SELECT COUNT(*) FROM inventory")
    if cur.fetchone()[0] == 0:
        seed = [
            ("PHC-Rampur", "ORS Sachets (WHO Formula)", 140, 45, 1.5, 0, "Zinc + Homemade Sugar-Salt Solution", json.dumps([36, 38, 40, 42, 44, 46, 48])),
            ("PHC-Rampur", "Amoxicillin 250mg Suspension", 38, 12, 1.5, 0, "Azithromycin Pediatric Suspension", json.dumps([10, 11, 11, 12, 12, 13, 13])),
            ("PHC-Rampur", "Oxytocin 10 IU Injection", 22, 4, 1.5, 1, "Misoprostol 600mcg Oral (PPH Protocol)", json.dumps([3, 4, 4, 4, 5, 4, 4])),
            ("PHC-Rampur", "Paracetamol 500mg Tablets", 950, 80, 1.0, 0, "Ibuprofen 400mg (non-dengue cases)", json.dumps([75, 78, 80, 82, 79, 81, 83])),
            ("PHC-Rampur", "Insulin Human Regular", 18, 3, 1.5, 1, "Refer to District Cold-Chain Unit", json.dumps([3, 3, 2, 3, 4, 3, 3])),
            ("CHC-Block-HQ", "ORS Sachets (WHO Formula)", 1200, 50, 1.5, 0, "Zinc + ORS", json.dumps([48, 50, 49, 51, 50, 52, 50])),
            ("CHC-Block-HQ", "Amoxicillin 250mg Suspension", 450, 15, 1.5, 0, "Azithromycin", json.dumps([14, 15, 15, 16, 15, 14, 15])),
            ("District-Depot", "Oxytocin 10 IU Injection", 300, 8, 1.5, 1, "Misoprostol 600mcg", json.dumps([8, 8, 7, 9, 8, 8, 8])),
            ("District-Depot", "Insulin Human Regular", 240, 6, 1.5, 1, "Cold-Chain Depot Reserve", json.dumps([6, 6, 5, 6, 7, 6, 6])),
        ]
        cur.executemany(
            "INSERT INTO inventory (clinic_id, name, stock, daily_usage, criticality, cold_chain, substitute, history_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            seed
        )
    conn.commit()
    conn.close()


def fetch_all_records(db_path: str = DB_PATH):
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    rows = conn.execute("SELECT * FROM inventory").fetchall()
    conn.close()
    result = []
    for r in rows:
        item = dict(r)
        item["history"] = json.loads(item.pop("history_json"))
        item["cold_chain"] = bool(item["cold_chain"])
        result.append(item)
    return result


class MedGuardHandler(SimpleHTTPRequestHandler):
    def _send_json(self, payload, status=200):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self._send_json({"ok": True})

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/state":
            params = parse_qs(parsed.query)
            ctx = params.get("context", ["rural_monsoon"])[0]
            clinic = params.get("clinic", ["PHC-Rampur"])[0]
            all_recs = fetch_all_records()
            clinic_recs = [r for r in all_recs if r["clinic_id"] == clinic]
            evaluated = [evaluate_medicine_record(r, ctx) for r in clinic_recs]
            transfers = compute_lateral_transfers(all_recs, ctx)
            return self._send_json({
                "context": ctx,
                "context_info": CONTEXT_PROFILES.get(ctx, CONTEXT_PROFILES["urban_peri"]),
                "clinic": clinic,
                "inventory": evaluated,
                "lateral_transfers": transfers
            })
        return super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        length = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(length).decode("utf-8") if length else "{}"
        data = json.loads(raw)

        if parsed.path == "/api/chat":
            ctx = data.get("context", "rural_monsoon")
            clinic = data.get("clinic", "PHC-Rampur")
            query = data.get("query", "")
            recs = [r for r in fetch_all_records() if r["clinic_id"] == clinic]
            evaluated = [evaluate_medicine_record(r, ctx) for r in recs]
            reply = answer_supply_query(query, evaluated, ctx)
            return self._send_json({"reply": reply})

        if parsed.path == "/api/transfer":
            med_name = data.get("medicine")
            from_c = data.get("from_clinic")
            to_c = data.get("to_clinic")
            units = int(data.get("units", 0))
            if not med_name or units <= 0:
                return self._send_json({"error": "Invalid transfer parameters"}, 400)
            conn = sqlite3.connect(DB_PATH)
            conn.execute("UPDATE inventory SET stock = MAX(0, stock - ?) WHERE clinic_id = ? AND name = ?", (units, from_c, med_name))
            conn.execute("UPDATE inventory SET stock = stock + ? WHERE clinic_id = ? AND name = ?", (units, to_c, med_name))
            conn.commit()
            conn.close()
            return self._send_json({"ok": True, "transferred": units})

        if parsed.path == "/api/upsert":
            clinic = data.get("clinic", "PHC-Rampur")
            name = str(data.get("name", "")).strip()
            stock = int(data.get("stock", 0))
            daily = float(data.get("daily_usage", 1))
            crit = float(data.get("criticality", 1.0))
            if not name or stock < 0 or daily <= 0:
                return self._send_json({"error": "Invalid medicine data"}, 400)
            conn = sqlite3.connect(DB_PATH)
            cur = conn.cursor()
            row = cur.execute("SELECT id, history_json FROM inventory WHERE clinic_id = ? AND LOWER(name) = LOWER(?)", (clinic, name)).fetchone()
            if row:
                hist = json.loads(row[1]) + [daily]
                cur.execute("UPDATE inventory SET stock = ?, daily_usage = ?, criticality = ?, history_json = ? WHERE id = ?", (stock, daily, crit, json.dumps(hist[-14:]), row[0]))
            else:
                cur.execute(
                    "INSERT INTO inventory (clinic_id, name, stock, daily_usage, criticality, cold_chain, substitute, history_json) VALUES (?, ?, ?, ?, ?, 0, 'Consult Medical Officer', ?)",
                    (clinic, name, stock, daily, crit, json.dumps([daily] * 7))
                )
            conn.commit()
            conn.close()
            return self._send_json({"ok": True})

        return self._send_json({"error": "Not found"}, 404)


if __name__ == "__main__":
    init_db()
    port = int(os.environ.get("PORT", 8000))
    print(f"MedGuard AI Full-Stack Server running at http://localhost:{port}")
    ThreadingHTTPServer(("0.0.0.0", port), MedGuardHandler).serve_forever()
