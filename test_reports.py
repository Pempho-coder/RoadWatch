"""Tests for districts and the Reports page. Run with:  python -m unittest
They use a temporary database, so your real reports are never touched. They never call Groq."""
import io
import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from datetime import date
from pathlib import Path
from unittest import mock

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

app.UPLOADS = Path(_folder.name)  # test photos never go into the real uploads folder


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


def fake_groq(content):
    return mock.patch("ai.call_groq", return_value={"choices": [{"message": {"content": content}}]})


class RepairCheck(unittest.TestCase):
    """Uses fake AI answers, so Groq is never called."""
    def setUp(self):
        app._recent.clear()
        key = mock.patch("ai.has_key", return_value=True)
        key.start()
        self.addCleanup(key.stop)
        self.web = app.app.test_client()
        self.name = self.id().encode()  # makes this test's photos different from the others
        self.hazard = self.web.post("/api/reports", data={
            "landmark": "Bridge", "lat": "-15.38", "lng": "35.31", "hazard_type": "Other", "severity": "Low",
            "photo": self.photo(b"before")}).get_json()["hazard"]
        self.web.post("/api/login", data={"password": "test-password"})

    def photo(self, words):
        return io.BytesIO(b"\xff\xd8\xff" + self.name + words), "photo.jpg"

    def check(self, web=None):
        return (web or self.web).post(f"/api/hazards/{self.hazard}/repair", data={"photo": self.photo(b"after")})

    def saved(self, web=None):
        return [h for h in (web or self.web).get("/api/hazards").get_json() if h["id"] == self.hazard][0]

    def test_result_is_saved_and_status_stays(self):
        with fake_groq('{"result": "Looks repaired", "reason": "The hole is filled."}') as groq:
            self.assertEqual(self.check().status_code, 201)
            self.check()
        self.assertEqual(groq.call_count, 1)  # the same two photos are only sent once
        parts = groq.call_args.kwargs["json"]["messages"][1]["content"]
        self.assertEqual([p["type"] for p in parts], ["text", "image_url", "text", "image_url"])
        hazard = self.saved()
        self.assertEqual(hazard["status"], "Reported")
        self.assertEqual((hazard["repairs"][0]["result"], hazard["repairs"][0]["reason"]),
                         ("Looks repaired", "The hole is filled."))

    def test_bad_answers_and_failures_save_nothing(self):
        for content in ('{"result": "Perfect"}', "not json", "[]", "null"):
            with fake_groq(content):
                self.assertEqual(self.check().status_code, 503)
        with mock.patch("ai.call_groq", side_effect=ai.AIError("Groq is down.")):
            self.assertIn("Groq is down.", self.check().get_json()["error"])
        self.assertEqual(self.saved()["repairs"], [])

    def test_public_cannot_check_or_see(self):
        with fake_groq('{"result": "Cannot tell", "reason": "Dark."}') as groq:
            public = app.app.test_client()
            self.assertEqual(self.check(public).status_code, 403)
            groq.assert_not_called()
            self.check()
        self.assertNotIn("repairs", self.saved(public))
        self.assertEqual(public.get(f"/uploads/{self.saved()['repairs'][0]['after_photo']}").status_code, 403)

    def test_delete_removes_after_photo(self):
        with fake_groq('{"result": "Still damaged", "reason": "The hole is there."}'):
            self.check()
        photo = app.UPLOADS / self.saved()["repairs"][0]["after_photo"]
        self.assertTrue(photo.exists())
        self.web.post(f"/api/hazards/{self.hazard}/delete")
        self.assertFalse(photo.exists())
        self.assertEqual(db.read("SELECT * FROM repairs WHERE hazard_id = ?", (self.hazard,)), [])


class AskRoadWatch(unittest.TestCase):
    """Uses fake AI answers, so Groq is never called."""
    def setUp(self):
        app._recent.clear()
        db.write("DELETE FROM ai_answers")
        key = mock.patch("ai.has_key", return_value=True)
        key.start()
        self.addCleanup(key.stop)
        self.web = app.app.test_client()
        self.web.post("/api/login", data={"password": "test-password"})

    def ask(self, question="What should we repair first in Lilongwe?"):
        return self.web.post("/api/ask", data={"question": question})

    def test_question_becomes_filters_and_is_sent_once(self):
        with fake_groq('{"about_reports": true, "district": "Lilongwe", "date": 7}') as groq:
            filters = self.ask().get_json()["filters"]
            self.ask("what should we repair  first in lilongwe?")
        self.assertEqual(groq.call_count, 1)
        self.assertEqual({k: v for k, v in filters.items() if v}, {"district": "Lilongwe", "date": "7"})
        self.assertIn('"Nkhata Bay"', groq.call_args.kwargs["json"]["messages"][0]["content"])

    def test_only_our_own_values_are_accepted(self):
        for wrong in ('"district": "Atlantis"', '"severity": "Extreme"', '"date": 90', '"landmark": "Airport"',
                      '"district": ["Lilongwe"]'):
            with fake_groq('{"about_reports": true, %s}' % wrong):
                self.assertEqual(self.ask().status_code, 503, wrong)
        with fake_groq('{"about_reports": true, "landmark": "city mall"}'):
            self.assertEqual(self.ask("Potholes near City Mall").get_json()["filters"]["q"], "city mall")

    def test_question_about_something_else(self):
        with fake_groq('{"about_reports": false, "district": "Lilongwe"}'):
            self.assertIsNone(self.ask("Who won the football?").get_json()["filters"])

    def test_ranking_and_reasons(self):
        base = {"hazard_type": "Pothole", "district": "Dedza", "landmark": "x"}
        ranked = app.rank_places([
            {**base, "id": 1, "severity": "Low", "report_count": 50, "created": "2025-01-01 08:00"},
            {**base, "id": 2, "severity": "High", "report_count": 1, "created": "2026-12-17 08:00"},
            {**base, "id": 3, "severity": "Medium", "report_count": 3, "created": "2026-12-07 08:00"}],
            date(2026, 12, 17))
        self.assertEqual([(p["id"], p["points"]) for p in ranked], [(2, 65), (3, 55), (1, 50)])
        self.assertEqual(ranked[1]["reasons"], ["Medium severity: 30 points", "3 reports: 15 points", "open 10 days: 10 points"])

    def brief(self):
        ids = ",".join(str(h["id"]) for h in db.read("SELECT id FROM hazards"))
        return self.web.post("/api/brief", data={"ids": ids}).get_json()

    def test_brief_uses_open_places_and_never_private_words(self):
        fixed = db.write("INSERT INTO hazards (hazard_type, severity, landmark, lat, lng, status, district, created, updated)"
                         " VALUES ('Pothole', 'High', 'Fixed place', -14, 34, 'Fixed', 'Dedza', '2026-01-01 08:00', '')")[0]
        with fake_groq('{"summary": "Start with the pothole at Old market."}') as groq:
            answer = self.brief()
            self.brief()
        self.assertEqual(groq.call_count, 1)
        self.assertEqual(answer["summary"], "Start with the pothole at Old market.")
        self.assertNotIn(fixed, [p["id"] for p in answer["places"]])
        self.assertLessEqual(len(answer["places"]), 5)
        sent = groq.call_args.kwargs["json"]["messages"][1]["content"]
        self.assertNotIn("private words", sent)
        self.assertEqual(set(json.loads(sent)[0]),
                         {"type", "severity", "district", "landmark", "report_count", "days_open"})

    def test_bad_summary_is_not_shown_but_ranking_is(self):
        for summary in ("It has 98765 reports.", "word " * 81, ""):
            with fake_groq(json.dumps({"summary": summary})):
                answer = self.brief()
            self.assertEqual(answer["summary"], "")
            self.assertTrue(answer["problem"] and answer["places"])

    def test_public_cannot_ask(self):
        public = app.app.test_client()
        with fake_groq("{}") as groq:
            self.assertEqual(public.post("/api/ask", data={"question": "x"}).status_code, 403)
            self.assertEqual(public.post("/api/brief", data={"ids": "1"}).status_code, 403)
            groq.assert_not_called()
        self.assertNotIn('id="ask"', public.get("/reports").get_data(as_text=True))


class SmarterReporting(unittest.TestCase):
    """Uses fake AI answers, so Groq is never called."""
    GOOD = {"hazard_type": "Pothole", "severity": "High", "reason": "Deep hole.", "sure": True,
            "at_risk": ["Pedestrians", "Motorcyclists"], "tip": "Slow down early.", "language": "Chichewa",
            "english": "There is a big hole.", "face_or_plate": True}

    def setUp(self):
        app._recent.clear()
        db.write("DELETE FROM ai_answers")
        key = mock.patch("ai.has_key", return_value=True)
        key.start()
        self.addCleanup(key.stop)
        self.web = app.app.test_client()

    def form(self, text, photo=True):
        form = {"description": text}
        if photo:
            form["photo"] = (io.BytesIO(b"\xff\xd8\xff" + b"road"), "photo.jpg")
        return form

    def analyse(self, answer, text="Pali dzenje lalikulu", photo=True):
        with fake_groq(json.dumps(answer)) as groq:
            reply = self.web.post("/api/analyse", data=self.form(text, photo)).get_json()
        self.calls = groq.call_count
        return reply["suggestion"]

    def send(self, text):
        sent = self.web.post("/api/reports", data={
            **self.form(text), "landmark": "Shop", "lat": "-13.96", "lng": "33.77", "hazard_type": "Other",
            "severity": "High", "translation": "made up by the page"}).get_json()
        return db.read("SELECT * FROM reports WHERE id = ?", (sent["report"],))[0]

    def test_one_request_gives_everything_but_the_translation_is_kept_back(self):
        got = self.analyse(self.GOOD)
        self.assertEqual(self.calls, 1)
        self.assertEqual((got["at_risk"], got["tip"], got["face_or_plate"]),
                         (["Motorcyclists", "Pedestrians"], "Slow down early.", True))
        self.assertNotIn("english", got)

    def test_officers_get_the_translation_and_the_public_does_not(self):
        self.analyse(self.GOOD)
        self.assertEqual(self.send("Pali dzenje lalikulu")["translation"], "There is a big hole.")
        self.assertEqual(self.send("Changed words")["translation"], "")  # never beside words it was not made for
        self.assertNotIn("There is a big hole.", self.web.get("/api/hazards").get_data(as_text=True))
        self.web.post("/api/login", data={"password": "test-password"})
        self.assertIn("There is a big hole.", self.web.get("/api/hazards").get_data(as_text=True))

    def test_wrong_values_are_left_out(self):
        got = self.analyse({**self.GOOD, "at_risk": ["Cyclists", "Aliens"], "tip": "Drive at 30 km/h.", "face_or_plate": "yes"})
        self.assertEqual((got["hazard_type"], got["at_risk"], got["tip"], got["face_or_plate"]),
                         ("Pothole", ["Cyclists"], "", False))
        self.assertEqual(self.analyse({**self.GOOD, "at_risk": "Drivers", "tip": None}, "x")["at_risk"], [])
        self.assertFalse(self.analyse(self.GOOD, "no photo", photo=False)["face_or_plate"])
        self.analyse({**self.GOOD, "language": "English"}, "A big hole")
        self.assertEqual(self.send("A big hole")["translation"], "")

    def test_old_saved_answers_still_work(self):
        photo = b"\xff\xd8\xff" + b"road"
        old = {"hazard_type": "Pothole", "severity": "Low", "reason": "Old answer.", "sure": True}
        db.write("INSERT INTO ai_answers VALUES (?, ?)", (ai.report_question("old words", photo), json.dumps(old)))
        self.assertEqual(self.analyse(self.GOOD, "old words"), old)
        self.assertEqual(self.calls, 0)
        self.assertEqual(self.send("old words")["translation"], "")


if __name__ == "__main__":
    unittest.main()
