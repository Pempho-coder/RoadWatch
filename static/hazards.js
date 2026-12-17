const map = createMap("map");
const markers = L.layerGroup().addTo(map);
let hazards = [], firstLoad = true;

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}
function show(text) { $("message").textContent = text; $("message").hidden = !text; }

function reportDetail(r) {
  const box = make("div", "one-report");
  if (r.photo) {
    const link = make("a", "report-photo");
    link.href = `/uploads/${r.photo}`;
    link.target = "_blank";
    const img = make("img");
    img.src = link.href;
    img.alt = `Photo from report ${r.id}`;
    link.append(img);
    box.append(link);
  }
  const words = make("div");
  if (r.description) words.append(make("p", "", r.description));
  words.append(make("p", "hint", `Report ${r.id}, ${r.created}, ${r.landmark}. Reported as ${r.hazard_type}, ${r.severity}.`));
  if (r.ai_type) {
    const changed = r.ai_type !== r.hazard_type || r.ai_severity !== r.severity;
    const name = r.ai_source === "live" ? "AI" : "Sample AI";
    words.append(make("p", "hint", `${name} suggested ${r.ai_type}, ${r.ai_severity}. ${changed ? "The reporter changed it." : "The reporter agreed."}`));
  }
  if (r.audio) {
    const player = make("audio");
    player.controls = true;
    player.preload = "none";
    player.src = `/uploads/${r.audio}`;
    words.append(player);
  }
  box.append(words);
  return box;
}

function choice(label, options, value, id) {
  const box = make("div");
  const name = make("label", "", label), list = make("select");
  name.htmlFor = list.id = id;
  options.forEach(o => list.append(new Option(o, o, false, o === value)));
  box.append(name, list);
  return [box, list];
}

function officerTools(h) {
  const tools = make("div", "tools");
  const [statusBox, status] = choice("Status", CONFIG.statuses, h.status, `status${h.id}`);
  const [severityBox, severity] = choice("Severity", CONFIG.severities, h.severity, `severity${h.id}`);
  status.onchange = severity.onchange = () =>
    act(() => post(`/api/hazards/${h.id}`, { status: status.value, severity: severity.value }));
  const remove = make("button", "plain", "Delete");
  remove.type = "button";
  remove.onclick = () => {
    if (confirm(`Delete this hazard and its ${h.report_count === 1 ? "report" : h.report_count + " reports"}? This cannot be undone.`))
      act(() => post(`/api/hazards/${h.id}/delete`));
  };
  tools.append(statusBox, severityBox, remove);
  return tools;
}

async function act(change) {
  show("");
  try { await change(); } catch (err) { show(err.message); }
  await load();
}

function card(h) {
  const row = make("article", "hazard");
  const words = make("div");
  const title = make("h2", "", h.hazard_type);
  title.append(" ", make("span", `level ${h.severity.toLowerCase()}`, h.severity));
  const people = h.report_count === 1 ? "1 report" : `${h.report_count} reports`;
  const find = make("button", "plain", "Show on map");
  find.type = "button";
  find.onclick = () => {
    map.setView([h.lat, h.lng], 17);
    $("map").scrollIntoView({ block: "center", behavior: "smooth" });
  };
  words.append(title, make("p", "", `${h.landmark}. ${people}.`), make("p", "hint", `${h.status}, updated ${h.updated}`), find);
  (h.reports || []).forEach(r => words.append(reportDetail(r)));
  row.append(words);
  if (CONFIG.officer) row.append(officerTools(h));
  return row;
}

function draw() {
  const pick = $("show").value;
  const visible = hazards.filter(h => pick === "all" || (pick === "open" ? !["Fixed", "Rejected"].includes(h.status) : h.status === pick));
  markers.clearLayers();
  visible.forEach(h => hazardMarker(h).addTo(markers));
  $("list").replaceChildren(...visible.map(card));
  $("count").textContent = visible.length === 1 ? "1 hazard" : `${visible.length} hazards`;
  if (firstLoad && visible.length) map.fitBounds(visible.map(h => [h.lat, h.lng]), { maxZoom: 15, padding: [40, 40] });
  firstLoad = false;
}

async function load() {
  try { hazards = await api("/api/hazards"); draw(); } catch (err) { show(err.message); }
}
$("show").onchange = draw;
load();
