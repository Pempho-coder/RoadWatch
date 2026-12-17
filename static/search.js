// Finding a destination: search, the start, the route and the hazards on it. Driving itself is in drive.js.
const flag = L.marker([0, 0], { title: "Your destination", alt: "Your destination",
  icon: L.divIcon({ className: "", iconSize: [34, 40], iconAnchor: [7, 38],
    html: '<svg width="34" height="40" viewBox="0 0 34 40"><path d="M7 3v35" stroke="#16211d" stroke-width="4" stroke-linecap="round"/><path d="M9 4h22l-6 8 6 8H9Z" fill="#006b4f" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>' }) });
const tripEdge = L.polyline([], { color: "#fff", weight: 13, interactive: false }).addTo(map);
const tripLine = L.polyline([], { color: "#0b5cff", weight: 7, interactive: false }).addTo(map);

let places = [], found = [];             // our own list, and what the panel shows now
let start = null, picking = false;       // start: { lat, lng, from: "gps" or "map" }
let destination = null, trip = null;     // trip: the route service's answer
let searchRun = 0, routeRun = 0;         // a late answer to an old question is ignored

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}
const placeName = p => p.nicknames?.length ? `${p.name} (${p.nicknames[0]})` : p.name;
const placeArea = p => [p.area, p.district === "Unknown" ? "" : `${p.district} district`].filter(Boolean).join(". ");

// ----- The panel: "search", "place" or "driving" -----
function showPanel(state) {
  $("drive").dataset.panel = state;
  for (const name of ["search", "place", "driving"]) $(`${name}Panel`).hidden = name !== state;
  $("foundPanel").hidden = state !== "search";
  $("startBlock").hidden = state === "driving";
  openPanel(true);
  $("panelBody").scrollTop = 0;
}
function openPanel(open) {
  $("panelBody").hidden = !open;
  $("panelToggle").setAttribute("aria-expanded", open);
  $("panelToggle").textContent = open ? "Show more map" : "Show details";
}
$("panelToggle").onclick = () => openPanel($("panelBody").hidden);
new ResizeObserver(() => map.invalidateSize({ pan: false })).observe($("map"));

// ----- The start: GPS, or a tap on the map -----
function setPicking(on) {
  picking = on;
  $("map").classList.toggle("picking", on);
  $("drive").classList.toggle("has-start", Boolean(start) && !on);  // the start moves below the results once it is set
}
function askForTap(words) {
  $("startWords").textContent = `${words} Tap the map to set your start.`;
  setPicking(true);
}
function inMalawi(p) {
  const m = CONFIG.malawi;
  return p.lat >= m.south && p.lat <= m.north && p.lng >= m.west && p.lng <= m.east;
}
function setStart(place, from, words) {
  start = { lat: place.lat, lng: place.lng, from };
  setPicking(false);
  me.setLatLng(start).addTo(map);
  $("startWords").textContent = words;
  if (found.length) drawResults();
  if (destination) findRoute();
  else map.setView(start, Math.max(map.getZoom(), 14));
}
function locate() {
  if (!window.isSecureContext || !navigator.geolocation) return askForTap("GPS needs an https:// address.");
  $("startWords").textContent = "Finding your location.";
  navigator.geolocation.getCurrentPosition(p => {
    if (mode) return;  // already driving, which has its own GPS
    const here = { lat: p.coords.latitude, lng: p.coords.longitude }, metres = Math.round(p.coords.accuracy);
    if (!inMalawi(here)) return askForTap("Your location is outside Malawi.");
    setStart(here, "gps", "The red pin is your location.");
    if (metres > 100) askForTap(`Your location is weak, only right to within ${distanceWords(metres)}.`);
  }, () => { if (!mode) askForTap("Your location is not available."); },
  { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
}
$("locate").onclick = locate;
$("pickStart").onclick = () => {
  askForTap("Choose where you will leave from.");
  if (innerWidth <= 760) openPanel(false);
};
map.on("click", e => {
  if (!picking || mode) return;
  if (!inMalawi(e.latlng)) return askForTap("That place is outside Malawi.");
  openPanel(true);
  setStart(e.latlng, "map", "The red pin is the start you chose.");
});

// ----- Search: our own list while typing, Nominatim only when the person presses Search -----
function drawResults() {
  $("results").replaceChildren(...found.map(p => {
    const item = make("li"), button = make("button", "result-place");
    button.type = "button";
    button.append(make("strong", "", placeName(p)), make("span", "", placeArea(p)),
      make("span", "", start ? `${distanceWords(metresBetween(start, p))} away in a straight line` : "Set your start to see the distance"));
    button.onclick = () => choose(p);
    item.append(button);
    return item;
  }));
}
function showResults(list, words) {
  found = list;
  drawResults();
  $("resultWords").textContent = words;
}
$("where").oninput = () => {
  searchRun++;
  if (destination) back();
  openPanel(true);
  const typed = $("where").value.trim(), list = matchPlaces(places, typed).slice(0, 5);
  showResults(list, !typed ? "" : list.length ? "From our list of common places. Press Search to look for others."
    : "Not in our list. Press Search to look for it.");
};
$("searchForm").onsubmit = async event => {
  event.preventDefault();
  const typed = $("where").value.trim(), run = ++searchRun;
  if (destination) back();
  openPanel(true);
  if (typed.length < 2) return showResults([], "Type the name of a place first.");
  if (!start && !picking) locate();
  const ours = matchPlaces(places, typed).slice(0, 5);
  if (ours.some(p => p.exact)) return showResults(ours, "From our list of common places.");
  showResults(ours, "Searching.");
  try {
    const others = (await api(`/api/places?q=${encodeURIComponent(typed)}`))
      .filter(o => !ours.some(p => metresBetween(o, p) < 200));
    if (run !== searchRun) return;
    const list = [...ours, ...others].slice(0, 5);
    showResults(list, list.length ? "Choose your destination."
      : "No place in Malawi was found with that name. Check the spelling, or try a nearby town or landmark.");
  } catch (err) { if (run === searchRun) showResults(ours, err.message); }
};

// ----- Place details -----
function choose(place) {
  searchRun++;
  destination = place;
  $("placeName").textContent = placeName(place);
  $("placeArea").textContent = placeArea(place);
  flag.setLatLng(place).addTo(map);
  $("note").textContent = "";
  showPanel("place");
  $("placeName").focus({ preventScroll: true });
  findRoute();
  findPhotos(place);
  if (!start) {
    map.setView(place, 14);
    if (!picking) locate();
  }
}
async function findPhotos(place) {
  $("photos").replaceChildren();
  $("photoWords").textContent = "Looking for photos.";
  try {
    const list = await api(`/api/photos?at=${place.lat},${place.lng}`);
    if (place !== destination) return;
    $("photoWords").textContent = list.length ? "Free photos from Wikimedia Commons. They may be old." : "No free photos of this area yet";
    $("photos").replaceChildren(...list.map(photo => {
      const figure = make("figure"), link = make("a"), img = make("img");
      link.href = photo.page;
      link.target = "_blank";
      link.rel = "noopener";
      img.src = photo.image;
      img.alt = photo.title;
      img.loading = "lazy";
      link.append(img);
      figure.append(link, make("figcaption", "hint", `${photo.title}. By ${photo.author}. ${photo.licence}.`));
      return figure;
    }));
  } catch { if (place === destination) $("photoWords").textContent = "Photos could not be loaded. The map and warnings still work."; }
}
function clearTrip() {
  routeRun++;
  trip = null;
  tripEdge.setLatLngs([]);
  tripLine.setLatLngs([]);
}
function back() {
  clearTrip();
  destination = null;
  flag.remove();
  showPanel("search");
}
$("back").onclick = () => { back(); $("where").focus(); };

async function findRoute() {
  clearTrip();
  const run = routeRun;
  drawMapsLink();
  drawTrip();
  $("retry").hidden = true;
  $("travel").disabled = $("testTrip").disabled = true;
  if (!start) { $("routeWords").textContent = "Set your start to see the route."; return; }
  $("routeWords").textContent = "Finding the route.";
  try {
    const answer = await api(`/api/route?from=${start.lat},${start.lng}&to=${destination.lat},${destination.lng}`);
    if (run !== routeRun) return;
    useTrip(answer);
    if (mode === "gps") followTrip();  // the driver set off before the route arrived
    if (!mode) map.fitBounds(tripLine.getBounds(), { padding: [50, 50], paddingTopLeft: [50, 90] });
    $("travel").disabled = $("testTrip").disabled = false;
    drawTrip();
  } catch (err) {
    if (run !== routeRun) return;
    $("routeWords").textContent = err.message;
    $("routeHint").textContent = `It is ${distanceWords(metresBetween(start, destination))} away in a straight line.`;
    $("retry").hidden = false;
  }
}
$("retry").onclick = findRoute;

function useTrip(answer) {
  trip = answer;
  tripEdge.setLatLngs(trip.line);
  tripLine.setLatLngs(trip.line);
}
// While driving: the old route stays until the new one is here. Returns the problem, or "".
async function newRoute() {
  const run = ++routeRun;
  try {
    const answer = await api(`/api/route?from=${start.lat},${start.lng}&to=${destination.lat},${destination.lng}`);
    if (run !== routeRun || mode !== "gps") return "";
    useTrip(answer);
    followTrip();
    return "";
  } catch (err) { return err.message; }
}

const travelTimes = () => Number(document.querySelector('input[name="travel"]:checked').value);
function drawTrip() {
  $("routeHazards").replaceChildren();
  $("routeHint").textContent = "";
  if (!trip) return;
  $("routeWords").textContent = `About ${timeWords(trip.seconds * travelTimes())}, ${distanceWords(trip.metres)} by road`;
  const gaps = [];
  if (trip.start_gap > 200) gaps.push(`The nearest road is ${distanceWords(trip.start_gap)} from your start.`);
  if (trip.end_gap > 200) gaps.push(`The nearest road is ${distanceWords(trip.end_gap)} from this place.`);
  $("routeHint").textContent = ["Traffic and waiting are not included.", ...gaps].join(" ");
  drawRouteHazards();
}
document.querySelectorAll('input[name="travel"]').forEach(r => { r.onchange = drawTrip; });

function drawRouteHazards() {  // also called when the hazard list is refreshed
  if (!trip) return;
  if (!hazardsKnown) {
    $("routeHazards").replaceChildren(make("p", "", "The hazard list could not be loaded, so hazards on this route are not known."));
    return;
  }
  const on = hazardsOnRoute(trip.line, hazards, CONFIG.onRouteMetres).map(f => f.hazard);
  const parts = [make("p", "", on.length ? `${on.length} verified ${on.length === 1 ? "hazard" : "hazards"} on this route:`
    : "No verified hazards are reported on this route.")];
  if (on.length) {
    const counts = make("p", "counts");
    for (const level of CONFIG.severities) {
      counts.append(make("span", `level ${level.toLowerCase()}`, `${on.filter(h => h.severity === level).length} ${level}`));
    }
    parts.push(counts);
  }
  if (on.some(h => h.hazard_type === "Blocked road")) parts.push(make("p", "blocked", "A blocked road is reported on this route."));
  parts.push(make("p", "hint", "Other hazards may not be reported yet. Drive with caution."));
  $("routeHazards").replaceChildren(...parts);
}

function drawMapsLink() {
  const link = new URLSearchParams({ api: "1", destination: `${destination.lat},${destination.lng}`, travelmode: "driving" });
  if (start && start.from === "map") link.set("origin", `${start.lat},${start.lng}`);  // otherwise Google uses the phone's own location
  $("googleMaps").href = `https://www.google.com/maps/dir/?${link}`;
}

// ----- Start up -----
api("/static/places.json").then(list => { places = list; }).catch(() => { /* Search still works */ });
// Show the red pin straight away only if location was allowed before. Never ask until a button is pressed.
navigator.permissions?.query({ name: "geolocation" })
  .then(p => { if (p.state === "granted" && !start && !mode) locate(); }).catch(() => {});
loadHazards().then(() => {
  if (hazards.length && !start && !destination && !mode) map.fitBounds(hazards.map(h => [h.lat, h.lng]), { maxZoom: 15, padding: [40, 40] });
});
