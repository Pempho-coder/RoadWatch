// Tests for the filter rules. Run with:  node test_filters.js
const assert = require("node:assert"), fs = require("node:fs"), path = require("node:path");
const code = fs.readFileSync(path.join(__dirname, "static", "filters.js"), "utf8");
const { matches, sortReports, countDistricts } = new Function(code + "; return { matches, sortReports, countDistricts };")();

const base = { kind: "hazard", hazard_type: "Pothole", status: "Reported", report_count: 1, landmark: "Area 18 Market" };
const list = [
  { ...base, id: 1, district: "Lilongwe", severity: "High", last_report: "2026-12-17 09:00" },
  { ...base, id: 2, district: "Lilongwe", severity: "Low", last_report: "2026-12-11 23:59", report_count: 3 },
  { ...base, id: 3, district: "Dedza", severity: "Medium", last_report: "2026-12-10 10:00", landmark: "Bridge" },
  { ...base, id: 4, district: "Dedza", severity: "High", last_report: "2026-12-16 10:00", status: "Fixed" },
];
const today = new Date(2026, 11, 17, 12);
const ids = f => list.filter(h => matches(h, f, today)).map(h => h.id);

assert.deepEqual(ids({}), [1, 2, 3], "fixed hazards are hidden at first");
assert.deepEqual(ids({ status: "all" }), [1, 2, 3, 4]);
assert.deepEqual(ids({ status: "Fixed" }), [4]);
assert.deepEqual(ids({ district: "Lilongwe", severity: "High" }), [1]);
assert.deepEqual(ids({ date: "1" }), [1], "today only");
assert.deepEqual(ids({ date: "7" }), [1, 2], "today and the 6 days before");
assert.deepEqual(ids({ people: "2" }), [2]);
assert.deepEqual(ids({ q: " mARKet " }), [1, 2]);
assert.deepEqual(ids({ kind: "accident" }), []);
assert.deepEqual(ids({ type: "Blocked road" }), []);
assert.deepEqual(sortReports(list, "").map(h => h.id), [1, 4, 3, 2]);
assert.deepEqual(sortReports(list, "newest").map(h => h.id), [1, 4, 2, 3]);
assert.deepEqual(sortReports(list, "reported").map(h => h.id), [2, 1, 4, 3]);
assert.deepEqual(countDistricts(list), [
  { district: "Dedza", High: 1, Medium: 1, Low: 0, total: 2 },
  { district: "Lilongwe", High: 1, Medium: 0, Low: 1, total: 2 }], "worst first");
console.log("All filter tests passed.");
