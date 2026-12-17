"""The database. One hazard on the road can have many reports from different people."""
import sqlite3
from contextlib import closing
from pathlib import Path

DB_FILE = Path(__file__).parent / "roadwatch.db"

TABLES = """
CREATE TABLE IF NOT EXISTS hazards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hazard_type TEXT NOT NULL, severity TEXT NOT NULL, landmark TEXT NOT NULL,
    lat REAL NOT NULL, lng REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'Reported',
    created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hazard_id INTEGER NOT NULL REFERENCES hazards(id),
    created TEXT NOT NULL, description TEXT, landmark TEXT, lat REAL, lng REAL,
    hazard_type TEXT, severity TEXT, photo TEXT, audio TEXT,
    ai_type TEXT, ai_severity TEXT, ai_reason TEXT, ai_source TEXT);
CREATE TABLE IF NOT EXISTS repairs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hazard_id INTEGER NOT NULL REFERENCES hazards(id),
    before_photo TEXT NOT NULL, after_photo TEXT NOT NULL,
    result TEXT NOT NULL, reason TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ai_answers (question TEXT PRIMARY KEY, answer TEXT NOT NULL);
"""

# Columns added after the first version. Old databases get them too, and keep all their reports.
NEW_COLUMNS = {
    "district": "TEXT",
    "kind": "TEXT NOT NULL DEFAULT 'hazard'",  # "hazard" or "accident"
}


def connect():
    con = sqlite3.connect(DB_FILE, timeout=10)
    con.row_factory = sqlite3.Row
    return con


def setup():
    with closing(connect()) as con:
        con.executescript(TABLES)
        have = {row["name"] for row in con.execute("PRAGMA table_info(hazards)")}
        for name, kind in NEW_COLUMNS.items():
            if name not in have:
                con.execute(f"ALTER TABLE hazards ADD COLUMN {name} {kind}")
        con.commit()


def read(sql, args=()):
    with closing(connect()) as con:
        return [dict(row) for row in con.execute(sql, args)]


def write(sql, args=()):
    """Run one change. Returns (new id, number of rows changed)."""
    with closing(connect()) as con, con:
        cur = con.execute(sql, args)
        return cur.lastrowid, cur.rowcount
