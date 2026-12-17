// ניהול חנות האפליקציות של מבצר – לשונית באתר הניהול.
// כל שינוי נשמר ב-Firestore (storeApps / storeCats / storeLog) ומגיע למכשירים בסנכרון הבא, בלי גרסה חדשה של מבצר.
import { analyzeApk, readerFromFile, sdkName, SENSITIVE } from "./apkparse.js";
import { fetchPlay, searchPlay, searchLocal, pkgFromInput, normName, PKG_RE } from "./storemeta.js";
import { assessRisks, needsAck, versionChanged } from "./apprisk.js";

const OWNER = "a0548455585@gmail.com";
export const TRACKS = [["links", "קישורים בלבד"], ["mivtzar", "מבצר"], ["plus", "מבצר פלוס"], ["personal", "מבצר אישי"]];
export const ACCESS = [
  ["open", "פתוחה לכולם", "כל הלקוחות רואים ומתקינים."],
  ["blocked", "חסומה לכולם", "לא נפתחת אצל אף לקוח. לקוח מסוים אפשר לאשר בנפרד."],
  ["admin", "באישור מנהל בלבד", "מוצגת בקטגוריית \"באישור מנהל\". כל לקוח צריך אישור פרטני."],
  ["tracks", "פתוחה למסלולים מסוימים", "רק לקוחות שנמצאים באחד המסלולים שתבחר."],
  ["clients", "פתוחה ללקוחות מסוימים", "רק הלקוחות שתבחר."],
];
export const VIS = [
  ["shown", "מוצגת בחנות"],
  ["hidden", "מוסתרת מהחנות (נשארת מותרת אם כבר אושרה)"],
  ["locked", "מוצגת בחנות אבל לא זמינה להתקנה"],
];
const ACCESS_LABEL = Object.fromEntries(ACCESS.map(a => [a[0], a[1]]));

const CSS = `
.sa2 .bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:6px 0}
.sa2 .bar>*{margin:0}
.sa2 .big{width:100%;font-size:19px;font-weight:700;padding:14px;background:var(--orange);border-color:var(--orange)}
.sa2 .subtabs{display:flex;gap:6px;overflow-x:auto;margin:10px 0;padding-bottom:2px}
.sa2 .subtabs button{margin:0;white-space:nowrap;background:#fff;color:var(--blue);padding:8px 14px;font-size:15px}
.sa2 .subtabs button.on{background:var(--blue);color:#fff}
.sa2 .subtabs .n{display:inline-block;min-width:18px;padding:0 5px;margin-right:6px;border-radius:9px;background:var(--orange);color:#fff;font-size:12px}
.sa2 .arow{display:flex;gap:10px;align-items:center;border-top:1px solid var(--line);padding:10px 0}
.sa2 .arow:first-child{border-top:0}
.sa2 .ico{width:46px;height:46px;border-radius:11px;flex:none;background:#E8EEF9;object-fit:cover;display:flex;align-items:center;justify-content:center;font-weight:800;color:var(--blue);font-size:20px;overflow:hidden}
.sa2 .ico img{width:100%;height:100%;object-fit:cover}
.sa2 .mid{flex:1;min-width:0}
.sa2 .mid b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sa2 .mid .muted{margin:1px 0;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sa2 .chips{display:flex;gap:4px;flex-wrap:wrap;margin-top:3px}
.sa2 .chips .chip{font-size:11.5px;padding:2px 8px 2px 9px}
.sa2 .btns{display:flex;flex-direction:column;gap:4px}
.sa2 .btns button{margin:0;padding:6px 12px;font-size:14px}
.sa2 input[type=text],.sa2 input[type=search],.sa2 input[type=number],.sa2 select,.sa2 textarea.sa{width:100%;font-size:16px;padding:9px 11px;border:2px solid #C9D2E0;border-radius:10px;font-family:inherit;background:#fff;direction:rtl}
.sa2 textarea.sa{min-height:80px;direction:rtl}
.sa2 label.fl{display:block;font-weight:700;margin:12px 0 4px;font-size:14px}
.sa2 .ltr{direction:ltr;text-align:left}
.sa2 .ov{position:fixed;inset:0;background:rgba(15,25,45,.55);z-index:100;overflow:auto;padding:10px}
.sa2 .sheet{background:#fff;border-radius:16px;max-width:720px;margin:0 auto 70px;padding:16px;position:relative}
.sa2 .sheet h2{margin:0 0 4px}
.sa2 .src{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}
.sa2 .src button{margin:0;padding:8px 12px;font-size:14.5px;background:#fff;color:var(--blue)}
.sa2 .src button.on{background:var(--blue);color:#fff}
.sa2 .res{border:1px solid var(--line);border-radius:12px;max-height:290px;overflow:auto;margin-top:8px}
.sa2 .res .arow{padding:8px 10px;cursor:pointer}
.sa2 .res .arow:hover{background:#F4F7FD}
.sa2 .warn{background:#FFF6E5;border:1px solid #F3C677;color:#7A4B00;border-radius:10px;padding:9px 12px;margin:6px 0;font-size:14.5px}
.sa2 .bad{background:#FDECEA;border:1px solid #E8A39D;color:#8B1A12;border-radius:10px;padding:9px 12px;margin:6px 0;font-size:14.5px}
.sa2 .good{background:#E7F5EC;border:1px solid #9DD3B0;color:#165C33;border-radius:10px;padding:9px 12px;margin:6px 0;font-size:14.5px}
.sa2 .pc{display:flex;flex-wrap:wrap;gap:5px;margin:4px 0}
.sa2 .pc span{font-size:12px;padding:2px 8px;border-radius:12px;background:#EEF1F5;color:#445}
.sa2 .pc span.s{background:#FDECEA;color:#8B1A12;font-weight:700}
.sa2 .opt{display:flex;gap:9px;align-items:flex-start;padding:8px 10px;border:2px solid var(--line);border-radius:10px;margin:5px 0;cursor:pointer}
.sa2 .opt.on{border-color:var(--orange);background:#FFF8EE}
.sa2 .opt input{margin-top:5px}
.sa2 .opt small{display:block;color:var(--muted);font-size:13px}
.sa2 .picker{border:1px solid var(--line);border-radius:10px;max-height:210px;overflow:auto;padding:4px 10px;margin-top:6px}
.sa2 .picker label{display:flex;gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid var(--line)}
.sa2 .sticky{position:sticky;bottom:-16px;background:#fff;padding:10px 0 4px;border-top:1px solid var(--line);margin-top:14px;display:flex;gap:8px;flex-wrap:wrap}
.sa2 .sticky button{margin:0;flex:1;min-width:130px}
.sa2 .tag{display:inline-block;font-size:11.5px;padding:1px 8px;border-radius:10px;background:#EEF1F5;color:#445;margin-left:4px}
.sa2 .logrow{border-top:1px solid var(--line);padding:8px 0;font-size:14px}
.sa2 .prog{color:var(--blue);font-weight:600}
`;

const $el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === "class") e.className = v; else if (k === "html") e.innerHTML = v; else if (k === "text") e.textContent = v;
    else if (k.startsWith("on")) e[k] = v; else if (v === false || v == null) continue; else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
};
const fmtSize = n => !n ? "" : n >= 1048576 ? (n / 1048576).toFixed(1) + " מ״ב" : Math.round(n / 1024) + " ק״ב";
const fmtTime = t => t ? new Date(t).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" }) : "";
const slug = s => "c" + Math.abs([...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)).toString(36) + Date.now().toString(36).slice(-4);

/** רשומה מנורמלת מתוך מסמך storeApps (או מרשומה מובנית). ברירות המחדל שומרות על תאימות לרשומות ישנות. */
export function norm(d, builtin) {
  const cats = Array.isArray(d.cats) && d.cats.length ? d.cats.slice() : (d.c ? [d.c] : []);
  const kind = d.kind || "";
  return {
    p: d.p, name: d.name || d.p, cats, desc: d.desc || d.d || "", icon: d.icon || "", dev: d.dev || "", verName: d.verName || "", vc: Number(d.vc) || 0,
    size: Number(d.size) || 0, minSdk: Number(d.minSdk) || 0, perms: d.perms || [], sig: d.sig || "", apkSha: d.apkSha || "", flags: d.flags || {}, warnings: d.warnings || [],
    kind, access: d.access || (kind === "admin" ? "admin" : "open"), tracks: d.tracks || [], grant: d.grant || [], vis: d.vis || "shown",
    pub: d.pub || "published", disabled: !!d.disabled, disabledReason: d.disabledReason || "", disabledAt: d.disabledAt || 0,
    featured: !!(d.featured || d.f), popular: !!(d.popular || d.pop), removed: !!d.hidden && !d.v, src: d.src || (builtin ? "builtin" : "manual"),
    addedAt: d.addedAt || 0, updatedAt: d.updatedAt || 0, builtin: !!builtin, raw: d, status: d.status || "",
  };
}

export async function firebaseDeps() {
  const V = "10.12.5";
  const [{ getApp }, fs, au] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`),
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`),
  ]);
  const app = getApp(), db = fs.getFirestore(app), auth = au.getAuth(app);
  const q = (coll, opt = {}) => {
    let qq = fs.collection(db, coll);
    const cs = [];
    if (opt.where) cs.push(fs.where(...opt.where));
    if (opt.orderBy) cs.push(fs.orderBy(opt.orderBy[0], opt.orderBy[1] || "asc"));
    if (opt.limit) cs.push(fs.limit(opt.limit));
    return cs.length ? fs.query(qq, ...cs) : qq;
  };
  return {
    user: () => (auth.currentUser && auth.currentUser.email) || "",
    now: () => Date.now(),
    watch: (coll, cb, opt) => fs.onSnapshot(q(coll, opt), snap => { const rows = []; snap.forEach(d => rows.push({ id: d.id, ...d.data() })); cb(rows); }, e => cb([], e)),
    get: async (coll, id) => { const s = await fs.getDoc(fs.doc(db, coll, id)); return s.exists() ? { id: s.id, ...s.data() } : null; },
    set: (coll, id, data) => fs.setDoc(fs.doc(db, coll, id), data),
    update: (coll, id, patch) => fs.updateDoc(fs.doc(db, coll, id), patch),
    del: (coll, id) => fs.deleteDoc(fs.doc(db, coll, id)),
    add: (coll, data) => fs.addDoc(fs.collection(db, coll), data),
    batch: async ops => { // [{op:'set'|'update'|'del', coll, id, data}]
      for (let i = 0; i < ops.length; i += 400) {
        const b = fs.writeBatch(db);
        ops.slice(i, i + 400).forEach(o => { const r = fs.doc(db, o.coll, o.id); if (o.op === "set") b.set(r, o.data); else if (o.op === "update") b.update(r, o.data); else b.delete(r); });
        await b.commit();
      }
    },
    fetchJson: async url => { const r = await fetch(url, { cache: "no-store" }); if (!r.ok) throw new Error(r.status); return r.json(); },
    fetchPlay, searchPlay, analyzeApk, readerFromFile,
    openSec: null,
  };
}

export function mountStoreAdmin(root, deps) {
  if (!document.getElementById("sa2css")) document.head.append($el("style", { id: "sa2css", text: CSS }));
  root.classList.add("sa2");
  root.innerHTML = "";
  const S = { apps: new Map(), cats: [], devs: new Map(), reqs: [], log: [], builtin: new Map(), known: [], tab: "apps", q: "", filter: "all", limit: 50, err: "",
    match: new Map(), hist: [], upd: new Map(), updBusy: false, updChecked: 0 };
  const mine = () => deps.user() || "";
  // ---------- אישורים אישיים: נשמרים ברשומה של כל לקוח (storeGrants/<מכשיר>) ולא בקטלוג המשותף שכל טלפון קורא ----------
  S.grants = new Map(); S.grantsLoaded = false;
  function applyGrants() {
    const by = (kind, id) => [...S.grants].filter(([, g]) => g[kind].has(id)).map(([d]) => d);
    for (const a of S.apps.values()) a.grant = [...new Set([...(a._lg || []), ...by("apps", a.p)])];
    for (const c of S.cats) c.grant = [...new Set([...(c._lg || []), ...by("cats", c.id)])];
    migrateGrants();
  }
  let migrating = false;
  /** העברה חד-פעמית: אישורים שנשמרו בעבר בתוך האפליקציה או הקטגוריה עוברים לרשומת הלקוח ונמחקים מהקטלוג המשותף. */
  async function migrateGrants() {
    if (migrating || !S.grantsLoaded || !S.apps.size) return;
    const apps = [...S.apps.values()].filter(a => (a._lg || []).length), cats = S.cats.filter(c => (c._lg || []).length);
    if (!apps.length && !cats.length) return;
    migrating = true;
    try {
      for (const a of apps) { await setGrants("apps", a.p, a.grant); await deps.update("storeApps", a.p, { grant: [] }); a._lg = []; }
      for (const c of cats) { await setGrants("cats", c.id, c.grant); await deps.update("storeCats", c.id, { grant: [] }); c._lg = []; }
      await bump();
    } catch (e) { S.err = "העברת האישורים לרשומות הלקוחות לא הושלמה: " + (e.message || e); }
    migrating = false;
  }
  async function setGrants(kind, id, list) {
    const want = new Set(list || []);
    const ids = new Set([...want, ...[...S.grants].filter(([, g]) => g[kind].has(id)).map(([d]) => d)]);
    for (const dev of ids) {
      const cur = S.grants.get(dev) || { apps: new Set(), cats: new Set() };
      const should = want.has(dev);
      if (cur[kind].has(id) === should) continue;
      const n = { apps: new Set(cur.apps), cats: new Set(cur.cats) };
      if (should) n[kind].add(id); else n[kind].delete(id);
      await deps.set("storeGrants", dev, { apps: [...n.apps], cats: [...n.cats], updatedAt: deps.now() });
      S.grants.set(dev, n);
    }
  }

  // ---------- שכבת נתונים ----------
  const bump = () => deps.set("storeApps", "_meta", { rev: deps.now() });
  const log = (action, target, name, details) => deps.add("storeLog", { at: deps.now(), by: mine(), action, target: target || "", name: name || "", details: details || "" }).catch(() => {});
  const eff = () => {
    const list = [];
    for (const [p, b] of S.builtin) if (!S.apps.has(p)) list.push(norm({ ...b, p }, true));
    for (const [p, d] of S.apps) list.push(norm({ ...d, p }, S.builtin.has(p)));
    return list;
  };
  const catsList = () => {
    const rec = S.cats.filter(c => !c.deleted).sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
    const known = new Set(rec.flatMap(c => [c.name, ...(c.aliases || [])]));
    const gone = new Set(S.cats.filter(c => c.deleted).map(c => c.name));
    const implicit = new Map();
    for (const a of eff()) for (const n of a.cats) if (!known.has(n) && !gone.has(n)) implicit.set(n, (implicit.get(n) || 0) + 1);
    return { rec, implicit: [...implicit.keys()].sort((a, b) => a.localeCompare(b, "he")) };
  };
  const catOf = name => S.cats.find(c => !c.deleted && (c.name === name || (c.aliases || []).includes(name)));
  const countIn = c => { const names = new Set([c.name, ...(c.aliases || [])]); return eff().filter(a => a.cats.some(n => names.has(n))).length; };

  // ---------- שלד ----------
  S.tab = "reqs";
  const stats = $el("div", { class: "muted" });
  const list = $el("div");
  const tabs = $el("div", { class: "subtabs", style: "flex-wrap:wrap" });
  const body = $el("div");
  const head = $el("div", { class: "card" },
    $el("h2", { text: "ניהול חנות האפליקציות" }),
    $el("p", { class: "muted", text: "כל שינוי כאן מגיע לחנות מבצר שבמכשירי הלקוחות בלי התקנה מחדש ובלי גרסה חדשה, בהתאם להרשאות של כל לקוח." }),
    $el("button", { class: "big", text: "＋ הוספת אפליקציה", onclick: () => openWizard() }),
    stats);
  root.append(head, tabs, body);
  const TABS = [["reqs", "בקשות לקוחות"], ["apps", "אפליקציות"], ["upd", "עדכונים"], ["cats", "קטגוריות"], ["hist", "היסטוריית בקשות"], ["log", "היסטוריית פעולות"]];
  function renderTabs() {
    tabs.innerHTML = "";
    TABS.forEach(([k, t]) => {
      const n = k === "reqs" ? S.reqs.length : 0;
      tabs.append($el("button", { class: S.tab === k ? "on" : "", onclick: () => { S.tab = k; render(); } }, t, n ? $el("span", { class: "n", text: n }) : null));
    });
  }
  function render() {
    renderTabs();
    const all = eff();
    const pub = all.filter(a => a.pub === "published" && !a.disabled && !a.removed).length;
    stats.textContent = `${pub} אפליקציות פעילות בחנות · ${all.filter(a => a.pub === "draft").length} טיוטות · ${all.filter(a => a.disabled).length} מושבתות · ${S.reqs.length} בקשות ממתינות`;
    body.innerHTML = "";
    if (S.err) body.append($el("div", { class: "bad", text: S.err }));
    ({ apps: renderApps, cats: renderCats, reqs: renderReqs, log: renderLog, upd: renderUpd, hist: renderHist })[S.tab]();
  }

  // ---------- אפליקציות ----------
  function iconBox(a, size) {
    const b = $el("div", { class: "ico" });
    if (size) b.style.cssText = `width:${size}px;height:${size}px`;
    const letter = () => { b.textContent = (a.name || "?").trim().slice(0, 1).toUpperCase(); };
    if (a.icon) { const i = $el("img", { src: a.icon, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }); i.onerror = () => { i.remove(); letter(); }; b.append(i); } else letter();
    return b;
  }
  function statusChips(a) {
    const c = [];
    const chip = (t, cls) => c.push($el("span", { class: "chip " + (cls || ""), text: t }));
    if (a.disabled) chip("מושבתת", "bad"); else if (a.removed) chip("הוסרה", "bad"); else if (a.pub === "draft") chip("טיוטה", "warn");
    else chip(ACCESS_LABEL[a.access] || a.access, a.access === "open" ? "ok" : a.access === "blocked" ? "bad" : "warn");
    if (a.access === "tracks") chip("מסלולים: " + (a.tracks.map(t => (TRACKS.find(x => x[0] === t) || [0, t])[1]).join(", ") || "—"));
    if (a.access === "clients" || a.grant.length) chip(a.grant.length + " לקוחות");
    if (a.vis === "hidden") chip("מוסתרת"); if (a.vis === "locked") chip("לא זמינה להתקנה");
    if (a.kind === "game") chip("משחק");
    return c;
  }
  function renderApps() {
    const all = eff();
    const fl = {
      all: ["הכול", a => !a.removed], draft: ["טיוטות", a => a.pub === "draft"], off: ["מושבתות", a => a.disabled], admin: ["באישור מנהל", a => a.access === "admin"],
      blocked: ["חסומות", a => a.access === "blocked"], hidden: ["מוסתרות", a => a.vis !== "shown"], game: ["משחקים", a => a.kind === "game"],
      granted: ["אושרו ללקוחות מסוימים", a => a.grant.length > 0], common: ["נפוצות ומומלצות", a => a.popular || a.featured],
      risky: ["עם אזהרות סיכון", a => assessRisks(a).some(r => r.level === "high")],
    };
    const search = $el("input", { type: "search", placeholder: "חיפוש לפי שם, מזהה חבילה או קטגוריה", value: S.q, "aria-label": "חיפוש באפליקציות" });
    search.oninput = () => { S.q = search.value; S.limit = 50; draw(); };
    const sel = $el("select", { "aria-label": "סינון" }, Object.entries(fl).map(([k, [t]]) => $el("option", { value: k, selected: S.filter === k, text: t })));
    sel.onchange = () => { S.filter = sel.value; S.limit = 50; draw(); };
    const box = $el("div", { class: "card" }, $el("div", { class: "bar" }, $el("div", { style: "flex:2;min-width:180px" }, search), $el("div", { style: "flex:1;min-width:120px" }, sel)), list);
    body.append(box);
    function draw() {
      const q = S.q.trim().toLowerCase();
      let rows = all.filter(fl[S.filter][1]).filter(a => !q || a.name.toLowerCase().includes(q) || a.p.toLowerCase().includes(q) || a.cats.join(" ").toLowerCase().includes(q));
      rows.sort((a, b) => (b.updatedAt || b.addedAt || 0) - (a.updatedAt || a.addedAt || 0) || a.name.localeCompare(b.name, "he"));
      list.innerHTML = "";
      if (!rows.length) list.append($el("p", { class: "muted", text: "לא נמצאו אפליקציות." }));
      rows.slice(0, S.limit).forEach(a => list.append(appRow(a)));
      if (rows.length > S.limit) list.append($el("button", { class: "sec", text: `הצג עוד (${rows.length - S.limit})`, onclick: () => { S.limit += 60; draw(); } }));
    }
    draw();
  }
  function appRow(a) {
    const edit = $el("button", { class: "sec", text: "עריכה", onclick: () => openWizard({ edit: a }) });
    const off = a.disabled
      ? $el("button", { class: "sec", text: "הפעלה מחדש", onclick: () => toggleDisabled(a, false) })
      : $el("button", { class: "danger", text: "השבתה", onclick: () => toggleDisabled(a, true) });
    const grants = a.kind === "game" ? null : $el("button", { class: "sec", text: "אישורים ושליחה", onclick: () => manageGrants(a) });
    return $el("div", { class: "arow" }, iconBox(a),
      $el("div", { class: "mid" }, $el("b", { text: a.name }), $el("div", { class: "muted ltr", style: "direction:ltr;text-align:right", text: a.p }),
        $el("div", { class: "muted", text: (a.cats.join(" · ") || "ללא קטגוריה") + (a.verName ? " · גרסה " + a.verName : "") + (a.builtin ? " · מובנית" : "") }),
        $el("div", { class: "chips" }, statusChips(a), riskChips(a))),
      $el("div", { class: "btns" }, grants, edit, off));
  }
  async function toggleDisabled(a, on) {
    let reason = "";
    if (on) {
      reason = prompt("להשבית את \"" + a.name + "\" מיד אצל כל הלקוחות? היא תיעלם מהחנות ותיחסם גם אם כבר מותקנת.\nסיבה (לתיעוד):", "");
      if (reason === null) return;
    }
    try {
      await saveApp({ ...rawOf(a), disabled: on, disabledReason: reason || "", disabledAt: on ? deps.now() : 0 }, on ? "השבתה" : "הפעלה מחדש", a.name, reason);
    } catch (e) { alert("לא הצליח: " + e.message); }
  }
  /** מסמך מלא לשמירה מתוך רשומה מנורמלת (כולל רשומה מובנית שעוד אין לה עדכון). */
  function rawOf(a) {
    return { p: a.p, name: a.name, cats: a.cats, desc: a.desc, icon: a.icon, dev: a.dev, verName: a.verName, vc: a.vc, size: a.size, minSdk: a.minSdk, perms: a.perms, sig: a.sig,
      apkSha: a.apkSha, flags: a.flags, warnings: a.warnings, kind: a.kind, access: a.access, tracks: a.tracks, grant: a.grant, vis: a.vis, pub: a.pub, disabled: a.disabled,
      disabledReason: a.disabledReason, disabledAt: a.disabledAt, featured: a.featured, popular: a.popular, src: a.src, addedAt: a.addedAt || deps.now(),
      ...(a.kind === "game" ? { status: a.raw.status, ver: a.raw.ver, checked: a.raw.checked, lock: a.raw.lock, notes: a.raw.notes } : {}) };
  }
  /** בונה את המסמך כפי שהמכשירים קוראים אותו ושומר. שדות ישנים (hidden, kind, c) נשמרים לתאימות למכשירים בגרסה ישנה. */
  async function saveApp(d, action, name, details) {
    const cats = (d.cats || []).filter(Boolean);
    const kind = d.kind === "game" ? "game" : d.access === "admin" ? "admin" : "";
    const legacyHidden = d.pub !== "published" || !!d.disabled || ["blocked", "tracks", "clients"].includes(d.access) || d.vis !== "shown";
    const doc = {
      ...d, v: 2, p: d.p, name: d.name, c: cats[0] || "שונות", cats: cats.length ? cats : ["שונות"], desc: d.desc || "", icon: d.icon || "", kind,
      hidden: legacyHidden, featured: !!d.featured, popular: !!d.popular, updatedAt: deps.now(), updatedBy: mine(), addedAt: d.addedAt || deps.now(),
    };
    delete doc.raw; delete doc.id; delete doc._lg;
    await setGrants("apps", d.p, d.grant || []);
    doc.grant = []; // האישורים האישיים נשמרים ברשומת הלקוח, לא כאן
    await deps.set("storeApps", d.p, doc);
    await bump();
    await log(action, d.p, name || d.name, details || "");
  }

  // ---------- אשף הוספה / עריכה ----------
  function openWizard(opt = {}) {
    const editing = opt.edit || null;
    const req = opt.req || null;
    const f = editing ? { ...rawOfN(editing) } : blank();
    function blank() { return { p: "", name: "", cats: [], desc: "", icon: "", dev: "", verName: "", vc: 0, size: 0, minSdk: 0, perms: [], sig: "", apkSha: "", flags: {}, warnings: [], kind: "", access: "open", tracks: [], grant: [], vis: "shown", pub: "published", disabled: false, featured: false, popular: false, src: "manual" }; }
    function rawOfN(a) { return { ...rawOf(a), addedAt: a.addedAt }; }
    if (req && !editing) { const g = pkgFromInput(req.target); if (g) f.p = g; f.name = req.label && !PKG_RE.test(req.label) ? req.label : ""; f.access = "clients"; }
    let candidate = null, apkInfo = null, srcTab = "search", ack = false, busy = false;
    const ov = $el("div", { class: "ov", role: "dialog", "aria-modal": "true" });
    const sheet = $el("div", { class: "sheet" });
    ov.append(sheet);
    ov.addEventListener("click", e => { if (e.target === ov) close(); });
    const close = () => { ov.remove(); document.body.style.overflow = ""; };
    document.body.style.overflow = "hidden";
    root.append(ov);
    const isGame = f.kind === "game";

    function sourcePanel() {
      const wrap = $el("div");
      const tabsRow = $el("div", { class: "src" });
      (editing ? [["apk", "עדכון מקובץ APK"]] : [["search", "חיפוש לפי שם"], ["link", "קישור Google Play"], ["apk", "העלאת קובץ APK"], ["pkg", "מזהה חבילה"]]).forEach(([k, t]) => tabsRow.append($el("button", { class: srcTab === k ? "on" : "", text: t, onclick: () => { srcTab = k; paint(); } })));
      wrap.append(tabsRow);
      const status = $el("div", { class: "muted prog", "aria-live": "polite" });
      const out = $el("div");
      const run = async fn => { status.textContent = "טוען…"; out.innerHTML = ""; try { await fn(); } catch (e) { status.textContent = ""; out.append($el("div", { class: "bad", text: e.message || String(e) })); } };
      if (editing) srcTab = "apk";
      if (srcTab === "search") {
        const q = $el("input", { type: "search", placeholder: "שם האפליקציה (בעברית או באנגלית)", "aria-label": "שם האפליקציה" });
        const go = $el("button", { text: "חיפוש", onclick: () => run(async () => {
          const s = q.value.trim(); if (s.length < 2) throw new Error("כתוב לפחות שתי אותיות.");
          const local = searchLocal(s, [...S.builtin.entries()].map(([p, b]) => ({ pkg: p, name: b.name, icon: b.icon, desc: b.d, cat: b.c })).concat(S.known), 6);
          const rows = local.map(l => ({ pkg: l.pkg, name: l.name, icon: l.icon || "", desc: l.desc || "", dev: "", src: "known" }));
          const show = () => { out.innerHTML = ""; const box = $el("div", { class: "res" }); if (!rows.length) box.append($el("p", { class: "muted", style: "padding:10px", text: "לא נמצאו תוצאות." })); rows.forEach(r => box.append(resultRow(r))); out.append(box); };
          status.textContent = "מחפש גם ב-Google Play…"; show();
          try {
            const pl = await deps.searchPlay(s, 6);
            for (const x of pl) if (!rows.some(r => r.pkg === x.pkg)) rows.push({ pkg: x.pkg, name: x.name, icon: x.icon, desc: x.desc, dev: x.dev, src: "play" });
            status.textContent = ""; show();
          } catch (e) { status.textContent = "החיפוש ב-Google Play לא זמין כרגע (" + (e.message || "שגיאה") + "). אפשר להדביק קישור, להעלות APK או למלא ידנית."; show(); }
        }) });
        q.addEventListener("keydown", e => { if (e.key === "Enter") go.click(); });
        wrap.append($el("div", { class: "row" }, q, $el("div", { style: "flex:none" }, go)));
      } else if (srcTab === "link" || srcTab === "pkg") {
        const q = $el("input", { type: "text", class: "ltr", dir: "ltr", placeholder: srcTab === "link" ? "https://play.google.com/store/apps/details?id=…" : "com.example.app", "aria-label": "קישור או מזהה חבילה" });
        const go = $el("button", { text: "טעינת פרטים", onclick: () => run(async () => {
          const p = pkgFromInput(q.value);
          if (!p) throw new Error(srcTab === "link" ? "לא זוהה מזהה חבילה בקישור. צריך קישור מהצורה play.google.com/store/apps/details?id=…" : "מזהה חבילה לא תקין. דוגמה: com.example.app");
          await loadPkg(p, status);
        }) });
        q.addEventListener("keydown", e => { if (e.key === "Enter") go.click(); });
        wrap.append($el("div", { class: "row" }, q, $el("div", { style: "flex:none" }, go)));
      } else {
        const file = $el("input", { type: "file", accept: ".apk,application/vnd.android.package-archive", "aria-label": "קובץ APK" });
        file.onchange = () => run(async () => {
          const fl = file.files[0]; if (!fl) return;
          if (!/\.apk$/i.test(fl.name)) throw new Error("צריך קובץ עם סיומת apk. קבצי AAB, XAPK ו-APKS לא נתמכים.");
          const info = await deps.analyzeApk(deps.readerFromFile(fl), t => { status.textContent = t; });
          if (editing && info.pkg !== f.p) throw new Error("הקובץ שייך לאפליקציה אחרת (" + info.pkg + "), לא ל-" + f.p + ".");
          apkInfo = info;
          f.src = "apk";
          fill({ pkg: info.pkg, name: editing ? "" : info.name, icon: info.iconDataUrl && info.iconDataUrl.length < 30000 ? info.iconDataUrl : "", verName: info.verName, vc: info.verCode, size: info.size, minSdk: info.minSdk,
            perms: info.perms, sig: info.sigs.join(","), apkSha: info.sha256, flags: info.flags, warnings: info.warnings, src: "apk" });
          status.textContent = "";
          out.append($el("div", { class: "good", text: "הקובץ נותח במלואו בדפדפן שלך (לא הועלה לשום מקום). משלים תיאור ואייקון מ-Google Play…" }));
          try { const pl = await deps.fetchPlay(info.pkg); if (pl.icon) f.icon = pl.icon; fill({ ...pl, name: "", verName: "", minSdk: 0, cat: pl.category, onPlay: pl.onPlay }, true); }
          catch (e) { out.append($el("div", { class: "warn", text: "לא הצלחתי להשלים תיאור ושם מפתח מ-Google Play. אפשר למלא ידנית." })); }
          paintForm();
        });
        wrap.append($el("p", { class: "muted", text: "הקובץ נקרא בתוך הדפדפן בלבד. מזהים: שם, אייקון, גרסה, גודל, גרסת אנדרואיד, הרשאות, חתימה דיגיטלית, דפדפן פנימי ופרסומות." }), file);
      }
      wrap.append(status, out);
      return wrap;
    }
    function resultRow(r) {
      const a = { name: r.name, icon: r.icon };
      return $el("div", { class: "arow", role: "button", tabindex: "0", onclick: () => pick(r) },
        iconBox(a), $el("div", { class: "mid" }, $el("b", { text: r.name }), $el("div", { class: "muted", style: "direction:ltr;text-align:right", text: r.pkg + (r.dev ? " · " + r.dev : "") }),
          $el("div", { class: "muted", text: r.src === "known" ? "מהקטלוג שלנו" : "Google Play" })), $el("button", { text: "בחירה" }));
    }
    async function pick(r) {
      f.p = r.pkg;
      if (r.src === "known") { fill({ pkg: r.pkg, name: r.name, icon: r.icon, desc: r.desc }); }
      else fill({ pkg: r.pkg, name: r.name, icon: r.icon, desc: r.desc, dev: r.dev });
      paint();
      try { const pl = await deps.fetchPlay(r.pkg); fill({ ...pl, cat: pl.category, onPlay: pl.onPlay }, true); paint(); } catch (e) {}
    }
    async function loadPkg(p, status) {
      status.textContent = "קורא את עמוד האפליקציה ב-Google Play…";
      const pl = await deps.fetchPlay(p);
      if (!pl.onPlay) { fill({ pkg: p, onPlay: false }); paint(); throw new Error("האפליקציה לא נמצאה ב-Google Play. אפשר למלא ידנית או להעלות APK, אבל הלקוחות לא יוכלו להתקין אותה מהחנות."); }
      fill({ ...pl, cat: pl.category, onPlay: true }); status.textContent = ""; paint();
    }
    /** ממלא את הטופס. soft=true: ממלא רק שדות ריקים (השלמה). */
    function fill(c, soft) {
      const set = (k, v) => { if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length) || v === 0) return; if (soft && f[k] && (!Array.isArray(f[k]) || f[k].length)) return; f[k] = v; };
      if (c.pkg && !soft) f.p = c.pkg; else if (c.pkg && !f.p) f.p = c.pkg;
      set("name", c.name); set("icon", c.icon); set("desc", c.desc); set("dev", c.dev); set("verName", c.verName); set("vc", c.vc); set("size", c.size); set("minSdk", c.minSdk);
      set("perms", c.perms); set("sig", c.sig); set("apkSha", c.apkSha); set("flags", c.flags && Object.keys(c.flags).length ? c.flags : null); set("warnings", c.warnings); if (c.src && !soft) f.src = c.src;
      if (c.cat && !f.cats.length) { const m = [...S.cats.filter(x => !x.deleted).map(x => x.name), ...catsList().implicit].find(n => n === c.cat); f.cats = [m || c.cat]; }
      if (c.onPlay !== undefined) candidate = { ...(candidate || {}), onPlay: c.onPlay };
    }

    // ----- הטופס -----
    const formBox = $el("div");
    function paintForm() {
      formBox.innerHTML = "";
      const dup = dupChecks();
      const fld = (label, input, hint) => $el("div", {}, $el("label", { class: "fl", text: label }), input, hint ? $el("div", { class: "muted", style: "font-size:13px;margin:2px 0", text: hint }) : null);
      const tx = (key, o = {}) => { const i = $el("input", { type: o.type || "text", value: f[key] ?? "", dir: o.ltr ? "ltr" : null, class: o.ltr ? "ltr" : "", "aria-label": o.label || key, placeholder: o.ph || "" }); i.oninput = () => { f[key] = o.num ? Number(i.value) || 0 : i.value; if (o.after) o.after(); }; return i; };
      // פרטים
      const pkgIn = tx("p", { ltr: true, label: "מזהה חבילה" });
      if (editing) { pkgIn.readOnly = true; pkgIn.style.background = "#F1F4F9"; }
      formBox.append($el("div", { class: "row", style: "align-items:flex-start;margin-top:10px" }, iconBox({ name: f.name || "?", icon: f.icon }, 64),
        $el("div", { style: "flex:3" }, fld("שם האפליקציה (בעברית)", tx("name", { label: "שם" })))));
      formBox.append(fld("מזהה חבילה", pkgIn, editing ? "מזהה לא משתנה בעריכה." : "לדוגמה: com.waze"));
      formBox.append(fld("תיאור בעברית", (() => { const t = $el("textarea", { class: "sa", "aria-label": "תיאור" }); t.value = f.desc || ""; t.oninput = () => f.desc = t.value; return t; })()));
      formBox.append($el("div", { class: "row" }, fld("שם המפתח", tx("dev", { label: "מפתח" })), fld("כתובת אייקון", tx("icon", { ltr: true, label: "אייקון", after: () => {} }))));
      formBox.append($el("div", { class: "row" }, fld("גרסה", tx("verName", { ltr: true, label: "גרסה" })), fld("מספר גרסה (versionCode)", tx("vc", { ltr: true, num: true, label: "versionCode" }))));
      formBox.append($el("div", { class: "row" },
        fld("גודל", $el("input", { type: "text", readonly: true, value: fmtSize(f.size) || "לא ידוע", "aria-label": "גודל" }), f.size ? "" : "מתמלא מקובץ APK"),
        fld("אנדרואיד מינימלי", $el("input", { type: "text", readonly: true, value: sdkName(f.minSdk) || "לא ידוע", "aria-label": "אנדרואיד מינימלי" }), f.minSdk ? "" : "מתמלא מקובץ APK או מ-Google Play")));
      // הרשאות
      if (f.perms.length) {
        const pc = $el("div", { class: "pc" });
        f.perms.forEach(p => pc.append($el("span", { class: SENSITIVE[p] ? "s" : "", text: SENSITIVE[p] ? "⚠ " + SENSITIVE[p] : p.replace("android.permission.", "") })));
        formBox.append($el("label", { class: "fl", text: `הרשאות שהאפליקציה דורשת (${f.perms.length})` }), pc);
      } else formBox.append($el("div", { class: "muted", style: "margin-top:8px", text: "הרשאות: לא ידוע. מתמלא רק מקובץ APK." }));
      if (f.sig) formBox.append(fld("חתימה דיגיטלית (SHA-256 של התעודה)", tx("sig", { ltr: true, label: "חתימה" }), "נשמרת לבקרה: גרסה חתומה במפתח אחר תיחשב חשודה."));
      // קטגוריות
      const cl = catsList();
      const names = [...cl.rec.map(c => c.name), ...cl.implicit];
      const catPick = $el("div", { class: "picker" });
      const draw = () => { catPick.innerHTML = ""; [...new Set([...names, ...f.cats])].forEach(n => { const cb = $el("input", { type: "checkbox", checked: f.cats.includes(n) }); cb.onchange = () => { f.cats = cb.checked ? [...f.cats, n] : f.cats.filter(x => x !== n); }; catPick.append($el("label", {}, cb, n)); }); };
      draw();
      const newCat = $el("input", { type: "text", placeholder: "קטגוריה חדשה…", "aria-label": "קטגוריה חדשה" });
      const addCat = $el("button", { class: "sec", text: "הוספה", onclick: async () => { const n = newCat.value.trim(); if (!n) return; if (!names.includes(n) && !catOf(n)) await createCat(n); if (!f.cats.includes(n)) f.cats.push(n); names.includes(n) || names.push(n); newCat.value = ""; draw(); } });
      formBox.append($el("label", { class: "fl", text: "קטגוריות (אפשר כמה)" }), catPick, $el("div", { class: "row", style: "margin-top:6px" }, newCat, $el("div", { style: "flex:none" }, addCat)));
      // הרשאות גישה
      formBox.append($el("label", { class: "fl", text: "מי יכול להשתמש באפליקציה" }));
      const accBox = $el("div"), detail = $el("div");
      const drawAcc = () => {
        accBox.innerHTML = "";
        ACCESS.forEach(([k, t, d]) => {
          const r = $el("input", { type: "radio", name: "acc", checked: f.access === k });
          r.onchange = () => { f.access = k; drawAcc(); };
          accBox.append($el("label", { class: "opt" + (f.access === k ? " on" : "") }, r, $el("div", {}, t, $el("small", { text: d }))));
        });
        detail.innerHTML = "";
        if (f.access === "tracks") { const pc = $el("div", { class: "picker" }); TRACKS.forEach(([k, t]) => { const cb = $el("input", { type: "checkbox", checked: f.tracks.includes(k) }); cb.onchange = () => { f.tracks = cb.checked ? [...f.tracks, k] : f.tracks.filter(x => x !== k); }; pc.append($el("label", {}, cb, t)); }); detail.append(pc); }
        if (f.access === "clients") detail.append(devicePicker(f.grant, v => { f.grant = v; }));
        else if (f.grant.length) detail.append($el("div", { class: "muted", text: `אושרה במיוחד ל-${f.grant.length} לקוחות (בנוסף להגדרה).` }));
      };
      drawAcc();
      formBox.append(accBox, detail);
      formBox.append($el("label", { class: "fl", text: "הצגה בחנות" }));
      const vs = $el("select", { "aria-label": "הצגה" }, VIS.map(([k, t]) => $el("option", { value: k, selected: f.vis === k, text: t })));
      vs.onchange = () => f.vis = vs.value;
      formBox.append(vs);
      const fl = (key, t) => { const cb = $el("input", { type: "checkbox", checked: !!f[key] }); cb.onchange = () => f[key] = cb.checked; return $el("label", { style: "margin-left:14px" }, cb, " " + t); };
      formBox.append($el("div", { style: "margin-top:10px" }, fl("featured", "מומלצת"), fl("popular", "פופולרית")));
      // בדיקות איכות
      const qc = $el("div");
      dup.forEach(m => qc.append($el("div", { class: m.level, text: m.text })));
      (f.warnings || []).forEach(w => qc.append($el("div", { class: "warn", text: "⚠ " + w })));
      assessRisks({ ...f, onPlay: candidate ? candidate.onPlay : undefined }).filter(r => r.level !== "info" && !(f.warnings || []).some(w => w.slice(0, 18) === r.text.slice(0, 18)))
        .forEach(r => qc.append($el("div", { class: r.level === "high" ? "bad" : "warn", text: (r.level === "high" ? "⛔ " : "⚠ ") + r.text })));
      if (candidate && candidate.onPlay === false) qc.append($el("div", { class: "warn", text: "האפליקציה לא נמצאה ב-Google Play. מכיוון שההתקנה בחנות היא דרך Google Play, לקוחות לא יוכלו להתקין אותה." }));
      if (!f.sig && f.src !== "apk" && !editing) qc.append($el("div", { class: "warn", text: "לא נבדקה חתימה דיגיטלית ולא נבדקו הרשאות. לבדיקה מלאה אפשר להעלות את קובץ ה-APK." }));
      if (qc.children.length) formBox.append($el("label", { class: "fl", text: "בדיקות לפני פרסום" }), qc);
      const needAck = f.pub === "published" && (dup.some(d => d.level === "warn" || d.text.includes("החתימה הדיגיטלית שונה")) || (f.warnings || []).length || (f.perms || []).some(p => SENSITIVE[p]) || assessRisks(f).some(r => r.level === "high"));
      if (needAck) { const cb = $el("input", { type: "checkbox", checked: ack }); cb.onchange = () => ack = cb.checked; formBox.append($el("label", { class: "opt", style: "margin-top:10px" }, cb, $el("div", {}, "קראתי את האזהרות ואני מאשר לפרסם בכל זאת"))); }
      const msg = $el("div", { class: "msg", role: "alert" });
      formBox.append(msg);
      const bar = $el("div", { class: "sticky" });
      const act = (label, fn, cls) => bar.append($el("button", { class: cls || "", text: label, onclick: async e => { if (busy) return; busy = true; e.target.disabled = true; msg.className = "msg"; msg.textContent = ""; try { await fn(); } catch (er) { msg.textContent = er.message || String(er); msg.classList.add("err"); } finally { busy = false; e.target.disabled = false; } } }));
      if (req) {
        act("פרסום ואישור ללקוח המבקש בלבד", () => publish({ mode: "client" }));
        act("פרסום ואישור לכולם", () => publish({ mode: "all" }));
        act("דחיית הבקשה…", async () => { const r = prompt("סיבת הדחייה (תישלח ללקוח):", ""); if (r === null) return; await rejectReq(req, r); close(); }, "danger");
      } else {
        act(editing ? "שמירה ופרסום" : "פרסום בחנות", () => publish({ mode: "normal" }));
        act("שמירה כטיוטה", () => publish({ mode: "draft" }), "sec");
      }
      act("סגירה", async () => close(), "sec");
      formBox.append(bar);
    }
    function dupChecks() {
      const out = [], p = f.p.trim();
      if (p && PKG_RE.test(p) && !editing) {
        if (S.apps.has(p)) out.push({ level: "bad", text: "האפליקציה הזו כבר קיימת בחנות (כפילות). כדי לשנות אותה, סגור, פתח אותה ברשימה ולחץ \"עריכה\"." });
        else if (S.builtin.has(p)) out.push({ level: "bad", text: "האפליקציה כבר ברשימה המובנית של החנות (כפילות). כדי לשנות אותה, סגור, חפש אותה ברשימה ולחץ \"עריכה\"." });
      }
      const nn = normName(f.name);
      if (nn) for (const a of eff()) if (a.p !== p && normName(a.name) === nn) { out.push({ level: "warn", text: `יש כבר אפליקציה בשם דומה: "${a.name}" (${a.p}). בדוק שזו לא כפילות.` }); break; }
      if (f.apkSha) for (const a of eff()) if (a.p !== p && a.apkSha === f.apkSha) { out.push({ level: "bad", text: `אותו קובץ APK כבר הועלה תחת "${a.name}" (${a.p}).` }); break; }
      const old = S.apps.get(p);
      if (old && old.sig && f.sig && !f.sig.split(",").some(s => old.sig.split(",").includes(s))) out.push({ level: "bad", text: "החתימה הדיגיטלית שונה מהחתימה השמורה של האפליקציה הזו. ייתכן קובץ מזויף או מפתח אחר. אל תפרסם בלי לברר." });
      if (f.sig === "" && f.src === "apk") out.push({ level: "bad", text: "הקובץ לא חתום, ולכן לא ניתן לפרסם אותו (אפשר לשמור כטיוטה)." });
      return out;
    }
    function validate(mode) {
      if (!PKG_RE.test(f.p.trim())) throw new Error("מזהה חבילה לא תקין. דוגמה: com.example.app");
      if (!f.name.trim()) throw new Error("חסר שם לאפליקציה.");
      if (!editing && dupChecks().some(x => x.text.includes("(כפילות)"))) throw new Error("האפליקציה כבר קיימת בחנות. עריכה נעשית מהרשימה, לא מהוספה.");
      if (mode === "draft") return;
      if (!f.cats.length) throw new Error("בחר לפחות קטגוריה אחת.");
      if (f.access === "tracks" && !f.tracks.length) throw new Error("בחר לפחות מסלול אחד.");
      const d = dupChecks();
      if (d.some(x => x.text.includes("לא חתום")) || d.some(x => x.text.includes("אותו קובץ APK"))) throw new Error("יש בעיה שחוסמת פרסום (למעלה באדום). תקן, או שמור כטיוטה.");
      if (d.some(x => x.text.includes("החתימה הדיגיטלית שונה")) && !ack) throw new Error("החתימה שונה מהשמורה. סמן אישור אחרי שבדקת.");
      if (((f.warnings || []).length || d.some(x => x.level === "warn") || (f.perms || []).some(p => SENSITIVE[p]) || assessRisks(f).some(r => r.level === "high")) && !ack) throw new Error("יש אזהרות. קרא אותן וסמן אישור לפני פרסום.");
    }
    async function publish({ mode }) {
      f.p = f.p.trim(); f.name = f.name.trim();
      validate(mode === "draft" ? "draft" : "pub");
      const d = { ...f, pub: mode === "draft" ? "draft" : "published" };
      if (req && mode === "client") {
        d.grant = [...new Set([...(d.grant || []), req.deviceId])];
        if (!editing) d.access = "clients";
      }
      if (req && mode === "all") { if (!editing || d.access === "clients" || d.access === "blocked") d.access = "open"; }
      await saveApp(d, mode === "draft" ? "שמירה כטיוטה" : editing ? "עדכון" : "פרסום", d.name, `${ACCESS_LABEL[d.access]}${d.cats.length ? " · " + d.cats.join(", ") : ""}${req ? " · בעקבות בקשה" : ""}`);
      if (req) await answerReq(req, "approved", mode === "client" ? "האפליקציה אושרה עבורך ונוספה לחנות מבצר." : "האפליקציה נוספה לחנות מבצר.", mode);
      close();
    }

    function paint() {
      sheet.innerHTML = "";
      sheet.append($el("button", { class: "sec", style: "float:left;margin:0", text: "✕ סגירה", onclick: close }),
        $el("h2", { text: editing ? "עריכת " + editing.name : req ? "בקשת לקוח: " + (req.label || req.target) : "הוספת אפליקציה" }));
      if (req) sheet.append($el("div", { class: "muted", text: `מבקש: ${S.devs.get(req.deviceId) || "לקוח"} · ${fmtTime(req.createdAt)}` }));
      if (editing && editing.kind === "game") { sheet.append($el("div", { class: "warn", text: "זה משחק. משחקים מנוהלים במאגר המשחקים (סטטוס, חתימה וגרסה שנבדקה)." }), $el("button", { text: "פתיחת מאגר המשחקים", onclick: () => { close(); deps.openSec && deps.openSec("store"); } })); return; }
      if (!editing) sheet.append(sourcePanel());
      sheet.append(formBox);
      paintForm();
    }
    paint();
    if (req && !editing) {
      // בקשת לקוח: מנסים למלא אוטומטית לפי המזהה או השם
      const g = pkgFromInput(req.target);
      (async () => { try {
        if (g) { const pl = await deps.fetchPlay(g); fill({ ...pl, cat: pl.category, onPlay: pl.onPlay }); paint(); }
        else { const s = (req.label || req.target || "").trim(); const loc = searchLocal(s, S.known, 1)[0]; if (loc) { fill({ pkg: loc.pkg, name: loc.name }); const pl = await deps.fetchPlay(loc.pkg); fill({ ...pl, cat: pl.category, onPlay: pl.onPlay }, true); paint(); } }
      } catch (e) {} })();
    }
  }

  function devicePicker(selected, onChange) {
    const box = $el("div");
    const q = $el("input", { type: "search", placeholder: "חיפוש לקוח", "aria-label": "חיפוש לקוח" });
    const pk = $el("div", { class: "picker" });
    const draw = () => {
      pk.innerHTML = "";
      const items = [...S.devs.entries()].filter(([, n]) => !q.value || n.includes(q.value));
      if (!items.length) pk.append($el("p", { class: "muted", text: "אין לקוחות מתאימים." }));
      items.forEach(([id, n]) => { const cb = $el("input", { type: "checkbox", checked: selected.includes(id) }); cb.onchange = () => { selected = cb.checked ? [...selected, id] : selected.filter(x => x !== id); onChange(selected); }; pk.append($el("label", {}, cb, n)); });
    };
    q.oninput = draw; draw();
    box.append(q, pk);
    return box;
  }

  // ---------- קטגוריות ----------
  async function createCat(name, icon = "", access = "open") {
    const order = (S.cats.reduce((m, c) => Math.max(m, c.order ?? 0), 0)) + 1;
    const id = slug(name);
    await deps.set("storeCats", id, { name, icon, order, access, tracks: [], grant: [], aliases: [], deleted: false, updatedAt: deps.now() });
    S.cats.push({ id, name, icon, order, access, tracks: [], grant: [], aliases: [], deleted: false });
    await bump(); await log("קטגוריה חדשה", id, name, "");
    return id;
  }
  async function materialize(name) { // קטגוריה מובנית שעוד אין לה רשומה
    const ex = catOf(name); if (ex) return ex;
    const id = await createCat(name); return S.cats.find(c => c.id === id);
  }
  function renderCats() {
    const { rec, implicit } = catsList();
    const add = $el("div", { class: "card" }, $el("h2", { text: "קטגוריות" }),
      $el("p", { class: "muted", text: "סדר הקטגוריות כאן הוא הסדר בחנות. אפשר לשנות שם ואייקון, לקבוע הרשאות לקטגוריה שלמה, להעביר אפליקציות ולמחוק." }),
      $el("button", { text: "＋ קטגוריה חדשה", onclick: () => editCat(null) }));
    const card = $el("div", { class: "card" });
    rec.forEach((c, i) => card.append(catRow(c, i, rec)));
    implicit.forEach(n => card.append($el("div", { class: "arow" }, $el("div", { class: "ico", text: "📁" }),
      $el("div", { class: "mid" }, $el("b", { text: n }), $el("div", { class: "muted", text: "מהרשימה המובנית · " + eff().filter(a => a.cats.includes(n)).length + " אפליקציות" })),
      $el("div", { class: "btns" }, $el("button", { class: "sec", text: "ניהול", onclick: async () => { const c = await materialize(n); render(); editCat(c); } })))));
    if (!rec.length && !implicit.length) card.append($el("p", { class: "muted", text: "אין קטגוריות." }));
    body.append(add, card);
  }
  function catRow(c, i, rec) {
    const n = countIn(c);
    const mv = (d) => async () => { const j = i + d; if (j < 0 || j >= rec.length) return; const arr = rec.slice(); [arr[i], arr[j]] = [arr[j], arr[i]];
      const ops = arr.map((x, k) => ({ op: "update", coll: "storeCats", id: x.id, data: { order: k + 1 } }));
      arr.forEach((x, k) => x.order = k + 1);
      try { await deps.batch(ops); await bump(); await log("שינוי סדר קטגוריות", c.id, c.name, ""); } catch (e) { alert("לא הצליח: " + e.message); } };
    return $el("div", { class: "arow" }, $el("div", { class: "ico", text: c.icon || "📁" }),
      $el("div", { class: "mid" }, $el("b", { text: c.name }), $el("div", { class: "muted", text: n + " אפליקציות" }),
        $el("div", { class: "chips" }, $el("span", { class: "chip " + (c.access === "open" ? "ok" : c.access === "blocked" ? "bad" : "warn"), text: ACCESS_LABEL[c.access || "open"] }))),
      $el("div", { class: "btns", style: "flex-direction:row;flex-wrap:wrap;max-width:150px;justify-content:flex-end" },
        $el("button", { class: "sec", "aria-label": "הזז למעלה", text: "↑", onclick: mv(-1), disabled: i === 0 }), $el("button", { class: "sec", "aria-label": "הזז למטה", text: "↓", onclick: mv(1), disabled: i === rec.length - 1 }),
        $el("button", { class: "sec", text: "עריכה", onclick: () => editCat(c) })));
  }
  function editCat(c) {
    const f = c ? { ...c, tracks: (c.tracks || []).slice(), grant: (c.grant || []).slice() } : { name: "", icon: "", access: "open", tracks: [], grant: [] };
    const ov = $el("div", { class: "ov" }), sheet = $el("div", { class: "sheet" });
    ov.append(sheet); root.append(ov); document.body.style.overflow = "hidden";
    const close = () => { ov.remove(); document.body.style.overflow = ""; };
    ov.addEventListener("click", e => { if (e.target === ov) close(); });
    const msg = $el("div", { class: "msg" });
    function paint() {
      sheet.innerHTML = "";
      const name = $el("input", { type: "text", value: f.name, "aria-label": "שם הקטגוריה" }); name.oninput = () => f.name = name.value;
      const icon = $el("input", { type: "text", value: f.icon || "", placeholder: "אימוג'י, למשל 🏦", "aria-label": "אייקון" }); icon.oninput = () => f.icon = icon.value;
      sheet.append($el("button", { class: "sec", style: "float:left;margin:0", text: "✕ סגירה", onclick: close }), $el("h2", { text: c ? "עריכת קטגוריה" : "קטגוריה חדשה" }),
        $el("label", { class: "fl", text: "שם" }), name, $el("label", { class: "fl", text: "אייקון" }), icon, $el("label", { class: "fl", text: "מי רואה את הקטגוריה" }));
      ACCESS.forEach(([k, t, d]) => { const r = $el("input", { type: "radio", name: "cacc", checked: (f.access || "open") === k }); r.onchange = () => { f.access = k; paint(); }; sheet.append($el("label", { class: "opt" + ((f.access || "open") === k ? " on" : "") }, r, $el("div", {}, t, $el("small", { text: d })))); });
      if (f.access === "tracks") { const pc = $el("div", { class: "picker" }); TRACKS.forEach(([k, t]) => { const cb = $el("input", { type: "checkbox", checked: f.tracks.includes(k) }); cb.onchange = () => { f.tracks = cb.checked ? [...f.tracks, k] : f.tracks.filter(x => x !== k); }; pc.append($el("label", {}, cb, t)); }); sheet.append(pc); }
      if (f.access === "clients") sheet.append(devicePicker(f.grant, v => f.grant = v));
      if (c) {
        const others = S.cats.filter(x => !x.deleted && x.id !== c.id);
        const sel = $el("select", { "aria-label": "העברת כל האפליקציות" }, $el("option", { value: "", text: "בחר קטגוריה…" }), others.map(o => $el("option", { value: o.id, text: o.name })));
        sheet.append($el("label", { class: "fl", text: "העברת כל האפליקציות לקטגוריה אחרת (ואיחוד הקטגוריות)" }), sel,
          $el("button", { class: "sec", text: "העברה ואיחוד", onclick: async () => { const t = others.find(o => o.id === sel.value); if (!t) return; if (!confirm(`להעביר את כל האפליקציות של "${c.name}" אל "${t.name}"? הקטגוריה "${c.name}" תימחק.`)) return;
            try { const aliases = [...new Set([...(t.aliases || []), c.name, ...(c.aliases || [])])]; await deps.update("storeCats", t.id, { aliases, updatedAt: deps.now() }); t.aliases = aliases;
              await deps.update("storeCats", c.id, { deleted: true, updatedAt: deps.now() }); c.deleted = true; await bump(); await log("איחוד קטגוריות", c.id, c.name, "אל " + t.name); close(); render(); } catch (e) { msg.textContent = e.message; msg.className = "msg err"; } } }));
      }
      sheet.append(msg);
      const bar = $el("div", { class: "sticky" });
      bar.append($el("button", { text: "שמירה", onclick: async () => {
        const nm = f.name.trim(); if (!nm) { msg.textContent = "חסר שם."; msg.className = "msg err"; return; }
        if (S.cats.some(x => !x.deleted && x.id !== (c && c.id) && (x.name === nm || (x.aliases || []).includes(nm)))) { msg.textContent = "כבר יש קטגוריה בשם הזה."; msg.className = "msg err"; return; }
        if (f.access === "tracks" && !f.tracks.length) { msg.textContent = "בחר מסלול אחד לפחות."; msg.className = "msg err"; return; }
        try {
          if (!c) { const id = await createCat(nm, f.icon || "", f.access); await setGrants("cats", id, f.grant); await deps.update("storeCats", id, { tracks: f.tracks, grant: [] }); Object.assign(S.cats.find(x => x.id === id), { tracks: f.tracks, grant: f.grant }); }
          else {
            const aliases = (c.aliases || []).slice(); if (nm !== c.name && !aliases.includes(c.name)) aliases.push(c.name);
            const patch = { name: nm, icon: f.icon || "", access: f.access || "open", tracks: f.tracks, grant: f.grant, aliases, updatedAt: deps.now() };
            const renamed = nm !== c.name, oldName = c.name; await setGrants("cats", c.id, f.grant); await deps.update("storeCats", c.id, { ...patch, grant: [] }); Object.assign(c, patch); await bump(); await log(renamed ? "שינוי שם קטגוריה" : "עדכון קטגוריה", c.id, nm, (renamed ? "מ-" + oldName + " · " : "") + ACCESS_LABEL[f.access || "open"]);
          }
          close(); render();
        } catch (e) { msg.textContent = "לא הצליח: " + e.message; msg.className = "msg err"; }
      } }));
      if (c) bar.append($el("button", { class: "danger", text: "מחיקת קטגוריה", onclick: async () => {
        const n = countIn(c);
        if (!confirm(`למחוק את "${c.name}"? ${n ? n + " אפליקציות יישארו בחנות בלי הקטגוריה הזו (אם אין להן אחרת, הן יופיעו תחת \"שונות\")." : ""}`)) return;
        try { await deps.update("storeCats", c.id, { deleted: true, updatedAt: deps.now() }); c.deleted = true; await bump(); await log("מחיקת קטגוריה", c.id, c.name, n + " אפליקציות"); close(); render(); } catch (e) { msg.textContent = e.message; msg.className = "msg err"; } } }));
      sheet.append(bar);
    }
    paint();
  }

  // ---------- בקשות לקוחות ----------
  async function answerReq(r, status, reply, decision) {
    await deps.update("requests", r.id, { status, durationMs: -1, answeredAt: deps.now(), reply: String(reply || "").slice(0, 300), decision: decision || "" });
    await log(status === "approved" ? "אישור בקשת לקוח" : "דחיית בקשת לקוח", r.target, r.label || r.target, (S.devs.get(r.deviceId) || "") + (reply ? " · " + reply : ""));
  }
  async function rejectReq(r, reason) { await answerReq(r, "rejected", reason || "הבקשה לא אושרה.", "reject"); }
  // ---------- הערכת סיכונים ואיתור אוטומטי ----------
  const RISK_CLS = { high: "bad", warn: "warn", info: "" };
  function riskChips(a) {
    const rs = assessRisks(a).filter(r => r.level !== "info");
    return rs.map(r => $el("span", { class: "chip " + RISK_CLS[r.level], title: r.text, text: (r.level === "high" ? "⛔ " : "⚠ ") + ({ ai: "בינה מלאכותית", social: "רשת חברתית", dating: "הכרויות", video: "סרטונים", browser: "דפדפן", webview: "דפדפן פנימי", vpn: "VPN", perm_high: "הרשאות רגישות מאוד", perm: "הרשאות רגישות", ads: "פרסומות", dynload: "קוד דינמי", noplay: "לא ב-Play" })[r.code] || r.code }));
  }
  function riskList(risks) {
    const box = $el("div", { style: "margin:8px 0" });
    risks.filter(r => r.level !== "info").forEach(r => box.append($el("div", { class: r.level === "high" ? "bad" : "warn", text: (r.level === "high" ? "⛔ " : "⚠ ") + r.text })));
    const info = risks.filter(r => r.level === "info");
    info.forEach(r => box.append($el("div", { class: "muted", style: "font-size:13px", text: "ℹ " + r.text })));
    return box;
  }
  /** מאתר את האפליקציה שהלקוח ביקש: מזהה/קישור, אחר כך הקטלוג שלנו, ובסוף חיפוש ב-Google Play. התוצאה נשמרת בזיכרון. */
  async function matchReq(r) {
    if (S.match.has(r.id)) return S.match.get(r.id);
    const res = { state: "loading" };
    S.match.set(r.id, res);
    try {
      const g = pkgFromInput(r.target);
      const text = String(r.label || r.target || "").trim();
      let cand = null;
      const inStore = g && eff().find(a => a.p === g && !a.removed);
      if (inStore) cand = { pkg: g, name: inStore.name, icon: inStore.icon, dev: inStore.dev, desc: inStore.desc, src: "store" };
      else if (g) cand = { pkg: g, name: "", src: "play" };
      else if (text.length > 1) {
        const loc = searchLocal(text, [...S.builtin.entries()].map(([p, b]) => ({ pkg: p, name: b.name, icon: b.icon })).concat(S.known, eff().map(a => ({ pkg: a.p, name: a.name, icon: a.icon }))), 1)[0];
        if (loc) cand = { pkg: loc.pkg, name: loc.name, icon: loc.icon || "", src: "known" };
        else { try { const pl = await deps.searchPlay(text, 3); if (pl.length) cand = { pkg: pl[0].pkg, name: pl[0].name, icon: pl[0].icon, dev: pl[0].dev, desc: pl[0].desc, src: "play", more: pl.slice(1) }; } catch (e) { res.note = "החיפוש ב-Google Play לא זמין כרגע."; } }
      }
      if (cand && !inStore) {
        try { const pl = await deps.fetchPlay(cand.pkg); Object.assign(cand, { name: pl.name || cand.name, icon: pl.icon || cand.icon, dev: pl.dev || cand.dev, desc: pl.desc || cand.desc, verName: pl.verName, minSdk: pl.minSdk, category: pl.category, onPlay: pl.onPlay }); }
        catch (e) { res.note = res.note || "לא הצלחתי לקרוא את עמוד האפליקציה ב-Google Play."; }
      }
      if (cand) { cand.cats = cand.category ? [cand.category] : []; cand.risks = assessRisks({ p: cand.pkg, name: cand.name, cats: cand.cats, onPlay: cand.onPlay }); }
      Object.assign(res, { state: cand ? "found" : "none", cand });
    } catch (e) { Object.assign(res, { state: "none", note: e.message || String(e) }); }
    render();
    return res;
  }
  // ---------- בקשות לקוחות ----------
  function renderReqs() {
    const c = $el("div", { class: "card" }, $el("h2", { text: "בקשות לקוחות" }),
      $el("p", { class: "muted", text: "כשלקוח מבקש אפליקציה, המערכת מנסה לאתר אותה ולהציג פרטים וסיכונים. שום דבר לא מאושר אוטומטית: אתה בוחר למי לאשר. הלקוח מקבל הודעה כשהאפליקציה זמינה." }));
    if (!S.reqs.length) c.append($el("p", { text: "אין בקשות ממתינות." }));
    S.reqs.forEach(r => {
      const m = S.match.get(r.id);
      if (!m) matchReq(r);
      const cand = m && m.cand;
      const have = cand && eff().find(a => a.p === cand.pkg && !a.removed);
      const mid = $el("div", { class: "mid", style: "white-space:normal" },
        $el("b", { style: "white-space:normal", text: r.label || r.target }),
        $el("div", { class: "muted", style: "white-space:normal", text: `${S.devs.get(r.deviceId) || "לקוח"} · ${fmtTime(r.createdAt)}` }));
      if (!m || m.state === "loading") mid.append($el("div", { class: "muted", text: "מאתר את האפליקציה…" }));
      else if (m.state === "none") mid.append($el("div", { class: "warn", text: "לא הצלחתי לאתר אוטומטית. אפשר לחפש ידנית ב\"בדיקה והוספה\"." + (m.note ? " " + m.note : "") }));
      else {
        mid.append($el("div", { class: "arow", style: "border:1px solid #DDE3EE;border-radius:10px;margin-top:6px" }, iconBox({ name: cand.name, icon: cand.icon }),
          $el("div", { class: "mid", style: "white-space:normal" }, $el("b", { style: "white-space:normal", text: "נמצא: " + (cand.name || cand.pkg) }),
            $el("div", { class: "muted", style: "direction:ltr;text-align:right", text: cand.pkg + (cand.dev ? " · " + cand.dev : "") }),
            $el("div", { class: "muted", style: "white-space:normal", text: (cand.verName ? "גרסה " + cand.verName + " · " : "") + (cand.src === "store" ? "כבר בחנות" : cand.src === "known" ? "מהקטלוג שלנו" : "מקור: Google Play") }),
            cand.desc ? $el("div", { class: "muted", style: "white-space:normal;font-size:13px", text: cand.desc.slice(0, 140) + (cand.desc.length > 140 ? "…" : "") }) : null)));
        mid.append(riskList(cand.risks));
        if (m.note) mid.append($el("div", { class: "muted", text: m.note }));
        if (have) mid.append($el("div", { class: "chips" }, $el("span", { class: "chip warn", text: "כבר בחנות: " + (ACCESS_LABEL[have.access] || "") })));
      }
      const btns = $el("div", { class: "btns" });
      if (cand && cand.onPlay !== false) btns.append($el("button", { text: "אישור מהיר…", onclick: () => quickApprove(r, cand, have) }));
      btns.append($el("button", { class: cand ? "sec" : "", text: "בדיקה מלאה (APK, עריכה)", onclick: () => openWizard({ req: r, edit: have || null }) }),
        $el("button", { class: "danger", text: "דחייה", onclick: async () => { const why = prompt("סיבת הדחייה (תישלח ללקוח):", ""); if (why === null) return; try { await rejectReq(r, why); } catch (e) { alert("לא הצליח: " + e.message); } } }));
      btns.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;width:100%"; c.append($el("div", { class: "arow", style: "flex-direction:column;align-items:stretch;gap:8px" }, mid, btns));
    });
    body.append(c);
  }
  /** אישור מהיר: בוחרים למי, רואים סיכונים, ורק אחרי סימון מפורש מפרסמים ומודיעים ללקוח. אין אישור אוטומטי. */
  function quickApprove(r, cand, have) {
    const ov = $el("div", { class: "ov", role: "dialog", "aria-modal": "true" }), sheet = $el("div", { class: "sheet" });
    ov.append(sheet); ov.addEventListener("click", e => { if (e.target === ov) close(); });
    const close = () => { ov.remove(); document.body.style.overflow = ""; };
    document.body.style.overflow = "hidden"; root.append(ov);
    let scope = "client", tr = [], ack = false, busy = false;
    const risks = cand.risks || assessRisks({ p: cand.pkg, name: cand.name });
    const must = needsAck(risks);
    function paint() {
      sheet.innerHTML = "";
      sheet.append($el("button", { class: "sec", style: "float:left;margin:0", text: "✕ סגירה", onclick: close }), $el("h2", { text: "אישור: " + (cand.name || cand.pkg) }),
        $el("div", { class: "muted", text: `מבקש: ${S.devs.get(r.deviceId) || "לקוח"}` }), riskList(risks));
      if (!have) sheet.append($el("div", { class: "warn", text: "האפליקציה תתווסף לחנות לפי פרטי Google Play בלבד: לא נבדקו חתימה והרשאות בפועל. לבדיקה מלאה השתמש ב\"בדיקה מלאה\"." }));
      sheet.append($el("label", { class: "fl", text: "למי לאשר?" }));
      [["client", "ללקוח המבקש בלבד", "רק הלקוח הזה יראה ויתקין."], ["tracks", "למסלול מסוים", "כל הלקוחות במסלולים שתבחר."], ["all", "לכל הלקוחות", "האפליקציה נפתחת לכולם."]].forEach(([k, t, d]) => {
        const rd = $el("input", { type: "radio", name: "qa", checked: scope === k }); rd.onchange = () => { scope = k; paint(); };
        sheet.append($el("label", { class: "opt" + (scope === k ? " on" : "") }, rd, $el("div", {}, t, $el("small", { text: d }))));
      });
      if (scope === "tracks") { const pc = $el("div", { class: "picker" }); TRACKS.forEach(([k, t]) => { const cb = $el("input", { type: "checkbox", checked: tr.includes(k) }); cb.onchange = () => { tr = cb.checked ? [...tr, k] : tr.filter(x => x !== k); }; pc.append($el("label", {}, cb, t)); }); sheet.append(pc); }
      if (must) { const cb = $el("input", { type: "checkbox", checked: ack }); cb.onchange = () => ack = cb.checked; sheet.append($el("label", { class: "opt", style: "margin-top:10px" }, cb, $el("div", {}, "קראתי את האזהרות ואני מאשר בכל זאת"))); }
      const msg = $el("div", { class: "msg", role: "alert" }); sheet.append(msg);
      sheet.append($el("div", { class: "sticky" }, $el("button", { text: "אישור ושליחה ללקוח", onclick: async e => {
        if (busy) return; msg.className = "msg"; msg.textContent = "";
        try {
          if (must && !ack) throw new Error("יש אזהרות. קרא אותן וסמן אישור.");
          if (scope === "tracks" && !tr.length) throw new Error("בחר לפחות מסלול אחד.");
          busy = true; e.target.disabled = true;
          await approveReq(r, cand, have, scope, tr);
          close();
        } catch (er) { msg.textContent = er.message || String(er); msg.classList.add("err"); busy = false; e.target.disabled = false; }
      } }), $el("button", { class: "sec", text: "ביטול", onclick: close })));
    }
    paint();
  }
  async function approveReq(r, cand, have, scope, tr) {
    let d;
    if (have) d = { ...rawOf(have) };
    else d = { p: cand.pkg, name: cand.name || cand.pkg, cats: cand.category ? [cand.category] : ["שונות"], desc: cand.desc || "", icon: cand.icon || "", dev: cand.dev || "", verName: cand.verName || "", vc: 0, size: 0,
      minSdk: cand.minSdk || 0, perms: [], sig: "", apkSha: "", flags: {}, warnings: [], kind: "", access: "clients", tracks: [], grant: [], vis: "shown", pub: "published", disabled: false, featured: false, popular: false, src: "play" };
    if (scope === "client") { d.grant = [...new Set([...(d.grant || []), r.deviceId])]; if (!have) d.access = "clients"; }
    else if (scope === "tracks") { if (!have || d.access !== "open") { d.access = "tracks"; d.tracks = [...new Set([...(d.tracks || []), ...tr])]; } }
    else d.access = "open";
    d.pub = "published"; d.disabled = false; if (d.vis !== "shown") d.vis = "shown";
    const who = scope === "client" ? (S.devs.get(r.deviceId) || "לקוח") : scope === "tracks" ? tr.map(t => (TRACKS.find(x => x[0] === t) || [0, t])[1]).join(", ") : "כל הלקוחות";
    await saveApp(d, have ? "אישור" : "הוספה ואישור", d.name, `${who} · אישור מהיר בעקבות בקשה`);
    await answerReq(r, "approved", scope === "client" ? `האפליקציה "${d.name}" אושרה עבורך וזמינה להתקנה בחנות מבצר.` : `האפליקציה "${d.name}" נוספה לחנות מבצר וזמינה להתקנה.`, scope);
  }
  // ---------- אישורים ושליחה ללקוח ----------
  function manageGrants(a) {
    const ov = $el("div", { class: "ov", role: "dialog", "aria-modal": "true" }), sheet = $el("div", { class: "sheet" });
    ov.append(sheet); ov.addEventListener("click", e => { if (e.target === ov) close(); });
    const close = () => { ov.remove(); document.body.style.overflow = ""; };
    document.body.style.overflow = "hidden"; root.append(ov);
    let picked = [];
    function paint() {
      const cur = eff().find(x => x.p === a.p) || a;
      sheet.innerHTML = "";
      sheet.append($el("button", { class: "sec", style: "float:left;margin:0", text: "✕ סגירה", onclick: close }), $el("h2", { text: "אישורים: " + cur.name }),
        $el("div", { class: "chips" }, statusChips(cur)), riskList(assessRisks(cur)));
      sheet.append($el("label", { class: "fl", text: "לקוחות שאושרו במיוחד (" + cur.grant.length + ")" }));
      if (!cur.grant.length) sheet.append($el("p", { class: "muted", text: "אין אישורים פרטניים." }));
      cur.grant.forEach(id => sheet.append($el("div", { class: "arow" }, $el("div", { class: "mid", text: S.devs.get(id) || "לקוח שהוסר מהניהול" }),
        $el("button", { class: "danger", text: "ביטול אישור", onclick: async () => { if (!confirm(`לבטל את האישור של "${S.devs.get(id) || "הלקוח"}" ל-${cur.name}?`)) return; try { await saveApp({ ...rawOf(cur), grant: cur.grant.filter(x => x !== id) }, "ביטול אישור ללקוח", cur.name, S.devs.get(id) || id); paint(); } catch (e) { alert("לא הצליח: " + e.message); } } }))));
      sheet.append($el("label", { class: "fl", text: "שליחה ללקוח: אישור והודעה שהאפליקציה זמינה" }), devicePicker(picked, v => { picked = v; }),
        $el("button", { text: "אישור ושליחת הודעה", onclick: async () => {
          if (!picked.length) { alert("בחר לפחות לקוח אחד."); return; }
          try {
            const d = { ...rawOf(cur), grant: [...new Set([...cur.grant, ...picked])], pub: cur.pub === "draft" ? "published" : cur.pub, disabled: false };
            if (cur.access === "blocked") d.access = "clients";
            await saveApp(d, "אישור ושליחה ללקוח", cur.name, picked.map(id => S.devs.get(id) || id).join(", "));
            await Promise.all(picked.map(id => deps.add("messages", { deviceId: id, from: "admin", text: `האפליקציה "${cur.name}" זמינה להתקנה בחנות מבצר.`, createdAt: deps.now() })));
            picked = []; paint();
          } catch (e) { alert("לא הצליח: " + e.message); }
        } }));
      sheet.append($el("hr"), $el("button", { class: "danger", text: "ביטול האישור לכל הלקוחות (חסימה)", onclick: async () => {
        if (!confirm(`לחסום את "${cur.name}" לכל הלקוחות ולבטל את כל האישורים הפרטניים? היא תיעלם מהחנות. (אם כבר מותקנת, "השבתה" חוסמת גם אותה.)`)) return;
        try { await saveApp({ ...rawOf(cur), access: "blocked", grant: [], tracks: [] }, "ביטול אישור לכולם", cur.name, ""); paint(); } catch (e) { alert("לא הצליח: " + e.message); }
      } }));
    }
    paint();
  }
  // ---------- עדכונים ----------
  async function checkUpdates() {
    if (S.updBusy) return;
    S.updBusy = true; S.upd = new Map(); S.updChecked = 0; render();
    const apps = eff().filter(a => a.pub === "published" && !a.disabled && !a.removed && a.kind !== "game" && a.verName);
    S.updTotal = apps.length;
    for (const a of apps) {
      if (!S.updBusy) break;
      try { const pl = await deps.fetchPlay(a.p); if (pl.verName && versionChanged(a.verName, pl.verName)) S.upd.set(a.p, { stored: a.verName, play: pl.verName }); }
      catch (e) { S.upd.set(a.p, { err: true }); }
      S.updChecked++;
      if (S.tab === "upd" && S.updChecked % 3 === 0) render();
    }
    S.updBusy = false; render();
  }
  function renderUpd() {
    const c = $el("div", { class: "card" }, $el("h2", { text: "בדיקת עדכונים" }),
      $el("p", { class: "muted", text: "משווה את הגרסה השמורה בחנות לגרסה שב-Google Play. הגרסה מ-Google Play משוערת (מבנה פנימי של גוגל). גרסה חדשה אינה בהכרח בעיה, אבל כדאי לבדוק אם נוספו הרשאות או דפדפן פנימי, ולמשחקים יש מנגנון נפרד לחסימת גרסאות חדשות." }),
      $el("button", { text: S.updBusy ? `בודק… ${S.updChecked}/${S.updTotal || 0}` : "בדיקת עדכונים עכשיו", disabled: S.updBusy, onclick: checkUpdates }));
    if (!S.updBusy && S.updTotal !== undefined) {
      const rows = [...S.upd.entries()].filter(([, v]) => !v.err);
      const errs = [...S.upd.values()].filter(v => v.err).length;
      c.append($el("p", { class: rows.length ? "warn" : "good", text: rows.length ? `${rows.length} אפליקציות עם גרסה חדשה.` : "לא נמצאו גרסאות חדשות." + (errs ? ` (לא הצלחתי לבדוק ${errs})` : "") }));
      rows.forEach(([p, v]) => { const a = eff().find(x => x.p === p); if (!a) return;
        c.append($el("div", { class: "arow" }, iconBox(a), $el("div", { class: "mid" }, $el("b", { text: a.name }), $el("div", { class: "muted", text: `שמורה: ${v.stored} · ב-Google Play: ${v.play}` }), $el("div", { class: "chips" }, riskChips(a))),
          $el("div", { class: "btns" },
            $el("button", { class: "sec", text: "בדיקה (העלאת APK)", onclick: () => openWizard({ edit: a }) }),
            $el("button", { text: "נבדקה, לעדכן גרסה", onclick: async () => { try { await saveApp({ ...rawOf(a), verName: v.play }, "עדכון גרסה לאחר בדיקה", a.name, `${v.stored} ← ${v.play}`); S.upd.delete(p); render(); } catch (e) { alert("לא הצליח: " + e.message); } } }),
            $el("button", { class: "danger", text: "השבתה עד בדיקה", onclick: () => toggleDisabled(a, true) })))); });
    }
    body.append(c);
  }
  // ---------- היסטוריית בקשות ----------
  function renderHist() {
    const c = $el("div", { class: "card" }, $el("h2", { text: "היסטוריית בקשות לקוחות" }), $el("p", { class: "muted", text: "בקשות שנענו (אושרו או נדחו), מהחדשה לישנה." }));
    const rows = S.hist.filter(r => r.status && r.status !== "pending").sort((a, b) => (b.answeredAt || b.createdAt || 0) - (a.answeredAt || a.createdAt || 0)).slice(0, 150);
    if (!rows.length) c.append($el("p", { class: "muted", text: "עוד אין בקשות שנענו." }));
    rows.forEach(r => c.append($el("div", { class: "logrow" }, $el("b", { text: r.label || r.target }), " · ", $el("span", { class: "chip " + (r.status === "approved" ? "ok" : "bad"), text: r.status === "approved" ? "אושרה" : "נדחתה" }),
      $el("div", { class: "muted", style: "margin:1px 0", text: `${S.devs.get(r.deviceId) || "לקוח"} · ${fmtTime(r.answeredAt || r.createdAt)}${r.reply ? " · " + r.reply : ""}` }))));
    body.append(c);
  }
  async function quickClient(r, a) {
    try {
      if (!(a.access === "open" && a.pub === "published" && !a.disabled && a.vis === "shown")) {
        const grant = [...new Set([...(a.grant || []), r.deviceId])];
        await saveApp({ ...rawOf(a), grant, pub: a.pub === "draft" ? "published" : a.pub, disabled: false }, "אישור ללקוח", a.name, S.devs.get(r.deviceId) || "");
      }
      await answerReq(r, "approved", "האפליקציה אושרה עבורך.", "client");
    } catch (e) { alert("לא הצליח: " + e.message); }
  }

  // ---------- יומן ----------
  function renderLog() {
    const c = $el("div", { class: "card" }, $el("h2", { text: "היסטוריית פעולות מנהל" }), $el("p", { class: "muted", text: "כל שינוי בחנות נרשם כאן עם זמן ומי ביצע. הרישום לא ניתן למחיקה או לעריכה." }));
    if (!S.log.length) c.append($el("p", { class: "muted", text: "עוד אין פעולות." }));
    S.log.forEach(l => c.append($el("div", { class: "logrow" }, $el("b", { text: l.action }), " · ", l.name || l.target, $el("div", { class: "muted", style: "margin:1px 0", text: `${fmtTime(l.at)} · ${l.by || ""}${l.details ? " · " + l.details : ""}` }))));
    body.append(c);
  }

  // ---------- טעינה ----------
  const unsubs = [];
  const watch = (coll, cb, opt) => unsubs.push(deps.watch(coll, (rows, err) => { if (err) { S.err = "אין הרשאה או שגיאת רשת ב-" + coll + ": " + (err.message || err); render(); return; } cb(rows); render(); }, opt));
  watch("storeApps", rows => { S.apps = new Map(rows.filter(r => r.id !== "_meta").map(r => [r.id, { ...r, p: r.p || r.id, _lg: r.grant || [] }])); applyGrants(); });
  watch("storeCats", rows => { S.cats = rows.map(r => ({ ...r, _lg: r.grant || [] })); applyGrants(); });
  watch("storeGrants", rows => { S.grants = new Map(rows.map(r => [r.id, { apps: new Set(r.apps || []), cats: new Set(r.cats || []) }])); S.grantsLoaded = true; applyGrants(); });
  watch("storeLog", rows => { S.log = rows; }, { orderBy: ["at", "desc"], limit: 120 });
  watch("requests", rows => { S.hist = rows.filter(r => r.type === "storeapp"); }, { where: ["type", "==", "storeapp"], limit: 250 });
  watch("requests", rows => { S.reqs = rows.filter(r => r.type === "storeapp").sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)); }, { where: ["status", "==", "pending"] });
  watch("devices", rows => { S.devs = new Map(rows.filter(d => d.paired).map(d => [d.id, d.name || d.model || "מכשיר"])); }, { where: ["paired", "==", true] });
  (async () => {
    try { const j = await deps.fetchJson("whitelist.json"); for (const a of (j.apps || [])) if (a && a.p && !a.k) S.builtin.set(a.p, a); render(); } catch (e) {}
    try { const j = await deps.fetchJson("known_apps.json"); S.known = j.map(x => ({ pkg: x.p, name: x.n, en: x.e })); } catch (e) {}
  })();
  render();
  return { setTab(k) { if (TABS.some(t => t[0] === k)) { S.tab = k; render(); } }, destroy() { unsubs.forEach(u => { try { u(); } catch (e) {} }); root.innerHTML = ""; }, state: S, render };
}
