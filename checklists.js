// KPGF Utilities - checklists, checklist PDFs and the weekly GMP report.
// Loaded by index.html after sign-in. Uses the same Firebase app and database as Leak Hunt.
import { collection, doc, getDoc, getDocs, setDoc, deleteDoc, query, where, onSnapshot, writeBatch, arrayUnion, arrayRemove } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = n => String(n).padStart(2, "0");
const ymd = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const isImg = s => /^data:image\/(jpeg|png|webp);base64,/.test(String(s));
const MAX_PHOTOS = 10;
const ls = { get(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

/* ================= Checklist templates (copied from the KPGF sheets) ================= */
const T = (machine, task, freq) => ({ machine, task, freq: freq || "" });
const PUMP = "Sound, Coupling, Water seal leakage, Amps, pressure, abnormal vibration check";
const CND1 = "General Inspection, Motor sound Check, Water Pump Check, Motor V Belt check, Water Level check, water leakage.";
const CND2 = "Clean & Flush Basin, Inspect & Spray Nozzles, Clean Strainer, Check Belt Condition, Adjust Belt Tension, check water level";
const KMP = "Cleaning, V belt tension, Motor Fan, inspection. V Belt Noise, Oil level, Oil pressure, Oil Temperature";
const HPC = "Main Suction Filter Cleaning, Belt Tension, Auto drain valve inspection, Abnormal Vibration, Water leakage, water pump sound, water pump seal, Solenoid valves, Air leakage, Oil level check";
const HPD = "Cleaning, gas pressure check, moisture trap inspection, dew point check";
const CT1 = "Motor sound Check, Water Pump Check, Motor V Belt check, water leakage. Water pressure check";
const CT2 = "Vibration, Check Belt Condition, Check Belt Tension, bearings inspection";
const LPD1 = "Cleaning, leakage check, all filters check, moisture trap check";
const LPD2 = "Filters check, dew point check, gas pressure check, fan checkboard check";
const LPC1 = "Sound, Oil level, Oil Temperature, Outlet temp check, Air leakage";
const LPC2 = "Suction filter cleaning, Oil level, Oil pressure, Oil Temperature, ambient temp check, outlet temp check, tank moisture trap check, belts check";
const HPM = "Capacity Control Loads & Unload check, Checking of Any Abnormality. Water pump inspection and pressure check, coolers inspection, safety valve inspection";
const CTM = "Lubrication Fan, Shaft Bearings Greasing, Check Fan & Motor for Proper Rotation, Check Motor Voltage, Check Water Level Switch, Check Vibration, Float valve check";

const DEFAULTS = [
  { id: "amm_comp", order: 1, area: "Ammonia room", name: "Ammonia compressors & condensers", title: "Maintenance Plan", doc: "AT-10.00/00.12", page: "Page 2 of 2",
    dept: "Utilities", freq: "weekly", layout: "weekly", header: "red", topLabel: "Month:", owner: "Qamar Ayyub", signoffs: ["Area Owner- Qamar Ayyub", "Area Operator"],
    tasks: [T("K20", KMP), T("K30", KMP), T("K40", KMP), T("CR1", KMP), T("CR2", KMP), T("Condenser # C50", CND1), T("Condenser # C50", CND2), T("Condenser # C60", CND1), T("Condenser # C60", CND2)] },
  { id: "amm_pumps", order: 2, area: "Ammonia room", name: "Condenser Sistek & chilled water pumps", title: "Maintenance Plan", doc: "AT-10.00/00.12", page: "Page 1 of 2",
    dept: "Utilities", freq: "weekly", layout: "weekly", header: "red", topLabel: "Date:", owner: "Qamar Ayyub", signoffs: ["Area Owner- Qamar Ayyub", "Area Operator"],
    tasks: [T("Condensor Sistek", CND1), T("Condensor Sistek", CND2), T("Primary Pump GRADE-1", PUMP), T("Primary Pump GRADE-2", PUMP), T("Primary Pump SISTEK-1", PUMP), T("Primary Pump SISTEK-2", PUMP),
      T("Secondary Pump- Line1", PUMP), T("Secondary Pump- Line2", PUMP), T("Secondary Pump- RGB", PUMP), T("Secondary Pump- SR", PUMP)] },
  { id: "hp_weekly", order: 3, area: "Compressor room", name: "HP compressors & cooling towers (weekly)", title: "HP Compressors & Cooling Towers Weekly Checklist", doc: "AT-10.00/00.13", page: "Page 1 of 1",
    dept: "Utilities", freq: "weekly", layout: "weeklyFreq", header: "plain", topLabel: "Month:", merge: true, owner: "Yasir Mehmood", signoffs: ["Area Owner- Yasir Mehmood", "Utility Engineer", "Area Operator"],
    tasks: [T("HP#1", HPC, "Weekly"), T("HP#1 Dryer", HPD, "Weekly"), T("HP#2", HPC, "Weekly"), T("HP#2 Dryer", HPD, "Weekly"), T("HP-1 Cooling Tower", CT1, "Weekly"), T("HP-1 Cooling Tower", CT2, "Weekly"), T("HP-2 Cooling Tower", CT1, "Weekly"), T("HP-2 Cooling Tower", CT2, "Weekly")] },
  { id: "hp_monthly", order: 4, area: "Compressor room", name: "HP compressors & cooling towers (monthly)", title: "HP Compressors & Cooling Towers Monthly Checklist", doc: "AT-10.00/00.13", page: "",
    dept: "Utilities", freq: "monthly", layout: "hpMonthly", header: "plain", owner: "Yasir Mehmood", signoffs: ["Area Owner- Yasir Mehmood", "Utility Engineer"],
    tasks: [T("HP#1", HPM, "Monthly"), T("HP#2", HPM + ", oil level check", "Monthly"), T("HP-1 Cooling Tower", CTM, "Monthly"), T("HP-2 Cooling Tower", CTM, "Monthly")] },
  { id: "lp_weekly", order: 5, area: "Compressor room", name: "LP compressors & dryers", title: "LP Compressors Weekly Checklist Plan", doc: "AT-10.00/00.14", page: "Page 1 of 1",
    dept: "Utilities", freq: "weekly", layout: "weeklyFreq", header: "plain", topLabel: "Month:", merge: true, owner: "Yasir Mehmood", signoffs: ["Area Owner- Yasir Mehmood", "Utility Engineer", "Area Operator"],
    tasks: [T("Atlas Copco", "Sound check, Oil level, Oil Temperature, outlet temp check, cleaning, Air leakage", "Weekly"), T("Atlas Copco", "Suction filter cleaning, tank moisture trap check", "Weekly"),
      T("LP- Atlas Copco- Dryer", LPD1, "Weekly"), T("LP- Atlas Copco- Dryer", LPD2, "Weekly"), T("LP- R45", LPC1, "Weekly"), T("LP- R45 ", LPC2, "Weekly"), T("LP- R45- Dryer", LPD1, "Weekly"), T("LP- R45- Dryer ", LPD2, "Weekly"),
      T("LP- R55", LPC1, "Weekly"), T("LP- R55 ", LPC2, "Weekly"), T("LP- R55- Dryer", LPD1, "Weekly"), T("LP- R55- Dryer ", LPD2, "Weekly")] },
  { id: "boiler", order: 6, area: "Boiler house", name: "Boiler monthly inspection", title: "Boiler Monthly Inspection", doc: "AT-10.00.00.11", page: "",
    dept: "Utilities", freq: "monthly", layout: "boiler", header: "plain", owner: "Boiler operator", signoffs: ["Boiler Opt", "Utility Engineer"],
    tasks: ["Combustion Chamber Inspection", "Safety Valves Visual Inspection ( for leakage etc)", "Electrical Panel Cleaning and Inspection (By Electrical Team)", "Inspection of pipes", "Guage Glasses Inspection",
      "Burner electrodes inspection for gap and wear.", "Check greasing of globe valve handles", "Inspect all gaskets of all manholes, level glasses and valves", "Inspection of Diesel Pumps / water pumps",
      "Inspection of economizer, Dearator tank, Condesate tank, Blow Down tank for any leakages, temperatures, guages, level tubes", "Inspection of steam traps"].map(t => T("", t, "Monthly")) },
  { id: "co2_monthly", order: 7, area: "CO2", name: "Monthly CO2 checklist", title: "Monthly CO2 Checklist", doc: "AT-10.00.00.09", page: "",
    dept: "Utility", freq: "monthly", layout: "co2", header: "plain", owner: "Qamar Ayyub", signoffs: ["Area Owner Qamar Ayyub", "Operator", "Utility Engineer"],
    tasks: ["Leakage in CO2 Flange - Tank Area", "Leakage in CO2 Flange and Joints - Boiler Area", "Leakage in CO2 Flange and Joints - Line Area", "Evaporator 1 Fan Amperes", "Evaporator 2 Fan Amperes",
      "Evaporator 3 Fan Amperes", "Physical Inspection of Evaporator"].map(t => T("", t)) },
  { id: "co2_filters", order: 8, area: "CO2", name: "CO2 line filters (monthly)", title: "CO2 Line Filters Monthly Checklist", doc: "AT-10.00.00.09", page: "", colHead: "Job Description",
    dept: "Utility", freq: "monthly", layout: "co2", header: "plain", owner: "Qamar Ayyub", signoffs: ["Operator", "Utility Engineer"],
    tasks: ["Filter Element for (IP50 AA-0965G Housing), Element Code: K 0220AA-TS", "Sterilize Filter Element( HBAHP012CHCE-BB-B-X ), Element Code: ZHFT/2C", "PARKER 606071300 D.H. CO2 PURIFIER FILTER CARTRIDGE"].map(t => T("", t)) }
];
DEFAULTS.forEach(t => t.tasks.forEach((k, i) => k.id = "t" + (i + 1)));
const LAYOUTS = { weekly: "Weekly – Machine | Task | WK-1…WK-5", weeklyFreq: "Weekly – Machine | Task | Frequency | WK-1…WK-5", hpMonthly: "Monthly – Machine | Task | Frequency | Date",
  boiler: "Monthly – Description | Frequency | Status | Remarks", co2: "Monthly – Job | Date | Remarks" };
const isMonthlyLayout = l => !/^weekly/.test(l);

/* ================= Weeks: Monday to Sunday; Week 1 is the week holding the 1st ================= */
function monday(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
function weeksOf(month) { const [y, m] = month.split("-").map(Number), last = new Date(y, m, 0), out = []; let s = monday(new Date(y, m - 1, 1));
  while (s <= last) { const e = new Date(s); e.setDate(e.getDate() + 6); out.push({ n: out.length + 1, start: new Date(s), end: e }); s.setDate(s.getDate() + 7); } return out; }
const dShort = d => pad(d.getDate()) + " " + MON[d.getMonth()];
const weekText = w => dShort(w.start) + " – " + dShort(w.end) + " " + w.end.getFullYear();
const monthText = m => { const [y, mm] = m.split("-").map(Number); return MONTHS[mm - 1] + " " + y; };
function thisWeek() { const t = new Date(), m = t.getFullYear() + "-" + pad(t.getMonth() + 1); const w = weeksOf(m).find(w => t >= w.start && t <= new Date(w.end.getTime() + 864e5 - 1)); return { month: m, week: w ? w.n : 1 }; }
const periodOf = (tpl, month, week) => tpl.freq === "monthly" ? month : month + "-W" + week;
const fmtWhen = ms => new Date(ms).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const dmy = ms => { const d = new Date(ms); return pad(d.getDate()) + "-" + pad(d.getMonth() + 1) + "-" + String(d.getFullYear()).slice(2); };

/* ================= State ================= */
let KU = null, templates = [], unT = null, unE = null, unM = null, monthE = {}, vNow = "home", curArea = "", cur = { id: "", month: "", week: 1 }, entries = {};
const photoCache = {}, photoOwner = {};
const tplById = id => templates.find(t => t.id === id);

export function start(ctx) {
  KU = ctx; buildUi();
  unT && unT();
  unT = onSnapshot(collection(KU.db, "cl_templates"), s => {
    const saved = {}; s.docs.forEach(d => saved[d.id] = { id: d.id, ...d.data() });
    const list = DEFAULTS.map(t => saved[t.id] ? { ...t, ...saved[t.id] } : t);
    Object.values(saved).filter(t => !DEFAULTS.some(d => d.id === t.id)).forEach(t => list.push(t));
    templates = list.filter(t => !t.deleted && t.tasks && t.tasks.length).sort((a, b) => (a.order || 99) - (b.order || 99));
    fillSelects(); watchMonth(); if (!$("pEd").hidden) drawEditor();
  }, () => { templates = DEFAULTS.slice(); fillSelects(); watchMonth(); });
}
export function stop() { unT && unT(); unE && unE(); unM && unM(); unT = unE = unM = null; }
export function onView(v, sec) { vNow = v; if (v === "home") drawHome(); if (v === "area") drawArea(); if (v === "chk") headTasks(); if (sec === "pEd" && !ED) drawEditor(); }

/* ================= Fill-in screen ================= */
function buildUi() {
  const tw = thisWeek(); cur.month = tw.month; cur.week = tw.week; curArea = ls.get("ku-areaname") || "";
  $("tiles").onclick = e => { const b = e.target.closest("[data-tile]"); if (!b) return; const a = b.dataset.tile;
    if (a === "__leak") return KU.nav.go("leak"); if (a === "__rep") return KU.nav.go("reports"); if (a === "__mtbf") return KU.nav.go("mtbf");
    openArea(a); };
  $("aRows").onclick = e => { const b = e.target.closest("[data-tpl]"); if (b) openChecklist(b.dataset.tpl); };
  $("ckWeeks").onclick = e => { const b = e.target.closest("[data-w]"); if (!b) return; cur.week = +b.dataset.w; drawArea(); };
  $("mPrev").onclick = () => shiftMonth(-1); $("mNext").onclick = () => shiftMonth(1);
  $("ckToday").onclick = () => { const t = thisWeek(); const ch = t.month !== cur.month; cur.month = t.month; cur.week = t.week; ch ? watchMonth() : drawArea(); };
  $("ckList").addEventListener("change", onListChange); $("ckList").addEventListener("click", onListClick);
  buildDownloads(); buildEditor();
}
function shiftMonth(n) { let [y, m] = cur.month.split("-").map(Number); m += n; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } cur.month = y + "-" + pad(m);
  const t = thisWeek(); cur.week = t.month === cur.month ? t.week : 1; watchMonth(); }
function fillSelects() {
  const groups = {}; templates.forEach(t => (groups[t.area || "Other"] = groups[t.area || "Other"] || []).push(t));
  const opts = Object.entries(groups).map(([g, l]) => `<optgroup label="${esc(g)}">${l.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("")}</optgroup>`).join("");
  $("dlTpl").innerHTML = '<option value="">All checklists</option>' + opts;
  $("edTpl").innerHTML = opts + '<option value="__new">+ New checklist…</option>';
}

/* ---- home and area screens ---- */
const SV = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const ICONS = {
  snow: SV('<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5M4.3 10.8 7.7 9.9 6.8 6.5M19.7 13.2l-3.4.9.9 3.4M4.3 13.2l3.4.9-.9 3.4M19.7 10.8l-3.4-.9.9-3.4"/>'),
  wind: SV('<path d="M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7"/>'),
  flame: SV('<path d="M12 21c4 0 7-2.7 7-6.6 0-3.2-2.2-5.5-3.6-7.4-.4 1.8-1.4 3-2.6 3.4C13 7 11.4 4.6 9.6 3c.2 2.8-1.4 4.8-2.9 6.6C5.6 11 5 12.5 5 14.4 5 18.3 8 21 12 21z"/><path d="M12 21c-1.7 0-3-1.2-3-2.9 0-1.9 1.6-3 3-4.6 1.4 1.6 3 2.7 3 4.6 0 1.7-1.3 2.9-3 2.9z"/>'),
  co2: SV('<circle cx="8" cy="15" r="4"/><circle cx="16" cy="9" r="3"/><circle cx="17.5" cy="17.5" r="2"/><circle cx="9" cy="5" r="1.5"/>'),
  drop: SV('<path d="M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z"/><path d="M9 14.5a3 3 0 0 0 3 3"/>'),
  doc: SV('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 11v6M9 14l3 3 3-3"/>'),
  clip: SV('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 12l2 2 4-4M9 17h6"/>'),
  engine: SV('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>'),
  pump: SV('<circle cx="10" cy="13" r="6"/><path d="M10 13l3-3M16 13h5v4M4 19h12"/>'),
  chev: SV('<path d="M9 5l7 7-7 7"/>'),
  gauge: SV('<path d="M4.5 17a8.5 8.5 0 1 1 15 0"/><path d="M12 13l4-4"/><circle cx="12" cy="13" r="1.4"/><path d="M8 17h8"/>')
};
const AREA_IC = { "ammonia room": "snow", "compressor room": "wind", "boiler house": "flame", "co2": "co2" };
const areaIcon = a => ICONS[AREA_IC[String(a).toLowerCase()] || "clip"];
const tplIcon = t => /pump/i.test(t.name) ? ICONS.pump : /compressor|ammonia/i.test(t.name) ? ICONS.engine : /co2|filter/i.test(t.name) ? ICONS.co2 : /boiler/i.test(t.name) ? ICONS.flame : ICONS.clip;
function watchMonth() { unM && unM(); unM = null; const m = cur.month;
  unM = onSnapshot(query(collection(KU.db, "cl_entries"), where("month", "==", m)), s => {
    monthE = {}; s.docs.forEach(d => { const e = d.data(); ((monthE[e.areaId] = monthE[e.areaId] || {})[e.week || 0] = monthE[e.areaId][e.week || 0] || {})[e.taskId] = e; });
    if (vNow === "home") drawHome(); if (vNow === "area") drawArea(); }, () => {});
  if (vNow === "home") drawHome(); if (vNow === "area") drawArea(); }
const doneOf = (t, wk) => { const m = (monthE[t.id] || {})[t.freq === "monthly" ? 0 : wk] || {}; return t.tasks.filter(k => m[k.id] && m[k.id].done).length; };
const stCls = (d, n) => d === 0 ? "s0" : d >= n ? "s2" : "s1";
const areas = () => { const g = []; templates.forEach(t => { const a = t.area || "Other"; let x = g.find(y => y.name === a); if (!x) g.push(x = { name: a, list: [] }); x.list.push(t); }); return g; };
function drawHome() {
  if (!KU) return; const ws = weeksOf(cur.month), w = ws[cur.week - 1] || ws[0];
  let D = 0, N = 0;
  const tiles = areas().map(a => { let d = 0, n = 0; a.list.forEach(t => { d += doneOf(t, cur.week); n += t.tasks.length; }); D += d; N += n;
    const allM = a.list.every(t => t.freq === "monthly"), sub = a.list.length > 1 ? `${a.list.length} checklists · ${allM ? "monthly" : "weekly"}` : (allM ? "Monthly · " + monthText(cur.month).split(" ")[0] : "Weekly");
    const st = d === 0 ? "Not started" : d >= n ? `All done · ${d} of ${n}` : `${d} of ${n} done`;
    return `<button type="button" class="tile ${stCls(d, n)}" data-tile="${esc(a.name)}"><span class="ic">${areaIcon(a.name)}</span><b>${esc(a.name)}</b><small>${esc(sub)}</small>
      <span class="tb"><i style="width:${n ? Math.round(d / n * 100) : 0}%"></i></span><span class="st">${st}</span></button>`; });
  const open = typeof window.KU_OPEN === "number" ? window.KU_OPEN : null, mt = window.KU_MT;
  tiles.push(`<button type="button" class="tile ${mt && mt.down ? "sB" : "s2"}" data-tile="__mtbf"><span class="ic">${ICONS.gauge}</span><b>MTBF / MTTR</b><small>Breakdowns, maintenance and reliability</small><span class="st" style="margin-top:auto">${mt ? (mt.down ? `${mt.down} unit${mt.down > 1 ? "s" : ""} down` : "All units running") + " · " + mt.avail : ""}</span></button>`);
  tiles.push(`<button type="button" class="tile sB" data-tile="__leak"><span class="ic">${ICONS.drop}</span><b>Leak Hunt</b><small>Log a leak with photos</small><span class="st" style="margin-top:auto${open ? "" : ";color:var(--mute)"}">${open === null ? "" : open ? `${open} open leak${open > 1 ? "s" : ""}` : "No open leaks"}</span></button>`);
  if (KU.isAdmin) tiles.push(`<button type="button" class="tile sR" data-tile="__rep"><span class="ic">${ICONS.doc}</span><b>Reports</b><small>Checklist PDFs and GMP report</small><span class="st" style="margin-top:auto">Admin only</span></button>`);
  $("tiles").innerHTML = tiles.join("");
  const t = thisWeek(), isNow = t.month === cur.month && t.week === cur.week;
  KU.nav.head("KPGF Utilities", `${isNow ? "This week" : "Week " + cur.week} · ${dShort(w.start)} – ${dShort(w.end)} · ${N ? Math.round(D / N * 100) : 0}% done`);
}
function openArea(name) { curArea = name; ls.set("ku-areaname", name); const a = areas().find(x => x.name === name); if (!a) return;
  if (a.list.length === 1) { cur.id = a.list[0].id; KU.nav.go("chk"); watchEntries(); return; }
  KU.nav.go("area"); }
function openChecklist(id) { cur.id = id; ls.set("ku-area", id); KU.nav.go("chk"); watchEntries(); }
function drawArea() {
  if (!KU) return; const a = areas().find(x => x.name === curArea); if (!a) return;
  const ws = weeksOf(cur.month); if (cur.week > ws.length) cur.week = ws.length;
  const weekly = a.list.filter(t => t.freq !== "monthly");
  $("mName").textContent = monthText(cur.month);
  $("ckWeeks").hidden = !weekly.length;
  $("ckWeeks").innerHTML = ws.map(w => { const all = weekly.length && weekly.every(t => doneOf(t, w.n) >= t.tasks.length);
    return `<button type="button" data-w="${w.n}" aria-pressed="${w.n === cur.week}" class="${all ? "ok" : ""}">Week ${w.n}${all ? " ✓" : ""}<small>${dShort(w.start)} – ${dShort(w.end)}</small></button>`; }).join("");
  const on = $("ckWeeks").querySelector('[aria-pressed="true"]'); if (on) on.scrollIntoView({ block: "nearest", inline: "center" });
  $("aRows").innerHTML = a.list.map(t => { const d = doneOf(t, cur.week), n = t.tasks.length;
    return `<button type="button" class="arow ${stCls(d, n)}" data-tpl="${esc(t.id)}"><span class="ic" style="background:var(--chip)">${tplIcon(t)}</span>
      <span class="tx"><b>${esc(t.name)}</b><small>${esc(t.doc)} · ${t.freq === "monthly" ? "Monthly" : "Week " + cur.week}</small></span><span class="cnt">${d}/${n}</span><span class="chev">${ICONS.chev}</span></button>`; }).join("");
  KU.nav.head(a.name, monthText(cur.month));
}
function headTasks() { const t = tplById(cur.id); if (!t) return; const ws = weeksOf(cur.month), w = ws[cur.week - 1];
  const done = t.tasks.filter(k => entries[k.id] && entries[k.id].done).length;
  KU.nav.head(t.name, (t.freq === "monthly" ? monthText(cur.month) : `Week ${cur.week} · ${dShort(w.start)} – ${dShort(w.end)}`) + ` · ${done} of ${t.tasks.length} done`); }
function watchEntries() {
  unE && unE(); unE = null; const t = tplById(cur.id);
  if (!t) { $("ckList").innerHTML = '<div class="empty">Pick a checklist to see its tasks.</div>'; $("ckProg").hidden = true; return; }
  const period = periodOf(t, cur.month, cur.week);
  $("ckList").innerHTML = '<div class="empty">Loading…</div>';
  unE = onSnapshot(query(collection(KU.db, "cl_entries"), where("areaId", "==", t.id), where("period", "==", period)), { includeMetadataChanges: true }, s => {
    entries = {}; s.docs.forEach(d => entries[d.data().taskId] = { id: d.id, ...d.data(), wait: d.metadata.hasPendingWrites });
    drawTasks();
  }, e => { $("ckList").innerHTML = `<div class="empty">Couldn't load (${esc(e.code)}). Ask the admin to check the database rules.</div>`; });
}
const gal = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-9 8"/></svg>';
const cam = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';
const openBox = new Set();
function drawTasks() {
  const t = tplById(cur.id); if (!t) return;
  const done = t.tasks.filter(k => entries[k.id] && entries[k.id].done).length;
  $("ckProg").hidden = false; $("ckProgTxt").textContent = done === t.tasks.length ? `All ${done} tasks done ✓` : `${done} of ${t.tasks.length} tasks done`; $("ckBar").style.width = (t.tasks.length ? done / t.tasks.length * 100 : 0) + "%";
  if (vNow === "chk") headTasks();
  $("ckList").innerHTML = t.tasks.map((k, i) => {
    const e = entries[k.id] || {}, notes = e.notes || [], ph = e.photoIds || [], open = openBox.has(k.id);
    const canUntick = e.done && (KU.isAdmin || e.doneUid === KU.user.uid);
    return `<article class="tk${e.done ? " done" : ""}${open ? " open" : ""}" data-k="${esc(k.id)}">
      <label class="tick"><input type="checkbox" data-tick="${esc(k.id)}" ${e.done ? "checked" : ""} ${e.done && !canUntick ? "disabled" : ""}><span class="box" aria-hidden="true"></span>
        <span class="tt"><b>${esc(k.machine || "Task " + (i + 1))}</b><span>${esc(k.task)}</span></span></label>
      ${e.done ? `<div class="by">✓ Done by ${esc(e.doneBy)} · ${esc(fmtWhen(e.doneAt))}${e.wait ? " · uploading…" : ""}</div>` : ""}
      ${notes.length ? `<div class="notes">${notes.map((n, j) => `<div class="rnote${n.flag ? " flag" : ""}">${n.flag ? '<span class="fl">Follow-up</span>' : ""}${esc(n.t)}<small> — ${esc(n.by)}, ${esc(fmtWhen(n.at))}</small>${KU.isAdmin || n.uid === KU.user.uid ? `<button type="button" class="nx" data-rmnote="${esc(k.id)}" data-j="${j}" aria-label="Delete remark">×</button>` : ""}</div>`).join("")}</div>` : ""}
      ${ph.length ? `<div class="ph">${ph.map(p => `<span class="pw"><img data-cpid="${esc(p)}" src="${isImg(photoCache[p]) ? photoCache[p] : ""}" alt="Task photo"><button type="button" class="nx" data-rmph="${esc(k.id)}" data-p="${esc(p)}" aria-label="Delete photo" ${canDelPh(p) ? "" : "hidden"}>×</button></span>`).join("")}</div>` : ""}
      <button type="button" class="more" data-open="${esc(k.id)}" aria-expanded="${open}">${open ? "Close" : "Add remark / photos"}${ph.length ? ` · ${ph.length} photo${ph.length > 1 ? "s" : ""}` : ""}</button>
      <div class="addbox" ${open ? "" : "hidden"}>
        <textarea data-txt="${esc(k.id)}" rows="2" placeholder="Remark, e.g. belt is old, needs replacement"></textarea>
        <label class="chk"><input type="checkbox" data-flag="${esc(k.id)}"> Needs follow-up (shows in the weekly report)</label>
        <div class="row2" style="grid-template-columns:1fr"><button type="button" class="pdf" data-savenote="${esc(k.id)}">Save remark</button>
          </div>
        ${ph.length < MAX_PHOTOS ? `<div class="row2"><label class="pdf alt addph">${cam}Camera<input type="file" accept="image/*" capture="environment" data-addph="${esc(k.id)}"></label>
          <label class="pdf alt addph">${gal}Gallery<input type="file" accept="image/*" multiple data-addph="${esc(k.id)}"></label></div>` : `<p class="hint">Photo limit reached (${MAX_PHOTOS})</p>`}
        <p class="hint">${MAX_PHOTOS - ph.length} photo${MAX_PHOTOS - ph.length === 1 ? "" : "s"} left for this task this ${t.freq === "monthly" ? "month" : "week"}.</p>
      </div></article>`;
  }).join("");
  loadPhotos($("ckList"));
}
function entryRef(t, k) { return doc(KU.db, "cl_entries", `${t.id}__${periodOf(t, cur.month, cur.week)}__${k}`); }
function baseFields(t, k) { return { areaId: t.id, period: periodOf(t, cur.month, cur.week), month: cur.month, week: t.freq === "monthly" ? 0 : cur.week, taskId: k }; }
const opName = () => ls.get("lh-op-" + KU.user.uid) || KU.user.displayName || KU.user.email;
function msg(t) { $("ckMsg").textContent = t; if (t) setTimeout(() => { if ($("ckMsg").textContent === t) $("ckMsg").textContent = ""; }, 4000); }
const fail = e => msg(e.code === "permission-denied" ? "Not allowed. Ask the admin to update the database rules." : "Couldn't save: " + (e.code || e.message));

async function onListChange(e) {
  const t = tplById(cur.id); if (!t) return;
  const tk = e.target.closest("[data-tick]");
  if (tk) { const k = tk.dataset.tick, on = tk.checked;
    const data = on ? { ...baseFields(t, k), done: true, doneBy: opName(), doneByEmail: KU.user.email, doneUid: KU.user.uid, doneAt: Date.now() } : { ...baseFields(t, k), done: false, doneBy: "", doneUid: "", doneAt: 0 };
    setDoc(entryRef(t, k), data, { merge: true }).catch(fail); return; }
  const ap = e.target.closest("[data-addph]");
  if (ap && ap.files && ap.files.length) { const k = ap.dataset.addph, have = (entries[k] && entries[k].photoIds || []).length, room = MAX_PHOTOS - have;
    if (room <= 0) return msg(`This task already has ${MAX_PHOTOS} photos.`);
    const files = [...ap.files].slice(0, room); let added = 0, bad = 0; msg(`Adding ${files.length} photo${files.length > 1 ? "s" : ""}…`);
    for (const f of files) {
      let data; try { data = await shrink(f, 1280, .68); } catch (err) { bad++; continue; }
      const pref = doc(collection(KU.db, "cl_photos")); photoCache[pref.id] = data; photoOwner[pref.id] = KU.user.uid;
      const b = writeBatch(KU.db);
      b.set(pref, { uid: KU.user.uid, by: opName(), at: Date.now(), areaId: t.id, period: periodOf(t, cur.month, cur.week), month: cur.month, taskId: k, data });
      b.set(entryRef(t, k), { ...baseFields(t, k), photoIds: arrayUnion(pref.id) }, { merge: true });
      b.commit().catch(fail); added++; }
    const skipped = ap.files.length - files.length;
    msg(`${added} photo${added === 1 ? "" : "s"} added${navigator.onLine ? "" : " (will upload when signal is back)"}.${skipped ? ` ${skipped} skipped: limit is ${MAX_PHOTOS} per task.` : ""}${bad ? ` ${bad} could not be read.` : ""}`);
  }
}
function onListClick(e) {
  const t = tplById(cur.id); if (!t) return;
  const im = e.target.closest("img[data-cpid]"); if (im && im.getAttribute("src")) { $("zoom").querySelector("img").src = im.src; $("zoom").classList.add("on"); return; }
  const o = e.target.closest("[data-open]"); if (o) { const k = o.dataset.open; openBox.has(k) ? openBox.delete(k) : openBox.add(k); drawTasks(); return; }
  const sv = e.target.closest("[data-savenote]");
  if (sv) { const k = sv.dataset.savenote, box = sv.closest(".addbox"), txt = box.querySelector("textarea").value.trim(), flag = box.querySelector("[data-flag]").checked;
    if (!txt) return msg("Type a remark first.");
    setDoc(entryRef(t, k), { ...baseFields(t, k), notes: arrayUnion({ t: txt, flag, by: opName(), uid: KU.user.uid, at: Date.now() }) }, { merge: true }).catch(fail);
    openBox.delete(k); msg("Remark saved."); return; }
  const rn = e.target.closest("[data-rmnote]");
  if (rn) { if (!rn.classList.contains("sure")) { rn.classList.add("sure"); rn.textContent = "Delete?"; return; }
    const k = rn.dataset.rmnote, n = (entries[k].notes || [])[+rn.dataset.j]; if (!n) return;
    setDoc(entryRef(t, k), { notes: arrayRemove(n) }, { merge: true }).catch(fail); return; }
  const rp = e.target.closest("[data-rmph]");
  if (rp) { if (!canDelPh(rp.dataset.p)) return msg("Only the person who added this photo can delete it.");
    if (!rp.classList.contains("sure")) { rp.classList.add("sure"); rp.textContent = "Delete?"; return; }
    const k = rp.dataset.rmph, p = rp.dataset.p, b = writeBatch(KU.db);
    b.delete(doc(KU.db, "cl_photos", p)); b.set(entryRef(t, k), { photoIds: arrayRemove(p) }, { merge: true }); b.commit().catch(fail); }
}
function shrink(file, max, q) { return new Promise((res, rej) => { const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => { const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL("image/jpeg", q)); };
  img.onerror = () => { URL.revokeObjectURL(url); rej(); }; img.src = url; }); }
// Only the person who added a photo (or an admin) can delete it.
const canDelPh = id => KU.isAdmin || photoOwner[id] === KU.user.uid;
async function getPhoto(id) { if (!photoCache[id]) { try { const s = await getDoc(doc(KU.db, "cl_photos", id)); if (s.exists()) { const v = s.data(); photoOwner[id] = v.uid; if (isImg(v.data)) photoCache[id] = v.data; } } catch (e) {} } return photoCache[id]; }
async function loadPhotos(root) {
  for (const im of [...root.querySelectorAll("img[data-cpid]")]) { const id = im.dataset.cpid; if (!im.getAttribute("src")) { const d = await getPhoto(id); if (d) im.src = d; }
    const x = im.parentElement.querySelector("[data-rmph]"); if (x) x.hidden = !canDelPh(id); } }

/* ================= Data for downloads ================= */
async function loadMonth(tpl, month) { // -> { taskId: { week: entry } }  (week 0 for monthly)
  const s = await getDocs(query(collection(KU.db, "cl_entries"), where("areaId", "==", tpl.id), where("month", "==", month)));
  const out = {}; s.docs.forEach(d => { const e = d.data(); (out[e.taskId] = out[e.taskId] || {})[e.week || 0] = e; }); return out;
}

/* ================= Checklist drawing (same layout as the KPGF sheets) ================= */
let logoImg = null;
function getLogoImg() { return logoImg ? Promise.resolve(logoImg) : new Promise(r => { const i = new Image(); i.onload = () => { logoImg = i; r(i); }; i.onerror = () => r(null); i.src = "logo.png"; }); }
function wrap(ctx, text, w) { const out = []; for (const para of String(text || "").split("\n")) { let line = ""; for (const word of para.split(/\s+/).filter(Boolean)) { const t = line ? line + " " + word : word;
  if (ctx.measureText(t).width > w && line) { out.push(line); line = word; } else line = t; } out.push(line); } return out; }
function tickAt(ctx, cx, cy, s) { ctx.save(); ctx.strokeStyle = "#0b6b30"; ctx.lineWidth = s * .16; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath(); ctx.moveTo(cx - s * .45, cy); ctx.lineTo(cx - s * .12, cy + s * .35); ctx.lineTo(cx + s * .5, cy - s * .4); ctx.stroke(); ctx.restore(); }
function crossAt(ctx, cx, cy, s) { ctx.save(); ctx.strokeStyle = "#b4b4b4"; ctx.lineWidth = s * .09; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(cx - s * .28, cy - s * .28); ctx.lineTo(cx + s * .28, cy + s * .28); ctx.moveTo(cx + s * .28, cy - s * .28); ctx.lineTo(cx - s * .28, cy + s * .28); ctx.stroke(); ctx.restore(); }

// weeksSel: array of week numbers to show (weekly) ; data: from loadMonth
async function drawChecklist(tpl, month, weeksSel, data) {
  const W = 2338, H = 1654, P = 70, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const c = cv.getContext("2d"), logo = await getLogoImg(), RED = "#d71920", INK = "#1b1b1b", GRID = "#3a3a3a", YEL = "#fff1a6", FONT = "Arial, Helvetica, sans-serif";
  c.fillStyle = "#fff"; c.fillRect(0, 0, W, H); c.textBaseline = "middle";
  const x0 = P, TW = W - 2 * P, monthly = tpl.freq === "monthly", ws = weeksOf(month), nW = ws.length;
  const box = (x, y, w, h, fill) => { if (fill) { c.fillStyle = fill; c.fillRect(x, y, w, h); } c.strokeStyle = GRID; c.lineWidth = 2; c.strokeRect(x, y, w, h); };
  const txt = (s, x, y, o = {}) => { c.font = `${o.b ? "bold " : ""}${o.i ? "italic " : ""}${o.s || 26}px ${FONT}`; c.fillStyle = o.c || INK; c.textAlign = o.a || "left"; c.fillText(s, x, y); };
  // notes collected for the remarks box
  const rem = []; let lastDone = 0;
  const E = (k, w) => (data[k.id] || {})[w]; // entry
  tpl.tasks.forEach(k => { const keys = monthly ? [0] : weeksSel; keys.forEach(w => { const e = E(k, w); if (!e) return; if (e.done && e.doneAt > lastDone) lastDone = e.doneAt;
    (e.notes || []).forEach(n => rem.push({ w, k, n })); }); });
  // ---- header block
  let y = P; const h1 = 92, h2 = 58, h3 = 52;
  box(x0, y, TW, h1); if (logo) { const lh = 64, lw = lh * logo.width / logo.height; c.drawImage(logo, x0 + 16, y + (h1 - lh) / 2, lw, lh); }
  txt("CCI- KPGF Maintenance Program", x0 + TW / 2, y + h1 / 2, { b: true, s: 44, a: "center" }); y += h1;
  const topRight = tpl.page || ("Date: " + (lastDone ? dmy(lastDone) : ""));
  const c1 = TW * .52, c2 = tpl.page ? TW * .33 : TW * .30;
  box(x0, y, c1, h2); box(x0 + c1, y, c2, h2); box(x0 + c1 + c2, y, TW - c1 - c2, h2);
  c.font = `28px ${FONT}`; const dl = "Department: "; txt(dl, x0 + 24, y + h2 / 2, { s: 28, c: "#555" }); txt(tpl.dept || "Utilities", x0 + 24 + c.measureText(dl).width, y + h2 / 2, { s: 28, b: true });
  c.font = `28px ${FONT}`; const dn = "Document No. "; txt(dn, x0 + c1 + 18, y + h2 / 2, { s: 28, c: "#555" }); txt(tpl.doc || "", x0 + c1 + 18 + c.measureText(dn).width, y + h2 / 2, { s: 28, b: true });
  txt(topRight, x0 + c1 + c2 + 18, y + h2 / 2, { s: 28, c: tpl.page ? "#555" : INK }); y += h2;
  box(x0, y, TW, h3); txt(tpl.title || "", x0 + TW / 2, y + h3 / 2, { b: true, s: 32, a: "center" }); y += h3;
  // ---- columns
  const L = tpl.layout || (monthly ? "co2" : "weekly"); let cols;
  if (L === "weekly") cols = [{ k: "machine", w: .17, h: "Machine" }, { k: "task", w: .37, h: "Task" }];
  else if (L === "weeklyFreq") cols = [{ k: "machine", w: .14, h: "Machine" }, { k: "task", w: .40, h: "Task" }, { k: "freq", w: .08, h: "Frequency" }];
  else if (L === "hpMonthly") cols = [{ k: "machine", w: .15, h: "Machine" }, { k: "task", w: .55, h: "Task" }, { k: "freq", w: .09, h: "Frequency" }, { k: "date", w: .21, h: "Date: " + (lastDone ? dmy(lastDone) : "") }];
  else if (L === "boiler") cols = [{ k: "task", w: .44, h: "Description" }, { k: "freq", w: .14, h: "Frequency" }, { k: "status", w: .16, h: "Status" }, { k: "remarks", w: .26, h: "Remarks" }];
  else cols = [{ k: "task", w: .44, h: tpl.colHead || "Job" }, { k: "date", w: .24, h: "Date" }, { k: "remarks", w: .32, h: "Remarks" }];
  if (!monthly) { const used = cols.reduce((a, x) => a + x.w, 0), each = (1 - used) / nW; ws.forEach(w => cols.push({ k: "wk", n: w.n, w: each, h: "WK-" + w.n })); }
  let cx = x0; cols.forEach(col => { col.x = cx; col.px = TW * col.w; cx += col.px; });
  const red = tpl.header === "red", hFill = red ? RED : "#fff", hInk = red ? "#fff" : INK;
  // ---- measure rows, shrink font until everything fits
  const signH = 90, remLines = s => { c.font = `${s}px ${FONT}`; return rem.reduce((a, r) => a + wrap(c, remLine(r), TW * .82).length, 0); };
  const remLine = r => (monthly ? "" : "WK-" + r.w + " · ") + (r.k.machine ? r.k.machine.trim() + ": " : (r.k.task.length > 40 ? r.k.task.slice(0, 40) + "…" : r.k.task) + ": ") + r.n.t + " (" + r.n.by + ", " + dmy(r.n.at) + ")" + (r.n.flag ? "  [follow-up]" : "");
  let fs = 26, rows, headH, remH;
  for (; fs >= 13; fs--) {
    c.font = `${fs}px ${FONT}`; const lh = fs * 1.28;
    rows = tpl.tasks.map(k => { let n = 1; cols.forEach(col => { if (col.k === "task") n = Math.max(n, wrap(c, k.task, col.px - 20).length);
      if (col.k === "machine") n = Math.max(n, wrap(c, k.machine, col.px - 16).length);
      if (col.k === "remarks") { const e = E(k, 0); n = Math.max(n, wrap(c, (e && e.notes || []).map(x => x.t).join("; "), col.px - 16).length); } }); return Math.max(fs * 2.1, n * lh + fs * .9); });
    headH = monthly ? fs * 2.6 : fs * 4.6; remH = Math.max(fs * 3.4, remLines(fs * .92) * fs * 1.2 + fs * 1.4);
    if (y + headH + rows.reduce((a, b) => a + b, 0) + remH + signH + fs <= H - P * .6) break;
  }
  const lh = fs * 1.28;
  // ---- table header
  if (monthly) cols.forEach(col => { box(col.x, y, col.px, headH, hFill); txt(col.h, col.x + col.px / 2, y + headH / 2, { b: true, s: fs, a: "center", c: hInk }); });
  else { const wx = cols.find(x => x.k === "wk").x, ww = x0 + TW - wx;
    cols.filter(x => x.k !== "wk").forEach(col => { box(col.x, y, col.px, headH, hFill); txt(col.h, col.x + col.px / 2, y + headH / 2, { b: true, s: fs, a: "center", c: hInk }); });
    const r1 = headH * .32, r2 = headH * .36, r3 = headH - r1 - r2;
    box(wx, y, ww, r1, hFill); txt((tpl.topLabel || "Month:") + "  " + monthText(month), wx + 14, y + r1 / 2, { b: true, s: fs * .9, c: hInk });
    cols.filter(x => x.k === "wk").forEach(col => { box(col.x, y + r1, col.px, r2, hFill); txt(col.h, col.x + col.px / 2, y + r1 + r2 / 2, { b: true, s: fs, a: "center", c: hInk });
      box(col.x, y + r1 + r2, col.px, r3, "#fff");
      if (weeksSel.includes(col.n)) { const ds = tpl.tasks.map(k => E(k, col.n)).filter(e => e && e.done).map(e => e.doneAt); const wk = ws[col.n - 1];
        txt(ds.length ? dmy(Math.max(...ds)) : dShort(wk.start) + "–" + dShort(wk.end), col.x + col.px / 2, y + r1 + r2 + r3 / 2, { s: fs * .78, a: "center", c: ds.length ? INK : "#999" }); } }); }
  y += headH;
  // ---- body
  const merged = {}; if (tpl.merge) tpl.tasks.forEach((k, i) => { if (i && k.machine.trim() === tpl.tasks[i - 1].machine.trim() && k.machine.trim()) merged[i] = true; });
  tpl.tasks.forEach((k, i) => { const rh = rows[i];
    cols.forEach(col => {
      if ((col.k === "machine" || col.k === "freq") && tpl.merge) { if (merged[i]) return; let span = rh, j = i + 1; while (merged[j]) { span += rows[j]; j++; }
        box(col.x, y, col.px, span, "#fff"); c.font = `${fs}px ${FONT}`; const ls_ = wrap(c, k[col.k] || "", col.px - 16);
        ls_.forEach((l, li) => txt(l, col.x + col.px / 2, y + span / 2 + (li - (ls_.length - 1) / 2) * lh, { s: fs, a: "center" })); return; }
      if (col.k === "machine" || col.k === "freq") { box(col.x, y, col.px, rh, "#fff"); c.font = `${fs}px ${FONT}`; const ls_ = wrap(c, (k[col.k] || "").trim(), col.px - 16);
        ls_.forEach((l, li) => txt(l, col.x + col.px / 2, y + rh / 2 + (li - (ls_.length - 1) / 2) * lh, { s: fs, a: "center", c: col.k === "freq" ? "#555" : INK })); return; }
      if (col.k === "task") { box(col.x, y, col.px, rh, "#fff"); c.font = `${fs}px ${FONT}`; const ls_ = wrap(c, k.task, col.px - 20);
        ls_.forEach((l, li) => txt(l, col.x + 10, y + rh / 2 + (li - (ls_.length - 1) / 2) * lh, { s: fs })); return; }
      if (col.k === "wk") { const sel = weeksSel.includes(col.n), e = E(k, col.n), hasNote = sel && e && (e.notes || []).length;
        box(col.x, y, col.px, rh, hasNote ? YEL : "#fff"); if (!sel) return; const s = Math.min(rh * .62, fs * 1.25);
        if (e && e.done) tickAt(c, col.x + col.px / 2, y + rh / 2, s); else crossAt(c, col.x + col.px / 2, y + rh / 2, s);
        if (hasNote) txt("R", col.x + col.px - 10, y + fs * .7, { b: true, s: fs * .7, a: "right", c: "#a35f00" }); return; }
      const e = E(k, 0), hasNote = e && (e.notes || []).length;
      if (col.k === "date") { box(col.x, y, col.px, rh, hasNote && L !== "hpMonthly" ? "#fff" : hasNote ? YEL : "#fff"); const s = Math.min(rh * .55, fs * 1.2);
        if (e && e.done) { tickAt(c, col.x + s * .9, y + rh / 2, s); txt(dmy(e.doneAt), col.x + s * 1.9, y + rh / 2, { s: fs }); } else crossAt(c, col.x + col.px / 2, y + rh / 2, s); return; }
      if (col.k === "status") { box(col.x, y, col.px, rh, "#fff"); const s = Math.min(rh * .55, fs * 1.2); if (e && e.done) tickAt(c, col.x + col.px / 2, y + rh / 2, s); else crossAt(c, col.x + col.px / 2, y + rh / 2, s); return; }
      if (col.k === "remarks") { box(col.x, y, col.px, rh, hasNote ? YEL : "#fff"); if (!hasNote) return; c.font = `${fs * .9}px ${FONT}`;
        const ls_ = wrap(c, e.notes.map(x => x.t + " (" + x.by + ")").join("; "), col.px - 16); ls_.forEach((l, li) => txt(l, col.x + 8, y + rh / 2 + (li - (ls_.length - 1) / 2) * lh * .9, { s: fs * .9 })); }
    });
    y += rh; });
  // ---- remarks box
  const lab = TW * .16; box(x0, y, lab, remH, "#fff"); box(x0 + lab, y, TW - lab, remH, "#fff"); txt("Remarks", x0 + lab / 2, y + remH / 2, { s: fs, a: "center" });
  let ry = y + fs * .8; c.font = `${fs * .92}px ${FONT}`;
  rem.forEach(r => { wrap(c, remLine(r), TW - lab - 30).forEach(l => { c.font = `${fs * .92}px ${FONT}`; const w = c.measureText(l).width; c.fillStyle = r.n.flag ? "#ffd8a8" : YEL; c.fillRect(x0 + lab + 12, ry - fs * .1, w + 12, fs * 1.15);
    txt(l, x0 + lab + 18, ry + fs * .47, { s: fs * .92 }); ry += fs * 1.2; }); });
  y += remH + fs * 1.2;
  // ---- sign-offs
  const so = tpl.signoffs && tpl.signoffs.length ? tpl.signoffs : ["Area Operator"], sw = TW / so.length;
  so.forEach((s, i) => { const sx = x0 + i * sw; txt(s, sx + 10, y + 26, { s: fs * 1.0 }); c.font = `${fs}px ${FONT}`; const w = c.measureText(s).width; c.strokeStyle = "#777"; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(sx + 16 + w, y + 36); c.lineTo(sx + sw - 30, y + 36); c.stroke(); });
  // legend
  txt("✓ done   ✕ not done   yellow = remark added   Printed " + new Date().toLocaleDateString("en-GB") + " from KPGF Utilities app", x0 + TW, H - P * .45, { s: 18, a: "right", c: "#888" });
  return cv;
}

/* ================= Downloads screen (admin) ================= */
function buildDownloads() {
  const tw = thisWeek(); $("dlFrom").value = tw.month; $("dlTo").value = tw.month; $("rpMonth").value = tw.month;
  const drawW = () => { const ws = weeksOf($("dlFrom").value || tw.month), single = $("dlFrom").value === $("dlTo").value;
    $("dlWeeks").innerHTML = `<button type="button" data-dw="all" aria-pressed="true">All weeks</button>` + (single ? ws.map(w => `<button type="button" data-dw="${w.n}" aria-pressed="false">W${w.n}</button>`).join("") : "");
    $("dlWkHint").textContent = single ? "Pick one or more weeks, or All weeks." : "Several months: every week of each month is included."; };
  const drawRw = () => { const ws = weeksOf($("rpMonth").value || tw.month); $("rpWeek").innerHTML = ws.map(w => `<option value="${w.n}">Week ${w.n} · ${weekText(w)}</option>`).join("");
    if ($("rpMonth").value === tw.month) $("rpWeek").value = tw.week; };
  drawW(); drawRw();
  $("dlFrom").onchange = () => { if ($("dlTo").value < $("dlFrom").value) $("dlTo").value = $("dlFrom").value; drawW(); }; $("dlTo").onchange = drawW;
  $("rpMonth").onchange = drawRw;
  $("dlWeeks").onclick = e => { const b = e.target.closest("[data-dw]"); if (!b) return; const all = $("dlWeeks").querySelector('[data-dw="all"]');
    if (b === all) { [...$("dlWeeks").children].forEach(x => x.setAttribute("aria-pressed", x === all)); return; }
    b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"); const any = [...$("dlWeeks").children].some(x => x !== all && x.getAttribute("aria-pressed") === "true");
    all.setAttribute("aria-pressed", !any); };
  $("dlGo").onclick = () => downloadChecklists().catch(e => { console.error(e); $("dlMsg").textContent = "Couldn't build the PDF: " + (e.code || e.message); $("dlGo").disabled = false; });
  $("rpPrep").onclick = () => prepareReport().catch(e => { console.error(e); $("rpMsg").textContent = "Couldn't prepare the report: " + (e.code || e.message); $("rpPrep").disabled = false; });
  $("rpGo").onclick = () => buildReport().catch(e => { console.error(e); $("rpMsg").textContent = "Couldn't build the report: " + (e.code || e.message); $("rpGo").disabled = false; });
}
function monthsBetween(a, b) { const out = []; let [y, m] = a.split("-").map(Number); const [y2, m2] = b.split("-").map(Number);
  while (y < y2 || (y === y2 && m <= m2)) { out.push(y + "-" + pad(m)); m++; if (m > 12) { m = 1; y++; } if (out.length > 24) break; } return out; }
function saveFile(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }
const clean = s => s.replace(/[\\/:*?"<>|]/g, "");
async function downloadChecklists() {
  const from = $("dlFrom").value, to = $("dlTo").value || from; if (!from) return $("dlMsg").textContent = "Pick a month.";
  const months = monthsBetween(from, to), sel = $("dlTpl").value, list = sel ? [tplById(sel)] : templates;
  const picked = [...$("dlWeeks").querySelectorAll("[data-dw]")].filter(b => b.dataset.dw !== "all" && b.getAttribute("aria-pressed") === "true").map(b => +b.dataset.dw);
  $("dlGo").disabled = true; const { jsPDF } = window.jspdf, d = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" }); let pages = 0;
  for (const m of months) for (const t of list) { $("dlMsg").textContent = `Drawing ${t.name}, ${monthText(m)}…`;
    const data = await loadMonth(t, m), wsel = picked.length && months.length === 1 ? picked : weeksOf(m).map(w => w.n);
    const cv = await drawChecklist(t, m, wsel, data); if (pages++) d.addPage(); d.addImage(cv.toDataURL("image/png"), "PNG", 0, 0, 297, 210, undefined, "FAST"); }
  const wk = picked.length && months.length === 1 ? " W" + picked.join("-W") : "";
  const name = clean(`${sel ? tplById(sel).name : "All checklists"} ${from === to ? monthText(from) : monthText(from) + " to " + monthText(to)}${wk}.pdf`);
  saveFile(d.output("blob"), name); $("dlMsg").textContent = `Downloaded ${pages} page${pages > 1 ? "s" : ""}: ${name}`; $("dlGo").disabled = false;
}

/* ================= Weekly GMP report ================= */
let RP = null; // prepared report data
const ACC = [[230, 0, 18], [31, 95, 168], [15, 124, 128], [227, 160, 0], [46, 139, 87], [106, 61, 154], [200, 90, 20], [40, 40, 40]];
async function prepareReport() {
  const month = $("rpMonth").value, wn = +$("rpWeek").value, w = weeksOf(month)[wn - 1]; if (!w) return;
  $("rpPrep").disabled = true; $("rpMsg").textContent = "Collecting this week's checklists…";
  const wEnd = w.end.getTime() + 864e5 - 1, secs = [];
  for (const t of templates) {
    const data = await loadMonth(t, month), key = t.freq === "monthly" ? 0 : wn;
    const es = t.tasks.map(k => ({ k, e: (data[k.id] || {})[key] })).filter(x => x.e);
    const done = es.filter(x => x.e.done), notes = es.flatMap(x => (x.e.notes || []).map(n => ({ ...n, k: x.k }))), photos = es.flatMap(x => (x.e.photoIds || []).map(p => ({ id: p, k: x.k })));
    if (!done.length && !notes.length && !photos.length) continue;
    const dates = [...new Set(done.map(x => dmy(x.e.doneAt)))].sort();
    secs.push({ t, data, key, done, total: t.tasks.length, notes, photos,
      title: t.name.replace(/ \(weekly\)/, "").replace(/ \(monthly\)/, " – monthly"),
      what: done.map(x => (x.k.machine.trim() ? x.k.machine.trim() + ": " : "") + x.k.task + ((x.e.notes || []).length ? " – " + x.e.notes.map(n => n.t).join("; ") : "")).join("\n"),
      remark: notes.map(n => (n.k.machine.trim() ? n.k.machine.trim() + ": " : "") + n.t).join(" ") || (done.length === t.tasks.length ? "All tasks done, no remarks." : `${done.length} of ${t.tasks.length} tasks done.`),
      dates: t.freq === "monthly" ? (dates.length ? "Dated " + dates.join(", ") : monthText(month)) : (dates.length ? dates.join(", ") : weekText(w)) });
  }
  const fu = secs.flatMap(s => s.notes.filter(n => n.flag).map(n => (n.k.machine.trim() || s.title) + " — " + n.t + " | " + s.t.area));
  secs.forEach(s => { const miss = s.total - s.done.length; if (miss && s.t.freq !== "monthly") fu.push(`Finish ${s.title} checklist — ${miss} task${miss > 1 ? "s" : ""} not done in week ${wn} | ${s.t.area}`); });
  RP = { month, wn, w, secs };
  if (!secs.length) { $("rpEdit").hidden = true; $("rpMsg").textContent = "Nothing was ticked in this week yet."; $("rpPrep").disabled = false; return; }
  $("rpBy").value = ls.get("ku-madeby") || KU.user.displayName || "";
  $("rpFU").value = fu.join("\n");
  $("rpSecs").innerHTML = secs.map((s, i) => `<div class="rsec"><b>${String(i + 1).padStart(2, "0")} · ${esc(s.t.area)}</b> <span class="hint">${s.done.length}/${s.total} done · ${s.photos.length} photos</span>
    <label class="f">Page title</label><input type="text" data-rt="${i}" value="${esc(s.title)}">
    <label class="f">What was done (one point per line)</label><textarea data-rw="${i}" rows="4">${esc(s.what)}</textarea>
    <label class="f">Checklist remarks</label><textarea data-rr="${i}" rows="2">${esc(s.remark)}</textarea></div>`).join("");
  $("rpEdit").hidden = false; $("rpMsg").textContent = `${secs.length} checklists found for ${weekText(w)}. Edit the text if needed, then download.`; $("rpPrep").disabled = false;
}
function imgSize(src) { return new Promise(r => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.onerror = () => r([4, 3]); i.src = src; }); }
async function buildReport() {
  if (!RP) return; $("rpGo").disabled = true; ls.set("ku-madeby", $("rpBy").value.trim());
  RP.secs.forEach((s, i) => { s.title = document.querySelector(`[data-rt="${i}"]`).value.trim() || s.title; s.what = document.querySelector(`[data-rw="${i}"]`).value; s.remark = document.querySelector(`[data-rr="${i}"]`).value.trim(); });
  const by = $("rpBy").value.trim() || KU.user.displayName || KU.user.email, range = weekText(RP.w), withPh = $("rpPh").checked;
  const fus = $("rpFU").value.split("\n").map(x => x.trim()).filter(Boolean).map(x => { const [a, b] = x.split("|"); const [t, d] = a.split(/ [—–-] /); return { t: (t || "").trim(), d: [(d || "").trim(), (b || "").trim()].filter(Boolean).join(" · ") }; });
  // photos
  if (withPh) for (const s of RP.secs) { for (const p of s.photos) { $("rpMsg").textContent = "Collecting photos…"; p.src = await getPhoto(p.id); if (p.src) p.wh = await imgSize(p.src); } s.photos = s.photos.filter(p => p.src); }
  $("rpMsg").textContent = "Building the report…";
  const { jsPDF } = window.jspdf, d = new jsPDF({ unit: "pt", format: [1000, 563], orientation: "landscape" }), PW = 1000, PH = 563, M = 40;
  const INK = [30, 30, 30], MUTE = [110, 110, 110], RED = [237, 0, 22];
  const footer = n => { d.setFont("helvetica", "normal"); d.setFontSize(10); d.setTextColor(...MUTE); d.text(`KPGF Utilities  ·  GMP Weekly Report  ·  ${range}`, M, 545); d.text(String(n), PW - 50, 545, { align: "right" }); };
  const tag = (label, col) => { d.setFillColor(...col); d.roundedRect(M, 14, 320, 26, 12, 12, "F"); d.setFont("helvetica", "bold"); d.setFontSize(9.5); d.setTextColor(255); d.text(label.toUpperCase().split("").join(" ").replace(/ {3}/g, "  "), M + 14, 31); };
  const title = (t, y = 82) => { d.setFont("helvetica", "bold"); d.setFontSize(30); d.setTextColor(...INK); d.text(d.splitTextToSize(t, PW - 2 * M)[0], M, y); };
  const fit = (src, wh, x, y, w, h, cover) => { const [iw, ih] = wh || [4, 3]; let s = cover ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih); const dw = iw * s, dh = ih * s;
    if (cover) { // crop by drawing into a canvas
      const cv = document.createElement("canvas"), k = 2; cv.width = Math.round(w * k); cv.height = Math.round(h * k); const im = new Image(); im.src = src;
      const cx = cv.getContext("2d"); cx.drawImage(im, (w - dw) / 2 * k, (h - dh) / 2 * k, dw * k, dh * k); d.addImage(cv.toDataURL("image/jpeg", .85), "JPEG", x, y, w, h); }
    else d.addImage(src, "JPEG", x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); };
  // preload images so the crop canvas can draw them
  await Promise.all(RP.secs.flatMap(s => s.photos).map(p => new Promise(r => { const i = new Image(); i.onload = r; i.onerror = r; i.src = p.src; })));
  const allPh = RP.secs.flatMap(s => s.photos);
  // ---- 1 cover
  d.setFillColor(...RED); d.rect(0, 0, 580, PH, "F"); d.setTextColor(255);
  d.setFont("helvetica", "bold"); d.setFontSize(14); d.text("K P G F   U T I L I T I E S", 60, 104);
  d.setFontSize(44); d.text("GMP Weekly Report", 60, 180); d.text("– Utilities", 60, 240);
  d.setFont("helvetica", "italic"); d.setFontSize(20); d.text(`Week ${RP.wn} · ${range}`, 60, 332);
  d.setFont("helvetica", "bold"); d.setFontSize(16); d.text("Made by " + by, 60, 474);
  d.setFont("helvetica", "normal"); d.setFontSize(11.5); d.text(d.splitTextToSize([...new Set(RP.secs.map(s => s.t.area))].join(" · "), 500), 60, 504);
  if (allPh[0]) fit(allPh[0].src, allPh[0].wh, 580, 0, 420, PH, true); else { d.setFillColor(240, 240, 238); d.rect(580, 0, 420, PH, "F"); }
  let pg = 1;
  // ---- 2 week at a glance
  const doneN = RP.secs.reduce((a, s) => a + s.done.length, 0), totN = RP.secs.reduce((a, s) => a + s.total, 0);
  const kpis = [[doneN, "tasks\ncompleted", [237, 0, 22]], [allPh.length, "work photos", [31, 95, 168]], [RP.secs.length, "checklists\nattached", [15, 124, 128]], [fus.length, "follow-ups open", [227, 160, 0]]];
  const rowsA = RP.secs.map(s => [s.title, s.t.area, String(s.photos.length || s.photos.length), s.done.length === s.total ? "Completed" : `${s.done.length} of ${s.total} done`]);
  for (let i = 0; i === 0 || i < rowsA.length; i += 9) { d.addPage(); pg++; d.setFont("helvetica", "bold"); d.setFontSize(30); d.setTextColor(...INK); d.text(i ? "Week at a glance (cont.)" : "Week at a glance", M, 82);
    if (!i) kpis.forEach(([v, l, col], j) => { const x = M + j * 233; d.setFillColor(...col); d.roundedRect(x, 109, 214, 101, 6, 6, "F"); d.setTextColor(255); d.setFont("helvetica", "bold"); d.setFontSize(44); d.text(String(v), x + 15, 168);
      d.setFont("helvetica", "normal"); d.setFontSize(14); d.text(l.split("\n"), x + 95, 146); });
    d.autoTable({ startY: i ? 110 : 230, margin: { left: M, right: M }, head: [["Activity", "Area", "Photos", "Status"]], body: rowsA.slice(i, i + 9),
      styles: { font: "helvetica", fontSize: 12, cellPadding: 6, textColor: INK, lineColor: [225, 225, 225], lineWidth: .6 }, headStyles: { fillColor: [30, 30, 30], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [246, 246, 246] }, columnStyles: { 0: { cellWidth: 460 }, 1: { cellWidth: 200, textColor: MUTE }, 2: { cellWidth: 100, halign: "center" }, 3: { fontStyle: "bold" } },
      didParseCell: c => { if (c.section === "body" && c.column.index === 3) c.cell.styles.textColor = c.cell.raw === "Completed" ? [46, 139, 87] : [200, 120, 0]; } });
    footer(pg); if (rowsA.length <= 9) break; }
  // ---- section pages
  RP.secs.forEach((s, i) => { const col = ACC[i % ACC.length], label = `${pad(i + 1)}  ·  ${s.t.area}`, pts = s.what.split("\n").map(x => x.trim()).filter(Boolean);
    const per = 4, phs = s.photos, chunks = []; for (let j = 0; j < Math.max(1, phs.length); j += per) chunks.push(phs.slice(j, j + per));
    chunks.forEach((ch, ci) => { d.addPage(); pg++; tag(label, col); title(s.title + (ci ? " (cont.)" : ""));
      let gx = 375, gw = 585;
      if (ci === 0) { d.setFillColor(243, 243, 243); d.roundedRect(M, 114, 310, 396, 10, 10, "F"); d.setFont("helvetica", "bold"); d.setFontSize(14); d.setTextColor(...col); d.text("What was done", 58, 150);
        let fsz = 13, lines; for (; fsz >= 8; fsz -= .5) { d.setFontSize(fsz); lines = pts.map(p => d.splitTextToSize(p, 255)); if (lines.reduce((a, l) => a + l.length, 0) * fsz * 1.25 + pts.length * fsz * .5 < 335) break; }
        d.setFont("helvetica", "normal"); d.setTextColor(60, 60, 60); let yy = 178; lines.forEach(l => { if (yy > 498) return; d.text("•", 60, yy); d.text(l, 74, yy); yy += l.length * fsz * 1.25 + fsz * .5; }); }
      else { gx = M; gw = PW - 2 * M; }
      if (!ch.length) { d.setFont("helvetica", "italic"); d.setFontSize(12); d.setTextColor(...MUTE); d.text("No photos added for this checklist this week.", gx, 140); }
      const cols_ = ci === 0 ? 2 : Math.min(4, ch.length) || 1, rows_ = Math.ceil(ch.length / cols_) || 1, cw = (gw - (cols_ - 1) * 15) / cols_, chh = (396 - (rows_ - 1) * 14) / rows_ - 20;
      ch.forEach((p, j) => { const x = gx + (j % cols_) * (cw + 15), y = 114 + Math.floor(j / cols_) * (chh + 34); fit(p.src, p.wh, x, y, cw, chh, true);
        d.setFont("helvetica", "normal"); d.setFontSize(10.5); d.setTextColor(...MUTE); d.text(d.splitTextToSize((p.k.machine.trim() || p.k.task), cw)[0], x, y + chh + 15); });
      footer(pg); }); });
  // ---- checklist pages
  for (const [i, s] of RP.secs.entries()) { const col = ACC[i % ACC.length]; d.addPage(); pg++; tag("Checklist", col); title(s.title);
    const cv = await drawChecklist(s.t, RP.month, s.t.freq === "monthly" ? [0] : [RP.wn], s.data), ar = cv.width / cv.height, bh = 400, bw = Math.min(600, bh * ar);
    d.setDrawColor(200); d.rect(M, 109, bw, bw / ar); d.addImage(cv.toDataURL("image/jpeg", .9), "JPEG", M, 109, bw, bw / ar);
    d.setFillColor(243, 243, 243); d.roundedRect(654, 109, 306, 401, 10, 10, "F");
    const info = [["Document no.", s.t.doc], ["Frequency", s.t.freq === "monthly" ? "Monthly" : "Weekly"], ["Area owner", s.t.owner || "–"], ["Dates", s.dates]];
    info.forEach(([k, v], j) => { const y = 140 + j * 68; d.setFont("helvetica", "normal"); d.setFontSize(11); d.setTextColor(...MUTE); d.text(k, 675, y);
      d.setFont("helvetica", "bold"); d.setFontSize(15); d.setTextColor(...INK); d.text(d.splitTextToSize(String(v), 265).slice(0, 2), 675, y + 27); });
    const ok = s.done.length === s.total; d.setFillColor(...(ok ? col : [227, 160, 0])); d.roundedRect(675, 430, 265, 32, 16, 16, "F"); d.setFont("helvetica", "bold"); d.setFontSize(13); d.setTextColor(255);
    d.text(ok ? "All checked items OK" : `${s.done.length} of ${s.total} items done`, 807, 451, { align: "center" });
    d.setFont("helvetica", "italic"); d.setFontSize(11); d.setTextColor(...MUTE); d.text("Remarks: see the remarks slide", 675, 488); footer(pg); }
  // ---- remarks
  for (let j = 0; j < RP.secs.length; j += 6) { d.addPage(); pg++; d.setFont("helvetica", "bold"); d.setFontSize(30); d.setTextColor(...INK); d.text("Checklist remarks", M, 82);
    RP.secs.slice(j, j + 6).forEach((s, k) => { const x = M + (k % 3) * 310, y = 109 + Math.floor(k / 3) * 207, col = ACC[(j + k) % ACC.length];
      d.setFillColor(255, 243, 196); d.setDrawColor(240, 200, 90); d.roundedRect(x, y, 295, 191, 8, 8, "FD"); d.setFont("helvetica", "bold"); d.setFontSize(13.5); d.setTextColor(...col);
      const tl = d.splitTextToSize(s.title, 260).slice(0, 2); d.text(tl, x + 15, y + 30); d.setFont("helvetica", "normal"); d.setFontSize(11.5); d.setTextColor(...INK);
      d.text(d.splitTextToSize(s.remark || "No remarks.", 265).slice(0, 9), x + 15, y + 30 + tl.length * 17 + 6); });
    footer(pg); }
  // ---- summary & next week
  for (let j = 0; j === 0 || j < fus.length; j += 3) { d.addPage(); pg++; d.setFillColor(...RED); d.rect(0, 0, PW, PH, "F"); d.setTextColor(255);
    d.setFont("helvetica", "bold"); d.setFontSize(38); d.text(j ? "Next week (cont.)" : "Summary & next week", 60, 96);
    d.setFont("helvetica", "normal"); d.setFontSize(16);
    d.text(doneN === totN ? `All ${doneN} checklist tasks completed this week.${fus.length ? " The open items are carried to next week:" : ""}` : `${doneN} of ${totN} checklist tasks completed this week.${fus.length ? " The open items are carried to next week:" : ""}`, 60, 146);
    if (!fus.length) { d.setFontSize(18); d.text("No open follow-ups.", 60, 220); }
    fus.slice(j, j + 3).forEach((f, k) => { const y = 184 + k * 100; d.setFillColor(255); d.roundedRect(60, y, 880, 83, 6, 6, "F"); d.setFillColor(30, 30, 30); d.circle(105, y + 42, 25, "F");
      d.setTextColor(255); d.setFont("helvetica", "bold"); d.setFontSize(18); d.text(String(j + k + 1), 105, y + 48, { align: "center" });
      d.setTextColor(...INK); d.setFontSize(19); d.text(d.splitTextToSize(f.t, 760)[0], 150, y + 36); d.setFont("helvetica", "normal"); d.setFontSize(14); d.setTextColor(...MUTE); d.text(d.splitTextToSize(f.d, 760)[0] || "", 150, y + 62); });
    d.setTextColor(255); d.setFontSize(12); d.text(`Made by ${by}  ·  KPGF Utilities`, 60, 521); if (fus.length <= 3) break; }
  const name = clean(`GMP Weekly Report Utilities ${pad(RP.w.start.getDate())}${MON[RP.w.start.getMonth()]}-${pad(RP.w.end.getDate())}${MON[RP.w.end.getMonth()]} ${RP.w.end.getFullYear()}.pdf`);
  saveFile(d.output("blob"), name); $("rpMsg").textContent = "Downloaded " + name; $("rpGo").disabled = false;
}

/* ================= Edit tasks (admin) ================= */
let ED = null;
function buildEditor() {
  $("edTpl").onchange = () => { ED = null; drawEditor(); };
  $("edRows").addEventListener("click", e => { if (!ED) return; const b = e.target.closest("[data-act]"); if (!b) return; readEditor(); const i = +b.dataset.i, a = b.dataset.act;
    if (a === "up" && i > 0) [ED.tasks[i - 1], ED.tasks[i]] = [ED.tasks[i], ED.tasks[i - 1]];
    if (a === "down" && i < ED.tasks.length - 1) [ED.tasks[i + 1], ED.tasks[i]] = [ED.tasks[i], ED.tasks[i + 1]];
    if (a === "del") { if (!b.classList.contains("sure")) { b.classList.add("sure"); b.textContent = "Sure?"; return; } ED.tasks.splice(i, 1); }
    drawRows(); });
  $("edAdd").onclick = () => { readEditor(); ED.tasks.push({ id: "t" + Date.now().toString(36), machine: "", task: "", freq: ED.freq === "monthly" ? "Monthly" : "Weekly" }); drawRows();
    const last = $("edRows").querySelector(".erow:last-child textarea"); last && last.focus(); };
  $("edSave").onclick = async () => { readEditor(); if (!ED.name.trim()) return $("edMsg").textContent = "Give the checklist a name.";
    ED.tasks = ED.tasks.filter(t => t.task.trim()); if (!ED.tasks.length) return $("edMsg").textContent = "Add at least one task.";
    ED.freq = isMonthlyLayout(ED.layout) ? "monthly" : "weekly";
    const { id, ...rest } = ED; try { await setDoc(doc(KU.db, "cl_templates", id), { ...rest, deleted: false, editedBy: KU.user.email, editedAt: Date.now() });
      $("edMsg").textContent = "Saved. Operators see the change straight away."; $("edTpl").value = id; } catch (e) { $("edMsg").textContent = "Couldn't save: " + e.code; } };
  $("edReset").onclick = async e => { const b = e.currentTarget; if (!ED) return; if (!b.classList.contains("sure")) { b.classList.add("sure"); b.textContent = DEFAULTS.some(x => x.id === ED.id) ? "Tap to confirm reset" : "Tap to confirm delete"; return; }
    b.classList.remove("sure"); b.textContent = "Reset to original / delete";
    try { if (DEFAULTS.some(x => x.id === ED.id)) await deleteDoc(doc(KU.db, "cl_templates", ED.id)); else await setDoc(doc(KU.db, "cl_templates", ED.id), { deleted: true }, { merge: true });
      ED = null; $("edMsg").textContent = "Done."; drawEditor(); } catch (err) { $("edMsg").textContent = "Couldn't change: " + err.code; } };
  $("edHide").onclick = async e => { const b = e.currentTarget; if (!ED) return; if (!b.classList.contains("sure")) { b.classList.add("sure"); b.textContent = "Tap to confirm"; return; }
    b.classList.remove("sure"); b.textContent = "Hide this checklist"; try { await setDoc(doc(KU.db, "cl_templates", ED.id), { ...stripId(tplById(ED.id) || ED), deleted: true }); ED = null; $("edMsg").textContent = "Hidden. Use 'Reset' on a new checklist with the same name to bring a default back."; } catch (err) { $("edMsg").textContent = "Couldn't hide: " + err.code; } };
}
const stripId = t => { const { id, ...r } = t; return JSON.parse(JSON.stringify(r)); };
function drawEditor() {
  if (!ED) { const v = $("edTpl").value || (templates[0] && templates[0].id);
    if (v === "__new") ED = { id: "cl_" + Date.now().toString(36), order: 50, area: "", name: "", title: "", doc: "", page: "Page 1 of 1", dept: "Utilities", freq: "weekly", layout: "weeklyFreq", header: "plain", topLabel: "Month:", merge: true, owner: "", signoffs: ["Area Owner", "Utility Engineer", "Area Operator"], tasks: [] };
    else { const t = tplById(v); if (!t) return; ED = JSON.parse(JSON.stringify(t)); $("edTpl").value = v; } }
  $("edLayout").innerHTML = Object.entries(LAYOUTS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
  for (const [f, id] of [["name", "edName"], ["area", "edArea"], ["title", "edTitle"], ["doc", "edDoc"], ["page", "edPage"], ["owner", "edOwner"], ["dept", "edDept"]]) $(id).value = ED[f] || "";
  $("edSign").value = (ED.signoffs || []).join(", "); $("edLayout").value = ED.layout || "weekly"; $("edRed").checked = ED.header === "red";
  $("edReset").textContent = DEFAULTS.some(x => x.id === ED.id) ? "Reset to original" : "Delete checklist"; $("edReset").classList.remove("sure");
  drawRows();
}
function drawRows() { $("edRows").innerHTML = ED.tasks.map((t, i) => `<div class="erow"><div class="en">${i + 1}</div>
  <div><input type="text" data-em="${i}" value="${esc(t.machine)}" placeholder="Machine (optional)"><textarea data-et="${i}" rows="3" placeholder="Task">${esc(t.task)}</textarea></div>
  <div class="eb"><button type="button" data-act="up" data-i="${i}" aria-label="Move up">↑</button><button type="button" data-act="down" data-i="${i}" aria-label="Move down">↓</button><button type="button" data-act="del" data-i="${i}" aria-label="Delete task">✕</button></div></div>`).join(""); }
function readEditor() { if (!ED) return;
  for (const [f, id] of [["name", "edName"], ["area", "edArea"], ["title", "edTitle"], ["doc", "edDoc"], ["page", "edPage"], ["owner", "edOwner"], ["dept", "edDept"]]) ED[f] = $(id).value.trim();
  ED.signoffs = $("edSign").value.split(",").map(x => x.trim()).filter(Boolean); ED.layout = $("edLayout").value; ED.header = $("edRed").checked ? "red" : "plain";
  ED.freq = isMonthlyLayout(ED.layout) ? "monthly" : "weekly";
  $("edRows").querySelectorAll("[data-em]").forEach(el => ED.tasks[+el.dataset.em].machine = el.value);
  $("edRows").querySelectorAll("[data-et]").forEach(el => { const t = ED.tasks[+el.dataset.et]; t.task = el.value; t.freq = ED.freq === "monthly" ? "Monthly" : "Weekly"; }); }

// For testing in a browser without Firebase
export const _test = { DEFAULTS, weeksOf, drawChecklist, buildReport, photoCache, setTemplates: l => templates = l, setKU: k => KU = k, setRP: r => RP = r };
