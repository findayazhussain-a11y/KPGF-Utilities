// KPGF Utilities - MTBF / MTTR calculation engine and Excel export.
// Pure functions only (no Firebase), so the same maths runs in the app and in tests.
//
// Rules used everywhere:
//  - Day D runs 07:00 D to 07:00 D+1.  Shift A 07-15, B 15-23, C 23-07 (next morning).
//  - Any time not covered by a logged event counts as RUNNING.
//  - A stop shorter than 30 minutes is saved as a "Minor" stop: listed, but its time counts as running
//    and it is not a breakdown in MTBF / MTTR.
//  - Breakdowns that touch each other (one shift after the next, or logged day by day) are ONE incident.
//  - When two logged events overlap, the one saved later wins for the overlapping time.
//  - MTBF = run hours / incidents.  MTTR = breakdown hours / incidents.  Availability = run hours / elapsed hours.

export const YEAR = 2026;
export const H = 3600000;
export const SHIFTS = [{ k: "A", from: 7, to: 15 }, { k: "B", from: 15, to: 23 }, { k: "C", from: 23, to: 31 }];
export const MINOR_MIN = 30;
export const T0 = new Date(YEAR, 0, 1, 7, 0).getTime();
export const T_END = new Date(YEAR + 1, 0, 1, 7, 0).getTime();
export const TYPES = { Breakdown: "Breakdown", Maintenance: "Maintenance", Minor: "Minor" };

const pad = n => String(n).padStart(2, "0");
export const ymd = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
export const parseDay = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const dayStart = s => { const d = parseDay(s); d.setHours(7, 0, 0, 0); return d.getTime(); };
export const shiftWin = (s, k) => { const sh = SHIFTS.find(x => x.k === k); const d = parseDay(s); return [new Date(d.getFullYear(), d.getMonth(), d.getDate(), sh.from).getTime(), new Date(d.getFullYear(), d.getMonth(), d.getDate(), sh.to).getTime()]; };
// production day + shift that a moment falls in
export function shiftOf(ms) { const d = new Date(ms); let day = new Date(d.getFullYear(), d.getMonth(), d.getDate()); const h = d.getHours() + d.getMinutes() / 60;
  if (h < 7) day = new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1);
  const rel = h < 7 ? h + 24 : h; const k = rel < 15 ? "A" : rel < 23 ? "B" : "C"; return { day: ymd(day), k }; }
export const fmtDT = ms => { const d = new Date(ms); return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); };
export const fmtHrs = h => h == null ? "—" : h >= 100 ? Math.round(h).toLocaleString("en-GB") : (Math.round(h * 10) / 10).toLocaleString("en-GB");
export const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/* ---------- starting equipment list ---------- */
export const DEFAULT_GROUPS = [
  { id: "amm", name: "Ammonia Compressors", short: "Ammonia", icon: "snow", assets: ["K20", "K30", "K40", "CR1", "CR2"] },
  { id: "ct", name: "Cooling Towers & Condensers", short: "Towers", icon: "fan", assets: ["Line 1 Cooling Tower", "Line 2 Cooling Tower", "Syrup Room Cooling Tower", "HP1 Cooling Tower", "HP 2 Cooling Tower", "Sistek Condenser", "C50 Condenser", "C60 Condenser"] },
  { id: "air", name: "Air Compressors", short: "Air", icon: "wind", assets: ["RS 39 Renner", "RS 40 Renner", "GA 55 Atlas Copco", "HP 1", "HP 2"] },
  { id: "blr", name: "Boiler", short: "Boiler", icon: "flame", assets: ["Boiler"] },
].map((g, gi) => ({ ...g, order: gi, assets: g.assets.map((n, i) => ({ id: slug(n), name: n, order: i })) }));

/* ---------- 2026 history entered on 13-Dec-2026 (from Afaq + KPGF checklists) ---------- */
const at = (m, d, h) => new Date(YEAR, m - 1, d, h, 0).getTime();
export const SEED_EVENTS = [
  { assets: ["k20"], type: "Breakdown", startMs: at(2, 10, 7), endMs: at(3, 10, 7), remarks: "Breakdown (cause not recorded)" },
  { assets: ["k20"], type: "Breakdown", startMs: at(8, 25, 7), endMs: at(10, 15, 23), remarks: "Fuse & base replacement - K20 operational again 15-10-2026" },
  { assets: ["hp-2-cooling-tower"], type: "Breakdown", startMs: at(10, 15, 15), endMs: at(10, 15, 23), remarks: "Breakdown in Shift B only" },
  { assets: ["hp-1", "hp-2"], type: "Breakdown", startMs: at(5, 15, 7), endMs: at(5, 19, 7), remarks: "Two different greases mixed - bearings choked" },
  { assets: ["hp-1"], type: "Maintenance", startMs: at(10, 10, 7), endMs: at(10, 12, 7), remarks: "8K annual maintenance by Trade Tech (due every 8,000 running hours)" },
  { assets: ["hp-2"], type: "Maintenance", startMs: at(12, 10, 7), endMs: at(12, 14, 7), remarks: "4K maintenance by Trade-Tact's" },
  { assets: ["ga-55-atlas-copco"], type: "Breakdown", startMs: at(7, 10, 7), endMs: at(8, 29, 7), remarks: "Breakdown (cause not recorded)" },
  { assets: ["boiler"], type: "Maintenance", startMs: at(11, 2, 7), endMs: at(11, 5, 7), remarks: "Boiler annual maintenance (burner electrodes, de-scaling, water & fire side cleaning)" },
  { assets: ["boiler"], type: "Breakdown", startMs: at(11, 11, 7), endMs: at(11, 11, 15), remarks: "Flame sensor plastic cover melted - burner backfire" },
].map((e, i) => ({ ...e, materials: [], ts: at(12, 13, 12) + i, by: "Afaq (2026 history)", uid: "seed", ongoing: false }));

/* ---------- timeline per asset ---------- */
function cut(segs, s, e) { const out = []; for (const g of segs) { if (g.e <= s || g.s >= e) { out.push(g); continue; } if (g.s < s) out.push({ ...g, e: s }); if (g.e > e) out.push({ ...g, s: e }); } return out; }
// events: [{assets:[id], type, startMs, endMs|null(ongoing), ts}] -> disjoint segments clipped to [T0, now]
export function timeline(events, aid, now) {
  let segs = [];
  for (const ev of events.filter(e => e.assets && e.assets.includes(aid)).sort((a, b) => (a.ts || 0) - (b.ts || 0))) {
    const s = Math.max(ev.startMs, T0), e = Math.min(ev.endMs == null ? now : ev.endMs, now);
    if (e <= s) continue;
    segs = cut(segs, s, e); segs.push({ s, e, type: ev.type, ev });
  }
  return segs.sort((a, b) => a.s - b.s);
}
// contiguous breakdown segments -> incidents
export function incidents(segs) { const out = [];
  for (const g of segs.filter(x => x.type === "Breakdown")) { const p = out[out.length - 1];
    if (p && g.s <= p.e + 60000) { p.e = Math.max(p.e, g.e); p.evs.push(g.ev); } else out.push({ s: g.s, e: g.e, evs: [g.ev] }); }
  return out; }
const ov = (s, e, a, b) => Math.max(0, Math.min(e, b) - Math.max(s, a));

export function metrics(segs, incs, from, to) {
  const hours = Math.max(0, to - from) / H; let bd = 0, pm = 0, minor = 0, minorN = 0, pmN = 0, lastPmEnd = -1;
  for (const g of segs) { const o = ov(g.s, g.e, from, to) / H; if (!o) continue;
    if (g.type === "Breakdown") bd += o; else if (g.type === "Maintenance") { pm += o; if (g.s > lastPmEnd + 60000) pmN++; lastPmEnd = g.e; } else if (g.type === "Minor") { minor += o; minorN++; } }
  const n = incs.filter(i => i.s < to && i.e > from).length, run = Math.max(0, hours - bd - pm);
  return { hours, run, bd, pm, minor, minorN, pmN, n, mtbf: n ? run / n : null, mttr: n ? bd / n : null, avail: hours ? run / hours : null };
}
export function flag(m, now0) {
  if (now0 && now0.type === "Breakdown") return { k: "down", t: "Down now" };
  if (m.n > 2) return { k: "crit", t: "Critical" };
  if (now0 && now0.type === "Maintenance") return { k: "pm", t: "In maintenance" };
  if (m.n > 0 || (m.avail != null && m.avail < 0.95)) return { k: "mon", t: "Monitor" };
  return { k: "ok", t: "Healthy" };
}
// one asset, everything the dashboard needs
export function assetReport(events, aid, from, to, now) {
  const segs = timeline(events, aid, now), incs = incidents(segs), m = metrics(segs, incs, from, to);
  const cur = segs.find(g => g.s <= now - 1 && g.e >= now - 1 && (g.ev.endMs == null || g.ev.endMs > now - 1)) || null;
  const last = incs[incs.length - 1], prev = incs[incs.length - 2];
  const streak = cur && cur.type === "Breakdown" ? 0 : (now - (last ? last.e : T0)) / H;
  const lastMtbf = last ? metrics(segs, incs, prev ? prev.e : T0, last.s).run : null;
  return { aid, segs, incs, m, cur, streak, lastMtbf, lastInc: last || null, flag: flag(m, cur) };
}
export function plantReport(groups, events, from, to, now) {
  const assets = []; const gr = groups.map(g => { const list = g.assets.filter(a => !a.retired).map(a => { const r = { ...assetReport(events, a.id, from, to, now), name: a.name, group: g }; assets.push(r); return r; });
    return { g, list, m: sum(list.map(r => r.m)) }; });
  return { groups: gr, assets, m: sum(assets.map(r => r.m)) };
}
function sum(ms) { const t = { hours: 0, run: 0, bd: 0, pm: 0, minor: 0, minorN: 0, pmN: 0, n: 0 };
  for (const m of ms) for (const k in t) t[k] += m[k];
  t.mtbf = t.n ? t.run / t.n : null; t.mttr = t.n ? t.bd / t.n : null; t.avail = t.hours ? t.run / t.hours : null; return t; }

// month by month (plant total and per asset), for trend charts
export function monthly(groups, events, now) {
  const out = []; const segsOf = {}; const all = groups.flatMap(g => g.assets.filter(a => !a.retired));
  for (const a of all) { const s = timeline(events, a.id, now); segsOf[a.id] = { s, i: incidents(s) }; }
  for (let mo = 0; mo < 12; mo++) { const f = new Date(YEAR, mo, 1, 7).getTime(), t = Math.min(new Date(YEAR, mo + 1, 1, 7).getTime(), now);
    if (f >= now) break;
    const per = all.map(a => metrics(segsOf[a.id].s, segsOf[a.id].i.filter(i => i.s >= f && i.s < t), f, t));
    out.push({ mo, label: new Date(YEAR, mo, 1).toLocaleDateString("en-GB", { month: "short" }), m: sum(per) }); }
  return out;
}
// worst state per day per asset, for the year strip: 0 run, 1 minor, 2 maintenance, 3 breakdown, -1 future
export function dayStrip(segs, now) { const out = [];
  for (let t = T0; t < T_END; t += 24 * H) { if (t >= now) { out.push(-1); continue; } let w = 0;
    for (const g of segs) { if (g.e <= t || g.s >= t + 24 * H) continue; w = Math.max(w, g.type === "Breakdown" ? 3 : g.type === "Maintenance" ? 2 : 1); }
    out.push(w); }
  return out; }

/* ---------- Excel export: same layout as the 2026 workbook ---------- */
const XC = { MAROON: "FF7A0019", DARK: "FF1E1E1E", WHITE: "FFFFFFFF", GREY: "FFF2F2F2", SILVER: "FFBFBFBF", TINT: "FFF3E0E4", TOTAL: "FFD9D9D9", INPUT: "FFFFF8E7", GOLD: "FFFCE8B2", MUTE: "FF595959" };
const XF = (o = {}) => ({ name: "Arial", size: 9, ...o });
const fillX = c => ({ type: "pattern", pattern: "solid", fgColor: { argb: c } });
const bor = { style: "thin", color: { argb: XC.SILVER } }; const BOX = { top: bor, left: bor, bottom: bor, right: bor };
const CEN = { horizontal: "center", vertical: "middle", wrapText: true }, LFT = { horizontal: "left", vertical: "middle", wrapText: true };
const FIELDS = ["STATUS", "PRE-EVENT RUN (HRS)", "DOWNTIME (HRS)", "SHIFT RUN (HRS)", "SHIFT BD DOWNTIME (HRS)", "CUMULATIVE BD DOWNTIME (HRS)", "PM DOWNTIME (HRS)", "INCIDENT (1=NEW)", "CYCLE MTBF (HRS)", "ACTIVE STREAK (HRS)", "REMARKS & FAULT LOG"];
const INPUTS = new Set([0, 1, 2, 10]); const BW = 11, FIRST = 5;
export function colL(n) { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
const r1 = x => Math.round(x * 100) / 100;
// ExcelJS stores Dates as UTC; shift so Excel shows plant local time
const xd = ms => { const d = new Date(ms); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes())); };
const matTxt = e => (e.materials || []).filter(m => m.code || m.desc).map(m => `SAP ${m.code || "-"}${m.desc ? " " + m.desc : ""}${m.qty ? " x" + m.qty + (m.unit ? " " + m.unit : "") : ""}`).join("; ");

// what one shift row looks like for one asset
function shiftCell(segs, ws, we, now) {
  if (ws >= now) return null;
  const inS = segs.filter(g => g.e > ws && g.s < we); let bd = 0, pm = 0, fb = null, fp = null; const rem = [];
  for (const g of inS) { const o = ov(g.s, g.e, ws, we) / H; if (g.type === "Breakdown") { bd += o; if (fb == null) fb = Math.max(g.s, ws); } else if (g.type === "Maintenance") { pm += o; if (fp == null) fp = Math.max(g.s, ws); } else if (g.type === "Minor") rem.push(`Minor stop ${Math.round((g.e - g.s) / 60000)} min${g.ev.remarks ? ": " + g.ev.remarks : ""}`); }
  for (const g of inS) if (g.ev.startMs >= ws && g.ev.startMs < we && g.type !== "Minor") { const mt = matTxt(g.ev); rem.unshift(`${g.type}: ${g.ev.remarks || ""}${mt ? " | " + mt : ""}`); }
  let st = "Running", pre = null, dt = null;
  if (bd > 0) { st = "Breakdown"; pre = (fb - ws) / H; dt = bd; if (pm > 0) rem.push(`Also ${r1(pm)} h maintenance in this shift`); }
  else if (pm > 0) { st = "Maintenance"; pre = (fp - ws) / H; dt = pm; }
  const shiftLen = (we - ws) / H;
  if (pre != null && Math.abs(pre + dt - shiftLen) < 1e-6) dt = null;   // runs to end of shift: leave Downtime blank
  if (pre === 0) pre = null;
  return { st, pre: pre == null ? null : r1(pre), dt: dt == null ? null : r1(dt), rem: [...new Set(rem)].join(" / ") };
}

const sheetName = (g, kind) => ((g.short || g.name).replace(/[\\/?*\[\]:']/g, " ").slice(0, 30 - kind.length).trim() + " " + kind);
export async function buildWorkbook(ExcelJS, groups, events, now, opts = {}) {
  const wb = new ExcelJS.Workbook(); wb.creator = "KPGF Utilities app"; wb.calcProperties.fullCalcOnLoad = true;
  const G = groups.map(g => ({ ...g, assets: g.assets.filter(a => !a.retired) })).filter(g => g.assets.length);
  const NA = G.reduce((n, g) => n + g.assets.length, 0); const DAYS = Math.round((T_END - T0) / (24 * H)); const LAST = FIRST + DAYS * 3 - 1;
  const asOf = shiftOf(now - 1); const asOfTxt = `${parseDay(asOf.day).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })} Shift ${asOf.k}`;
  const tick = opts.onProgress || (() => {});
  const curEnd = shiftWin(asOf.day, asOf.k)[1];
  // Operator column = whoever logged something for that group in that shift (first one wins)
  const opAt = new Map();
  for (const e of [...(opts.logs || [])].sort((a, b) => (a.ts || 0) - (b.ts || 0))) { if (!e.by || e.uid === "seed" || /history/i.test(e.by)) continue;
    const so = shiftOf(e.startMs), w0 = shiftWin(so.day, so.k)[0];
    for (const g of G) if (g.assets.some(a => (e.assets || []).includes(a.id)) && !opAt.has(g.id + "|" + w0)) opAt.set(g.id + "|" + w0, e.by); }
  const title = (ws, t, sub, width) => { ws.mergeCells(1, 1, 1, width); ws.mergeCells(2, 1, 2, width);
    const a = ws.getCell(1, 1); a.value = t; a.font = XF({ size: 15, bold: true, color: { argb: XC.WHITE } }); a.fill = fillX(XC.MAROON); a.alignment = LFT;
    const b = ws.getCell(2, 1); b.value = sub; b.font = XF({ italic: true, color: { argb: XC.WHITE } }); b.fill = fillX(XC.DARK); b.alignment = LFT;
    ws.getRow(1).height = 30; ws.getRow(2).height = 18; };
  const hdr = (c, t, bg = XC.MAROON, fg = XC.WHITE, size = 9) => { if (t != null) c.value = t; c.font = XF({ size, bold: true, color: { argb: fg } }); c.fill = fillX(bg); c.alignment = CEN; c.border = BOX; };

  /* logs */
  for (const g of G) {
    const ws = wb.addWorksheet(sheetName(g, "Log"), { views: [{ state: "frozen", xSplit: 3, ySplit: 4, showGridLines: false }] }); g.log = ws.name;
    const width = 3 + g.assets.length * BW;
    title(ws, `${g.name.toUpperCase()} — 24/7 SHIFT LOG (${YEAR})`, `Coverage 01-Jan-${YEAR} to 31-Dec-${YEAR} | Shift A 07:00–15:00 | B 15:00–23:00 | C 23:00–07:00 | 8 hrs/shift | Exported from the KPGF Utilities app, data up to ${asOfTxt}. Cream cells are inputs; blank Downtime = rest of the shift.`, width);
    ["LOG DATE", "SHIFT", "OPERATOR"].forEach((t, i) => { ws.mergeCells(3, i + 1, 4, i + 1); hdr(ws.getCell(3, i + 1), t, XC.DARK); });
    g.cols = {};
    g.assets.forEach((a, b) => { const s = 4 + b * BW; ws.mergeCells(3, s, 3, s + BW - 1); hdr(ws.getCell(3, s), "UNIT: " + a.name.toUpperCase(), XC.MAROON, XC.WHITE, 10);
      for (let k = 0; k < BW; k++) { hdr(ws.getCell(4, s + k), FIELDS[k], INPUTS.has(k) ? XC.TINT : XC.DARK, INPUTS.has(k) ? XC.MAROON : XC.WHITE, 8); ws.getColumn(s + k).width = k === 10 ? 34 : 10.5; }
      g.cols[a.id] = Array.from({ length: BW }, (_, k) => colL(s + k)); });
    ws.getColumn(1).width = 11; ws.getColumn(2).width = 7; ws.getColumn(3).width = 11; ws.getRow(4).height = 46;
    const segsOf = {}; for (const a of g.assets) segsOf[a.id] = timeline(events, a.id, curEnd);
    for (let d = 0; d < DAYS; d++) {
      const day = new Date(YEAR, 0, 1 + d), dStr = ymd(day);
      for (let si = 0; si < 3; si++) {
        const r = FIRST + d * 3 + si, row = ws.getRow(r), band = d % 2 ? XC.GREY : XC.WHITE;
        const c1 = row.getCell(1); c1.value = xd(day.getTime()); c1.numFmt = "dd-mmm-yy"; c1.font = XF(); c1.alignment = CEN; c1.border = BOX; c1.fill = fillX(band);
        const c2 = row.getCell(2); c2.value = "Shift " + SHIFTS[si].k; c2.font = XF(); c2.alignment = CEN; c2.border = BOX; c2.fill = fillX(band);
        const c3 = row.getCell(3); c3.value = opAt.get(g.id + "|" + shiftWin(dStr, SHIFTS[si].k)[0]) || null; c3.fill = fillX(XC.INPUT); c3.border = BOX; c3.font = XF(); c3.alignment = CEN;
        const [wsMs, weMs] = shiftWin(dStr, SHIFTS[si].k);
        g.assets.forEach((a, b) => {
          const [S, E, F, RUN, BD, CUM, PM, INC, CYC, STK, REM] = g.cols[a.id], p = r - 1, base = 4 + b * BW;
          const sc = shiftCell(segsOf[a.id], wsMs, weMs, now);
          const dur = `IF(${F}${r}="",8-N(${E}${r}),N(${F}${r}))`;
          const v = [sc ? sc.st : null, sc ? sc.pre : null, sc ? sc.dt : null,
            { formula: `IF(${S}${r}="","",IF(${S}${r}="Running",8,N(${E}${r})+MAX(0,8-N(${E}${r})-${dur})))` },
            { formula: `IF(${S}${r}="Breakdown",${dur},0)` },
            { formula: r === FIRST ? `IF(${S}${r}="Breakdown",${dur},0)` : `IF(${S}${r}="Breakdown",IF(${S}${p}="Breakdown",N(${CUM}${p})+${dur},${dur}),0)` },
            { formula: `IF(${S}${r}="Maintenance",${dur},0)` },
            { formula: r === FIRST ? `IF(${S}${r}="Breakdown",1,0)` : `IF(${S}${r}="Breakdown",IF(${S}${p}="Breakdown",0,1),0)` },
            { formula: r === FIRST ? `IF(${S}${r}="Breakdown",N(${E}${r}),"")` : `IF(${S}${r}="Breakdown",IF(${S}${p}="Breakdown","",N(${STK}${p})+N(${E}${r})),"")` },
            { formula: r === FIRST ? `IF(${S}${r}="","",IF(${S}${r}="Running",8,IF(${S}${r}="Breakdown",MAX(0,8-N(${E}${r})-${dur}),N(${E}${r})+MAX(0,8-N(${E}${r})-${dur}))))`
              : `IF(${S}${r}="","",IF(${S}${r}="Running",N(${STK}${p})+8,IF(${S}${r}="Breakdown",MAX(0,8-N(${E}${r})-${dur}),N(${STK}${p})+N(${E}${r})+MAX(0,8-N(${E}${r})-${dur}))))` },
            sc && sc.rem ? sc.rem : null];
          for (let k = 0; k < BW; k++) { const c = row.getCell(base + k); c.value = v[k]; c.border = BOX;
            c.fill = fillX(INPUTS.has(k) ? XC.INPUT : band); c.font = XF(INPUTS.has(k) ? {} : { color: { argb: XC.MUTE } }); c.alignment = k === 10 ? LFT : CEN;
            if (k >= 1 && k <= 9 && k !== 7) c.numFmt = "0.0"; }
        });
      }
      if (d % 30 === 0) await tick(`${g.name}: ${Math.round(d / DAYS * 100)}%`);
    }
    for (const a of g.assets) { const S = g.cols[a.id][0], ref = `${S}${FIRST}:${S}${LAST}`;
      ws.dataValidations.add(ref, { type: "list", allowBlank: true, formulae: ['"Running,Breakdown,Maintenance"'] });
      ws.addConditionalFormatting({ ref, rules: [
        { type: "cellIs", operator: "equal", formulae: ['"Breakdown"'], priority: 1, style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: XC.MAROON } }, font: { bold: true, color: { argb: XC.WHITE } } } },
        { type: "cellIs", operator: "equal", formulae: ['"Maintenance"'], priority: 2, style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: XC.GOLD } }, font: { bold: true } } }] }); }
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: LAST, column: width } };
  }

  /* group dashboards */
  const SC = ["Equipment Asset", "Total Shifts", "Available (hrs)", "Run Shifts", "Run Hours (hrs)", "Breakdown Shifts", "Breakdown Incidents", "Breakdown Downtime (hrs)", "PM Shifts", "PM Downtime (hrs)", "Last Failure MTBF (hrs)", "Active Streak (hrs)", "Overall MTBF (hrs)", "MTTR (hrs)", "PM Rate (MTBM, hrs)", "Availability (%)", "Reliability Index"];
  const FMT = { 2: "#,##0", 3: "#,##0", 4: "#,##0", 5: "#,##0.0", 6: "#,##0", 7: "#,##0", 8: "#,##0.0", 9: "#,##0", 10: "#,##0.0", 11: "#,##0.0", 12: "#,##0.0", 13: "#,##0.0", 14: "#,##0.0", 15: "#,##0.0", 16: "0.0%" };
  const idx = r => ({ formula: `IF(B${r}=0,"Awaiting data",IF(G${r}>2,"Critical attention",IF(G${r}>0,"Monitored","Optimal")))` });
  const derived = (ws, r) => { ws.getCell("M" + r).value = { formula: `IF(G${r}>0,ROUND(E${r}/G${r},1),E${r})` }; ws.getCell("N" + r).value = { formula: `IF(G${r}>0,ROUND(H${r}/G${r},1),0)` };
    ws.getCell("O" + r).value = { formula: `IF(I${r}>0,ROUND(E${r}/I${r},1),"No PM")` }; ws.getCell("P" + r).value = { formula: `IF(C${r}>0,E${r}/C${r},0)` }; };
  const styleRow = (ws, r, total) => { for (let c = 1; c <= 17; c++) { const x = ws.getCell(r, c); x.border = BOX; x.alignment = c === 1 ? LFT : CEN; if (FMT[c]) x.numFmt = FMT[c];
    x.font = XF({ bold: total || c === 1 }); x.fill = fillX(total ? XC.TOTAL : r % 2 ? XC.GREY : XC.WHITE); } };
  const kpis = (ws, tot) => { [["A", "C", "TOTAL RUN HOURS", `TEXT(E${tot},"#,##0.0")&" hrs"`, "Operating hours across all units"], ["D", "G", "OVERALL MTBF", `TEXT(M${tot},"#,##0.0")&" hrs"`, "Run hours ÷ breakdown incidents"],
    ["H", "K", "OVERALL MTTR", `TEXT(N${tot},"#,##0.0")&" hrs"`, "Breakdown downtime ÷ breakdown incidents"], ["L", "Q", "AVAILABILITY", `TEXT(P${tot},"0.0%")`, "Run hours ÷ logged hours | Target ≥ 95.0%"]]
    .forEach(([a, b, t, f, s]) => { for (const rr of [4, 5, 6]) ws.mergeCells(`${a}${rr}:${b}${rr}`); hdr(ws.getCell(a + 4), t, XC.DARK);
      const c = ws.getCell(a + 5); c.value = { formula: f }; c.font = XF({ size: 20, bold: true, color: { argb: XC.MAROON } }); c.alignment = CEN;
      const d = ws.getCell(a + 6); d.value = s; d.font = XF({ size: 8, italic: true, color: { argb: XC.MUTE } }); d.alignment = CEN; }); ws.getRow(5).height = 34; };
  const idxCF = (ws, ref) => ws.addConditionalFormatting({ ref, rules: [
    { type: "containsText", operator: "containsText", text: "Critical", priority: 1, style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: XC.MAROON } }, font: { bold: true, color: { argb: XC.WHITE } } } },
    { type: "containsText", operator: "containsText", text: "Monitored", priority: 2, style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: XC.GOLD } }, font: { bold: true } } }] });
  const OPS = opts.operators && opts.operators.length ? opts.operators : [];
  for (const g of G) {
    const ws = wb.addWorksheet(sheetName(g, "Dashboard"), { views: [{ state: "frozen", ySplit: 9, showGridLines: false }] }); g.dash = ws.name; const L = `'${g.log}'!`;
    title(ws, `${g.name.toUpperCase()} — RELIABILITY, MTBF & MTTR DASHBOARD`, `Full year ${YEAR} | 8 hrs/shift | Data up to ${asOfTxt} | Flags: Optimal = 0 failures, Monitored = 1–2, Critical = 3+`, 17);
    const first = 10, tot = first + g.assets.length; kpis(ws, tot);
    ws.mergeCells("A8:Q8"); hdr(ws.getCell("A8"), "ASSET RELIABILITY SCORECARD", XC.TINT, XC.MAROON, 10);
    SC.forEach((h, i) => hdr(ws.getCell(9, i + 1), h)); ws.getRow(9).height = 40;
    const rng = col => `${L}$${col}$${FIRST}:$${col}$${LAST}`;
    g.assets.forEach((a, i) => { const r = first + i, [S, , , RUN, BD, , PM, INC, CYC, STK] = g.cols[a.id];
      const set = (c, f) => ws.getCell(c + r).value = { formula: f };
      ws.getCell("A" + r).value = a.name; set("B", `D${r}+F${r}+I${r}`); set("C", `B${r}*8`); set("D", `COUNTIF(${rng(S)},"Running")`); set("E", `SUM(${rng(RUN)})`);
      set("F", `COUNTIF(${rng(S)},"Breakdown")`); set("G", `SUM(${rng(INC)})`); set("H", `SUM(${rng(BD)})`); set("I", `COUNTIF(${rng(S)},"Maintenance")`); set("J", `SUM(${rng(PM)})`);
      set("K", `IF(G${r}>0,IFERROR(LOOKUP(2,1/(${rng(INC)}=1),${rng(CYC)}),0),"No failures")`); set("L", `IF(B${r}=0,0,IFERROR(LOOKUP(2,1/(${rng(STK)}<>""),${rng(STK)}),0))`);
      derived(ws, r); ws.getCell("Q" + r).value = idx(r); styleRow(ws, r, false); });
    ws.getCell("A" + tot).value = "FLEET TOTAL"; for (const c of "BCDEFGHIJ") ws.getCell(c + tot).value = { formula: `SUM(${c}${first}:${c}${tot - 1})` };
    ws.getCell("K" + tot).value = "—"; ws.getCell("L" + tot).value = { formula: `ROUND(AVERAGE(L${first}:L${tot - 1}),1)` }; derived(ws, tot); ws.getCell("Q" + tot).value = idx(tot); styleRow(ws, tot, true);
    idxCF(ws, `Q${first}:Q${tot}`);
    // operator audit (all units in this log)
    const o0 = tot + 2; ws.mergeCells(`A${o0}:G${o0}`); hdr(ws.getCell("A" + o0), "OPERATOR SHIFT SUPERVISION AUDIT (all units in this log)", XC.TINT, XC.MAROON, 10);
    ["Operator", "Shifts on Duty", "Unit-Shifts Monitored", "Run Hours (hrs)", "New Breakdowns Logged", "PMs Handled", "Uptime on Duty (%)"].forEach((h, i) => hdr(ws.getCell(o0 + 1, i + 1), h));
    const C = rng("C");
    OPS.forEach((op, j) => { const r = o0 + 2 + j; ws.getCell("A" + r).value = op;
      ws.getCell("B" + r).value = { formula: `COUNTIF(${C},A${r})` };
      ws.getCell("C" + r).value = { formula: g.assets.map(a => `COUNTIFS(${C},A${r},${rng(g.cols[a.id][0])},"<>")`).join("+") };
      ws.getCell("D" + r).value = { formula: g.assets.map(a => `SUMIFS(${rng(g.cols[a.id][3])},${C},A${r})`).join("+") };
      ws.getCell("E" + r).value = { formula: g.assets.map(a => `SUMIFS(${rng(g.cols[a.id][7])},${C},A${r})`).join("+") };
      ws.getCell("F" + r).value = { formula: g.assets.map(a => `COUNTIFS(${C},A${r},${rng(g.cols[a.id][0])},"Maintenance")`).join("+") };
      ws.getCell("G" + r).value = { formula: `IF(C${r}>0,D${r}/(C${r}*8),0)` };
      for (let c = 1; c <= 7; c++) { const x = ws.getCell(r, c); x.border = BOX; x.font = XF({ bold: c === 1 }); x.alignment = c === 1 ? LFT : CEN; x.numFmt = c === 7 ? "0.0%" : "#,##0"; } });
    g.opFirst = o0 + 2; g.first = first;
    ws.getColumn(1).width = 26; for (let c = 2; c <= 17; c++) ws.getColumn(c).width = 12; ws.getColumn(17).width = 18;
  }

  /* master */
  const m = wb.addWorksheet("Master Plant Dashboard", { views: [{ state: "frozen", ySplit: 9, showGridLines: false }], properties: { tabColor: { argb: XC.MAROON } } });
  title(m, "INTEGRATED UTILITY COMMAND CENTER — KPGF RELIABILITY (MTBF & MTTR)", `${NA} critical assets in ${G.length} groups | Full year ${YEAR} | Data up to ${asOfTxt} | Exported ${new Date(now).toLocaleString("en-GB")}`, 17);
  m.mergeCells("A8:Q8"); hdr(m.getCell("A8"), `ENTERPRISE ASSET RELIABILITY SCORECARD (${NA} UNITS)`, XC.TINT, XC.MAROON, 10);
  SC.forEach((h, i) => hdr(m.getCell(9, i + 1), h)); m.getRow(9).height = 40;
  let r = 10; const assetRows = [], subRows = [];
  for (const g of G) { m.mergeCells(`A${r}:Q${r}`); hdr(m.getCell("A" + r), g.name.toUpperCase(), XC.DARK, XC.WHITE, 9); r++; const s = r;
    g.assets.forEach((a, i) => { m.getCell("A" + r).value = a.name; for (const c of "BCDEFGHIJKLMNOPQ") m.getCell(c + r).value = { formula: `'${g.dash}'!${c}${g.first + i}` }; styleRow(m, r, false); assetRows.push(r); r++; });
    m.getCell("A" + r).value = "Subtotal: " + g.name; for (const c of "BCDEFGHIJ") m.getCell(c + r).value = { formula: `SUM(${c}${s}:${c}${r - 1})` };
    m.getCell("K" + r).value = "—"; m.getCell("L" + r).value = { formula: `ROUND(AVERAGE(L${s}:L${r - 1}),1)` }; derived(m, r); m.getCell("Q" + r).value = idx(r); styleRow(m, r, true); subRows.push(r); r++; }
  r++; const GT = r; m.getCell("A" + GT).value = `GRAND TOTAL: ENTIRE PLANT (${NA} ASSETS)`;
  for (const c of "BCDEFGHIJ") m.getCell(c + GT).value = { formula: subRows.map(x => c + x).join("+") };
  m.getCell("K" + GT).value = "—"; m.getCell("L" + GT).value = { formula: `ROUND(AVERAGE(${assetRows.map(x => "L" + x).join(",")}),1)` }; derived(m, GT); m.getCell("Q" + GT).value = "Target ≥ 95.0%";
  styleRow(m, GT, true); for (let c = 1; c <= 17; c++) { m.getCell(GT, c).fill = fillX(XC.MAROON); m.getCell(GT, c).font = XF({ size: 10, bold: true, color: { argb: XC.WHITE } }); }
  kpis(m, GT); idxCF(m, `Q11:Q${GT - 1}`);
  if (OPS.length) { const o0 = GT + 2; m.mergeCells(`A${o0}:G${o0}`); hdr(m.getCell("A" + o0), "PLANT OPERATOR SUPERVISION AUDIT (all logs)", XC.TINT, XC.MAROON, 10);
    ["Operator", "Shifts on Duty (all logs)", "Unit-Shifts Monitored", "Run Hours (hrs)", "New Breakdowns Logged", "PMs Handled", "Uptime on Duty (%)"].forEach((h, i) => hdr(m.getCell(o0 + 1, i + 1), h));
    OPS.forEach((op, j) => { const rr = o0 + 2 + j; m.getCell("A" + rr).value = op; for (const c of "BCDEF") m.getCell(c + rr).value = { formula: G.map(g => `'${g.dash}'!${c}${g.opFirst + j}`).join("+") };
      m.getCell("G" + rr).value = { formula: `IF(C${rr}>0,D${rr}/(C${rr}*8),0)` };
      for (let c = 1; c <= 7; c++) { const x = m.getCell(rr, c); x.border = BOX; x.font = XF({ bold: c === 1 }); x.alignment = c === 1 ? LFT : CEN; x.numFmt = c === 7 ? "0.0%" : "#,##0"; } }); }
  m.getColumn(1).width = 34; for (let c = 2; c <= 17; c++) m.getColumn(c).width = 12; m.getColumn(17).width = 18;

  /* event register: every logged event, with materials */
  const ev = wb.addWorksheet("Event Register", { views: [{ state: "frozen", ySplit: 4, showGridLines: false }] });
  title(ev, `EVENT REGISTER — BREAKDOWNS, MAINTENANCE & MINOR STOPS (${YEAR})`, `Every event logged in the app, in time order. Minor stops (< ${MINOR_MIN} min) are listed but count as running. Data up to ${asOfTxt}.`, 13);
  const EH = ["#", "Group", "Asset(s)", "Type", "Start", "End", "Duration (hrs)", "Start shift", "Remarks / Cause", "Materials used (SAP code – description – qty)", "Logged by", "Logged on", "Status"];
  EH.forEach((h, i) => hdr(ev.getCell(4, i + 1), h));
  const nameOf = {}, grpOf = {}; for (const g of groups) for (const a of g.assets) { nameOf[a.id] = a.name; grpOf[a.id] = g.name; }
  [...events].sort((a, b) => a.startMs - b.startMs).forEach((e, j) => { const rr = 5 + j, so = shiftOf(e.startMs), end = e.endMs == null ? null : e.endMs;
    const vals = [j + 1, [...new Set(e.assets.map(a => grpOf[a] || ""))].join(", "), e.assets.map(a => nameOf[a] || a).join(", "), e.type === "Minor" ? "Minor stop" : e.type,
      xd(e.startMs), end ? xd(end) : null, end ? { formula: `(F${rr}-E${rr})*24` } : { formula: `(NOW()-E${rr})*24`, result: (now - e.startMs) / H }, `${so.day} ${so.k}`,
      e.remarks || "", matTxt(e), e.by || "", e.ts ? xd(e.ts) : null, end == null ? "Ongoing" : end > now ? "Planned / in progress" : "Closed"];
    vals.forEach((v, i) => { const c = ev.getCell(rr, i + 1); c.value = v; c.border = BOX; c.font = XF(i === 3 && e.type === "Breakdown" ? { bold: true, color: { argb: XC.MAROON } } : {});
      c.alignment = [1, 2, 8, 9].includes(i) ? LFT : CEN; c.fill = fillX(j % 2 ? XC.GREY : XC.WHITE); });
    ev.getCell(rr, 5).numFmt = ev.getCell(rr, 6).numFmt = ev.getCell(rr, 12).numFmt = "dd-mmm-yy hh:mm"; ev.getCell(rr, 7).numFmt = "#,##0.0"; });
  [4, 22, 24, 12, 15, 15, 10, 11, 46, 46, 18, 15, 16].forEach((w, i) => ev.getColumn(i + 1).width = w);

  // sheet order: master, register, then dashboard + log per group
  const order = ["Master Plant Dashboard", "Event Register", ...G.flatMap(g => [g.dash, g.log])];
  wb.eachSheet(w => { w.orderNo = order.indexOf(w.name); });
  return wb;
}
