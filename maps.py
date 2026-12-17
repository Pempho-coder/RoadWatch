"""Place search and routes from free outside services. Every answer is saved, so we do not ask twice."""
import json
import threading
import time

import requests

import db
import districts

PLACE_SEARCH_URL = "https://nominatim.openstreetmap.org/search"
ROUTE_URL = "https://router.project-osrm.org/route/v1/driving"
SECONDS_BETWEEN = 1.1   # both services allow at most 1 request a second for the whole app
LONGEST_WAIT = 5        # if more people are waiting than this many seconds, say the service is busy
KEEP_DAYS = {"place": 30, "route": 7}  # a saved route has someone's start in it, so it is deleted sooner


class MapError(Exception):
    """A map service could not help. The message is shown to the user."""


_next_turn = {}
_lock = threading.Lock()


def wait_for_turn(service):
    with _lock:
        turn = max(time.monotonic(), _next_turn.get(service, 0))
        wait = turn - time.monotonic()
        if wait > LONGEST_WAIT:
            raise MapError("Many people are searching right now. Try again in a few seconds.")
        _next_turn[service] = turn + SECONDS_BETWEEN
    time.sleep(max(0, wait))


def ask_once(service, question, ask):
    """Return the saved answer, or call ask() and save what it returns."""
    db.write("DELETE FROM map_answers WHERE service = ? AND saved < ?",
             (service, time.time() - KEEP_DAYS[service] * 86400))
    saved = db.read("SELECT answer FROM map_answers WHERE service = ? AND question = ?", (service, question))
    if saved:
        return json.loads(saved[0]["answer"])
    wait_for_turn(service)
    answer = ask()
    db.write("INSERT OR REPLACE INTO map_answers VALUES (?, ?, ?, ?)", (service, question, json.dumps(answer), time.time()))
    return answer


def get_json(name, url, **kwargs):
    try:
        reply = requests.get(url, timeout=20, **kwargs)
        return reply.status_code, reply.json()
    except (requests.RequestException, ValueError) as err:
        print(name, "failed:", type(err).__name__)
        raise MapError(f"The {name} is not answering. The map and warnings still work. Try again soon.")


def tidy_place(found):
    """Keep only what the page needs from one Nominatim result."""
    lat, lng, address = float(found["lat"]), float(found["lon"]), found.get("address") or {}
    name = found.get("name") or found.get("display_name", "").split(",")[0]
    parts = [address.get(k) for k in ("road", "suburb", "village", "town", "city")]
    area = ", ".join(dict.fromkeys(p for p in parts if p and p != name))
    if found.get("category") == "boundary":  # the point is the middle of a big area, not a town
        area = "Middle of the district or area, not the town"
    return {"name": name[:120], "area": area[:160], "district": districts.find(lat, lng), "lat": lat, "lng": lng}


def search(text):
    """Up to 5 places in Malawi."""
    text = " ".join(text.split())

    def ask():
        code, found = get_json("place search", PLACE_SEARCH_URL, headers={"User-Agent": "RoadWatch AI"}, params={
            "q": text, "countrycodes": "mw", "format": "jsonv2", "addressdetails": 1, "limit": 5, "accept-language": "en"})
        if code != 200 or not isinstance(found, list):
            print("place search error:", code)
            raise MapError("The place search is not working right now. You can still tap the map.")
        places = [tidy_place(f) for f in found]
        return sorted(places, key=lambda p: p["area"].startswith("Middle of"))

    return ask_once("place", text.lower(), ask)


def route(start, end):
    """The road route between two (lat, lng) places: metres, seconds and the line to draw."""
    # 4 decimals is about 11 metres, so a small GPS wobble can use the saved route.
    points = ";".join(f"{lng:.4f},{lat:.4f}" for lat, lng in (start, end))

    def ask():
        code, found = get_json("route service", f"{ROUTE_URL}/{points}", params={"overview": "full", "geometries": "geojson"})
        if isinstance(found, dict) and found.get("code") in ("NoRoute", "NoSegment"):
            raise MapError("No road route was found to this place.")
        try:
            best = found["routes"][0]
            line = [[round(lat, 5), round(lng, 5)] for lng, lat in best["geometry"]["coordinates"]]
            gaps = [round(w["distance"]) for w in found["waypoints"]]
            answer = {"metres": round(best["distance"]), "seconds": round(best["duration"]), "line": line,
                      "start_gap": gaps[0], "end_gap": gaps[-1]}  # how far each place is from the nearest road
        except (KeyError, IndexError, TypeError, ValueError):
            print("route service error:", code)
            raise MapError("The route service is not working right now. The map and warnings still work.")
        if len(line) < 2 or answer["metres"] == 0:
            raise MapError("You are already at this place.")
        return answer

    return ask_once("route", points, ask)
