// The rules for filtering, sorting and counting reports. No map and no page here, so they are easy to read and test.
// A choice of "" means the filter is off.
const LEVELS = ["High", "Medium", "Low"];
const FILTERS = ["district", "kind", "type", "severity", "status", "date", "people", "q"];

const dayText = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// today: a Date. 1 day means today only, 7 means today and the 6 days before it.
function matches(h, f, today) {
  if (f.district && h.district !== f.district) return false;
  if (f.kind && h.kind !== f.kind) return false;
  if (f.type && h.hazard_type !== f.type) return false;
  if (f.severity && h.severity !== f.severity) return false;
  if (!f.status && (h.status === "Fixed" || h.status === "Rejected")) return false;
  if (f.status && f.status !== "all" && h.status !== f.status) return false;
  if (f.date && h.last_report.slice(0, 10) < dayText(new Date(today.getFullYear(), today.getMonth(), today.getDate() - f.date + 1))) return false;
  if (f.people && h.report_count < Number(f.people)) return false;
  return !f.q || h.landmark.toLowerCase().includes(f.q.trim().toLowerCase());
}

function sortReports(list, by) {
  const severe = (a, b) => LEVELS.indexOf(a.severity) - LEVELS.indexOf(b.severity);
  const newest = (a, b) => b.last_report.localeCompare(a.last_report) || b.id - a.id;
  const most = (a, b) => b.report_count - a.report_count;
  return [...list].sort((a, b) => by === "newest" ? newest(a, b)
    : by === "reported" ? most(a, b) || severe(a, b) || newest(a, b)
    : severe(a, b) || newest(a, b));
}

// One row for each district, worst first: most High, then most Medium, then most Low.
function countDistricts(list) {
  const rows = new Map();
  for (const h of list) {
    if (!rows.has(h.district)) rows.set(h.district, { district: h.district, High: 0, Medium: 0, Low: 0, total: 0 });
    const row = rows.get(h.district);
    row[h.severity]++;
    row.total++;
  }
  return [...rows.values()].sort((a, b) => b.High - a.High || b.Medium - a.Medium || b.Low - a.Low || a.district.localeCompare(b.district));
}
