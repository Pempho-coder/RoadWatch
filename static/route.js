// The rules for routes: distances, times and which hazards are on the route. No map and no page here.
// line: [[lat, lng], ...], the road the driver will follow.

// How far along the road each point of the line is, in metres.
function measureLine(line) {
  const at = p => ({ lat: p[0], lng: p[1] }), sums = [0];
  for (let i = 1; i < line.length; i++) sums.push(sums[i - 1] + metresBetween(at(line[i - 1]), at(line[i])));
  return sums;
}

// The nearest point of the line to a place: "off" is how far away it is, "along" is how far along the road.
// from and to: only look at this part of the road, so a road that comes back beside itself does not confuse us.
function nearestOnLine(line, sums, place, from = -Infinity, to = Infinity) {
  const rad = Math.PI / 180, north = 6371000 * rad, east = north * Math.cos(place.lat * rad);  // metres in one degree
  let best = { off: Infinity, along: 0 };
  for (let i = 1; i < line.length; i++) {
    if (sums[i] < from || sums[i - 1] > to) continue;
    const ax = (line[i - 1][1] - place.lng) * east, ay = (line[i - 1][0] - place.lat) * north;
    const dx = (line[i][1] - place.lng) * east - ax, dy = (line[i][0] - place.lat) * north - ay;
    const square = dx * dx + dy * dy;
    const part = square ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / square)) : 0;
    const off = Math.hypot(ax + dx * part, ay + dy * part);
    if (off < best.off) best = { off, along: sums[i - 1] + (sums[i] - sums[i - 1]) * part };
  }
  return best;
}

// The hazards within some metres of the line, nearest to the start first.
function hazardsOnRoute(line, hazards, within, sums = measureLine(line)) {
  return hazards.map(h => ({ hazard: h, ...nearestOnLine(line, sums, h) }))
    .filter(found => found.off <= within).sort((a, b) => a.along - b.along);
}

function distanceWords(metres) {
  if (metres < 995) return `${Math.max(10, Math.round(metres / 10) * 10)} m`;
  return metres < 99950 ? `${(metres / 1000).toFixed(1)} km` : `${Math.round(metres / 1000)} km`;
}
function timeWords(seconds) {
  const minutes = Math.max(1, Math.round(seconds / 60)), hours = Math.floor(minutes / 60);
  return hours ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}` : `${minutes} min`;
}

// Our own list of places: an exact name or nickname comes first, then the start of a name, then any other match.
function matchPlaces(places, typed) {
  const words = typed.trim().toLowerCase();
  if (!words) return [];
  const rank = p => {
    const names = [p.name, ...p.nicknames].map(n => n.toLowerCase());
    return names.includes(words) ? 0 : names.some(n => n.startsWith(words)) ? 1 : names.some(n => n.includes(words)) ? 2 : 3;
  };
  return places.map(p => ({ p, r: rank(p) })).filter(x => x.r < 3)
    .sort((a, b) => a.r - b.r).map(x => ({ ...x.p, exact: x.r === 0 }));
}
