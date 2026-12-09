import os
import tempfile
import unittest
from forecaster import holt_linear_forecast, evaluate_medicine_record
from optimizer import compute_lateral_transfers, answer_supply_query
from server import init_db, fetch_all_records


class TestMedGuardSuite(unittest.TestCase):
    def test_holt_forecast_detects_upward_trend(self):
        res = holt_linear_forecast([10, 12, 14, 16, 18, 20])
        self.assertGreater(res["forecast"], 20.0)
        self.assertGreater(res["trend"], 0.0)

    def test_critical_classification_under_monsoon_surge(self):
        med = {"name": "ORS", "stock": 90, "daily_usage": 40, "criticality": 1.5, "history": [38, 40, 42, 44]}
        evaluated = evaluate_medicine_record(med, "rural_monsoon")
        self.assertEqual(evaluated["status"], "critical")
        self.assertGreater(evaluated["safety_stock"], 0)
        self.assertEqual(len(evaluated["trajectory"]), 15)

    def test_lateral_transfer_optimization(self):
        records = [
            {"clinic_id": "PHC-A", "name": "ORS", "stock": 50, "daily_usage": 40, "criticality": 1.5, "cold_chain": False, "history": [40, 40, 40]},
            {"clinic_id": "CHC-B", "name": "ORS", "stock": 1500, "daily_usage": 30, "criticality": 1.5, "cold_chain": False, "history": [30, 30, 30]}
        ]
        proposals = compute_lateral_transfers(records, "rural_monsoon")
        self.assertEqual(len(proposals), 1)
        self.assertEqual(proposals[0]["from_clinic"], "CHC-B")
        self.assertEqual(proposals[0]["to_clinic"], "PHC-A")

    def test_assistant_outbreak_stress_test(self):
        med = evaluate_medicine_record({"name": "Insulin", "stock": 30, "daily_usage": 4, "criticality": 1.5, "cold_chain": True}, "remote_hill")
        reply = answer_supply_query("Run outbreak stress test", [med], "remote_hill")
        self.assertIn("+50%", reply)
        self.assertIn("Insulin", reply)

    def test_sqlite_seeding_and_retrieval(self):
        fd, tmp_db = tempfile.mkstemp(suffix=".db")
        os.close(fd)
        try:
            init_db(tmp_db)
            rows = fetch_all_records(tmp_db)
            self.assertGreaterEqual(len(rows), 5)
        finally:
            os.remove(tmp_db)


if __name__ == "__main__":
    unittest.main(verbosity=2)
