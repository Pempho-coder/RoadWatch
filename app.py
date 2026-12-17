"""RoadWatch AI: people report road hazards, AI suggests a type and severity,
an officer checks them, and drivers are warned before they reach them.

Run it with:  python app.py      Then open:  http://localhost:5050
"""
import hashlib
import hmac
import math
import secrets
import time
import uuid
from datetime import datetime
from functools import wraps
from pathlib import Path

from flask import Flask, jsonify, redirect, render_template, request, send_from_directory, session
from waitress import serve

import ai
import db
import districts
import maps

BASE = Path(__file__).parent
UPLOADS = BASE / "uploads"
SECRET_FILE = BASE / "secret.key"

WARN_METRES = 300     # drivers are warned this far before a hazard
GROUP_METRES = 50     # same type this close together = the same hazard
STATUSES = ["Reported", "Verified", "In progress", "Fixed", "Rejected"]
MALAWI = {"south": -17.2, "north": -9.3, "west": 32.6, "east": 36.0}
MAP_TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
AUDIO_TYPES = {"audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/wav": "wav"}

# What to repair first: points for each open hazard. Change the weights here.
REPAIR_POINTS = {
    "severity": {"High": 60, "Medium": 30, "Low": 10},
    "each_report": 5, "most_for_reports": 20,
    "each_day_open": 1, "most_for_days": 20,
}
TOP_PLACES = 5

ON_ROUTE_METRES = 30  # a hazard this close to the route's line is on the route
OFF_ROUTE_METRES = 60  # further than this for 3 GPS readings means the driver left the route
TRAVEL_TIMES = {"Car or taxi": 1, "Motorbike": 1, "Minibus": 1.5}  # times the route service's car time

UPLOADS.mkdir(exist_ok=True)
db.setup()
for old in db.read("SELECT id, lat, lng FROM hazards WHERE district IS NULL"):  # reports from before districts
    db.write("UPDATE hazards SET district = ? WHERE id = ?", (districts.find(old["lat"], old["lng"]), old["id"]))
if not SECRET_FILE.exists():
    SECRET_FILE.write_text(secrets.token_hex(32))

app = Flask(__name__)
app.secret_key = SECRET_FILE.read_text().strip()
app.config["MAX_CONTENT_LENGTH"] = 15 * 1024 * 1024  # 15 MB per report
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"


# ---------- Small helpers ----------

class Problem(Exception):
    """Something went wrong that the user can understand. The message is shown on the page."""
    def __init__(self, message, code=400):
        super().__init__(message)
        self.code = code


@app.errorhandler(Problem)
def show_problem(err):
    return jsonify(error=str(err)), err.code


@app.errorhandler(413)
def too_big(_):
    return jsonify(error="That file is too big. Use a smaller photo or a shorter recording."), 413


def now():
    return datetime.now().strftime("%Y-%m-%d %H:%M")


def metres_between(lat1, lng1, lat2, lng2):
    a = (math.sin(math.radians(lat2 - lat1) / 2) ** 2 + math.cos(math.radians(lat1))
         * math.cos(math.radians(lat2)) * math.sin(math.radians(lng2 - lng1) / 2) ** 2)
    return 2 * 6371000 * math.asin(math.sqrt(a))


def number(name, low, high):
    """Read a number from the form. Returns None if it is empty or out of range."""
    try:
        value = float(request.form.get(name, ""))
    except ValueError:
        return None
    return value if low <= value <= high else None


def read_photo():
    """Return the photo's bytes, or None if no photo was sent."""
    file = request.files.get("photo")
    data = file.read() if file else b""
    if not data:
        return None
    if not data.startswith(b"\xff\xd8\xff"):  # the page always converts photos to JPEG
        raise Problem("That photo could not be read. Try a JPG or PNG photo.")
    return data


def read_audio():
    """Return (bytes, file ending), or (None, None) if there is no recording."""
    file = request.files.get("audio")
    data = file.read() if file else b""
    if not data:
        return None, None
    ending = AUDIO_TYPES.get((file.mimetype or "").split(";")[0])
    if not ending:
        raise Problem("That recording could not be read. Record it again.")
    return data, ending


def save_file(data, ending):
    name = f"{uuid.uuid4().hex}.{ending}"
    (UPLOADS / name).write_bytes(data)
    return name


# ---------- Safety ----------

_recent = {}  # (action, visitor) -> times of their last tries


def limit(action, most, minutes):
    """Stop one visitor from using up the AI limit, sending spam or guessing passwords."""
    visitor = request.remote_addr
    if visitor == "127.0.0.1":  # the visitor came through our Cloudflare tunnel
        visitor = request.headers.get("CF-Connecting-IP", visitor)
    start = time.time() - minutes * 60
    tries = [t for t in _recent.get((action, visitor), []) if t > start]
    if len(tries) >= most:
        raise Problem("Too many tries. Please wait a few minutes.", 429)
    _recent[(action, visitor)] = tries + [time.time()]


@app.before_request
def same_site_only():
    """Other websites must not be able to send changes using an officer's login."""
    if request.method == "POST" and request.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin":
        raise Problem("This request came from another website.", 403)


@app.after_request
def safety_headers(reply):
    reply.headers["X-Content-Type-Options"] = "nosniff"
    reply.headers["X-Frame-Options"] = "DENY"
    reply.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"  # the map service needs this
    return reply


def login_mark():
    """Changes when the password changes, so old logins stop working."""
    password = ai.settings()["OFFICER_PASSWORD"]
    return hmac.new(app.secret_key.encode(), password.encode(), hashlib.sha256).hexdigest()


def is_officer():
    return (bool(ai.settings()["OFFICER_PASSWORD"])
            and hmac.compare_digest(session.get("officer", ""), login_mark()))


def officer_only(page):
    @wraps(page)
    def check(*args, **kwargs):
        if not is_officer():
            raise Problem("Only officers can do this. Please log in.", 403)
        return page(*args, **kwargs)
    return check


@app.context_processor
def for_every_page():
    return {"officer": is_officer(), "config_js": {
        "malawi": MALAWI, "tiles": MAP_TILES, "warnMetres": WARN_METRES, "onRouteMetres": ON_ROUTE_METRES, "offRouteMetres": OFF_ROUTE_METRES,
        "statuses": STATUSES, "severities": ai.SEVERITIES, "officer": is_officer()}}


# ---------- Pages ----------

@app.get("/")
def report_page():
    return render_template("report.html", page="report", types=ai.HAZARD_TYPES,
                           severities=ai.SEVERITIES)


@app.get("/drive")
def drive_page():
    return render_template("drive.html", page="drive", travel=TRAVEL_TIMES)


@app.get("/reports")
def reports_page():
    return render_template("hazards.html", page="reports", types=ai.HAZARD_TYPES,
                           severities=ai.SEVERITIES, districts=districts.NAMES + [districts.UNKNOWN],
                           statuses=[s for s in STATUSES if s != "Rejected" or is_officer()])


@app.get("/hazards")
def old_hazards_link():
    """The page was called Hazards before. Old links keep working, with their filters."""
    filters = request.query_string.decode()
    return redirect("/reports" + ("?" + filters if filters else ""))


@app.get("/login")
def login_page():
    return render_template("login.html", page="login",
                           ready=bool(ai.settings()["OFFICER_PASSWORD"]))


@app.get("/uploads/<name>")
@officer_only
def uploaded_file(name):
    """Photos and voices can identify people, so only officers can open them."""
    reply = send_from_directory(UPLOADS, name)
    reply.headers["Cache-Control"] = "private, no-store"
    return reply


# ---------- Login ----------

@app.post("/api/login")
def login():
    password = ai.settings()["OFFICER_PASSWORD"]
    if len(password) < 8:
        raise Problem("Set OFFICER_PASSWORD in key.env first. Use at least 8 characters.", 503)
    limit("login", 8, 10)
    if not hmac.compare_digest(request.form.get("password", "").encode(), password.encode()):
        raise Problem("That password is not right.", 403)
    session["officer"] = login_mark()
    return jsonify(ok=True)


@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify(ok=True)


# ---------- Reporting ----------

@app.get("/api/status")
def status():
    return jsonify(live=ai.has_key(), model=ai.settings()["GROQ_MODEL"])


@app.post("/api/analyse")
def analyse():
    """Ask the AI for a suggestion. Nothing is saved as a report here."""
    text = request.form.get("description", "").strip()[:1000]
    photo = read_photo()
    audio, ending = read_audio()
    if not (text or photo or audio):
        raise Problem("Add a photo, a recording or a description first.")
    limit("analyse", 20, 10)
    answer = ai.analyse(text, photo, audio, ending, request.form.get("voice_language"))
    if answer["suggestion"]:
        answer["suggestion"].pop("english", None)  # translations are for officers only
    return jsonify(answer)


def find_same_hazard(hazard_type, lat, lng):
    """Return an open hazard of the same type within 50 metres, or None."""
    if hazard_type == "Other":
        return None
    nearby = [(metres_between(lat, lng, h["lat"], h["lng"]), h) for h in db.read(
        "SELECT * FROM hazards WHERE hazard_type = ? AND status NOT IN ('Fixed', 'Rejected')",
        (hazard_type,))]
    nearby = [pair for pair in nearby if pair[0] <= GROUP_METRES]
    return min(nearby, key=lambda pair: pair[0])[1] if nearby else None


@app.post("/api/reports")
def create_report():
    form = request.form
    text = form.get("description", "").strip()[:1000]
    landmark = form.get("landmark", "").strip()[:120]
    lat = number("lat", MALAWI["south"], MALAWI["north"])
    lng = number("lng", MALAWI["west"], MALAWI["east"])
    kind, severity = form.get("hazard_type"), form.get("severity")
    photo = read_photo()
    audio, ending = read_audio()

    if not (text or photo or audio):
        raise Problem("Add a photo, a recording or a description first.")
    if lat is None or lng is None:
        raise Problem("Mark the hazard on the map. It must be in Malawi.")
    if not landmark:
        raise Problem("Type a nearby landmark so people can find the hazard.")
    if kind not in ai.HAZARD_TYPES or severity not in ai.SEVERITIES:
        raise Problem("Choose a hazard type and a severity.")
    limit("report", 15, 30)

    same = find_same_hazard(kind, lat, lng)
    if same:
        hazard_id = same["id"]
        # A worse report raises the severity, but never overrules an officer's check.
        if same["status"] == "Reported" and ai.SEVERITIES.index(severity) < ai.SEVERITIES.index(same["severity"]):
            db.write("UPDATE hazards SET severity = ?, updated = ? WHERE id = ?", (severity, now(), hazard_id))
    else:
        hazard_id, _ = db.write(
            "INSERT INTO hazards (hazard_type, severity, landmark, lat, lng, district, created, updated)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (kind, severity, landmark, lat, lng, districts.find(lat, lng), now(), now()))

    # Taken from our own saved answer, not from the page, so it always belongs to these exact words.
    translation = (ai.saved_answer(text, photo) or {}).get("english", "")
    report_id, _ = db.write(
        "INSERT INTO reports (hazard_id, created, description, landmark, lat, lng, hazard_type, severity,"
        " photo, audio, ai_type, ai_severity, ai_reason, ai_source, translation)"
        " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (hazard_id, now(), text, landmark, lat, lng, kind, severity,
         save_file(photo, "jpg") if photo else None, save_file(audio, ending) if audio else None,
         form.get("ai_type", "")[:40], form.get("ai_severity", "")[:10],
         form.get("reason", "")[:300], form.get("ai_source", "")[:10], translation))
    count = db.read("SELECT COUNT(*) AS n FROM reports WHERE hazard_id = ?", (hazard_id,))[0]["n"]
    return jsonify(report=report_id, hazard=hazard_id, reports=count,
                   status=same["status"] if same else "Reported"), 201


@app.get("/api/my-reports")
def my_reports():
    """The status of the report numbers a phone remembers. No photo, recording, words or place."""
    numbers = [int(n) for n in request.args.get("numbers", "").split(",") if n.isdecimal() and len(n) < 12][:50]
    return jsonify(db.read(
        "SELECT r.id AS report, r.created, h.hazard_type, h.district, h.status FROM reports r"
        f" JOIN hazards h ON h.id = r.hazard_id WHERE r.id IN ({','.join('?' * len(numbers))})"
        " ORDER BY r.id DESC", numbers))


# ---------- Places and routes ----------

@app.get("/api/places")
def find_places():
    text = request.args.get("q", "").strip()[:100]
    if len(text) < 2:
        raise Problem("Type the name of a place first.")
    limit("places", 30, 10)
    try:
        return jsonify(maps.search(text))
    except maps.MapError as err:
        raise Problem(str(err), 503)


def place_in_malawi(name):
    try:
        lat, lng = (float(part) for part in request.args.get(name, "").split(","))
    except ValueError:
        raise Problem("Choose a start and a destination.")
    if not (MALAWI["south"] <= lat <= MALAWI["north"] and MALAWI["west"] <= lng <= MALAWI["east"]):
        raise Problem("The start and the destination must be in Malawi.")
    return lat, lng


@app.get("/api/photos")
def find_photos():
    place = place_in_malawi("at")
    limit("photos", 60, 10)
    try:
        return jsonify(maps.photos(place))
    except maps.MapError as err:
        raise Problem(str(err), 503)


@app.get("/api/route")
def find_route():
    start, end = place_in_malawi("from"), place_in_malawi("to")
    limit("route", 60, 10)
    try:
        return jsonify(maps.route(start, end))
    except maps.MapError as err:
        raise Problem(str(err), 503)


# ---------- Hazards ----------

@app.get("/api/hazards")
def list_hazards():
    """Everyone sees the hazard and its status. Only officers see photos, voices and descriptions."""
    officer = is_officer()
    hazards = db.read(
        "SELECT h.*, (SELECT COUNT(*) FROM reports r WHERE r.hazard_id = h.id) AS report_count,"
        " COALESCE((SELECT MAX(r.created) FROM reports r WHERE r.hazard_id = h.id), h.created) AS last_report"
        " FROM hazards h WHERE ? OR h.status != 'Rejected'"
        " ORDER BY h.status IN ('Fixed', 'Rejected'),"
        " CASE h.severity WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END, h.id DESC", (officer,))
    if officer:
        reports = db.read("SELECT * FROM reports ORDER BY id DESC")
        repairs = db.read("SELECT * FROM repairs ORDER BY id DESC")
        for h in hazards:
            h["reports"] = [r for r in reports if r["hazard_id"] == h["id"]]
            h["repairs"] = [r for r in repairs if r["hazard_id"] == h["id"]]
    return jsonify(hazards)


# ---------- Ask RoadWatch ----------

@app.post("/api/ask")
@officer_only
def ask():
    """The AI only turns the question into filters. The page applies them."""
    question = request.form.get("question", "").strip()[:200]
    if not question:
        raise Problem("Type a question first.")
    limit("ask", 20, 10)
    choices = {"district": districts.NAMES + [districts.UNKNOWN], "kind": ["hazard", "accident"],
               "type": ai.HAZARD_TYPES, "severity": ai.SEVERITIES, "status": STATUSES + ["all"],
               "date": ["1", "7", "30"], "people": ["2"]}
    try:
        return jsonify(filters=ai.read_question(question, choices))
    except ai.AIError as err:
        raise Problem(str(err), 503)


def rank_places(hazards, today):
    """Most urgent first, with the reason for every point. No AI here."""
    ranked = []
    for h in hazards:
        days = max(0, (today - datetime.strptime(h["created"][:10], "%Y-%m-%d").date()).days)
        count = h["report_count"]
        severity = REPAIR_POINTS["severity"][h["severity"]]
        reports = min(count * REPAIR_POINTS["each_report"], REPAIR_POINTS["most_for_reports"])
        waiting = min(days * REPAIR_POINTS["each_day_open"], REPAIR_POINTS["most_for_days"])
        ranked.append({
            "id": h["id"], "points": severity + reports + waiting,
            "reasons": [f"{h['severity']} severity: {severity} points",
                        f"{count} {'report' if count == 1 else 'reports'}: {reports} points",
                        f"open {days} {'day' if days == 1 else 'days'}: {waiting} points"],
            "facts": {"type": h["hazard_type"], "severity": h["severity"], "district": h["district"],
                      "landmark": h["landmark"], "report_count": count, "days_open": days}})
    return sorted(ranked, key=lambda p: (-p["points"], -p["facts"]["days_open"], p["id"]))


@app.post("/api/brief")
@officer_only
def repair_brief():
    """Rank the open hazards the page is showing. The AI then describes the top ones in words."""
    wanted = {int(n) for n in request.form.get("ids", "").split(",") if n.isdecimal() and len(n) < 12}
    limit("brief", 20, 10)
    hazards = db.read("SELECT h.*, (SELECT COUNT(*) FROM reports r WHERE r.hazard_id = h.id) AS report_count"
                      " FROM hazards h WHERE h.status NOT IN ('Fixed', 'Rejected')")
    ranked = rank_places([h for h in hazards if h["id"] in wanted], datetime.now().date())
    places, summary, problem = ranked[:TOP_PLACES], "", ""
    if places:
        try:
            summary = ai.write_summary([p["facts"] for p in places])
        except ai.AIError as err:  # the ranking is our own code, so it is still shown
            problem = str(err)
    return jsonify(places=places, open=len(ranked), summary=summary, problem=problem)


@app.post("/api/hazards/<int:hazard_id>")
@officer_only
def change_hazard(hazard_id):
    new_status, severity = request.form.get("status"), request.form.get("severity")
    if new_status not in STATUSES or severity not in ai.SEVERITIES:
        raise Problem("Choose a status and a severity from the lists.")
    _, changed = db.write("UPDATE hazards SET status = ?, severity = ?, updated = ? WHERE id = ?",
                          (new_status, severity, now(), hazard_id))
    if not changed:
        raise Problem("That hazard no longer exists.", 404)
    return jsonify(ok=True)


@app.post("/api/hazards/<int:hazard_id>/repair")
@officer_only
def check_repair(hazard_id):
    """The AI compares the newest report photo with an after photo. It never changes the status."""
    after = read_photo()
    if not after:
        raise Problem("Choose a photo of the place after the repair.")
    newest = db.read("SELECT photo FROM reports WHERE hazard_id = ? AND photo IS NOT NULL"
                     " ORDER BY id DESC LIMIT 1", (hazard_id,))
    before = UPLOADS / newest[0]["photo"] if newest else None
    if not before or not before.exists():
        raise Problem("This hazard has no photo to compare with.", 404)
    limit("repair", 10, 10)
    try:
        answer = ai.check_repair(before.read_bytes(), after)
    except ai.AIError as err:
        raise Problem(f"{err} Nothing was saved.", 503)
    if not db.read("SELECT id FROM hazards WHERE id = ?", (hazard_id,)):  # deleted while the AI was looking
        raise Problem("That hazard no longer exists.", 404)
    db.write("INSERT INTO repairs (hazard_id, before_photo, after_photo, result, reason, created)"
             " VALUES (?, ?, ?, ?, ?, ?)",
             (hazard_id, before.name, save_file(after, "jpg"), answer["result"], answer["reason"], now()))
    return jsonify(answer), 201


@app.post("/api/hazards/<int:hazard_id>/delete")
@officer_only
def delete_hazard(hazard_id):
    files = db.read("SELECT photo, audio FROM reports WHERE hazard_id = ?", (hazard_id,))
    files += db.read("SELECT after_photo AS photo, NULL AS audio FROM repairs WHERE hazard_id = ?", (hazard_id,))
    db.write("DELETE FROM repairs WHERE hazard_id = ?", (hazard_id,))
    db.write("DELETE FROM reports WHERE hazard_id = ?", (hazard_id,))
    _, deleted = db.write("DELETE FROM hazards WHERE id = ?", (hazard_id,))
    if not deleted:
        raise Problem("That hazard no longer exists.", 404)
    for row in files:
        for name in (row["photo"], row["audio"]):
            if name:
                (UPLOADS / name).unlink(missing_ok=True)
    return jsonify(ok=True)


if __name__ == "__main__":
    print("\n  RoadWatch AI is running. Open http://localhost:5050 in your browser.")
    print("  Groq key:        ", "found" if ai.has_key() else "missing, so sample AI is used. Add it to key.env")
    print("  Officer password:", "found" if len(ai.settings()["OFFICER_PASSWORD"]) >= 8
          else "missing or too short. Add it to key.env")
    print("  Press Ctrl+C to stop.\n")
    serve(app, host="127.0.0.1", port=5050, threads=8)
