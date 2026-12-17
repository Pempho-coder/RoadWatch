const map = createMap("map");
const markers = L.layerGroup().addTo(map);
const CHOICES = [...FILTERS, "sort", "group"];
let hazards = [], shown = [], loaded = false, allDistricts = false;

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
  if (r.translation) {
    const english = make("div", "translation");
    english.append(make("p", "hint", "AI translation, may contain mistakes"), make("p", "", r.translation));
    words.append(english);
  }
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

// ----- Repair check: the AI compares two photos, and the officer decides -----
function photoFigure(name, words) {
  const figure = make("figure"), link = make("a"), img = make("img");
  link.href = img.src = `/uploads/${name}`;
  link.target = "_blank";
  img.alt = `${words} photo`;
  link.append(img);
  figure.append(link, make("figcaption", "", words));
  return figure;
}

function repairCheck(h) {
  const box = make("div", "repair");
  for (const r of h.repairs || []) {
    const photos = make("div", "pair");
    photos.append(photoFigure(r.before_photo, "Before"), photoFigure(r.after_photo, "After"));
    box.append(photos, make("p", "suggests", `AI suggests: ${r.result}`), make("p", "", r.reason),
      make("p", "hint", `Checked ${r.created}. The AI can be wrong. Look at both photos, then change the status yourself.`));
  }
  const file = make("input"), button = make("button", "secondary", h.repairs?.length ? "Check another photo" : "Check a repair");
  const words = make("p", "hint", "Add a photo taken after the repair, from the same spot. Both photos are sent to Groq.");
  file.type = "file";
  file.accept = "image/*";
  file.hidden = true;
  button.type = "button";
  words.setAttribute("role", "status");
  button.onclick = () => file.click();
  file.onchange = async () => {
    if (!file.files[0]) return;
    button.disabled = true;
    words.textContent = "The AI is comparing the photos.";
    try {
      let photo;
      try { photo = await shrinkPhoto(file.files[0]); } catch { throw new Error("That photo could not be opened. Try a JPG or PNG photo."); }
      const body = new FormData();
      body.append("photo", photo, "after.jpg");
      await api(`/api/hazards/${h.id}/repair`, { method: "POST", body });
      await load();
    } catch (err) {
      words.textContent = err.message;
      button.disabled = false;
      file.value = "";
    }
  };
  box.append(button, file, words);
  return box;
}

async function act(change) {
  hideBrief();
  show("");
  try { await change(); } catch (err) { show(err.message); }
  await load();
}

function card(h, heading) {
  const row = make("article", "hazard");
  const words = make("div");
  const title = make(heading, "", h.hazard_type);
  title.append(" ", make("span", `level ${h.severity.toLowerCase()}`, h.severity));
  const people = h.report_count === 1 ? "1 report" : `${h.report_count} reports`;
  const find = make("button", "plain", "Show on map");
  find.type = "button";
  find.onclick = () => {
    map.setView([h.lat, h.lng], 17);
    $("map").scrollIntoView({ block: "center", behavior: "smooth" });
  };
  words.append(title, make("p", "", `${h.landmark}. ${h.district === "Unknown" ? "District unknown" : h.district}. ${people}.`),
    make("p", "hint", `${h.status}, updated ${h.updated}. Last reported ${h.last_report}.`), find);
  (h.reports || []).forEach(r => words.append(reportDetail(r)));
  if (CONFIG.officer && (h.reports || []).some(r => r.photo)) words.append(repairCheck(h));
  row.append(words);
  if (CONFIG.officer) row.append(officerTools(h));
  return row;
}

// ----- Filters: kept in the page address, so a filtered view can be shared -----
function readAddress() {
  const address = new URLSearchParams(location.search);
  for (const id of CHOICES) {
    $(id).value = address.get(id) || "";
    if ($(id).selectedIndex === -1) $(id).value = "";  // the address has a choice we do not know
  }
}
const choices = () => Object.fromEntries(CHOICES.map(id => [id, $(id).value.trim()]));
function writeAddress(f) {
  const address = new URLSearchParams(CHOICES.filter(id => f[id]).map(id => [id, f[id]])).toString();
  history.replaceState(null, "", location.pathname + (address ? "?" + address : "") + location.hash);
}
// ----- Ask RoadWatch: the AI picks filters, our code ranks, and the AI describes the top places -----
let askRun = 0;
function hideBrief() {  // a brief must never stay beside filters or statuses it was not made for
  askRun++;
  if (!$("ask")) return;
  $("brief").hidden = true;
  $("askWords").textContent = "";
}
function filterWords() {
  const on = FILTERS.filter(id => $(id).value.trim())
    .map(id => id === "q" ? `landmark "${$(id).value.trim()}"` : $(id).selectedOptions[0].textContent);
  return on.length ? on.join(", ") : "all reports that are not fixed yet";
}

function drawBrief(answer, about) {
  const advice = "This is a planning aid, not an engineering inspection.";
  const heading = `What to repair first: ${about}`;
  const counted = `${answer.places.length} of ${answer.open} open ${answer.open === 1 ? "place" : "places"}, most urgent first.`;
  const lines = answer.places.map(p => {
    const f = p.facts, where = f.district === "Unknown" ? "District unknown" : f.district;
    return [`${f.type}, ${f.landmark}, ${where}`, `${p.points} points. ${p.reasons.join(", ")}.`];
  });
  const list = make("ol");
  lines.forEach(([place, why]) => {
    const item = make("li");
    item.append(make("strong", "", place), make("div", "", why));
    list.append(item);
  });
  const copy = make("button", "secondary", "Copy repair brief"), copied = make("p", "hint");
  copy.type = "button";
  copied.setAttribute("role", "status");
  copy.onclick = async () => {
    const text = [heading, `Made ${new Date().toLocaleString()}. ${counted}`, "",
      ...lines.flatMap(([place, why], i) => [`${i + 1}. ${place}`, `   ${why}`]),
      ...(answer.summary ? ["", `AI summary: ${answer.summary}`] : []), "", advice].join("\n");
    try { await navigator.clipboard.writeText(text); copied.textContent = "Copied. Paste it into a message or document."; }
    catch { copied.textContent = "The browser blocked copying. Select the words above and copy them."; }
  };
  $("brief").replaceChildren(make("h3", "", heading), make("p", "hint", `${counted} Our own rules give the points, not the AI.`), list,
    make("p", "", answer.summary ? `AI summary: ${answer.summary}` : `No AI summary. ${answer.problem}`),
    make("p", "advice", advice), copy, copied);
  $("brief").hidden = false;
}

async function ask(question) {
  hideBrief();
  let run = askRun;
  const buttons = document.querySelectorAll(".ask-form button, .examples button");
  buttons.forEach(b => { b.disabled = true; });
  $("askWords").textContent = "The AI is reading your question.";
  try {
    const { filters } = await api("/api/ask", { method: "POST", body: new URLSearchParams({ question }) });
    if (run !== askRun) return;  // the officer changed something while waiting
    if (!filters) {
      $("askWords").textContent = "I can only answer questions about our reports. Ask about a district, hazard type, severity, status, date, landmark, or what to repair first.";
      return;
    }
    FILTERS.forEach(id => { $(id).value = filters[id] || ""; });
    await load();
    changed();
    run = askRun;
    const about = filterWords(), found = `Filters set: ${about}. ${resultWords(shown.length)} on the map and in the list.`;
    $("askWords").textContent = `${found} Ranking them now.`;
    const answer = await api("/api/brief", { method: "POST", body: new URLSearchParams({ ids: shown.map(h => h.id).join(",") }) });
    if (run !== askRun) return;
    $("askWords").textContent = answer.places.length ? found : `${found} There is nothing open to repair here.`;
    if (answer.places.length) drawBrief(answer, about);
  } catch (err) {
    if (run === askRun) $("askWords").textContent = err.message;
  } finally { buttons.forEach(b => { b.disabled = false; }); }
}
if ($("ask")) {
  $("ask").onsubmit = event => { event.preventDefault(); ask($("question").value); };
  document.querySelectorAll(".examples button").forEach(b => {
    b.onclick = () => { $("question").value = b.textContent; ask(b.textContent); };
  });
}

function clearFilters() {
  FILTERS.forEach(id => { $(id).value = ""; });
  changed();
  $("count").focus();
}
const resultWords = n => n === 1 ? "1 result" : `${n} results`;

// ----- Summary: it follows every filter except district, so you can still switch district -----
function drawDistricts(f) {
  const rows = countDistricts(hazards.filter(h => matches(h, { ...f, district: "" }, new Date())));
  if (f.district && !rows.some(row => row.district === f.district)) rows.push({ district: f.district, High: 0, Medium: 0, Low: 0, total: 0 });
  const few = 5, visible = rows.filter((row, i) => allDistricts || i < few || row.district === f.district);
  $("districts").replaceChildren(...visible.map(row => {
    const line = make("tr"), name = make("th"), button = make("button", "plain", row.district);
    const chosen = row.district === f.district;
    name.scope = "row";
    button.type = "button";
    button.setAttribute("aria-pressed", chosen);
    button.onclick = () => {
      $("district").value = chosen ? "" : row.district;
      changed();
      [...$("districts").querySelectorAll("button")].find(b => b.textContent === row.district)?.focus();
    };
    if (chosen) line.className = "chosen";
    name.append(button);
    line.append(name, ...[...LEVELS, "total"].map(level => make("td", "", String(row[level]))));
    return line;
  }));
  if (!rows.length) {
    const line = make("tr"), cell = make("td", "", "No reports to count.");
    cell.colSpan = 5;
    line.append(cell);
    $("districts").append(line);
  }
  $("moreDistricts").hidden = rows.length <= few;
  $("moreDistricts").textContent = allDistricts ? "Show fewer districts" : `Show all ${rows.length} districts`;
}
$("moreDistricts").onclick = () => { allDistricts = !allDistricts; draw(); };

// ----- List -----
function nothingFound(f) {
  const box = make("div", "nothing");
  if (!hazards.length) {
    const link = make("a", "", "Report a hazard");
    link.href = "/";
    box.append(make("h2", "", "No reports yet"), link);
    return box;
  }
  const button = make("button", "", "Clear filters");
  button.type = "button";
  button.onclick = clearFilters;
  const filtered = FILTERS.some(id => f[id]);
  box.append(make("h2", "", filtered ? "Nothing matches these filters" : "No open reports"),
    make("p", "", filtered ? "Try another district, a longer date range, or set Status to All." : "Set Status to All to see past reports."));
  if (filtered) box.append(button);
  return box;
}

function drawList(f) {
  if (!shown.length) return $("list").replaceChildren(nothingFound(f));
  if (!f.group) return $("list").replaceChildren(...shown.map(h => card(h, "h2")));
  const names = f.group === "severity" ? LEVELS : countDistricts(shown).map(row => row.district);
  $("list").replaceChildren(...names.flatMap(name => {
    const members = shown.filter(h => h[f.group] === name);
    if (!members.length) return [];
    const title = f.group === "severity" ? `${name} severity` : name === "Unknown" ? "District unknown" : name;
    return [make("h2", "group", `${title}: ${resultWords(members.length)}`), ...members.map(h => card(h, "h3"))];
  }));
}

// The map, the list, the count and the download all use "shown", so they always agree.
function draw() {
  const f = choices(), on = FILTERS.filter(id => f[id]).length;
  shown = sortReports(hazards.filter(h => matches(h, f, new Date())), f.sort);
  markers.clearLayers();
  shown.forEach(h => hazardMarker(h).addTo(markers));
  drawDistricts(f);
  drawList(f);
  $("count").textContent = resultWords(shown.length);
  $("filterButton").textContent = on ? `Filters (${on} on)` : "Filters";
  $("clearFilters").hidden = !on;
  if ($("download")) $("download").disabled = !shown.length;
}
function fitMap() {
  if (shown.length) map.fitBounds(shown.map(h => [h.lat, h.lng]), { maxZoom: 15, padding: [40, 40] });
}
function changed() {
  hideBrief();
  writeAddress(choices());
  if (!loaded) return;
  draw();
  fitMap();
}

FILTERS.forEach(id => { $(id)[id === "q" ? "oninput" : "onchange"] = changed; });
$("sort").onchange = $("group").onchange = () => { writeAddress(choices()); if (loaded) draw(); };
$("filters").onsubmit = event => event.preventDefault();
$("clearFilters").onclick = clearFilters;
$("filterButton").onclick = () => {
  const open = $("filters").classList.toggle("open");
  $("filterButton").setAttribute("aria-expanded", open);
};

// ----- Download for officers. Photos and recordings are left out. -----
function csvCell(value) {
  let text = String(value ?? "");
  if (/^\s*[=+\-@]/.test(text) && typeof value !== "number") text = "'" + text;  // so Excel never runs a report as a formula
  return `"${text.replace(/"/g, '""')}"`;
}
if ($("download")) $("download").onclick = () => {
  const rows = [["Hazard number", "Kind", "Type", "Severity", "Status", "District", "Landmark", "Latitude", "Longitude",
    "Reports", "First reported", "Last reported", "Last updated", "Descriptions"]];
  for (const h of shown) rows.push([h.id, h.kind, h.hazard_type, h.severity, h.status, h.district, h.landmark, h.lat, h.lng,
    h.report_count, h.created, h.last_report, h.updated, (h.reports || []).map(r => r.description).filter(Boolean).join(" | ")]);
  const file = new Blob(["\ufeff" + rows.map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n"], { type: "text/csv" });
  const link = make("a");
  link.href = URL.createObjectURL(file);
  link.download = `roadwatch-reports-${dayText(new Date())}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
};

// ----- My reports: the numbers are remembered on this device -----
async function loadMine() {
  let mine = [];
  try { mine = JSON.parse(localStorage.getItem("myReports")) || []; } catch { /* storage is off */ }
  if (location.hash === "#my-reports") $("my-reports").open = true;
  if (!mine.length) return;
  $("mineTitle").textContent = `My reports (${mine.length})`;
  try {
    const found = await api(`/api/my-reports?numbers=${mine.map(m => m.number).join(",")}`);
    $("mine").replaceChildren(...mine.map(m => {
      const r = found.find(one => one.report === m.number), line = make("li");
      line.append(make("strong", "", `Report ${m.number}: ${r ? r.status : "Removed by an officer"}`));
      line.append(make("div", "", r ? `${r.hazard_type}. ${m.landmark}. ${r.district === "Unknown" ? "District unknown" : r.district}. Sent ${r.created}.` : `${m.landmark}.`));
      return line;
    }));
  } catch (err) { $("mine").replaceChildren(make("li", "", err.message)); }
}

async function load() {
  try { hazards = await api("/api/hazards"); } catch (err) { show(err.message); return; }
  draw();
  if (!loaded) fitMap();
  loaded = true;
}
readAddress();
load();
loadMine();
