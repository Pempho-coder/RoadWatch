"""Tests for districts and the Reports page. Run with:  python -m unittest
They use a temporary database, so your real reports are never touched. They never call Groq."""
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

import ai
import db

_folder = tempfile.TemporaryDirectory()
db.DB_FILE = Path(_folder.name) / "test.db"
ai.settings = lambda: {"GROQ_API_KEY": "", "GROQ_MODEL": "test", "OFFICER_PASSWORD": "test-password"}

# A database from before districts, with one report in it.
with closing(sqlite3.connect(db.DB_FILE)) as con, con:
    con.executescript(db.TABLES)
    con.execute("INSERT INTO hazards (id, hazard_type, severity, landmark, lat, lng, created, updated) VALUES"
                " (1, 'Pothole', 'High', 'Old market', -14.3779, 34.3332, '2026-01-01 08:00', '2026-01-01 08:00')")
    con.execute("INSERT INTO reports (hazard_id, created, description) VALUES (1, '2026-01-01 08:00', 'private words')")

import app  # noqa: E402  (it must start after the temporary database is ready)
import districts  # noqa: E402


class Districts(unittest.TestCase):
    def test_known_towns(self):
        towns = {"Lilongwe": (-13.9626, 33.7741), "Blantyre": (-15.7861, 35.0058), "Zomba": (-15.385, 35.3188),
                 "Mzimba": (-11.4656, 34.0207), "Mchinji": (-13.7984, 32.8802), "Karonga": (-9.9333, 33.9333),
                 "Nkhata Bay": (-11.6066, 34.2907), "Mangochi": (-14.478, 35.2645), "Dedza": (-14.3779, 34.3332)}
        for name, place in towns.items():
            self.assertEqual(districts.find(*place), name)

    def test_outside_every_border(self):
        self.assertEqual(districts.find(-13.0, 32.6), "Unknown")  # in Zambia

    def test_all_28_districts(self):
        self.assertEqual(len(districts.NAMES), 28)


class Reports(unittest.TestCase):
    def setUp(self):
        app._recent.clear()
        self.web = app.app.test_client()

    def send(self, **changes):
        form = {"description": "private words", "landmark": "Town hall", "lat": "-15.7861", "lng": "35.0058",
                "hazard_type": "Pothole", "severity": "Medium", **changes}
        return self.web.post("/api/reports", data=form)

    def test_old_report_is_kept_and_gets_a_district(self):
        old = [h for h in self.web.get("/api/hazards").get_json() if h["id"] == 1][0]
        self.assertEqual((old["landmark"], old["district"], old["kind"], old["report_count"]),
                         ("Old market", "Dedza", "hazard", 1))

    def test_setup_twice_changes_nothing(self):
        before = db.read("SELECT * FROM hazards")
        db.setup()
        self.assertEqual(before, db.read("SELECT * FROM hazards"))

    def test_new_report_gets_a_district_and_a_number(self):
        sent = self.send().get_json()
        hazard = [h for h in self.web.get("/api/hazards").get_json() if h["id"] == sent["hazard"]][0]
        self.assertEqual(hazard["district"], "Blantyre")
        mine = self.web.get(f"/api/my-reports?numbers={sent['report']},999999,abc").get_json()
        self.assertEqual([(r["report"], r["status"]) for r in mine], [(sent["report"], "Reported")])
        self.assertNotIn("private words", str(mine))

    def test_my_reports_without_numbers(self):
        self.assertEqual(self.web.get("/api/my-reports").get_json(), [])

    def test_public_never_gets_private_words(self):
        self.assertNotIn("private words", self.web.get("/api/hazards").get_data(as_text=True))

    def test_old_link_still_works(self):
        reply = self.web.get("/hazards?district=Dedza&severity=High")
        self.assertEqual((reply.status_code, reply.location), (302, "/reports?district=Dedza&severity=High"))
        self.assertEqual(self.web.get("/reports").status_code, 200)

    def test_only_officers_see_download_and_rejected(self):
        page = self.web.get("/reports").get_data(as_text=True)
        self.assertNotIn('id="download"', page)
        self.assertNotIn("<option>Rejected</option>", page)
        self.web.post("/api/login", data={"password": "test-password"})
        page = self.web.get("/reports").get_data(as_text=True)
        self.assertIn('id="download"', page)
        self.assertIn("<option>Rejected</option>", page)


if __name__ == "__main__":
    unittest.main()
