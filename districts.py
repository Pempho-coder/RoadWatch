"""Works out which district a GPS position is in, using the saved borders in static/districts.json."""
import json
from pathlib import Path

UNKNOWN = "Unknown"  # the place is outside every border
_data = json.loads((Path(__file__).parent / "static" / "districts.json").read_text(encoding="utf-8"))
NAMES = list(_data["districts"])

_areas = []  # (district, its border lines, west, east, south, north)
for _name, _polygons in _data["districts"].items():
    for _rings in _polygons:
        _lngs = [p[0] for ring in _rings for p in ring]
        _lats = [p[1] for ring in _rings for p in ring]
        _areas.append((_name, _rings, min(_lngs), max(_lngs), min(_lats), max(_lats)))


def _inside(rings, lat, lng):
    """Draw a line east from the place. If it crosses the border an odd number of times, it is inside."""
    inside = False
    for ring in rings:
        lng1, lat1 = ring[-1]
        for lng2, lat2 in ring:
            if (lat2 > lat) != (lat1 > lat) and lng < (lng1 - lng2) * (lat - lat2) / (lat1 - lat2) + lng2:
                inside = not inside
            lng1, lat1 = lng2, lat2
    return inside


def find(lat, lng):
    for name, rings, west, east, south, north in _areas:
        if west <= lng <= east and south <= lat <= north and _inside(rings, lat, lng):
            return name
    return UNKNOWN
