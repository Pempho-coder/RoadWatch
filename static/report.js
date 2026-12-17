const map = createMap("map");
let photo = null, audio = null, place = null, suggestion = null, source = "";

function show(text, good = false) {
  $("message").textContent = text;
  $("message").hidden = !text;
  $("message").classList.toggle("good", good);
}

async function showAiStatus() {
  try {
    const s = await api("/api/status");
    $("aiStatus").textContent = s.live ? `Groq key found. Model: ${s.model}` : "No Groq key yet, so the sample AI is used. Paste your key into key.env.";
  } catch (err) { $("aiStatus").textContent = err.message; }
}
showAiStatus();

// ----- Photo: made smaller first, so it uploads quickly. This also removes hidden location data. -----
$("photo").onchange = async () => {
  const file = $("photo").files[0];
  if (!file) return;
  show("");
  try {
    const picture = await createImageBitmap(file);
    const scale = Math.min(1, 1024 / Math.max(picture.width, picture.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    photo = await new Promise(done => canvas.toBlob(done, "image/jpeg", 0.85));
    $("preview").src = URL.createObjectURL(photo);
    $("preview").hidden = false;
    $("photoText").textContent = "Change photo";
    clearResult();
  } catch { show("That photo could not be opened. Try a JPG or PNG photo."); }
  $("photo").value = "";
};

// ----- Voice -----
let recorder = null, stopTimer;
$("record").onclick = async () => {
  if (recorder) { recorder.stop(); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { $("voiceHint").textContent = "The microphone is blocked. Allow it in your browser, or type a description."; return; }
  const parts = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = e => parts.push(e.data);
  recorder.onstop = () => {
    clearTimeout(stopTimer);
    stream.getTracks().forEach(t => t.stop());
    audio = new Blob(parts, { type: recorder.mimeType });
    recorder = null;
    $("player").src = URL.createObjectURL(audio);
    $("recording").hidden = false;
    $("record").textContent = "Record again";
    $("voiceHint").textContent = "Recording ready.";
    clearResult();
  };
  recorder.start();
  stopTimer = setTimeout(() => recorder && recorder.stop(), 60000);
  $("record").textContent = "Stop recording";
  $("voiceHint").textContent = "Recording. It stops by itself after one minute.";
};
$("removeAudio").onclick = removeAudio;
function removeAudio() {
  audio = null;
  $("recording").hidden = true;
  $("record").textContent = "Record your voice";
  $("voiceHint").textContent = "";
}

// ----- Place: click the map, drag the marker or use GPS -----
const pin = L.marker([0, 0], { draggable: true, icon: hazardIcon("Verified"), title: "Drag to move", alt: "Place of the hazard" });
pin.on("dragend", () => setPlace(pin.getLatLng(), "Marked on the map."));
map.on("click", e => setPlace(e.latlng, "Marked on the map. Drag the marker to correct it."));

function setPlace(where, words) {
  const m = CONFIG.malawi;
  if (where.lat < m.south || where.lat > m.north || where.lng < m.west || where.lng > m.east) {
    $("locationHint").textContent = "That place is outside Malawi. Mark a place in Malawi.";
    place ? pin.setLatLng(place) : pin.remove();
    return false;
  }
  place = { lat: where.lat, lng: where.lng };
  pin.setLatLng(place).addTo(map);
  $("locationHint").textContent = words;
  return true;
}

$("locate").onclick = () => {
  if (!window.isSecureContext || !navigator.geolocation) { $("locationHint").textContent = "GPS needs an https:// address. Click the map instead."; return; }
  $("locationHint").textContent = "Finding your location.";
  navigator.geolocation.getCurrentPosition(
    p => {
      const here = { lat: p.coords.latitude, lng: p.coords.longitude }, metres = Math.round(p.coords.accuracy);
      if (setPlace(here, metres > 50 ? `Your location is only right to within ${metres} metres. Drag the marker to the hazard.`
        : `Your location, within about ${metres} metres. Drag the marker if the hazard is further along.`)) map.setView(here, 17);
    },
    () => { $("locationHint").textContent = "Your location is not available. Click the map instead."; },
    { enableHighAccuracy: true, timeout: 15000 });
};

// ----- AI suggestion -----
function formData() {
  const data = new FormData();
  data.append("description", $("description").value);
  data.append("voice_language", $("voiceLanguage").value);
  if (photo) data.append("photo", photo, "photo.jpg");
  if (audio) data.append("audio", audio, "voice");
  return data;
}
function clearResult() { $("result").hidden = true; suggestion = null; source = ""; }

$("check").onclick = async () => {
  show("");
  if (recorder) { show("Stop the recording first."); return; }
  $("check").disabled = true;
  $("check").textContent = "Checking";
  try {
    const answer = await api("/api/analyse", { method: "POST", body: formData() });
    suggestion = answer.suggestion;
    source = suggestion ? answer.source : "";
    if (answer.transcript && !$("description").value.trim()) $("description").value = answer.transcript;
    $("resultTitle").textContent = !suggestion ? "Choose the type yourself"
      : source === "live" ? "AI suggestion" : "AI suggestion (sample)";
    $("reason").textContent = suggestion ? suggestion.reason : "";
    const notes = [...answer.notes];
    if (answer.transcript) notes.push("We wrote down your recording in the description box. Correct any wrong words.");
    if (suggestion && !suggestion.sure) notes.push("The AI is not sure about this one. Please pick the type yourself.");
    $("notes").replaceChildren(...notes.map(text => Object.assign(document.createElement("li"), { textContent: text })));
    $("type").value = suggestion && suggestion.sure ? suggestion.hazard_type : "";
    $("severity").value = suggestion ? suggestion.severity : "";
    $("result").hidden = false;
    $("resultTitle").focus({ preventScroll: true });
    $("result").scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) { show(err.message); }
  $("check").disabled = false;
  $("check").textContent = "Check with AI";
  showAiStatus();
};

// ----- My reports: this device remembers the numbers, so the Reports page can show their status -----
function rememberReport(number, landmark) {
  try {
    const mine = JSON.parse(localStorage.getItem("myReports")) || [];
    localStorage.setItem("myReports", JSON.stringify([{ number, landmark }, ...mine].slice(0, 50)));
  } catch { /* storage is off */ }
}

// ----- Submit -----
$("form").onsubmit = async event => {
  event.preventDefault();
  if ($("result").hidden) { $("check").click(); return; }
  show("");
  const data = formData();
  data.append("landmark", $("landmark").value);
  data.append("hazard_type", $("type").value);
  data.append("severity", $("severity").value);
  if (place) { data.append("lat", place.lat); data.append("lng", place.lng); }
  if (suggestion) {
    data.append("reason", suggestion.reason);
    data.append("ai_type", suggestion.hazard_type);
    data.append("ai_severity", suggestion.severity);
    data.append("ai_source", source);
  }
  $("submit").disabled = true;
  try {
    const saved = await api("/api/reports", { method: "POST", body: data });
    rememberReport(saved.report, $("landmark").value.trim());
    $("form").reset();
    photo = place = null;
    removeAudio();
    clearResult();
    $("preview").hidden = true;
    $("photoText").textContent = "Add a photo";
    $("locationHint").textContent = "";
    pin.remove();
    show(saved.reports > 1 ? `Thank you. Your report is number ${saved.report}. ${saved.reports} people have now reported this hazard. Its status is ${saved.status}.`
      : `Thank you. Your report is number ${saved.report}. Drivers are warned once an officer has verified it.`, true);
  } catch (err) { show(err.message); }
  $("submit").disabled = false;
};
