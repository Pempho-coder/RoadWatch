const map = createMap("map");
map.zoomControl.setPosition("bottomright");
const hazardMarkers = L.layerGroup().addTo(map);
const routeLine = L.polyline([], { color: "#4a5054", weight: 5, dashArray: "8 8" }).addTo(map);
const me = L.marker([0, 0], { zIndexOffset: 1000, interactive: false, icon: L.divIcon({ className: "", iconSize: [32, 42], iconAnchor: [16, 40],
  html: '<svg width="32" height="42" viewBox="0 0 32 42"><path d="M16 40C9 29 3 23 3 15a13 13 0 0 1 26 0c0 8-6 14-13 25Z" fill="#c8102e" stroke="#fff" stroke-width="3"/><circle cx="16" cy="15" r="5" fill="#fff"/></svg>' }) });

let hazards = [], hazardsKnown = false, rules = null, mode = null;   // mode: null, "gps" or "test"
let watch = null, wakeLock = null, refresh = null, count = 0, sound = null;
let route = [], car = null;
let tripRules = null;                         // only when the driver follows a chosen route

// ----- Hazards: a copy is kept on this device, so warnings still work if the signal drops -----
function useHazards(all, savedAt) {
  hazards = all.filter(h => h.status === "Verified" || h.status === "In progress");
  hazardsKnown = true;
  hazardMarkers.clearLayers();
  hazards.forEach(h => hazardMarker(h).addTo(hazardMarkers));
  const n = hazards.length;
  $("summary").textContent = `${n ? `${n} verified ${n === 1 ? "hazard" : "hazards"}` : "No verified hazards yet"}. ${savedAt}`;
  drawRouteHazards();  // the ones on the chosen route, in search.js
}
const clock = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

async function loadHazards() {
  try {
    const all = (await api("/api/hazards")).map(({ reports, ...h }) => h);
    useHazards(all, `Updated ${clock()}.`);
    try { localStorage.setItem("hazards", JSON.stringify({ all, time: new Date().toLocaleString() })); } catch { /* storage is off */ }
  } catch (err) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem("hazards")); } catch { /* nothing saved */ }
    if (saved) useHazards(saved.all, `No connection. Using the list saved ${saved.time}.`);
    else $("summary").textContent = err.message;
  }
}

// ----- Sound: two short beeps, then the spoken warning -----
function beep() {
  sound = sound || new AudioContext();
  sound.resume();
  [0, 0.22].forEach(delay => {
    const tone = sound.createOscillator(), volume = sound.createGain();
    tone.frequency.value = 880;
    volume.gain.value = 0.2;
    tone.connect(volume).connect(sound.destination);
    tone.start(sound.currentTime + delay);
    tone.stop(sound.currentTime + delay + 0.14);
  });
}
function say(words) {
  try { beep(); } catch { /* no sound on this device */ }
  if (!window.speechSynthesis) return;
  const speech = new SpeechSynthesisUtterance(words);
  speech.lang = "en-GB";
  speechSynthesis.speak(speech);
}
$("testSound").onclick = () => say("Caution. Pothole ahead in 300 metres.");

// ----- The warning sign -----
const name = h => h.hazard_type === "Other" ? "Road hazard" : h.hazard_type;
const round = metres => Math.max(10, Math.round(metres / 10) * 10);
function setSign(state, kind, distance = "", detail = "") {
  $("warning").dataset.state = state;
  $("warningKind").textContent = kind;
  $("warningDistance").textContent = distance;
  $("warningDetail").textContent = detail;
}

// ----- Every new position, from GPS or from the test car, goes through here -----
function moveTo(place) {
  me.setLatLng(place).addTo(map);
  map.panTo(place, { animate: mode === "gps" });
  const result = (tripRules || rules).update(place, hazards);
  for (const { hazard, metres } of result.speak) {
    count++;
    say(`Caution. ${name(hazard)} ahead in ${round(metres)} metres.`);
  }
  drawTripLeft(result);
  if (!hazardsKnown) {  // never say "no known hazard" when we could not ask
    setSign("idle", "No hazard list", "", "The hazards could not be loaded, so there are no warnings yet. Still trying.");
  } else if (result.showing.length) {
    const { hazard, metres } = result.showing[0];
    setSign("warn", `Caution: ${name(hazard).toLowerCase()} ahead`, `${round(metres)} metres`, `${hazard.severity} severity. ${hazard.landmark}`);
  } else {
    setSign("clear", "No known hazard ahead", "", result.next ? `Next: ${name(result.next.hazard).toLowerCase()} in ${distanceWords(result.next.metres)}. Keep watching the road.`
      : "Keep watching the road. Some hazards may not be reported yet.");
  }
}

let offRoute = false, arrived = false;
function drawTripLeft({ off, left }) {
  if (!tripRules) return;
  if (off && !offRoute) say("You have left the route. Warnings still work.");
  offRoute = off;
  $("newRoute").hidden = !off;
  if (off) { $("tripLeft").textContent = "You are not on the blue route"; return; }
  if (left <= 30 && !arrived && mode === "gps") {
    arrived = true;
    say("You have arrived. Warnings stay on until you stop.");
  }
  if (arrived) { $("tripLeft").textContent = "You have arrived. Press Stop when you have parked."; return; }
  const part = left / tripRules.total;
  $("tripLeft").textContent = `${distanceWords(left)} left, about ${timeWords(trip.seconds * travelTimes() * part)}`;
}

function begin(newMode, line = null) {
  mode = newMode;
  rules = new WarningRules(CONFIG.warnMetres);
  tripRules = line && new RouteRules(line, CONFIG);
  count = 0;
  map.setZoom(16, { animate: false });
  $("note").textContent = "";
  document.body.classList.add("driving");  // hides the menu
  $("simulated").hidden = mode !== "test";
  $("tripLeft").hidden = !tripRules;
  $("tripLeft").textContent = "";
  $("newRoute").hidden = !(mode === "gps" && destination && !line);  // set off before there was a route
  offRoute = arrived = false;
  showPanel("driving");
  loadHazards();
  refresh = setInterval(loadHazards, 60000);
}
function finish(words) {
  const moved = mode === "gps" && start;
  mode = tripRules = null;
  clearInterval(refresh);
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null;
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
  car = null;
  if (start) me.setLatLng(start); else me.remove();  // back to where a trip can start from
  $("gps").textContent = "";
  document.body.classList.remove("driving");
  showPanel(destination ? "place" : "search");
  if (moved && destination) findRoute();  // from where the driver is now
  $("note").textContent = `${words}. ${count} ${count === 1 ? "warning" : "warnings"} given.`;
}

// ----- Real driving with GPS -----
async function keepScreenOn() {
  try { wakeLock = await navigator.wakeLock.request("screen"); } catch { /* not supported */ }
}
document.addEventListener("visibilitychange", () => { if (mode === "gps" && !document.hidden) keepScreenOn(); });

$("stop").onclick = () => finish(mode === "test" ? "Test drive stopped" : "Trip ended");

// Off the route: a passenger can ask for a new one. Warnings by direction carry on without it.
function followTrip() {
  const before = tripRules ? tripRules.byDirection : rules;
  tripRules = new RouteRules(trip.line, CONFIG);
  for (const id of before.active.keys()) tripRules.warned.add(id);  // already spoken about
  offRoute = arrived = false;
  $("tripLeft").hidden = false;
  $("newRoute").hidden = true;
}
$("newRoute").onclick = async () => {
  const button = $("newRoute");
  button.disabled = true;  // at most once every 30 seconds
  button.textContent = "Finding a new route";
  const problem = await newRoute();
  button.textContent = problem ? "No new route. Try again soon" : "Find a new route";
  setTimeout(() => { button.disabled = false; button.textContent = "Find a new route"; }, 30000);
};

$("start").onclick = () => startGps(null);
$("startTrip").onclick = () => startGps(trip && trip.line);
function startGps(line) {
  if (!window.isSecureContext || !navigator.geolocation) {
    $("note").textContent = "GPS needs a secure link. Open this page with an https:// address. The README explains how.";
    return;
  }
  begin("gps", line);
  say("Warnings are on. Drive safely.");  // phones only allow sound that starts from a tap
  keepScreenOn();
  setSign("clear", "Finding your position");
  watch = navigator.geolocation.watchPosition(
    p => {
      const accuracy = Math.round(p.coords.accuracy);
      if (accuracy > 100) {
        $("gps").textContent = `Weak GPS, within ${accuracy} metres. Warnings are paused.`;
        setSign("idle", "Weak GPS signal", "", "Warnings are paused until the signal improves.");
        return;
      }
      $("gps").textContent = `GPS on, within ${accuracy} metres. Keep this page open.`;
      start = { lat: p.coords.latitude, lng: p.coords.longitude, from: "gps", accuracy };
      moveTo(start);
    },
    err => {
      if (err.code === 1) {
        finish("Location is blocked");
        $("note").textContent = "Location is blocked. Allow location for this page in your browser, then start again.";
      } else {
        $("gps").textContent = "GPS signal lost. Still trying.";
        setSign("idle", "GPS signal lost", "", "Warnings are paused until the signal returns.");
      }
    },
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
}

// ----- Test drive: a simulated car follows a route you draw, or the chosen blue route -----
function drawRoute() {
  routeLine.setLatLngs(route);
  let metres = 0;
  for (let i = 1; i < route.length; i++) metres += metresBetween(route[i - 1], route[i]);
  $("route").textContent = route.length < 2 ? (route.length ? "1 point. Add at least one more." : "No route yet.")
    : `${route.length} points, ${(metres / 1000).toFixed(1)} km.`;
}
map.on("click", e => {
  if (picking || destination || !$("test").open || mode) return;
  route.push({ lat: e.latlng.lat, lng: e.latlng.lng });
  drawRoute();
});
$("undo").onclick = () => { if (!mode) { route.pop(); drawRoute(); } };
$("clear").onclick = () => { if (!mode) { route = []; drawRoute(); } };

$("testStart").onclick = () => {
  if (route.length < 2) { $("route").textContent = "Click at least 2 points along a road first."; return; }
  begin("test");
  simulate(route, $("speed").value, $("pace").value);
};
$("testTrip").onclick = () => {
  if (!trip) return;
  begin("test", trip.line);
  simulate(trip.line.map(([lat, lng]) => ({ lat, lng })), 60, $("tripPace").value);
};

function simulate(points, speed, pace) {
  const thisCar = car = { leg: 0, done: 0, last: performance.now() };
  const timer = setInterval(() => {
    if (car !== thisCar) { clearInterval(timer); return; }
    const time = performance.now();
    let metres = speed / 3.6 * Math.min(1, (time - car.last) / 1000) * pace;
    car.last = time;
    while (metres > 0) {  // small steps, so a fast pace cannot jump past a warning
      const from = points[car.leg], to = points[car.leg + 1];
      const length = metresBetween(from, to), step = Math.min(metres, 10, length - car.done);
      car.done += step;
      metres -= step;
      const part = length ? car.done / length : 1;
      moveTo({ lat: from.lat + (to.lat - from.lat) * part, lng: from.lng + (to.lng - from.lng) * part });
      if (car.done >= length - 0.001) {
        car.leg++;
        car.done = 0;
        if (car.leg >= points.length - 1) { clearInterval(timer); finish("Test drive finished"); return; }
      }
    }
  }, 100);
}
