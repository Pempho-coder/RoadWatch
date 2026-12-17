// Shared by every page: talking to the server, the map and the hazard markers.
const $ = id => document.getElementById(id);

async function api(url, options) {
  let reply;
  try { reply = await fetch(url, options); }
  catch { throw new Error("The app is not answering. Check your connection, and that python app.py is still running."); }
  const data = await reply.json().catch(() => ({}));
  if (!reply.ok) throw new Error(data.error || "Something went wrong. The terminal shows the details.");
  return data;
}

function post(url, fields = {}) {
  const body = new FormData();
  for (const name in fields) body.append(name, fields[name]);
  return api(url, { method: "POST", body });
}

if ($("logout")) $("logout").onclick = async () => {
  await post("/api/logout").catch(() => {});
  location.href = "/reports";
};

// ----- Photos: made smaller first, so they upload quickly. This also removes hidden location data. -----
async function shrinkPhoto(file) {
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, 1024 / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return new Promise(done => canvas.toBlob(done, "image/jpeg", 0.85));
}

// ----- Map -----
function createMap(id) {
  const m = CONFIG.malawi;
  const map = L.map(id, { maxBounds: [[m.south - 1, m.west - 1], [m.north + 1, m.east + 1]], minZoom: 6 });
  map.setView([-13.9626, 33.7741], 13);  // Lilongwe
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  const tiles = L.tileLayer(CONFIG.tiles, {
    maxZoom: 19,
    referrerPolicy: "strict-origin-when-cross-origin",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  const note = document.createElement("p");
  note.className = "hint";
  note.textContent = "The map picture cannot load right now. Check your internet. Markers and GPS still work.";
  note.hidden = true;
  map.getContainer().after(note);
  tiles.on("tileerror", () => { note.hidden = false; });
  tiles.on("tileload", () => { note.hidden = true; });
  return map;
}

const SHAPES = {
  warn: '<path d="M17 4 32 30H2Z" fill="#ffc20e" stroke="#c8102e" stroke-width="4" stroke-linejoin="round"/><path d="M17 14v8M17 26v.5" stroke="#16211d" stroke-width="3" stroke-linecap="round"/>',
  ask: '<circle cx="17" cy="17" r="12" fill="#fff" stroke="#16211d" stroke-width="3"/><path d="M13.5 14a3.5 3.5 0 1 1 5 3.2c-1 .6-1.5 1-1.5 2.3M17 23v.5" fill="none" stroke="#16211d" stroke-width="2.6" stroke-linecap="round"/>',
  done: '<circle cx="17" cy="17" r="12" fill="#006b4f" stroke="#fff" stroke-width="3"/><path d="m12 17 4 4 7-8" fill="none" stroke="#fff" stroke-width="3"/>',
};
function hazardIcon(status) {
  const shape = status === "Verified" || status === "In progress" ? "warn" : status === "Reported" ? "ask" : "done";
  return L.divIcon({ className: "", iconSize: [34, 34], iconAnchor: [17, 17],
    html: `<svg width="34" height="34" viewBox="0 0 34 34">${SHAPES[shape]}</svg>` });
}

function hazardMarker(h) {
  const box = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = `${h.hazard_type}, ${h.severity.toLowerCase()} severity`;
  const detail = document.createElement("div");
  detail.textContent = `${h.landmark}. ${h.status}.`;
  box.append(title, detail);
  return L.marker([h.lat, h.lng], { icon: hazardIcon(h.status), title: h.hazard_type, alt: `${h.hazard_type}, ${h.status}` }).bindPopup(box);
}
