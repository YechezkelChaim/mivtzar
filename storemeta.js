// איתור פרטי אפליקציה לחנות: מזהה חבילה מקישור, חיפוש בקטלוג שלנו, וקריאת עמוד האפליקציה ב-Google Play.
// דפדפן לא יכול לקרוא את Google Play ישירות (חסימת CORS), ואין לנו שרת (Firebase במסלול החינמי בלי פונקציות).
// לכן הקריאה עוברת דרך שירות הקריאה החינמי r.jina.ai, שמחזיר את דף ה-HTML הציבורי. נשלח אליו רק מזהה חבילה או מילת חיפוש,
// בלי שום פרט על לקוחות או על המנהל. אם השירות לא זמין, ממלאים ידנית או מעלים APK. להחלפה: לשנות את PROXY בלבד.
export const PROXY = "https://r.jina.ai/";
export const PKG_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;

/** מזהה חבילה מתוך קישור Google Play או מזהה שהוקלד. */
export function pkgFromInput(s) {
  s = String(s || "").trim();
  if (!s) return "";
  try {
    if (/^https?:\/\//i.test(s)) {
      const u = new URL(s);
      const id = u.searchParams.get("id");
      if (id && PKG_RE.test(id)) return id;
      return "";
    }
  } catch (e) { return ""; }
  return PKG_RE.test(s) ? s : "";
}

const playUrl = (pkg, extra = "") => "https://play.google.com/store/apps/details?id=" + encodeURIComponent(pkg) + "&hl=he&gl=il" + extra;

async function viaProxy(url, ms = 25000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(PROXY + url, { headers: { "X-Return-Format": "html" }, signal: ctl.signal });
    if (!r.ok) throw new Error("השירות החיצוני החזיר שגיאה " + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}

const decodeHtml = s => { const d = document.createElement("textarea"); d.innerHTML = s; return d.value; };
const decode = (typeof document !== "undefined") ? decodeHtml : (s => s.replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));

const CAT_HE = { FINANCE: "בנקים ותשלומים", TOOLS: "כלים", PRODUCTIVITY: "פרודוקטיביות", EDUCATION: "לימודים", MAPS_AND_NAVIGATION: "ניווט ומפות", TRAVEL_AND_LOCAL: "תחבורה ומקומי",
  HEALTH_AND_FITNESS: "בריאות", MEDICAL: "בריאות", COMMUNICATION: "תקשורת", MUSIC_AND_AUDIO: "מוזיקה ושמע", BOOKS_AND_REFERENCE: "ספרים", SHOPPING: "קניות", LIFESTYLE: "אורח חיים",
  BUSINESS: "עסקים", WEATHER: "מזג אוויר", NEWS_AND_MAGAZINES: "חדשות", PHOTOGRAPHY: "צילום", ENTERTAINMENT: "בידור", SOCIAL: "חברתי", FOOD_AND_DRINK: "אוכל ושתייה",
  AUTO_AND_VEHICLES: "רכב", HOUSE_AND_HOME: "בית", PARENTING: "הורות", PERSONALIZATION: "התאמה אישית", VIDEO_PLAYERS: "וידאו", SPORTS: "ספורט", GAME: "משחקים" };

/** מנתח את דף האפליקציה ב-Google Play. מחזיר רק מה שנמצא בפועל; שדה שלא נמצא נשאר ריק. */
export function parsePlay(html, pkg) {
  const out = { pkg, name: "", desc: "", icon: "", dev: "", category: "", verName: "", minSdk: 0, minSdkName: "", onPlay: false, source: "play" };
  const ld = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)];
  for (const m of ld) {
    try {
      const j = JSON.parse(m[1]);
      const o = Array.isArray(j) ? j[0] : j;
      if (o && (o["@type"] === "SoftwareApplication" || o.name)) {
        out.name = decode(String(o.name || ""));
        out.desc = decode(String(o.description || "")).trim();
        out.icon = String(o.image || "");
        out.dev = decode(String((o.author && o.author.name) || ""));
        out.category = CAT_HE[o.applicationCategory] || "";
        out.onPlay = !!out.name;
        break;
      }
    } catch (e) {}
  }
  if (!out.name) {
    const t = html.match(/<meta property="og:title" content="([^"]+)"/);
    if (t) out.name = decode(t[1]).replace(/\s*[-–]\s*(אפליקציות ב-?Google Play|Apps on Google Play).*$/, "").trim();
    const d = html.match(/<meta[^>]+property="og:description" content="([^"]+)"/);
    if (d) out.desc = decode(d[1]).trim();
    const i = html.match(/<meta property="og:image" content="([^"]+)"/);
    if (i) out.icon = i[1];
    out.onPlay = !!(out.name && !/לא נמצא|We're sorry, the requested URL/i.test(out.name));
  }
  // גרסה ואנדרואיד מינימלי: מבנה פנימי של Google Play, לא מובטח. מסומן כך בממשק, וכולם ניתנים לעריכה
  const vm = html.match(/\[\[\["([0-9][0-9A-Za-z.\-_]{0,24})"\]\],\[\[\[\d+\]\],\[\[\[(\d{2}),"([^"]{1,12})"\]\]\]\]\]/);
  if (vm) { out.verName = vm[1]; out.minSdk = Number(vm[2]); out.minSdkName = vm[3]; }
  if (out.icon && !out.icon.includes("=")) out.icon += "=s256";
  return out;
}

/** קורא אפליקציה לפי מזהה חבילה. זורק שגיאה אם השירות לא זמין. */
export async function fetchPlay(pkg) {
  const html = await viaProxy(playUrl(pkg));
  return parsePlay(html, pkg);
}

/** חיפוש ב-Google Play לפי שם. מחזיר עד n תוצאות עם פרטים (כל תוצאה נקראת בנפרד). */
export async function searchPlay(q, n = 6) {
  const html = await viaProxy("https://play.google.com/store/search?q=" + encodeURIComponent(q) + "&c=apps&hl=he&gl=il");
  const ids = [];
  for (const m of html.matchAll(/details\?id=([a-zA-Z0-9_.]+)/g)) if (PKG_RE.test(m[1]) && !ids.includes(m[1])) ids.push(m[1]);
  const top = ids.slice(0, n);
  const res = await Promise.allSettled(top.map(id => fetchPlay(id)));
  return res.map((r, i) => r.status === "fulfilled" ? r.value : { pkg: top[i], name: top[i], desc: "", icon: "", dev: "", onPlay: true, source: "play" });
}

/** חיפוש בקטלוג שלנו (מובנה + רשימת "התכוונת ל…") לפי שם בעברית או באנגלית או מזהה חבילה. */
export function searchLocal(q, items, n = 8) {
  const s = String(q || "").trim().toLowerCase();
  if (!s) return [];
  const score = it => {
    const hay = [it.name, it.en, it.pkg].filter(Boolean).map(x => String(x).toLowerCase());
    let best = 0;
    for (const h of hay) { if (h === s) best = Math.max(best, 100); else if (h.startsWith(s)) best = Math.max(best, 80); else if (h.includes(s)) best = Math.max(best, 50); }
    return best;
  };
  return items.map(it => [score(it), it]).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0]).slice(0, n).map(x => x[1]);
}

/** שם מנורמל להשוואת כפילויות (בלי רווחים, סימנים ואותיות גדולות). */
export function normName(s) { return String(s || "").toLowerCase().replace(/[\s\-_.:,'"!()\[\]]+/g, ""); }
