// The warning rules. No map and no page here, so they are easy to read and test.
// A hazard gives one warning when it is within 300 metres and ahead of the driver.

function metresBetween(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
function bearing(a, b) {
  const rad = Math.PI / 180, turn = (b.lng - a.lng) * rad;
  const y = Math.sin(turn) * Math.cos(b.lat * rad);
  const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos(turn);
  return (Math.atan2(y, x) / rad + 360) % 360;
}
const angleBetween = (a, b) => Math.abs((a - b + 540) % 360 - 180);

class WarningRules {
  constructor(warnMetres) {
    this.warnMetres = warnMetres;
    this.anchor = null;         // the place we last measured our direction from
    this.direction = null;      // degrees, 0 is north
    this.active = new Map();    // hazard id -> closest distance so far
    this.finished = new Set();  // passed, so stay quiet until the driver is far away
  }

  // place: {lat, lng}. hazards: verified hazards only.
  // Returns the hazards to show, nearest first, and those to speak about now.
  update(place, hazards) {
    if (!this.anchor) this.anchor = place;
    else if (metresBetween(this.anchor, place) >= 12) {  // less than this can be GPS wobble
      this.direction = bearing(this.anchor, place);
      this.anchor = place;
    }

    const showing = [], speak = [], known = new Set(hazards.map(h => h.id));
    for (const id of this.active.keys()) if (!known.has(id)) this.active.delete(id);

    for (const h of hazards) {
      const metres = metresBetween(place, h);
      if (this.finished.has(h.id)) {
        if (metres > this.warnMetres * 2) this.finished.delete(h.id);  // ready for the trip back
        continue;
      }
      if (this.active.has(h.id)) {
        const closest = Math.min(metres, this.active.get(h.id));
        this.active.set(h.id, closest);
        if (metres > closest + 40 || metres < 12) {  // reached it, passed it or turned away
          this.active.delete(h.id);
          this.finished.add(h.id);
          continue;
        }
        showing.push({ hazard: h, metres });
      } else if (metres <= this.warnMetres && this.direction !== null &&
                 angleBetween(this.direction, bearing(place, h)) <= 45) {
        this.active.set(h.id, metres);
        showing.push({ hazard: h, metres });
        speak.push({ hazard: h, metres });
      }
    }
    const nearest = (a, b) => a.metres - b.metres;
    return { showing: showing.sort(nearest), speak: speak.sort(nearest) };
  }
}

// The rules when the driver follows a chosen route. Distance is measured along the road, not in a straight line.
// If the driver leaves the route or turns back, the direction rules above take over until they return.
class RouteRules {
  constructor(line, { warnMetres, onRouteMetres, offRouteMetres }) {
    Object.assign(this, { line, warnMetres, onRouteMetres, offRouteMetres });
    this.sums = measureLine(line);
    this.total = this.sums[this.sums.length - 1];
    this.byDirection = new WarningRules(warnMetres);
    this.along = 0;             // how far along the route the driver is
    this.furthest = 0;          // used to notice a driver who turned back
    this.turnedBack = false;
    this.farReadings = 0;       // readings in a row that were too far from the route
    this.off = false;
    this.warned = new Set();    // hazard ids we have spoken about on this approach
  }

  // Finds the driver on the route. Returns false if they have left it.
  follow(place) {
    const moved = this.last ? metresBetween(this.last, place) : 0;
    const limit = Math.max(this.offRouteMetres, place.accuracy || 0);  // weak GPS must not look like a wrong turn
    this.last = place;
    let spot = nearestOnLine(this.line, this.sums, place, this.along - 150, this.along + moved * 2 + 200);
    if (spot.off > limit) spot = nearestOnLine(this.line, this.sums, place);
    this.farReadings = spot.off > limit ? this.farReadings + 1 : 0;
    if (this.farReadings) return this.farReadings < 3 && !this.off;  // one bad reading is not a wrong turn

    this.along = spot.along;
    if (this.turnedBack) {
      this.lowest = Math.min(this.lowest, this.along);
      if (this.along > this.lowest + 30) { this.turnedBack = false; this.furthest = this.along; }
    } else if (this.furthest - this.along > 100) {
      this.turnedBack = true;
      this.lowest = this.along;
    } else this.furthest = Math.max(this.furthest, this.along);
    return !this.turnedBack;
  }

  // The same answer as WarningRules, and also: off, left (metres to the end) and next (the next hazard).
  update(place, hazards) {
    const onRoute = this.follow(place);
    if (this.known !== hazards) {
      this.known = hazards;
      this.found = hazardsOnRoute(this.line, hazards, this.onRouteMetres, this.sums);
    }
    if (!onRoute) {
      if (!this.off) {  // hazards we have already spoken about must not be spoken about twice
        for (const { hazard, along } of this.found) {
          if (!this.warned.has(hazard.id)) continue;
          if (along > this.along) this.byDirection.active.set(hazard.id, metresBetween(place, hazard));
          else this.byDirection.finished.add(hazard.id);
        }
      }
      this.off = true;
      return { ...this.byDirection.update(place, hazards), off: true, left: null, next: null };
    }
    if (this.off) this.warned = new Set(this.byDirection.active.keys());
    this.off = false;
    this.byDirection.update(place, []);  // keeps the direction ready, in case the driver leaves the route

    const showing = [], speak = [];
    let next = null;
    for (const { hazard, along } of this.found) {
      const metres = along - this.along;
      if (metres > this.warnMetres + 100) this.warned.delete(hazard.id);
      if (metres <= 0) continue;
      next = next || { hazard, metres };
      if (metres > this.warnMetres) continue;
      if (!this.warned.has(hazard.id)) speak.push({ hazard, metres });
      this.warned.add(hazard.id);
      showing.push({ hazard, metres });
    }
    return { showing, speak, off: false, left: Math.max(0, this.total - this.along), next };
  }
}
