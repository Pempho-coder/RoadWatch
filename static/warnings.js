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
