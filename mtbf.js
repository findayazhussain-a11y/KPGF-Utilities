// KPGF Utilities - MTBF / MTTR module: dashboard, log entry, entries list, setup, Excel export.
// Loaded by index.html after sign-in. Same Firebase app and admins as Leak Hunt and Checklists.
import { collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where, onSnapshot, writeBatch } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import * as C from "./mtcore.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = n => String(n).padStart(2, "0");
const DAY = 24 * C.H, KEEP_OP = 30;
const NOW = () => Date.now();
const pct = v => v == null ? "—" : (Math.round(v * 1000) / 10).toFixed(1) + "%";
const hrs = v => v == null ? "—" : C.fmtHrs(v);
const dur = ms => { const m = Math.round(ms / 60000); if (m < 60) return m + " min"; const h = Math.floor(m / 60), r = m % 60; if (h < 48) return h + " h" + (r ? " " + r + " min" : ""); return (Math.round(m / 60 / 24 * 10) / 10) + " days"; };
const dLong = s => C.parseDay(s).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const dtLong = ms => { const d = new Date(ms); return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + ", " + pad(d.getHours()) + ":" + pad(d.getMinutes()); };
const prodToday = () => C.shiftOf(NOW()).day;
const addDays = (s, n) => C.ymd(new Date(C.parseDay(s).getFullYear(), C.parseDay(s).getMonth(), C.parseDay(s).getDate() + n));
const cutoffMs = () => C.dayStart(addDays(prodToday(), -KEEP_OP));
const toLocalInput = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fromLocalInput = s => { if (!s) return null; const [a, b] = s.split("T"); const [y, m, d] = a.split("-").map(Number); const [h, mi] = (b || "0:0").split(":").map(Number); return new Date(y, m - 1, d, h, mi).getTime(); };
const timeOnDay = (day, t) => { const [h, m] = t.split(":").map(Number); const d = C.parseDay(day); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + (h < 7 ? 1 : 0), h, m).getTime(); };
const SV = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;

let K = null, groups = C.DEFAULT_GROUPS, events = [], runs = [], unE = null, unC = null, unR = null, vNow = "", secNow = "", built = false, redraw = null;
const st = { per: "ytd", from: "", to: "", grp: "", lper: "30", lasset: "", ltype: "" };
const fm = { sel: new Set(), gtab: "", type: "", mode: "day", date: "", per: new Set(["day"]), t1: "", t2: "", ong: false, rf: "", rt: "", xf: "", xt: "", mats: [], edit: null };

/* ================= lifecycle ================= */
export function start(ctx) {
  K = ctx; if (!built) { build(); built = true; }
  $("tMtA").hidden = !K.isAdmin; $("mtEMode").hidden = !K.isAdmin;
  unC && unC(); unC = onSnapshot(doc(K.db, "mt_config", "assets"), s => { const g = s.exists() && s.data().groups; groups = (g && g.length ? g : C.DEFAULT_GROUPS); refresh(); }, () => refresh());
  unE && unE(); unE = onSnapshot(collection(K.db, "mt_events"), s => { events = s.docs.map(d => ({ id: d.id, ...d.data() })); refresh(); }, e => console.error(e));
  unR && unR(); unR = onSnapshot(query(collection(K.db, "mt_runs"), where("startMs", ">=", NOW() - 40 * DAY)), s => { runs = s.docs.map(d => ({ id: d.id, run: true, ...d.data() })); if (secNow === "pMtL") drawList(); }, () => {});
  clearInterval(redraw); redraw = setInterval(() => { if (vNow === "mtbf" && secNow === "pMtD" && !document.hidden) drawDash(); summary(); }, 5 * 60000);
}
export function stop() { for (const u of [unE, unC, unR]) u && u(); unE = unC = unR = null; clearInterval(redraw); }
export function onView(v, sec) { vNow = v; secNow = sec || "";
  if (v !== "mtbf") return;
  if (sec === "pMtD") drawDash(); if (sec === "pMtE") drawForm(); if (sec === "pMtL") drawList(); if (sec === "pMtA") drawSetup(); }
let rt = null;
function refresh() { clearTimeout(rt); rt = setTimeout(() => { summary(); if (vNow === "mtbf") onView(vNow, secNow); }, 60); }
const allAssets = () => groups.flatMap(g => g.assets.map(a => ({ ...a, g })));
const nameOf = id => { const a = allAssets().find(x => x.id === id); return a ? a.name : id; };
const canEdit = e => K.isAdmin || (e.uid === K.user.uid && e.startMs >= cutoffMs() - 0);
function summary() { const now = NOW(); const P = C.plantReport(groups, events, C.T0, now, now);
  window.KU_MT = { down: P.assets.filter(a => a.flag.k === "down").length, avail: pct(P.m.avail) }; K && K.nav.home && K.nav.home(); }

function build() {
  // dashboard controls
  $("mtPer").onclick = e => { const b = e.target.closest("[data-p]"); if (!b) return; st.per = b.dataset.p; for (const x of $("mtPer").children) x.setAttribute("aria-pressed", x === b);
    $("mtCust").hidden = st.per !== "custom"; if (st.per === "custom" && !st.from) { st.from = C.ymd(new Date(C.YEAR, 0, 1)); st.to = prodToday(); $("mtFrom").value = st.from; $("mtTo").value = st.to; } drawDash(); };
  $("mtFrom").onchange = () => { st.from = $("mtFrom").value; drawDash(); }; $("mtTo").onchange = () => { st.to = $("mtTo").value; drawDash(); };
  $("mtGrp").onclick = e => { const b = e.target.closest("[data-g]"); if (!b) return; st.grp = b.dataset.g; drawDash(); };
  for (const id of ["mtAttn", "mtBoard", "mtAvail", "mtPareto"]) $(id).addEventListener("click", e => { const b = e.target.closest("[data-a]"); if (b) openAsset(b.dataset.a); });
  $("mtXls").onclick = exportXlsx;
  $("mtDlgX").onclick = () => $("mtDlg").close(); $("mtDlg").addEventListener("click", e => { if (e.target === $("mtDlg")) $("mtDlg").close(); });
  $("mtDlgB").addEventListener("click", e => { const b = e.target.closest("[data-logfor]"); if (!b) return; $("mtDlg").close(); resetForm(); fm.sel = new Set([b.dataset.logfor]); fm.gtab = (allAssets().find(a => a.id === b.dataset.logfor) || {}).g?.id || ""; K.nav.go("mtbf", "pMtE"); });
  // form
  $("mtEGrp").onclick = e => { const b = e.target.closest("[data-g]"); if (!b) return; fm.gtab = b.dataset.g; drawForm(); };
  $("mtEAssets").onclick = e => { const b = e.target.closest("[data-a]"); if (!b) return; const a = b.dataset.a;
    if (a === "__all") { const ids = curGroup().assets.filter(x => !x.retired).map(x => x.id); const all = ids.every(i => fm.sel.has(i)); ids.forEach(i => all ? fm.sel.delete(i) : fm.sel.add(i)); }
    else fm.sel.has(a) ? fm.sel.delete(a) : fm.sel.add(a); drawForm(); };
  $("mtEType").onclick = e => { const b = e.target.closest("[data-t]"); if (!b) return; fm.type = b.dataset.t; if (fm.type === "Running") fm.ong = false; drawForm(); };
  $("mtEMode").onclick = e => { const b = e.target.closest("[data-m]"); if (!b) return; fm.mode = b.dataset.m; if (fm.mode === "range" && fm.per.has("custom")) fm.per = new Set(["day"]);
    if (fm.mode === "range" && !fm.rf) { fm.rf = addDays(prodToday(), -6); fm.rt = prodToday(); } if (fm.mode === "exact" && !fm.xf) { fm.xf = toLocalInput(NOW() - C.H); fm.xt = toLocalInput(NOW()); } drawForm(); };
  $("mtEPer").onclick = e => { const b = e.target.closest("[data-s]"); if (!b) return; const s = b.dataset.s;
    if (fm.mode === "range") { if (s === "custom") return; if (s === "day") fm.per = new Set(["day"]); else { fm.per.delete("day"); fm.per.has(s) ? fm.per.delete(s) : fm.per.add(s); if (!fm.per.size || ["A", "B", "C"].every(k => fm.per.has(k))) fm.per = new Set(["day"]); } }
    else { fm.per = new Set([s]); if (s === "custom" && !fm.t1) { const n = new Date(); fm.t1 = pad(Math.max(0, n.getHours() - 1)) + ":00"; fm.t2 = pad(n.getHours()) + ":" + pad(n.getMinutes()); } }
    drawForm(); };
  const bind = (id, k, ev = "input") => $(id).addEventListener(ev, () => { fm[k] = $(id).value; preview(); });
  $("mtEDate").addEventListener("change", () => { fm.date = $("mtEDate").value || prodToday(); drawForm(); }); bind("mtET1", "t1"); bind("mtET2", "t2"); bind("mtERFrom", "rf", "change"); bind("mtERTo", "rt", "change"); bind("mtEXFrom", "xf"); bind("mtEXTo", "xt");
  $("mtEPrev").onclick = () => { fm.date = addDays(fm.date, -1); drawForm(); }; $("mtENext").onclick = () => { fm.date = addDays(fm.date, 1); drawForm(); };
  $("mtEOng").onchange = () => { fm.ong = $("mtEOng").checked; drawForm(); };
  $("mtEMatAdd").onclick = () => { readMats(); fm.mats.push({ code: "", desc: "", qty: "", unit: "pcs" }); drawMats(); const r = $("mtEMats").lastElementChild; r && r.querySelector("input").focus(); };
  $("mtEMats").onclick = e => { const b = e.target.closest("[data-mx]"); if (!b) return; readMats(); fm.mats.splice(+b.dataset.mx, 1); drawMats(); };
  $("mtForm").onsubmit = e => { e.preventDefault(); save(); };
  $("mtEditCancel").onclick = () => { resetForm(); drawForm(); };
  // entries
  $("mtLPer").onclick = e => { const b = e.target.closest("[data-p]"); if (!b) return; st.lper = b.dataset.p; for (const x of $("mtLPer").children) x.setAttribute("aria-pressed", x === b); drawList(); };
  $("mtLAsset").onchange = () => { st.lasset = $("mtLAsset").value; drawList(); }; $("mtLType").onchange = () => { st.ltype = $("mtLType").value; drawList(); };
  $("mtList").addEventListener("click", onListClick);
  // setup
  $("mtAAddG").onclick = () => { readSetup(); SET.push({ id: "g-" + Math.random().toString(36).slice(2, 7), name: "", short: "", assets: [], order: SET.length }); drawSetupRows(); };
  $("mtAGroups").addEventListener("click", onSetupClick);
  $("mtASave").onclick = saveSetup; $("mtASeed").onclick = seed;
  resetForm();
}

/* ================= dashboard ================= */
function period() { const now = NOW();
  if (st.per === "month") { const d = new Date(now); return [Math.max(C.T0, new Date(d.getFullYear(), d.getMonth(), 1, 7).getTime()), now, "This month"]; }
  if (st.per === "30") return [Math.max(C.T0, now - 30 * DAY), now, "Last 30 days"];
  if (st.per === "custom" && st.from && st.to) { const f = Math.max(C.T0, C.dayStart(st.from)), t = Math.min(now, C.dayStart(st.to) + DAY); return [f, Math.max(f, t), `${dLong(st.from)} – ${dLong(st.to)}`]; }
  return [C.T0, now, "1 Jan 2026 to now"]; }
const G = () => st.grp ? groups.filter(g => g.id === st.grp) : groups;
function drawDash() {
  if (!K) return; const now = NOW(), [f, t, label] = period(), P = C.plantReport(G(), events, f, t, now), m = P.m;
  $("mtGrp").innerHTML = `<button type="button" data-g="" aria-pressed="${!st.grp}">All equipment</button>` + groups.map(g => `<button type="button" data-g="${esc(g.id)}" aria-pressed="${st.grp === g.id}">${esc(g.short || g.name)}</button>`).join("");
  const so = C.shiftOf(now); $("mtAsOf").textContent = `${label} · live to ${dtLong(now)} (Shift ${so.k}) · ${P.assets.length} units · anything not logged counts as running`;
  const down = P.assets.filter(a => a.flag.k === "down"), inPm = P.assets.filter(a => a.cur && a.cur.type === "Maintenance");
  const ring = v => { const r = 22, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, v || 0)); return `<svg class="ring" viewBox="0 0 54 54" aria-hidden="true"><circle cx="27" cy="27" r="${r}" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="6"/><circle cx="27" cy="27" r="${r}" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-dasharray="${c * p} ${c}" transform="rotate(-90 27 27)"/></svg>`; };
  $("mtKpis").innerHTML = [
    `<div class="mt-kpi hero">${ring(m.avail)}<div class="lb">Availability</div><div class="v">${pct(m.avail)}</div><div class="s">${m.avail != null && m.avail >= .95 ? "Above" : "Below"} the 95% target</div></div>`,
    `<div class="mt-kpi"><div class="lb">MTBF</div><div class="v">${m.n ? hrs(m.mtbf) : "—"}<small>${m.n ? "hrs" : ""}</small></div><div class="s">${m.n ? "Run hours per breakdown" : "No breakdowns in this period"}</div></div>`,
    `<div class="mt-kpi"><div class="lb">MTTR</div><div class="v">${m.n ? hrs(m.mttr) : "—"}<small>${m.n ? "hrs" : ""}</small></div><div class="s">Average time to repair</div></div>`,
    `<div class="mt-kpi${m.n ? " bad" : ""}"><div class="lb">Breakdowns</div><div class="v">${m.n}</div><div class="s">${hrs(m.bd)} hrs lost${m.minorN ? ` · ${m.minorN} minor stop${m.minorN > 1 ? "s" : ""}` : ""}</div></div>`,
    `<div class="mt-kpi${down.length ? " bad" : ""}"><div class="lb">Down right now</div><div class="v">${down.length}<small>of ${P.assets.length}</small></div><div class="s">${down.length ? esc(down.map(a => a.name).join(", ")) : "All units running" + (inPm.length ? ` · ${inPm.length} in maintenance` : "")}</div></div>`,
    `<div class="mt-kpi"><div class="lb">Maintenance</div><div class="v">${hrs(m.pm)}<small>hrs</small></div><div class="s">${m.pmN} job${m.pmN === 1 ? "" : "s"}${inPm.length ? ` · ${esc(inPm.map(a => a.name).join(", "))} now` : ""}</div></div>`].join("");
  // attention
  const ord = { down: 0, crit: 1, pm: 2, mon: 3, ok: 9 }; const att = P.assets.filter(a => a.flag.k !== "ok").sort((a, b) => ord[a.flag.k] - ord[b.flag.k] || (a.m.avail ?? 1) - (b.m.avail ?? 1));
  $("mtAttnSub").textContent = att.length ? `${att.length} of ${P.assets.length} units` : "";
  $("mtAttn").innerHTML = att.length ? `<div class="mt-attn">${att.slice(0, 8).map(a => `<button type="button" class="mt-al f-${a.flag.k}" data-a="${esc(a.aid)}"><span class="bdg">${esc(a.flag.t)}</span><span><b>${esc(a.name)}</b><small>${esc(why(a, now))}</small></span></button>`).join("")}${att.length > 8 ? `<p class="hint">+ ${att.length - 8} more in the status board below.</p>` : ""}</div>`
    : `<div class="mt-allok">${SV('<path d="M20 6 9 17l-5-5"/>').replace("<svg", '<svg width="26" height="26"')}All units healthy in this period: no breakdowns, availability above 95%.</div>`;
  // donut
  $("mtDonut").innerHTML = donut([{ l: "Running", v: Math.max(0, m.run - m.minor), c: "var(--mt-run)" }, { l: "Minor stops", v: m.minor, c: "var(--mt-minor)" }, { l: "Maintenance", v: m.pm, c: "var(--mt-pm)" }, { l: "Breakdown", v: m.bd, c: "var(--mt-bd)" }], m.hours);
  // board
  $("mtBoard").innerHTML = `<div class="mt-board">${P.groups.map(gr => `<div class="mt-bg"><h4><span>${esc(gr.g.name)}</span><span>${pct(gr.m.avail)} · ${gr.m.n} BD</span></h4><div class="mt-tiles">${gr.list.map(a => tile(a, now)).join("")}</div></div>`).join("")}</div>`;
  // charts
  const srt = [...P.assets].sort((a, b) => (a.m.avail ?? 1) - (b.m.avail ?? 1));
  fitW($("mtAvail")); $("mtAvail").innerHTML = hbars(srt.map(a => ({ id: a.aid, l: a.name, v: a.m.avail ?? 0, txt: pct(a.m.avail), c: a.flag.k === "down" ? "var(--mt-bd)" : (a.m.avail ?? 1) < .95 ? "#7a0019" : a.m.n ? "var(--mt-pm)" : "var(--mt-run)" })), { min: Math.min(.8, Math.floor((srt[0] ? srt[0].m.avail ?? 1 : 1) * 10) / 10), max: 1, target: .95, fmt: v => Math.round(v * 100) + "%" });
  const par = P.assets.filter(a => a.m.bd > 0).sort((a, b) => b.m.bd - a.m.bd);
  $("mtPareto").innerHTML = par.length ? pareto(par.map(a => ({ id: a.aid, l: a.name, v: a.m.bd }))) : `<div class="empty">No breakdown hours in this period.</div>`;
  const mo = C.monthly(G(), events, now);
  fitW($("mtMonth")); $("mtMonth").innerHTML = monthChart(mo); $("mtTrend").innerHTML = trendChart(mo);
  $("mtStrip").innerHTML = strip(P.assets, now);
}
function why(a, now) { const m = a.m, cur = a.cur;
  if (cur && (cur.type === "Breakdown" || cur.type === "Maintenance")) { const since = cur.ev.startMs; return `${cur.type === "Breakdown" ? "Down" : "In maintenance"} since ${dtLong(since)} (${dur(now - since)})${cur.ev.remarks ? " · " + cur.ev.remarks : ""}`; }
  const bits = []; if (m.n) bits.push(`${m.n} breakdown${m.n > 1 ? "s" : ""}, ${hrs(m.bd)} h down`); bits.push(`availability ${pct(m.avail)}`); if (a.lastInc) bits.push(`last failure ${dtLong(a.lastInc.s)}`); return bits.join(" · "); }
function tile(a, now) { const m = a.m; return `<button type="button" class="mt-tile f-${a.flag.k}" data-a="${esc(a.aid)}"><span class="pl">${esc(a.flag.t)}</span><b>${esc(a.name)}</b><span class="av">${pct(m.avail)} <small>avail.</small></span><span class="ft">${m.n ? `MTBF ${hrs(m.mtbf)} h · MTTR ${hrs(m.mttr)} h` : "No breakdowns"}</span></button>`; }

/* ---- tiny SVG charts ---- */
let W = 620; // chart width in px = real width of the card, so labels stay readable on phones
const fitW = el => { const w = (el && el.clientWidth) || 620; W = Math.max(320, Math.min(760, Math.round(w))); };
function donut(parts, total) { const tot = parts.reduce((s, p) => s + p.v, 0) || 1, R = 70, r = 46, cx = 90, cy = 90; let a0 = -Math.PI / 2, paths = "";
  for (const p of parts) { if (p.v <= 0) continue; const a1 = a0 + p.v / tot * Math.PI * 2 - 1e-6, big = a1 - a0 > Math.PI ? 1 : 0;
    const P = (rad, a) => `${cx + rad * Math.cos(a)},${cy + rad * Math.sin(a)}`;
    paths += `<path d="M${P(R, a0)} A${R},${R} 0 ${big} 1 ${P(R, a1)} L${P(r, a1)} A${r},${r} 0 ${big} 0 ${P(r, a0)} Z" fill="${p.c}"><title>${esc(p.l)}: ${hrs(p.v)} h</title></path>`; a0 = a1; }
  const runPct = (parts[0].v + parts[1].v) / tot;
  return `<div class="mt-chart" style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><svg viewBox="0 0 180 180" style="width:170px;flex:none">${paths}<text x="90" y="88" text-anchor="middle" class="vl" style="font-size:22px">${pct(runPct)}</text><text x="90" y="106" text-anchor="middle">running</text></svg>
    <div style="flex:1;min-width:150px;display:grid;gap:8px">${parts.map(p => `<div style="display:flex;justify-content:space-between;gap:8px;font-size:14px"><span><i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${p.c};margin-right:6px"></i>${esc(p.l)}</span><b style="font-variant-numeric:tabular-nums">${hrs(p.v)} h</b></div>`).join("")}<div class="hint" style="margin:0">${hrs(total)} unit-hours in the period</div></div></div>`; }
function hbars(items, o) { const rowH = 26, lw = W < 480 ? 118 : 160, top = 6, h = top + items.length * rowH + 22, x0 = lw, x1 = W - 56, sc = v => x0 + (Math.max(o.min, Math.min(o.max, v)) - o.min) / (o.max - o.min) * (x1 - x0);
  let s = ""; for (let i = 0; i <= 4; i++) { const v = o.min + (o.max - o.min) * i / 4, x = sc(v); s += `<line class="gl" x1="${x}" x2="${x}" y1="${top}" y2="${h - 18}"/><text x="${x}" y="${h - 4}" text-anchor="middle">${o.fmt(v)}</text>`; }
  items.forEach((it, i) => { const y = top + i * rowH; s += `<g data-a="${esc(it.id)}" style="cursor:pointer"><title>${esc(it.l)}: ${esc(it.txt)}</title><text x="${lw - 8}" y="${y + 16}" text-anchor="end" style="fill:var(--ink)">${esc(it.l.length > (W < 480 ? 17 : 24) ? it.l.slice(0, W < 480 ? 16 : 23) + "…" : it.l)}</text><rect x="${x0}" y="${y + 4}" width="${Math.max(2, sc(it.v) - x0)}" height="${rowH - 9}" rx="4" fill="${it.c}"/><text x="${Math.min(sc(it.v) + 5, W - 50)}" y="${y + 16}" class="vl">${esc(it.txt)}</text></g>`; });
  if (o.target != null) { const x = sc(o.target); s += `<line x1="${x}" x2="${x}" y1="${top - 4}" y2="${h - 18}" stroke="var(--ink)" stroke-dasharray="4 3" stroke-width="1.5"/>`; }
  return `<div class="mt-chart"><svg viewBox="0 0 ${W} ${h}">${s}</svg></div>`; }
function pareto(items) { const n = Math.min(items.length, 10), it = items.slice(0, n), tot = items.reduce((s, x) => s + x.v, 0), h = 230, top = 14, bot = 70, x0 = 44, x1 = W - 40, bw = (x1 - x0) / n, mx = it[0].v * 1.1;
  const y = v => h - bot - v / mx * (h - bot - top); let s = "", cum = 0, pts = [];
  for (let i = 0; i <= 4; i++) { const v = mx * i / 4; s += `<line class="gl" x1="${x0}" x2="${x1}" y1="${y(v)}" y2="${y(v)}"/><text x="${x0 - 6}" y="${y(v) + 4}" text-anchor="end">${C.fmtHrs(v)}</text>`; }
  it.forEach((d, i) => { const x = x0 + i * bw; cum += d.v; pts.push([x + bw / 2, h - bot - cum / tot * (h - bot - top)]);
    s += `<g data-a="${esc(d.id)}" style="cursor:pointer"><title>${esc(d.l)}: ${hrs(d.v)} h</title><rect x="${x + bw * .15}" y="${y(d.v)}" width="${bw * .7}" height="${h - bot - y(d.v)}" rx="4" fill="var(--mt-bd)"/><text x="${x + bw / 2}" y="${y(d.v) - 4}" text-anchor="middle" class="vl">${C.fmtHrs(d.v)}</text>
      <text transform="translate(${x + bw / 2},${h - bot + 12}) rotate(35)" style="fill:var(--ink)">${esc(d.l.length > 16 ? d.l.slice(0, 15) + "…" : d.l)}</text></g>`; });
  s += `<polyline points="${pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="var(--ink)" stroke-width="2"/>` + pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="var(--ink)"/>`).join("") + `<text x="${x1 + 4}" y="${top + 4}">100%</text>`;
  return `<div class="mt-chart"><svg viewBox="0 0 ${W} ${h}">${s}</svg></div><div class="mt-legend"><span><i style="background:var(--mt-bd)"></i>Breakdown hours</span><span><i style="background:var(--ink);height:3px"></i>Cumulative share</span></div>`; }
function monthChart(mo) { if (!mo.length) return `<div class="empty">No data yet.</div>`; const h = 230, top = 14, bot = 28, x0 = 46, x1 = W - 46, bw = (x1 - x0) / 12, mx = Math.max(10, ...mo.map(d => d.m.bd + d.m.pm)) * 1.12;
  const y = v => h - bot - v / mx * (h - bot - top), ya = v => h - bot - (Math.max(.8, v) - .8) / .2 * (h - bot - top); let s = "", pts = [];
  for (let i = 0; i <= 4; i++) { const v = mx * i / 4; s += `<line class="gl" x1="${x0}" x2="${x1}" y1="${y(v)}" y2="${y(v)}"/><text x="${x0 - 6}" y="${y(v) + 4}" text-anchor="end">${C.fmtHrs(v)}</text><text x="${x1 + 6}" y="${y(v) + 4}">${80 + i * 5}%</text>`; }
  mo.forEach((d, i) => { const x = x0 + i * bw + bw * .18, w = bw * .64, yb = y(d.m.bd), yp = y(d.m.bd + d.m.pm);
    s += `<g><title>${d.label}: ${hrs(d.m.bd)} h breakdown, ${hrs(d.m.pm)} h maintenance, availability ${pct(d.m.avail)}, ${d.m.n} breakdown(s)</title><rect x="${x}" y="${yb}" width="${w}" height="${h - bot - yb}" fill="var(--mt-bd)" rx="2"/><rect x="${x}" y="${yp}" width="${w}" height="${yb - yp}" fill="var(--mt-pm)" rx="2"/>
      ${d.m.n ? `<text x="${x + w / 2}" y="${yp - 4}" text-anchor="middle" class="vl">${d.m.n}</text>` : ""}<text x="${x + w / 2}" y="${h - 10}" text-anchor="middle">${W < 480 ? d.label[0] : d.label}</text></g>`; pts.push([x + w / 2, ya(d.m.avail ?? 1)]); });
  s += `<polyline points="${pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="var(--mt-run)" stroke-width="2.5"/>` + pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="var(--mt-run)"/>`).join("");
  return `<div class="mt-chart"><svg viewBox="0 0 ${W} ${h}">${s}</svg></div><div class="mt-legend"><span><i style="background:var(--mt-bd)"></i>Breakdown h</span><span><i style="background:var(--mt-pm)"></i>Maintenance h</span><span><i style="background:var(--mt-run)"></i>Availability (right axis)</span><span>Number on bar = breakdowns</span></div>`; }
function trendChart(mo) { if (!mo.length) return `<div class="empty">No data yet.</div>`; const h = 230, top = 14, bot = 28, x0 = 52, x1 = W - 52, bw = (x1 - x0) / 12;
  const mtbf = mo.map(d => d.m.n ? d.m.mtbf : null), mttr = mo.map(d => d.m.n ? d.m.mttr : null), mx1 = Math.max(100, ...mtbf.filter(v => v != null)) * 1.15, mx2 = Math.max(10, ...mttr.filter(v => v != null)) * 1.15;
  const y1 = v => h - bot - v / mx1 * (h - bot - top), y2 = v => h - bot - v / mx2 * (h - bot - top); let s = "";
  for (let i = 0; i <= 4; i++) { s += `<line class="gl" x1="${x0}" x2="${x1}" y1="${y1(mx1 * i / 4)}" y2="${y1(mx1 * i / 4)}"/><text x="${x0 - 6}" y="${y1(mx1 * i / 4) + 4}" text-anchor="end">${C.fmtHrs(mx1 * i / 4)}</text><text x="${x1 + 6}" y="${y2(mx2 * i / 4) + 4}">${C.fmtHrs(mx2 * i / 4)}</text>`; }
  const pts = []; mo.forEach((d, i) => { const x = x0 + i * bw + bw * .2, w = bw * .6;
    s += `<g><title>${d.label}: ${d.m.n ? `MTBF ${hrs(d.m.mtbf)} h, MTTR ${hrs(d.m.mttr)} h` : "no breakdowns"}</title>${mtbf[i] != null ? `<rect x="${x}" y="${y1(mtbf[i])}" width="${w}" height="${h - bot - y1(mtbf[i])}" rx="3" fill="light-dark(#1d1d1d,#e8e8e8)" opacity=".8"/>` : `<text x="${x + w / 2}" y="${h - bot - 6}" text-anchor="middle" style="fill:var(--mt-run);font-weight:700">✓</text>`}<text x="${x + w / 2}" y="${h - 10}" text-anchor="middle">${W < 480 ? d.label[0] : d.label}</text></g>`;
    if (mttr[i] != null) pts.push([x + w / 2, y2(mttr[i])]); });
  s += pts.length > 1 ? `<polyline points="${pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="var(--mt-bd)" stroke-width="2.5"/>` : ""; s += pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="4.5" fill="var(--mt-bd)"/>`).join("");
  return `<div class="mt-chart"><svg viewBox="0 0 ${W} ${h}">${s}</svg></div><div class="mt-legend"><span><i style="background:var(--ink)"></i>MTBF h (left)</span><span><i style="background:var(--mt-bd)"></i>MTTR h (right)</span><span>✓ = no breakdowns that month</span></div>`; }
function strip(list, now) { const Wd = 900, lw = 150, rowH = 16, days = Math.round((C.T_END - C.T0) / DAY), cw = (Wd - lw - 6) / days, h = list.length * rowH + 22;
  const col = ["var(--mt-run)", "var(--mt-minor)", "var(--mt-pm)", "var(--mt-bd)"]; let s = "";
  for (let mo = 0; mo < 12; mo++) { const d = Math.round((new Date(C.YEAR, mo, 1, 7).getTime() - C.T0) / DAY), x = lw + d * cw; s += `<line class="gl" x1="${x}" x2="${x}" y1="0" y2="${h - 16}"/><text x="${x + 2}" y="${h - 4}">${new Date(C.YEAR, mo, 1).toLocaleDateString("en-GB", { month: "short" })}</text>`; }
  list.forEach((a, i) => { const y = i * rowH, ds = C.dayStrip(a.segs, now); s += `<text x="${lw - 6}" y="${y + 11}" text-anchor="end" style="fill:var(--ink)">${esc(a.name.length > 22 ? a.name.slice(0, 21) + "…" : a.name)}</text>`;
    let j = 0; while (j < ds.length) { let k = j; while (k + 1 < ds.length && ds[k + 1] === ds[j]) k++; if (ds[j] >= 0) s += `<rect x="${lw + j * cw}" y="${y + 2}" width="${(k - j + 1) * cw + .3}" height="${rowH - 4}" fill="${col[ds[j]]}"${ds[j] ? "" : ' opacity=".55"'}/>`; j = k + 1; } });
  const xn = lw + (now - C.T0) / DAY * cw; s += `<line x1="${xn}" x2="${xn}" y1="0" y2="${h - 16}" stroke="var(--ink)" stroke-width="1.5"/><text x="${xn}" y="${h - 4}" text-anchor="middle" class="vl">Today</text>`;
  return `<div class="mt-chart mt-strip"><svg viewBox="0 0 ${Wd} ${h}" style="width:${Wd}px;max-width:none">${s}</svg></div>`; }

/* ---- one unit in detail ---- */
function openAsset(aid) { const now = NOW(), [f, t, label] = period(), a = allAssets().find(x => x.id === aid); if (!a) return;
  const R = C.assetReport(events, aid, f, t, now), m = R.m; const evs = events.filter(e => e.assets.includes(aid)).sort((x, y) => y.startMs - x.startMs);
  const mo = C.monthly([{ ...a.g, assets: [a] }], events, now);
  $("mtDlgT").textContent = a.name; $("mtDlgS").innerHTML = `${esc(a.g.name)} · <span class="bdg f-${R.flag.k}" style="color:#fff;border-radius:6px;padding:1px 7px;font-size:12px;font-weight:700">${esc(R.flag.t)}</span> · ${esc(label)}`;
  const mini = [["Availability", pct(m.avail)], ["MTBF", m.n ? hrs(m.mtbf) + " h" : "No failures"], ["MTTR", m.n ? hrs(m.mttr) + " h" : "—"], ["Breakdowns", m.n + (m.minorN ? ` <small style="font-size:12px;color:var(--mute)">+${m.minorN} minor</small>` : "")], ["Breakdown hrs", hrs(m.bd)], ["Maintenance hrs", hrs(m.pm)],
    ["Running since last failure", R.cur && R.cur.type === "Breakdown" ? "Down now" : hrs(R.streak) + " h"], ["MTBF before last failure", R.lastMtbf != null ? hrs(R.lastMtbf) + " h" : "—"], ["Run hours", hrs(m.run)]];
  $("mtDlgB").innerHTML = `${R.cur ? `<div class="mt-al f-${R.flag.k}" style="cursor:default;margin-bottom:12px"><span class="bdg">${esc(R.flag.t)}</span><span><b>${esc(why({ ...R, name: a.name }, now))}</b></span></div>` : ""}
    <div class="mt-mini">${mini.map(([l, v]) => `<div><b>${v}</b><span>${l}</span></div>`).join("")}</div>
    <div class="card mt-card"><div class="mt-ch"><h3>2026 by day</h3></div>${strip([{ ...R, name: a.name }], now)}</div>
    <div class="card mt-card"><div class="mt-ch"><h3>Monthly downtime</h3></div>${monthChart(mo)}</div>
    <div class="mt-ch"><h3>Logged events (${evs.length})</h3><button type="button" class="pdf" data-logfor="${esc(aid)}" style="min-height:42px;padding:0 14px;font-size:14px">+ Log for this unit</button></div>
    <div class="list" style="margin-top:6px">${evs.length ? evs.map(e => evCard(e, false)).join("") : `<div class="empty">Nothing logged: running all year.</div>`}</div>`;
  if (!$("mtDlg").open) $("mtDlg").showModal(); }

/* ================= log entry ================= */
function resetForm() { Object.assign(fm, { sel: new Set(), type: "", mode: "day", date: prodToday(), per: new Set(["day"]), t1: "", t2: "", ong: false, rf: "", rt: "", xf: "", xt: "", mats: [], edit: null }); $("mtERem").value = ""; $("mtEMsg").className = "msg"; }
const curGroup = () => groups.find(g => g.id === fm.gtab) || groups[0];
function drawForm() { if (!K) return; if (!fm.gtab || !groups.some(g => g.id === fm.gtab)) fm.gtab = groups[0].id;
  const g = curGroup(); const live = g.assets.filter(a => !a.retired || fm.sel.has(a.id));
  $("mtEGrp").innerHTML = groups.map(x => { const n = x.assets.filter(a => fm.sel.has(a.id)).length; return `<button type="button" role="tab" data-g="${esc(x.id)}" aria-selected="${x.id === g.id}">${esc(x.short || x.name)}${n ? `<span class="n">${n}</span>` : ""}</button>`; }).join("");
  $("mtEAssets").innerHTML = live.map(a => `<button type="button" data-a="${esc(a.id)}" aria-pressed="${fm.sel.has(a.id)}"><span class="ck"></span>${esc(a.name)}</button>`).join("") + (live.length > 1 && !fm.edit ? `<button type="button" class="all" data-a="__all">${live.every(a => fm.sel.has(a.id)) ? "Clear group" : "Select all " + esc(g.short || g.name)}</button>` : "");
  $("mtESel").textContent = fm.sel.size ? `Selected: ${[...fm.sel].map(nameOf).join(", ")}` : "Tap one or more units.";
  for (const b of $("mtEType").children) { b.setAttribute("aria-pressed", b.dataset.t === fm.type); b.hidden = !!fm.edit && b.dataset.t === "Running"; }
  const admin = K.isAdmin; if (!admin) fm.mode = "day";
  for (const b of $("mtEMode").children) b.setAttribute("aria-pressed", b.dataset.m === fm.mode);
  $("mtEDay").hidden = fm.mode !== "day"; $("mtERange").hidden = fm.mode !== "range"; $("mtEExact").hidden = fm.mode !== "exact"; $("mtEPerWrap").hidden = fm.mode === "exact";
  $("mtEPerL").textContent = fm.mode === "range" ? "Which shifts on each day" : "Which part of the day";
  for (const b of $("mtEPer").children) { b.setAttribute("aria-pressed", fm.per.has(b.dataset.s)); b.hidden = fm.mode === "range" && b.dataset.s === "custom"; }
  $("mtETimes").hidden = !(fm.mode === "day" && fm.per.has("custom"));
  const minD = admin ? C.ymd(new Date(C.YEAR, 0, 1)) : addDays(prodToday(), -KEEP_OP), maxD = admin ? C.ymd(new Date(C.YEAR, 11, 31)) : prodToday();
  if (!admin) { if (fm.date < minD) fm.date = minD; if (fm.date > maxD) fm.date = maxD; }
  $("mtEDate").min = minD; $("mtEDate").max = maxD; $("mtEDate").value = fm.date; $("mtEPrev").disabled = fm.date <= minD; $("mtENext").disabled = fm.date >= maxD;
  $("mtET1").value = fm.t1; $("mtET2").value = fm.t2; $("mtERFrom").value = fm.rf; $("mtERTo").value = fm.rt; $("mtEXFrom").value = fm.xf; $("mtEXTo").value = fm.xt;
  const canOng = fm.type && fm.type !== "Running" && fm.mode !== "range"; $("mtEOngW").hidden = !canOng; if (!canOng) fm.ong = false; $("mtEOng").checked = fm.ong;
  $("mtET2").disabled = $("mtEXTo").disabled = fm.ong;
  $("mtEDet").hidden = !(fm.type === "Breakdown" || fm.type === "Maintenance"); $("mtERemReq").hidden = fm.type !== "Breakdown";
  drawMats();
  $("mtEditBar").hidden = !fm.edit; if (fm.edit) $("mtEditTxt").textContent = `Editing ${fm.edit.type === "Minor" ? "minor stop" : fm.edit.type.toLowerCase()} logged by ${fm.edit.by || "?"}`;
  $("mtESave").textContent = fm.edit ? "Save changes" : fm.type === "Running" ? "Save as running" : fm.type ? `Save ${fm.type.toLowerCase()}` : "Save entry";
  $("mtERule").textContent = admin ? "Admin: you can log any date, date ranges and exact times, and edit every entry." : `You can log the last ${KEEP_OP} days, one day at a time, and edit your own entries in that window. Anything not logged counts as running.`;
  preview(); }
function drawMats() { $("mtEMats").innerHTML = fm.mats.map((m, i) => `<div class="mt-mat"><input type="text" class="c" placeholder="SAP code" inputmode="numeric" value="${esc(m.code)}" aria-label="SAP material code"><input type="text" class="d" placeholder="Description, e.g. MCCB 63A" value="${esc(m.desc)}" aria-label="Description"><input type="text" class="q" placeholder="Qty" inputmode="decimal" value="${esc(m.qty)}" aria-label="Quantity"><input type="text" class="u" placeholder="Unit" value="${esc(m.unit)}" aria-label="Unit"><button type="button" class="x" data-mx="${i}" aria-label="Remove material">×</button></div>`).join(""); }
function readMats() { fm.mats = [...$("mtEMats").children].map(r => ({ code: r.querySelector(".c").value.trim(), desc: r.querySelector(".d").value.trim(), qty: r.querySelector(".q").value.trim(), unit: r.querySelector(".u").value.trim() })); }
// time windows chosen in the form -> [[start,end|null], ...] or an error
function windows() { const now = NOW();
  if (fm.mode === "exact") { const s = fromLocalInput(fm.xf), e = fm.ong ? null : fromLocalInput(fm.xt); if (!s || (!fm.ong && !e)) return { err: "Pick a start and an end." }; if (e != null && e <= s) return { err: "The end must be after the start." }; return { w: [[s, e]] }; }
  if (fm.mode === "range") { if (!fm.rf || !fm.rt) return { err: "Pick the first and last day." }; if (fm.rt < fm.rf) return { err: "The last day is before the first day." };
    const w = []; for (let d = fm.rf; d <= fm.rt; d = addDays(d, 1)) { if (fm.per.has("day")) w.push([C.dayStart(d), C.dayStart(d) + DAY]); else for (const k of ["A", "B", "C"]) if (fm.per.has(k)) w.push(C.shiftWin(d, k)); }
    w.sort((a, b) => a[0] - b[0]); const m = []; for (const x of w) { const p = m[m.length - 1]; if (p && x[0] <= p[1]) p[1] = Math.max(p[1], x[1]); else m.push([...x]); } return { w: m }; }
  if (!fm.date) return { err: "Pick a day." }; const p = [...fm.per][0];
  if (p === "custom") { if (!fm.t1 || (!fm.ong && !fm.t2)) return { err: "Enter the from and to time." }; const s = timeOnDay(fm.date, fm.t1); let e = fm.ong ? null : timeOnDay(fm.date, fm.t2);
    if (e != null && e <= s) return { err: "The to-time must be after the from-time (the day runs 07:00 to 07:00)." }; return { w: [[s, e]] }; }
  const w = p === "day" ? [C.dayStart(fm.date), C.dayStart(fm.date) + DAY] : C.shiftWin(fm.date, p); if (fm.ong) w[1] = null; return { w: [w] }; }
function preview() { const el = $("mtEPrev2"); if (!fm.type || !fm.sel.size) { el.innerHTML = ""; return; } const r = windows(); if (r.err) { el.innerHTML = `<span class="w">${esc(r.err)}</span>`; return; }
  const now = NOW(), w = r.w, n = fm.sel.size; let txt = `<b>${fm.type}</b> for <b>${n === 1 ? esc(nameOf([...fm.sel][0])) : n + " units"}</b>: `;
  txt += w.length === 1 ? `${dtLong(w[0][0])} → ${w[0][1] == null ? "still going on" : dtLong(w[0][1])}${w[0][1] != null ? ` (${dur(w[0][1] - w[0][0])})` : ""}` : `${w.length} time blocks, ${dtLong(w[0][0])} → ${dtLong(w[w.length - 1][1])}`;
  const notes = [];
  if (fm.type === "Breakdown" && w.length === 1 && w[0][1] != null && w[0][1] - w[0][0] < C.MINOR_MIN * 60000) notes.push(`Under ${C.MINOR_MIN} min, so it is saved as a <b>minor stop</b>: listed, but not counted in MTBF / MTTR.`);
  if (fm.type === "Breakdown" && w.some(x => x[1] != null && x[1] > now) && !K.isAdmin) notes.push("The end is later than now, so it will be saved as still going on. Close it from Entries when the unit is back.");
  if (w.length === 1 && w[0][0] > now && !K.isAdmin) notes.push("Start is in the future.");
  if (fm.type === "Running") { const hit = overlapping(w); if (hit.length) notes.push(`This clears ${hit.length} logged event${hit.length > 1 ? "s" : ""} in this time (${esc([...new Set(hit.map(e => e.type === "Minor" ? "minor stop" : e.type.toLowerCase()))].join(", "))}).`); else notes.push("Nothing is logged here yet, so the time already counts as running. This entry records that it was checked."); }
  if (fm.type !== "Running" && w.length === 1 && w[0][1] != null) { const s = C.shiftOf(w[0][0]), e = C.shiftOf(w[0][1] - 1); notes.push(`Run time before and after this in the shift still counts as running. ${s.day === e.day && s.k === e.k ? `Falls in Shift ${s.k}.` : `Runs from Shift ${s.k} (${dLong(s.day)}) to Shift ${e.k} (${dLong(e.day)}).`}`); }
  el.innerHTML = txt + (notes.length ? "<br>" + notes.map(x => `<span class="${/Under|later|future|clears/.test(x) ? "w" : ""}">${x}</span>`).join("<br>") : ""); }
function overlapping(w) { return events.filter(e => e.assets.some(a => fm.sel.has(a)) && w.some(([s, en]) => (e.endMs == null ? Infinity : e.endMs) > s && e.startMs < (en == null ? Infinity : en))); }
const classify = d => (d.type === "Breakdown" || d.type === "Minor") ? (d.endMs != null && d.endMs - d.startMs < C.MINOR_MIN * 60000 ? "Minor" : "Breakdown") : d.type;
function msg(k, t) { const m = $("mtEMsg"); m.className = "msg " + k; m.textContent = t; if (k === "err") m.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
async function save() {
  readMats(); const now = NOW(), admin = K.isAdmin, rem = $("mtERem").value.trim();
  if (!fm.sel.size) return msg("err", "Select at least one unit.");
  if (!fm.type) return msg("err", "Choose Running, Breakdown or Maintenance.");
  const r = windows(); if (r.err) return msg("err", r.err); let w = r.w;
  if (fm.type === "Breakdown" && rem.length < 3) return msg("err", "Add a remark for the breakdown: what failed and what was done.");
  if (!admin) { const lo = cutoffMs(); if (w.some(x => x[0] < lo)) return msg("err", `You can only log the last ${KEEP_OP} days.`); if (w.some(x => x[0] > now)) return msg("err", "The start time can't be in the future.");
    if (fm.type === "Breakdown") w = w.map(x => [x[0], x[1] != null && x[1] > now ? null : x[1]]); }
  const mats = fm.mats.filter(m => m.code || m.desc); const by = K.user.displayName || K.user.email; const btn = $("mtESave"); btn.disabled = true;
  try {
    if (fm.type === "Running") { const plan = planRunning(fm.sel, w); if (plan.blocked.length) { btn.disabled = false;
        return msg("err", `This time has entries by other people (${[...new Set(plan.blocked.map(e => e.by || "?"))].join(", ")}): ${plan.blocked.map(e => `${e.type} ${dtLong(e.startMs)}`).join("; ")}. Ask an admin to change them.`); }
      const ops = plan.recs.map(rc => rc.del ? { del: rc.id } : rc.id ? { upd: rc.id, d: strip0(rc.d) } : { add: strip0(rc.d) });
      for (const x of w) ops.push({ run: { assets: [...fm.sel], startMs: x[0], endMs: x[1], uid: K.user.uid, by, email: K.user.email, ts: now } });
      await commit(ops); msg("ok", `Saved as running${plan.recs.length ? `; ${plan.recs.length} overlapping entr${plan.recs.length > 1 ? "ies" : "y"} updated` : ""}.`); fm.sel.clear(); fm.type = ""; drawForm(); btn.disabled = false; return; }
    if (fm.edit) { const d = { assets: [...fm.sel], type: fm.type, startMs: w[0][0], endMs: w[0][1], ongoing: w[0][1] == null, remarks: rem, materials: mats, editedBy: by, editedTs: now };
      d.type = classify(d); await updateDoc(doc(K.db, "mt_events", fm.edit.id), d); msg("ok", "Changes saved."); resetForm(); drawForm(); btn.disabled = false; return; }
    const ops = w.map(([s, e]) => { const d = { assets: [...fm.sel], type: fm.type, startMs: s, endMs: e, ongoing: e == null, remarks: rem, materials: mats, uid: K.user.uid, by, email: K.user.email, ts: now }; d.type = classify(d); return { add: d }; });
    await commit(ops); const t = ops[0].add.type;
    msg("ok", `${t === "Minor" ? "Minor stop" : t} saved${ops.length > 1 ? ` (${ops.length} time blocks)` : ""}${ops[0].add.endMs == null ? ". It shows as still going on until someone closes it in Entries" : ""}.`);
    fm.sel.clear(); fm.type = ""; fm.mats = []; fm.ong = false; $("mtERem").value = ""; drawForm();
  } catch (e) { console.error(e); msg("err", e.code === "permission-denied" ? `Not allowed: operators can only change their own entries from the last ${KEEP_OP} days.` : "Could not save: " + (e.message || e)); }
  btn.disabled = false; }
const strip0 = d => { const { id, run, ...x } = d; return x; };
async function commit(ops) { for (let i = 0; i < ops.length; i += 400) { const b = writeBatch(K.db);
    for (const o of ops.slice(i, i + 400)) { if (o.del) b.delete(doc(K.db, "mt_events", o.del)); else if (o.upd) b.set(doc(K.db, "mt_events", o.upd), o.d); else if (o.add) b.set(doc(collection(K.db, "mt_events")), o.add); else if (o.run) b.set(doc(collection(K.db, "mt_runs")), o.run); }
    await b.commit(); } }
// "Running" over a time window: cut that time out of every logged event for the selected units
function planRunning(sel, wins) { const recs = events.map(e => ({ id: e.id, d: { ...e }, o: e, del: false, dirty: false })), blocked = [];
  for (const [s, e0] of wins) { const e = e0 == null ? Infinity : e0;
    for (const rc of [...recs]) { if (rc.del) continue; const d = rc.d, en = d.endMs == null ? Infinity : d.endMs; if (en <= s || d.startMs >= e) continue;
      const ain = d.assets.filter(a => sel.has(a)); if (!ain.length) continue; if (!canEdit(rc.o || d)) { blocked.push(rc.o || d); continue; }
      const aout = d.assets.filter(a => !sel.has(a)), pcs = [];
      if (d.startMs < s) pcs.push({ startMs: d.startMs, endMs: s, ongoing: false });
      if (en > e && d.endMs != null) pcs.push({ startMs: e, endMs: d.endMs, ongoing: false });   // an open fault that is now running ends where running starts
      const mk = p => { const nd = { ...d, ...p, assets: ain }; nd.type = classify(nd); delete nd.id; return nd; };
      if (aout.length) { rc.d = { ...d, assets: aout }; rc.dirty = true; pcs.forEach(p => recs.push({ id: null, d: mk(p), dirty: true })); }
      else if (!pcs.length) rc.del = true; else { rc.d = mk(pcs[0]); rc.dirty = true; pcs.slice(1).forEach(p => recs.push({ id: null, d: mk(p), dirty: true })); } } }
  return { recs: recs.filter(r => r.del ? !!r.id : r.dirty), blocked: [...new Set(blocked)] }; }
function editEvent(e) { resetForm(); fm.edit = e; fm.sel = new Set(e.assets); fm.type = e.type === "Minor" ? "Breakdown" : e.type; fm.gtab = (allAssets().find(a => a.id === e.assets[0]) || {}).g?.id || "";
  fm.ong = e.endMs == null; fm.mats = (e.materials || []).map(m => ({ ...m })); $("mtERem").value = e.remarks || "";
  const so = C.shiftOf(e.startMs); const sameDay = e.endMs != null && e.endMs <= C.dayStart(so.day) + DAY;
  if (K.isAdmin && !(sameDay || e.endMs == null)) { fm.mode = "exact"; fm.xf = toLocalInput(e.startMs); fm.xt = e.endMs ? toLocalInput(e.endMs) : ""; }
  else { fm.mode = "day"; fm.date = so.day; const d0 = C.dayStart(so.day); const match = e.endMs != null && (e.startMs === d0 && e.endMs === d0 + DAY ? "day" : ["A", "B", "C"].find(k => { const x = C.shiftWin(so.day, k); return x[0] === e.startMs && x[1] === e.endMs; }));
    if (match) fm.per = new Set([match]); else { fm.per = new Set(["custom"]); const t = ms => { const d = new Date(ms); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }; fm.t1 = t(e.startMs); fm.t2 = e.endMs ? t(e.endMs) : ""; } }
  K.nav.go("mtbf", "pMtE"); }

/* ================= entries ================= */
function drawList() { if (!K) return; const now = NOW();
  $("mtLAsset").innerHTML = '<option value="">All equipment</option>' + groups.map(g => `<optgroup label="${esc(g.name)}">${g.assets.map(a => `<option value="${esc(a.id)}"${a.id === st.lasset ? " selected" : ""}>${esc(a.name)}${a.retired ? " (retired)" : ""}</option>`).join("")}</optgroup>`).join("");
  $("mtLType").value = st.ltype;
  const from = st.lper === "7" ? now - 7 * DAY : st.lper === "30" ? now - 30 * DAY : C.T0;
  let L = [...events, ...(st.ltype === "Running" || !st.ltype || st.ltype === "mine" ? runs.map(r => ({ ...r, type: "Running" })) : [])].filter(e => (e.endMs == null ? now : e.endMs) > from);
  if (st.lasset) L = L.filter(e => e.assets.includes(st.lasset));
  if (st.ltype === "mine") L = L.filter(e => e.uid === K.user.uid); else if (st.ltype === "open") L = L.filter(e => e.endMs == null); else if (st.ltype) L = L.filter(e => e.type === st.ltype);
  L.sort((a, b) => b.startMs - a.startMs);
  const c = t => L.filter(e => e.type === t).length, hb = L.filter(e => e.type === "Breakdown").reduce((s, e) => s + (Math.min(e.endMs ?? now, now) - Math.max(e.startMs, from)) / C.H, 0);
  $("mtLStats").innerHTML = `<div class="stat"><b style="color:var(--mt-bd)">${c("Breakdown")}</b><span>Breakdowns · ${hrs(hb)} h</span></div><div class="stat"><b style="color:var(--open)">${c("Maintenance")}</b><span>Maintenance</span></div><div class="stat"><b>${c("Minor")}</b><span>Minor stops</span></div>`;
  $("mtList").innerHTML = L.length ? L.slice(0, 300).map(e => evCard(e, true)).join("") + (L.length > 300 ? `<p class="hint">Showing the latest 300 of ${L.length}. Narrow the filter or download Excel for everything.</p>` : "")
    : `<div class="empty">Nothing logged ${st.lper === "ytd" ? "in 2026" : "in the last " + st.lper + " days"} for this filter. Unlogged time counts as running.</div>`; }
function evCard(e, acts) { const now = NOW(), open = e.endMs == null, t = e.type === "Minor" ? "Minor stop" : e.type, so = C.shiftOf(e.startMs);
  const mine = canEdit(e) && e.uid !== "seed" || K.isAdmin;
  return `<article class="tag mt-ev t-${esc(e.type)}" data-id="${esc(e.id)}" data-run="${e.run ? 1 : ""}"><span class="tp">${esc(t)}</span><h3>${esc(e.assets.map(nameOf).join(", "))}</h3>
    <div class="when">${dtLong(e.startMs)} → ${open ? `<span class="ong">● still going on</span>` : dtLong(e.endMs)} · ${dur((open ? now : e.endMs) - e.startMs)}</div>
    <div class="meta">Shift ${so.k}, ${esc(dLong(so.day))}${e.run ? " · running check" : ""}</div>
    ${e.remarks ? `<div class="rm">${esc(e.remarks)}</div>` : ""}
    ${(e.materials || []).length ? `<div class="mats">${e.materials.map(m => `<span>SAP <b>${esc(m.code || "-")}</b>${m.desc ? " · " + esc(m.desc) : ""}${m.qty ? " · " + esc(m.qty) + " " + esc(m.unit || "") : ""}</span>`).join("")}</div>` : ""}
    <div class="meta">Logged by ${esc(e.by || "?")}${e.editedBy ? ` · edited by ${esc(e.editedBy)}` : ""}</div>
    ${acts && mine ? `<div class="acts">${open ? `<button class="fx" data-act="end">Back running now</button>` : ""}${e.run ? "" : `<button class="del" data-act="edit">Edit</button>`}<button class="del" data-act="del">Delete</button></div>` : ""}</article>`; }
async function onListClick(ev) { const b = ev.target.closest("[data-act]"); if (!b) return; const card = b.closest("[data-id]"), id = card.dataset.id, isRun = !!card.dataset.run;
  const e = isRun ? runs.find(x => x.id === id) : events.find(x => x.id === id); if (!e) return;
  try {
    if (b.dataset.act === "edit") return editEvent(e);
    if (b.dataset.act === "end") { const end = NOW(); await updateDoc(doc(K.db, "mt_events", id), { endMs: end, ongoing: false, type: classify({ ...e, endMs: end }), editedBy: K.user.displayName || K.user.email, editedTs: end }); return; }
    if (b.dataset.act === "del") { if (!b.classList.contains("sure")) { b.classList.add("sure"); b.textContent = "Tap again to delete"; setTimeout(() => { b.classList.remove("sure"); b.textContent = "Delete"; }, 3000); return; }
      await deleteDoc(doc(K.db, isRun ? "mt_runs" : "mt_events", id)); }
  } catch (err) { alertCard(card, err.code === "permission-denied" ? `Not allowed: only your own entries from the last ${KEEP_OP} days.` : "Failed: " + (err.message || err)); } }
function alertCard(card, t) { let p = card.querySelector(".msg"); if (!p) { p = document.createElement("div"); card.appendChild(p); } p.className = "msg err"; p.textContent = t; }

/* ================= setup (admin) ================= */
let SET = null;
function drawSetup() { if (!K || !K.isAdmin) return; SET = JSON.parse(JSON.stringify(groups)); drawSetupRows();
  getDoc(doc(K.db, "mt_config", "meta")).then(s => { const done = s.exists() && s.data().seeded; $("mtASeed").disabled = !!done; $("mtASeedMsg").textContent = done ? `Loaded on ${new Date(s.data().ts).toLocaleString("en-GB")}.` : ""; }).catch(() => {}); }
function drawSetupRows() { $("mtAGroups").innerHTML = SET.map((g, gi) => `<div class="mt-ag" data-gi="${gi}"><div class="gh"><input type="text" class="gn" value="${esc(g.name)}" placeholder="Group name, e.g. Chillers" aria-label="Group name"><input type="text" class="gs" value="${esc(g.short || "")}" placeholder="Short name" aria-label="Short name"></div>
  ${g.assets.map((a, ai) => `<div class="ar${a.retired ? " ret" : ""}" data-ai="${ai}"><input type="text" class="an" value="${esc(a.name)}" aria-label="Unit name"${a.retired ? " readonly" : ""}><button type="button" data-sa="ret">${a.retired ? "Restore" : "Retire"}</button></div>`).join("")}
  <button type="button" class="add" data-sa="add">+ Add unit to ${esc(g.short || g.name || "group")}</button></div>`).join(""); }
function readSetup() { [...$("mtAGroups").children].forEach((el, gi) => { const g = SET[gi]; g.name = el.querySelector(".gn").value.trim(); g.short = el.querySelector(".gs").value.trim();
  el.querySelectorAll(".ar").forEach((r, ai) => { g.assets[ai].name = r.querySelector(".an").value.trim(); }); }); }
function onSetupClick(e) { const b = e.target.closest("[data-sa]"); if (!b) return; readSetup(); const gi = +b.closest("[data-gi]").dataset.gi, g = SET[gi];
  if (b.dataset.sa === "add") g.assets.push({ id: "u-" + Math.random().toString(36).slice(2, 8), name: "", order: g.assets.length });
  if (b.dataset.sa === "ret") { const a = g.assets[+b.closest("[data-ai]").dataset.ai]; a.retired = !a.retired; }
  drawSetupRows(); const last = $("mtAGroups").children[gi].querySelectorAll(".an"); if (b.dataset.sa === "add") last[last.length - 1].focus(); }
async function saveSetup() { readSetup(); const m = $("mtAMsg");
  for (const g of SET) { g.assets = g.assets.filter(a => a.name || events.some(e => e.assets.includes(a.id))); if (!g.name) { m.textContent = "Every group needs a name."; return; } if (g.assets.some(a => !a.name)) { m.textContent = "Every unit needs a name."; return; } }
  const out = SET.filter(g => g.assets.length).map((g, i) => ({ id: g.id, name: g.name, short: g.short || "", icon: g.icon || "", order: i, assets: g.assets.map((a, j) => ({ id: a.id, name: a.name, order: j, ...(a.retired ? { retired: true } : {}) })) }));
  try { await setDoc(doc(K.db, "mt_config", "assets"), { groups: out, ts: NOW(), by: K.user.email }); m.textContent = "Saved. Everyone sees the new list straight away."; }
  catch (e) { m.textContent = "Could not save: " + (e.code || e.message); } }
async function seed() { const b = $("mtASeed"), m = $("mtASeedMsg"); b.disabled = true; m.textContent = "Loading…";
  try { const meta = await getDoc(doc(K.db, "mt_config", "meta")); if (meta.exists() && meta.data().seeded) { m.textContent = "Already loaded."; return; }
    await commit(C.SEED_EVENTS.map(e => ({ add: { ...e, uid: K.user.uid, email: K.user.email } })));
    await setDoc(doc(K.db, "mt_config", "meta"), { seeded: true, ts: NOW(), by: K.user.email }); m.textContent = `Loaded ${C.SEED_EVENTS.length} events. Open the Dashboard to see them.`; }
  catch (e) { b.disabled = false; m.textContent = "Could not load: " + (e.code || e.message); } }

/* ================= Excel ================= */
function loadExcelJs() { return window.ExcelJS ? Promise.resolve() : new Promise((res, rej) => { const s = document.createElement("script"); s.src = "exceljs.min.js"; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
async function exportXlsx() { const b = $("mtXls"), m = $("mtXlsMsg"); b.disabled = true; m.textContent = "Preparing the workbook…";
  try { await loadExcelJs(); let logs = runs; try { logs = (await getDocs(collection(K.db, "mt_runs"))).docs.map(d => d.data()); } catch (e) {}
    const now = NOW(), ops = [...new Set([...events, ...logs].filter(e => e.uid !== "seed" && e.by && !/history/i.test(e.by)).map(e => e.by))].sort();
    const wb = await C.buildWorkbook(window.ExcelJS, groups, events, now, { operators: ops, logs: [...events, ...logs], onProgress: async t => { m.textContent = "Building " + t; await new Promise(r => setTimeout(r, 0)); } });
    m.textContent = "Saving file…"; const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.download = `KPGF MTBF MTTR ${C.YEAR} up to ${C.shiftOf(now).day}.xlsx`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    m.textContent = "Downloaded. Excel recalculates the dashboards when you open it."; }
  catch (e) { console.error(e); m.textContent = "Could not build the Excel: " + (e.message || e); }
  b.disabled = false; }
