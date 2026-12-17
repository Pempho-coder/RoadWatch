const map = createMap("map");
const hazardMarkers = L.layerGroup().addTo(map);
const routeLine = L.polyline([], { color: "#1769d1", weight: 5 }).addTo(map);
const me = L.marker([0, 0], { zIndexOffset: 1000, interactive: false, icon: L.divIcon({ className: "", iconSize: [26, 26], iconAnchor: [13, 13],
  html: '<svg width="26" height="26" viewBox="0 0 26 26"><circle cx="13" cy="13" r="10" fill="#1769d1" stroke="#fff" stroke-width="4"/></svg>' }) });

let hazards = [], rules = null, mode = null;   // mode: null, "gps" or "test"
let watch = null, wakeLock = null, refresh = null, count = 0, sound = null;
let route = [], car = null;

// ----- Hazards: a copy is kept on this device, so warnings still work if the signal drops -----
function useHazards(all, savedAt) {
  hazards = all.filter(h => h.status === "Verified" || h.status === "In progress");
  hazardMarkers.clearLayers();
  hazards.forEach(h => hazardMarker(h).addTo(hazardMarkers));
  const n = hazards.length;
  $("summary").textContent = `${n ? `${n} verified ${n === 1 ? "hazard" : "hazards"}` : "No verified hazards yet"}. ${savedAt}`;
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
  const result = rules.update(place, hazards);
  for (const { hazard, metres } of result.speak) {
    count++;
    say(`Caution. ${name(hazard)} ahead in ${round(metres)} metres.`);
  }
  if (result.showing.length) {
    const { hazard, metres } = result.showing[0];
    setSign("warn", `Caution: ${name(hazard).toLowerCase()} ahead`, `${round(metres)} metres`, `${hazard.severity} severity. ${hazard.landmark}${mode === "test" ? " (test drive)" : ""}`);
  } else {
    setSign("clear", "No known hazard ahead", "", mode === "test" ? "Test drive. The car is simulated." : "Keep watching the road. Some hazards may not be reported yet.");
  }
}

function begin(newMode) {
  mode = newMode;
  rules = new WarningRules(CONFIG.warnMetres);
  count = 0;
  map.setZoom(16);
  $("start").textContent = mode === "gps" ? "Stop driving" : "Start driving";
  $("testStart").textContent = mode === "test" ? "Stop test drive" : "Start test drive";
  loadHazards();
  refresh = setInterval(loadHazards, 60000);
}
function finish(words) {
  mode = null;
  clearInterval(refresh);
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null;
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
  car = null;
  me.remove();
  $("gps").textContent = "";
  $("start").textContent = "Start driving";
  $("testStart").textContent = "Start test drive";
  setSign("idle", words, "", `${count} ${count === 1 ? "warning" : "warnings"} given.`);
}

// ----- Real driving with GPS -----
async function keepScreenOn() {
  try { wakeLock = await navigator.wakeLock.request("screen"); } catch { /* not supported */ }
}
document.addEventListener("visibilitychange", () => { if (mode === "gps" && !document.hidden) keepScreenOn(); });

$("start").onclick = () => {
  if (mode === "gps") return finish("Trip ended");
  if (mode) finish("Test drive stopped");
  if (!window.isSecureContext || !navigator.geolocation) {
    setSign("idle", "GPS needs a secure link", "", "Open this page with an https:// address. The README explains how.");
    return;
  }
  begin("gps");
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
      moveTo({ lat: p.coords.latitude, lng: p.coords.longitude });
    },
    err => {
      if (err.code === 1) {
        finish("Location is blocked");
        $("warningDetail").textContent = "Allow location for this page in your browser, then start again.";
      } else {
        $("gps").textContent = "GPS signal lost. Still trying.";
        setSign("idle", "GPS signal lost", "", "Warnings are paused until the signal returns.");
      }
    },
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
};

// ----- Test drive: a simulated car follows a route you draw -----
function drawRoute() {
  routeLine.setLatLngs(route);
  let metres = 0;
  for (let i = 1; i < route.length; i++) metres += metresBetween(route[i - 1], route[i]);
  $("route").textContent = route.length < 2 ? (route.length ? "1 point. Add at least one more." : "No route yet.")
    : `${route.length} points, ${(metres / 1000).toFixed(1)} km.`;
}
map.on("click", e => {
  if (!$("test").open || mode) return;
  route.push({ lat: e.latlng.lat, lng: e.latlng.lng });
  drawRoute();
});
$("undo").onclick = () => { if (!mode) { route.pop(); drawRoute(); } };
$("clear").onclick = () => { if (!mode) { route = []; drawRoute(); } };

$("testStart").onclick = () => {
  if (mode === "test") return finish("Test drive stopped");
  if (mode) finish("Trip ended");
  if (route.length < 2) { $("route").textContent = "Click at least 2 points along a road first."; return; }
  begin("test");
  $("warning").scrollIntoView({ block: "start", behavior: "smooth" });
  const thisCar = car = { leg: 0, done: 0, last: performance.now() };
  const timer = setInterval(() => {
    if (car !== thisCar) { clearInterval(timer); return; }
    const time = performance.now();
    let metres = $("speed").value / 3.6 * Math.min(1, (time - car.last) / 1000) * $("pace").value;
    car.last = time;
    while (metres > 0) {  // small steps, so a fast pace cannot jump past a warning
      const from = route[car.leg], to = route[car.leg + 1];
      const length = metresBetween(from, to), step = Math.min(metres, 10, length - car.done);
      car.done += step;
      metres -= step;
      const part = length ? car.done / length : 1;
      moveTo({ lat: from.lat + (to.lat - from.lat) * part, lng: from.lng + (to.lng - from.lng) * part });
      if (car.done >= length - 0.001) {
        car.leg++;
        car.done = 0;
        if (car.leg >= route.length - 1) { clearInterval(timer); finish("Test drive finished"); return; }
      }
    }
  }, 100);
};

loadHazards().then(() => {
  if (hazards.length) map.fitBounds(hazards.map(h => [h.lat, h.lng]), { maxZoom: 15, padding: [40, 40] });
});
