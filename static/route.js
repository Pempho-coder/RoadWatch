// The rules for routes: distances, times and which hazards are on the route. No map and no page here.
// line: [[lat, lng], ...], the road the driver will follow.

// For each hazard near the line: how far along the route it is, and how far from the line. Nearest to the start first.
function hazardsOnRoute(line, hazards, within) {
  const rad = Math.PI / 180, metre = 6371000 * rad;  // metres in one degree north
  return hazards.map(h => {
    const east = metre * Math.cos(h.lat * rad);
    let before = 0, best = { off: Infinity, along: 0 };
    for (let i = 1; i < line.length; i++) {
      const ax = (line[i - 1][1] - h.lng) * east, ay = (line[i - 1][0] - h.lat) * metre;
      const dx = (line[i][1] - h.lng) * east - ax, dy = (line[i][0] - h.lat) * metre - ay;
      const length = Math.hypot(dx, dy);
      const part = length ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length ** 2)) : 0;
      const off = Math.hypot(ax + dx * part, ay + dy * part);
      if (off < best.off) best = { off, along: before + length * part };
      before += length;
    }
    return { hazard: h, ...best };
  }).filter(found => found.off <= within).sort((a, b) => a.along - b.along);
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
