// Tests for the route rules. Run with:  node test_route.js
const assert = require("node:assert"), fs = require("node:fs"), path = require("node:path");
const code = fs.readFileSync(path.join(__dirname, "static", "route.js"), "utf8");
const { hazardsOnRoute, distanceWords, timeWords, matchPlaces } =
  new Function(code + "; return { hazardsOnRoute, distanceWords, timeWords, matchPlaces };")();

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
console.log("All route tests passed.");
