// Tests for the route rules. Run with:  node test_route.js
const assert = require("node:assert"), fs = require("node:fs"), path = require("node:path");
const code = ["warnings.js", "route.js"].map(f => fs.readFileSync(path.join(__dirname, "static", f), "utf8")).join("\n");
const { hazardsOnRoute, distanceWords, timeWords, matchPlaces, RouteRules } =
  new Function(code + "; return { hazardsOnRoute, distanceWords, timeWords, matchPlaces, RouteRules };")();

// A road that goes 0.01 degrees east, then 0.01 degrees north. One degree north is about 111,195 metres.
const line = [[-14, 34], [-14, 34.01], [-13.99, 34.01]], north = metres => metres / 111195;
const east = 1111.95 * Math.cos(14 * Math.PI / 180);
const on = hazardsOnRoute(line, [
  { id: 1, lat: -13.995, lng: 34.01 },                // on the second part
  { id: 2, lat: -14 + north(25), lng: 34.005 },       // 25 metres from the first part
  { id: 3, lat: -14 + north(40), lng: 34.005 },       // 40 metres away: not on the route
  { id: 4, lat: -14, lng: 33.999 },                   // behind the start
], 30);
assert.deepEqual(on.map(f => f.hazard.id), [2, 1], "nearest to the start first");
assert(Math.abs(on[0].off - 25) < 0.5 && Math.abs(on[0].along - east / 2) < 1);
assert(Math.abs(on[1].along - (east + 556)) < 2, "measured along the road, not in a straight line");

assert.deepEqual([847, 3, 996, 3230, 310600].map(distanceWords), ["850 m", "10 m", "1.0 km", "3.2 km", "311 km"]);
assert.deepEqual([10, 1500, 3600, 4800].map(timeWords), ["1 min", "25 min", "1 h", "1 h 20 min"]);

const places = JSON.parse(fs.readFileSync(path.join(__dirname, "static", "places.json"), "utf8"));
assert.equal(matchPlaces(places, "bicc")[0].name, "Bingu International Conference Centre");
assert.equal(matchPlaces(places, "bicc")[0].exact, true);
assert.equal(matchPlaces(places, "Lilo")[0].exact, false);
assert.deepEqual(matchPlaces(places, " "), []);
// ----- Warnings on a route. The road goes 5 km north, then 5 km east. -----
const settings = { warnMetres: 300, onRouteMetres: 30, offRouteMetres: 60 };
const metresEast = m => m / (111195 * Math.cos(14 * Math.PI / 180));
const at = (n, e = 0) => ({ lat: -14 + north(n), lng: 34 + metresEast(e) });
const road = [at(0), at(5000), at(5000, 5000)].map(p => [p.lat, p.lng]);
const pothole = { id: 1, ...at(2000, 10) }, side = { id: 2, ...at(3000, 100) }, corner = { id: 3, ...at(5000, 150) };
const all = [pothole, side, corner];
function drive(rules, places) {
  const spoken = [];
  let answer;
  for (const p of places) {
    answer = rules.update(p, all);
    answer.speak.forEach(s => spoken.push([s.hazard.id, Math.round(s.metres)]));
  }
  return { spoken, answer };
}
const steps = (from, to, make, size = 10) => Array.from({ length: Math.abs(to - from) / size + 1 }, (_, i) => make(from + i * size * Math.sign(to - from)));

let rules = new RouteRules(road, settings);
let trip = drive(rules, [...steps(0, 5000, n => at(n)), ...steps(0, 4990, e => at(5000, e))]);
assert.deepEqual(trip.spoken.map(s => s[0]), [1, 3], "one warning each, and none for the hazard beside the road");
trip.spoken.forEach(([, m]) => assert(m > 285 && m <= 301, "about 300 metres along the road, also around the corner"));
assert(trip.answer.left < 15 && trip.answer.next === null && !trip.answer.off);

rules = new RouteRules(road, settings);
trip = drive(rules, steps(0, 1000, n => at(n)));
assert(Math.abs(trip.answer.left - 9000) < 20);
assert.equal(trip.answer.next.hazard.id, 1);
assert(!drive(rules, [at(1010, 90), at(1020, 90)]).answer.off, "two bad readings are not a wrong turn");
assert(drive(rules, [at(1030, 90)]).answer.off, "three are");
assert(!drive(rules, [at(1040)]).answer.off, "back on the route");
assert(!drive(rules, [1, 2, 3, 4].map(i => ({ ...at(1040 + i, 90), accuracy: 95 }))).answer.off, "weak GPS is not a wrong turn");

// Warned on the route, then left it near the hazard: not warned twice. Other hazards warn by direction.
rules = new RouteRules(road, settings);
trip = drive(rules, [...steps(1500, 1800, n => at(n)), ...steps(1810, 2900, n => at(n, 100))]);
assert.deepEqual(trip.spoken.map(s => s[0]), [1, 2]);
assert(trip.answer.off);

// Turned back past the pothole: the direction rules warn about it again.
rules = new RouteRules(road, settings);
trip = drive(rules, [...steps(1500, 2900, n => at(n)), ...steps(2890, 1900, n => at(n))]);
assert.deepEqual(trip.spoken.map(s => s[0]), [1, 1]);
assert(trip.answer.off);

// On a long route the distances must still agree at the far end.
const long = [[-11, 34], [-13, 33.5], [-14, 35], [-16, 35]], far = { id: 9, lat: -15.5, lng: 35 };
rules = new RouteRules(long, settings);
const first = steps(1000, 0, m => ({ lat: -15.5 + north(m), lng: 35 })).map(p => rules.update(p, [far])).find(a => a.speak.length);
assert(first.speak[0].metres > 285 && first.speak[0].metres <= 301);
console.log("All route tests passed.");
