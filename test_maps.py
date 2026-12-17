"""Tests for place search and routes. Run with:  python -m unittest
They use saved fake replies, so Nominatim and OSRM are never called."""
import json
import unittest
from pathlib import Path
from unittest import mock

import test_reports  # noqa: F401  (it sets up the temporary database first)
import app
import db
import districts
import maps

PLACE = {"lat": "-13.9542845", "lon": "33.7932367", "name": "Bingu Centre", "category": "building",
         "display_name": "Bingu Centre, Chilembe Road, Lilongwe", "address": {"road": "Chilembe Road", "city": "Lilongwe"}}
AREA = {"lat": "-14.2374", "lon": "34.3196", "name": "Dedza", "category": "boundary", "display_name": "Dedza", "address": {}}
ROUTE = {"code": "Ok", "waypoints": [{"distance": 4.2}, {"distance": 310.7}], "routes": [
    {"distance": 4512.3, "duration": 420.6, "geometry": {"coordinates": [[33.77, -13.96], [33.78, -13.955]]}}]}


def fake_reply(content, code=200):
    return mock.patch("maps.requests.get", return_value=mock.Mock(status_code=code, json=lambda: content))


class Maps(unittest.TestCase):
    def setUp(self):
        app._recent.clear()
        maps._next_turn.clear()
        db.write("DELETE FROM map_answers")
        self.slept = mock.patch("maps.time.sleep").start()
        self.addCleanup(mock.patch.stopall)
        self.web = app.app.test_client()

    def test_search_is_saved_and_names_our_app(self):
        with fake_reply([AREA, PLACE]) as service:
            first = self.web.get("/api/places?q=Bingu").get_json()
            self.assertEqual(self.web.get("/api/places?q=%20bingu%20").get_json(), first)
        self.assertEqual(service.call_count, 1)
        self.assertIn("RoadWatch AI", service.call_args.kwargs["headers"]["User-Agent"])
        self.assertEqual(service.call_args.kwargs["params"]["countrycodes"], "mw")
        self.assertEqual((first[0]["name"], first[0]["area"], first[0]["district"]),
                         ("Bingu Centre", "Chilembe Road, Lilongwe", "Lilongwe"))
        self.assertIn("not the town", first[1]["area"])  # the middle of a district comes last, and says so

    def test_at_most_one_request_a_second(self):
        with fake_reply([]):
            for name in ("one", "two", "three"):
                self.web.get(f"/api/places?q={name}")
        waits = [round(call.args[0]) for call in self.slept.call_args_list]
        self.assertEqual(waits, [0, 1, 2])

    def test_route_is_saved(self):
        with fake_reply(ROUTE) as service:
            answer = self.web.get("/api/route?from=-13.96,33.77&to=-13.955,33.78").get_json()
            self.web.get("/api/route?from=-13.96001,33.77001&to=-13.955,33.78")
        self.assertEqual(service.call_count, 1)
        self.assertEqual(answer, {"metres": 4512, "seconds": 421, "line": [[-13.96, 33.77], [-13.955, 33.78]],
                                  "start_gap": 4, "end_gap": 311})

    def test_failures_are_explained_and_not_saved(self):
        route = "/api/route?from=-13.96,33.77&to=-13.955,33.78"
        with mock.patch("maps.requests.get", side_effect=maps.requests.ConnectionError):
            self.assertIn("not answering", self.web.get(route).get_json()["error"])
            self.assertEqual(self.web.get("/api/places?q=bingu").status_code, 503)
        for content, code in (({"code": "NoRoute"}, 400), ({"message": "busy"}, 429), ([], 200), ({"code": "Ok", "routes": []}, 200)):
            with fake_reply(content, code):
                self.assertEqual(self.web.get(route).status_code, 503)
        self.assertEqual(db.read("SELECT * FROM map_answers"), [])

    def test_photos_need_an_author_and_a_licence(self):
        def page(index, mime="image/jpeg", image="https://upload.wikimedia.org/a.jpg", **about):
            about = {"Artist": '<a href="x">Ann &amp; Co</a>', "LicenseShortName": "CC BY 4.0", **about}
            return {"index": index, "title": f"File:Photo {index}.jpg", "imageinfo": [{
                "mime": mime, "thumburl": image, "descriptionurl": "https://commons.wikimedia.org/wiki/File:a",
                "extmetadata": {k: {"value": v} for k, v in about.items()}}]}
        pages = [page(9), page(8), page(7, image="https://thumb.wikimedia.org/a.jpg"), page(6), page(1, mime="image/svg+xml"), page(2, Artist=""),
                 page(3, LicenseShortName=""), page(4, image="https://bad.example/a.jpg")]
        with fake_reply({"query": {"pages": pages}}) as service:
            found = self.web.get("/api/photos?at=-13.95,33.79").get_json()
            self.web.get("/api/photos?at=-13.95,33.79")
        self.assertEqual(service.call_count, 1)
        self.assertEqual([p["title"] for p in found], ["Photo 6", "Photo 7", "Photo 8"])
        self.assertEqual((found[0]["author"], found[0]["licence"]), ("Ann & Co", "CC BY 4.0"))
        with fake_reply({"batchcomplete": True}):
            self.assertEqual(self.web.get("/api/photos?at=-14.5,34.5").get_json(), [])  # no photos there
        with fake_reply({"error": {}}):
            self.assertEqual(self.web.get("/api/photos?at=-15,34.5").status_code, 503)

    def test_wrong_places_never_reach_the_service(self):
        with fake_reply(ROUTE) as service:
            for query in ("from=&to=", "from=1,2,3&to=-14,34", "from=nan,nan&to=-14,34", "from=51.5,0.1&to=-14,34"):
                self.assertEqual(self.web.get(f"/api/route?{query}").status_code, 400, query)
            service.assert_not_called()

    def test_our_list_of_places(self):
        places = json.loads((Path(app.BASE) / "static" / "places.json").read_text(encoding="utf-8"))
        for p in places:
            self.assertEqual(p["district"], districts.find(p["lat"], p["lng"]), p["name"])
        self.assertIn("BICC", [p for p in places if p["name"] == "Bingu International Conference Centre"][0]["nicknames"])


if __name__ == "__main__":
    unittest.main()
