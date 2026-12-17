// ניתוח קובץ APK בתוך הדפדפן, בלי שרת ובלי שירות חיצוני. הקובץ לא יוצא מהמכשיר של המנהל.
// מוציא: מזהה חבילה, גרסה, גודל, גרסת אנדרואיד מינימלית, הרשאות, שם, אייקון, חתימה דיגיטלית (SHA-256 של התעודה,
// בדיוק כמו שמבצר מחשבת במכשיר), טביעת הקובץ, וסימנים לבדיקה (דפדפן פנימי, פרסומות, הרשאות רגישות).
// הקובץ עובד גם בדפדפן וגם ב-Node (לבדיקות).

const td = new TextDecoder("utf-8");
const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const i32 = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24);

// ---------- קריאה מקובץ (File בדפדפן, Buffer ב-Node) ----------
export function readerFromFile(file) {
  return { size: file.size, read: async (o, n) => new Uint8Array(await file.slice(o, o + n).arrayBuffer()) };
}
export function readerFromBytes(bytes) {
  return { size: bytes.length, read: async (o, n) => bytes.subarray(o, o + n) };
}

async function inflateRaw(bytes) {
  const ds = new DecompressionStream("deflate-raw");
  const w = ds.writable.getWriter();
  w.write(bytes); w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}

// ---------- ZIP ----------
async function readZip(r) {
  const tailLen = Math.min(r.size, 66000);
  const tail = await r.read(r.size - tailLen, tailLen);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("זה לא קובץ APK תקין (אין מבנה ZIP).");
  const count = u16(tail, eocd + 10), cdSize = u32(tail, eocd + 12), cdOff = u32(tail, eocd + 16);
  if (cdOff === 0xffffffff || count === 0xffff) throw new Error("קובץ גדול מדי לניתוח.");
  const cd = await r.read(cdOff, cdSize);
  const entries = new Map();
  let p = 0;
  for (let i = 0; i < count && p + 46 <= cd.length; i++) {
    if (u32(cd, p) !== 0x02014b50) break;
    const method = u16(cd, p + 10), csize = u32(cd, p + 20), usize = u32(cd, p + 24);
    const nl = u16(cd, p + 28), el = u16(cd, p + 30), cl = u16(cd, p + 32), lho = u32(cd, p + 42);
    const name = td.decode(cd.subarray(p + 46, p + 46 + nl));
    entries.set(name, { name, method, csize, usize, lho });
    p += 46 + nl + el + cl;
  }
  return { entries, cdOff, async get(name, maxSize = 80e6) {
    const e = entries.get(name);
    if (!e) return null;
    if (e.usize > maxSize) return null;
    const h = await r.read(e.lho, 30);
    const start = e.lho + 30 + u16(h, 26) + u16(h, 28);
    const raw = await r.read(start, e.csize);
    return e.method === 0 ? raw : e.method === 8 ? await inflateRaw(raw) : null;
  } };
}

// ---------- מניפסט בינארי (AXML) ----------
function parseStringPool(b, off) {
  const count = u32(b, off + 8), flags = u32(b, off + 16), strStart = u32(b, off + 20), hdr = u16(b, off + 2);
  const utf8 = (flags & 0x100) !== 0;
  const strs = new Array(count);
  const offs = off + hdr;
  for (let i = 0; i < count; i++) {
    let p = off + strStart + u32(b, offs + i * 4);
    if (utf8) {
      let l = b[p++]; if (l & 0x80) p++;
      let bl = b[p++]; if (bl & 0x80) bl = ((bl & 0x7f) << 8) | b[p++];
      strs[i] = td.decode(b.subarray(p, p + bl));
    } else {
      let l = u16(b, p); p += 2;
      if (l & 0x8000) { l = ((l & 0x7fff) << 16) | u16(b, p); p += 2; }
      let s = ""; for (let k = 0; k < l; k++) s += String.fromCharCode(u16(b, p + k * 2));
      strs[i] = s;
    }
  }
  return strs;
}

function parseAxml(b) {
  const out = { elements: [] };
  let pool = [];
  let p = u16(b, 2);
  const total = Math.min(u32(b, 4), b.length);
  while (p + 8 <= total) {
    const type = u16(b, p), hdr = u16(b, p + 2), size = u32(b, p + 4);
    if (size < 8) break;
    if (type === 0x0001) pool = parseStringPool(b, p);
    else if (type === 0x0102) {
      const nameIdx = u32(b, p + 20), attrStart = u16(b, p + 24), attrSize = u16(b, p + 26), attrCount = u16(b, p + 28);
      const attrs = {};
      for (let i = 0; i < attrCount; i++) {
        const a = p + 16 + attrStart + i * attrSize;
        const an = pool[u32(b, a + 4)], raw = u32(b, a + 8), dt = b[a + 15], data = u32(b, a + 16);
        let v;
        if (dt === 0x03) v = pool[data];
        else if (dt === 0x12) v = data !== 0;
        else if (dt === 0x01) v = { ref: data };
        else if (dt === 0x10 || dt === 0x11) v = i32(b, a + 16);
        else v = raw !== 0xffffffff ? pool[raw] : data;
        if (an) attrs[an] = v;
      }
      out.elements.push({ tag: pool[nameIdx], attrs });
    }
    p += size;
  }
  return out;
}

// ---------- resources.arsc (רק מה שצריך: מחרוזות ונתיבי אייקון) ----------
function parseArsc(b) {
  const res = { global: [], entries: new Map() }; // id -> [{value, dataType, density}]
  let p = u16(b, 2);
  const total = Math.min(u32(b, 4), b.length);
  while (p + 8 <= total) {
    const type = u16(b, p), size = u32(b, p + 4);
    if (size < 8) break;
    if (type === 0x0001 && !res.global.length) res.global = parseStringPool(b, p);
    else if (type === 0x0200) {
      const pkgId = u32(b, p + 8);
      let q = p + u16(b, p + 2);
      const end = p + size;
      while (q + 8 <= end) {
        const t = u16(b, q), hs = u16(b, q + 2), sz = u32(b, q + 4);
        if (sz < 8) break;
        if (t === 0x0201) {
          const tid = b[q + 8], cnt = u32(b, q + 12), es = u32(b, q + 16);
          const density = u16(b, q + 34);
          for (let i = 0; i < cnt; i++) {
            const eo = u32(b, q + hs + i * 4);
            if (eo === 0xffffffff) continue;
            const ep = q + es + eo;
            const flags = u16(b, ep + 2);
            if (flags & 1) continue;
            const dt = b[ep + 8 + 3], data = u32(b, ep + 8 + 4);
            const id = ((pkgId & 0xff) << 24) | (tid << 16) | i;
            const k = id >>> 0;
            if (!res.entries.has(k)) res.entries.set(k, []);
            res.entries.get(k).push({ dt, data, density });
          }
        }
        q += sz;
      }
    }
    p += size;
  }
  return res;
}

function resolveString(arsc, ref) {
  const list = arsc.entries.get(ref >>> 0);
  if (!list) return null;
  for (const e of list) if (e.dt === 0x03) return arsc.global[e.data];
  return null;
}
function resolveIconPaths(arsc, ref) {
  const list = arsc.entries.get(ref >>> 0);
  if (!list) return [];
  return list.filter(e => e.dt === 0x03).map(e => ({ path: arsc.global[e.data], density: e.density }))
    .sort((a, b) => b.density - a.density);
}

// ---------- חתימה דיגיטלית ----------
async function sha256(bytes) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...d].map(x => x.toString(16).padStart(2, "0")).join("");
}
// DER: מחזיר {tag, hdr, len, start, end}
function der(b, p) {
  const tag = b[p]; let l = b[p + 1], h = 2;
  if (l & 0x80) { const n = l & 0x7f; l = 0; for (let i = 0; i < n; i++) l = l * 256 + b[p + 2 + i]; h = 2 + n; }
  return { tag, hdr: h, len: l, start: p, body: p + h, end: p + h + l };
}
// מתוך PKCS#7 (קבצי RSA/DSA/EC ב-META-INF): התעודה הראשונה
function certFromPkcs7(b) {
  try {
    const ci = der(b, 0);                      // ContentInfo
    let p = ci.body; const oid = der(b, p); p = oid.end;
    const ctx = der(b, p);                     // [0] content
    const sd = der(b, ctx.body);               // SignedData
    let q = sd.body;
    const ver = der(b, q); q = ver.end;
    const algs = der(b, q); q = algs.end;
    const ec = der(b, q); q = ec.end;          // contentInfo
    const certs = der(b, q);                   // [0] IMPLICIT certificates
    if (certs.tag !== 0xa0) return null;
    const c = der(b, certs.body);
    return b.slice(c.start, c.end);
  } catch (e) { return null; }
}
// חסימת חתימה v2/v3 לפני ה-central directory
async function certsFromSigningBlock(r, cdOff) {
  try {
    if (cdOff < 32) return [];
    const foot = await r.read(cdOff - 24, 24);
    if (td.decode(foot.subarray(8, 24)) !== "APK Sig Block 42") return [];
    const blockSize = Number(new DataView(foot.buffer, foot.byteOffset, 8).getBigUint64(0, true));
    if (blockSize > 4e6) return [];
    const blk = await r.read(cdOff - blockSize - 8, blockSize + 8);
    const dv = new DataView(blk.buffer, blk.byteOffset);
    let p = 8; const end = blockSize - 16 + 8;
    const found = [];
    while (p + 12 <= end) {
      const len = Number(dv.getBigUint64(p, true)), id = dv.getUint32(p + 8, true);
      if (id === 0xf05368c0 || id === 0x7109871a) {
        // signers (len-prefixed) -> signer -> signedData -> digests, certificates
        let q = p + 12;
        const signers = dv.getUint32(q, true); q += 4;
        const signer = dv.getUint32(q, true); q += 4;
        const signedLen = dv.getUint32(q, true); q += 4;
        const digestsLen = dv.getUint32(q, true); q += 4 + digestsLen;
        const certsLen = dv.getUint32(q, true); q += 4;
        const certLen = dv.getUint32(q, true); q += 4;
        if (certLen > 0 && certLen < 20000) found.push(blk.slice(q, q + certLen));
      }
      p += 8 + len;
    }
    return found;
  } catch (e) { return []; }
}

// ---------- בדיקות ----------
export const SENSITIVE = {
  "android.permission.READ_SMS": "קריאת הודעות SMS", "android.permission.SEND_SMS": "שליחת SMS", "android.permission.RECEIVE_SMS": "קבלת SMS",
  "android.permission.READ_CALL_LOG": "קריאת יומן שיחות", "android.permission.WRITE_CALL_LOG": "שינוי יומן שיחות", "android.permission.CALL_PHONE": "חיוג שיחות",
  "android.permission.READ_CONTACTS": "קריאת אנשי קשר", "android.permission.RECORD_AUDIO": "הקלטת שמע", "android.permission.CAMERA": "מצלמה",
  "android.permission.ACCESS_FINE_LOCATION": "מיקום מדויק", "android.permission.ACCESS_BACKGROUND_LOCATION": "מיקום ברקע",
  "android.permission.BIND_ACCESSIBILITY_SERVICE": "שירות נגישות (שליטה במסך)", "android.permission.BIND_DEVICE_ADMIN": "מנהל מכשיר",
  "android.permission.SYSTEM_ALERT_WINDOW": "ציור מעל אפליקציות אחרות", "android.permission.REQUEST_INSTALL_PACKAGES": "התקנת אפליקציות",
  "android.permission.MANAGE_EXTERNAL_STORAGE": "גישה לכל הקבצים", "android.permission.QUERY_ALL_PACKAGES": "רשימת כל האפליקציות",
  "android.permission.BIND_VPN_SERVICE": "VPN", "android.permission.READ_PHONE_STATE": "מצב הטלפון וזהותו", "android.permission.BIND_NOTIFICATION_LISTENER_SERVICE": "קריאת התראות",
  "android.permission.PACKAGE_USAGE_STATS": "נתוני שימוש באפליקציות", "android.permission.READ_EXTERNAL_STORAGE": "קריאת קבצים", "android.permission.GET_ACCOUNTS": "חשבונות במכשיר",
};
const DEX_SIGNS = [
  ["webview", "דפדפן פנימי (WebView)", ["Landroid/webkit/WebView;"]],
  ["customtabs", "פתיחת קישורים בדפדפן (Custom Tabs)", ["Landroidx/browser/customtabs/", "Landroid/support/customtabs/"]],
  ["ads", "ספריות פרסומות", ["Lcom/google/android/gms/ads/", "Lcom/facebook/ads/", "Lcom/applovin/", "Lcom/unity3d/ads/", "Lcom/ironsource/", "Lcom/mopub/", "Lcom/chartboost/", "Lcom/vungle/", "Lcom/inmobi/", "Lcom/adcolony/", "Lcom/startapp/", "Lcom/bytedance/sdk/openadsdk/"]],
  ["analytics", "מעקב ואנליטיקה", ["Lcom/google/firebase/analytics/", "Lcom/flurry/", "Lcom/appsflyer/", "Lcom/adjust/sdk/", "Lio/sentry/", "Lcom/mixpanel/"]],
  ["dynload", "טעינת קוד דינמית", ["Ldalvik/system/DexClassLoader;", "Ldalvik/system/PathClassLoader;"]],
];

function scanBytes(bytes, found) {
  const text = new TextDecoder("latin1").decode(bytes);
  for (const [k, , pats] of DEX_SIGNS) for (const s of pats) if (text.includes(s)) { (found[k] = found[k] || new Set()).add(s); break; }
}

export async function analyzeApk(r, onProgress) {
  const say = t => { try { onProgress && onProgress(t); } catch (e) {} };
  say("קורא את מבנה הקובץ…");
  const zip = await readZip(r);
  const mf = await zip.get("AndroidManifest.xml");
  if (!mf) throw new Error("זה לא קובץ APK של אנדרואיד (אין AndroidManifest). קבצי AAB, XAPK או APKS לא נתמכים.");
  const m = parseAxml(mf);
  const mani = m.elements.find(e => e.tag === "manifest");
  if (!mani || !mani.attrs.package) throw new Error("המניפסט לא נקרא. ייתכן שהקובץ פגום.");
  const app = m.elements.find(e => e.tag === "application");
  const uses = m.elements.find(e => e.tag === "uses-sdk");
  const perms = [...new Set(m.elements.filter(e => e.tag === "uses-permission" || e.tag === "uses-permission-sdk-23").map(e => e.attrs.name).filter(Boolean))];
  // הרשאות שהאפליקציה עצמה מגדירה לשירותים (נגישות וכד')
  const services = m.elements.filter(e => e.tag === "service" && e.attrs.permission).map(e => e.attrs.permission);
  const allPerms = [...new Set([...perms, ...services])];
  const out = {
    pkg: mani.attrs.package, verName: String(mani.attrs.versionName ?? ""), verCode: Number(mani.attrs.versionCode ?? 0),
    minSdk: uses ? Number(uses.attrs.minSdkVersion || 1) : 1, targetSdk: uses ? Number(uses.attrs.targetSdkVersion || 0) : 0,
    size: r.size, perms: allPerms, name: "", iconDataUrl: "", sigs: [], sha256: "", flags: {}, warnings: [], debuggable: !!(app && app.attrs.debuggable === true),
  };
  // שם ואייקון
  let arsc = null;
  const needArsc = app && ((app.attrs.label && app.attrs.label.ref) || (app.attrs.icon && app.attrs.icon.ref));
  if (needArsc) { say("קורא שם ואייקון…"); const ab = await zip.get("resources.arsc", 40e6); if (ab) try { arsc = parseArsc(ab); } catch (e) { arsc = null; } }
  if (app && typeof app.attrs.label === "string") out.name = app.attrs.label;
  else if (arsc && app && app.attrs.label && app.attrs.label.ref) out.name = resolveString(arsc, app.attrs.label.ref) || "";
  if (!out.name) out.name = out.pkg;
  if (arsc && app && app.attrs.icon && app.attrs.icon.ref) {
    const cands = resolveIconPaths(arsc, app.attrs.icon.ref);
    const tryPath = async path => {
      const img = await zip.get(path, 3e6);
      if (!img) return false;
      out.iconDataUrl = "data:image/" + (path.endsWith("png") ? "png" : path.endsWith("webp") ? "webp" : "jpeg") + ";base64," + b64(img);
      return true;
    };
    let done = false;
    for (const c of cands) { if (/\.(png|webp|jpg)$/i.test(c.path) && await tryPath(c.path)) { done = true; break; } }
    // אייקון מתאפס (adaptive) הוא XML. מחפשים תמונה באותו שם, או את שכבת הקדמה שלו
    if (!done) {
      const bases = new Set();
      for (const c of cands) { const bn = c.path.split("/").pop().replace(/\.[a-z]+$/i, ""); bases.add(bn); bases.add(bn + "_foreground"); bases.add(bn.replace(/_round$/, "")); }
      const pics = [...zip.entries.values()].filter(e => /^res\/.*\.(png|webp)$/i.test(e.name) && bases.has(e.name.split("/").pop().replace(/\.[a-z]+$/i, "")))
        .sort((a, b) => b.usize - a.usize);
      for (const e of pics) { if (e.usize < 2e6 && await tryPath(e.name)) break; }
    }
  }
  // חתימה
  say("בודק חתימה דיגיטלית…");
  const certs = await certsFromSigningBlock(r, zip.cdOff);
  for (const [n] of zip.entries) {
    if (/^META-INF\/[^/]+\.(RSA|DSA|EC)$/i.test(n)) { const pk = await zip.get(n, 200000); const c = pk && certFromPkcs7(pk); if (c) certs.push(c); }
  }
  const sigs = new Set();
  for (const c of certs) sigs.add(await sha256(c));
  out.sigs = [...sigs];
  out.signedV1 = [...zip.entries.keys()].some(n => /^META-INF\/[^/]+\.(RSA|DSA|EC)$/i.test(n));
  // טביעת הקובץ
  if (r.size <= 220e6) { say("מחשב טביעת קובץ…"); out.sha256 = await sha256(await r.read(0, r.size)); }
  // סריקת קוד: דפדפן פנימי, פרסומות, מעקב
  say("סורק את הקוד…");
  const found = {};
  for (const [n, e] of zip.entries) if (/^classes\d*\.dex$/.test(n) && e.usize < 45e6) { const d = await zip.get(n, 45e6); if (d) scanBytes(d, found); }
  out.flags = Object.fromEntries(Object.entries(found).map(([k, v]) => [k, [...v]]));
  out.hasNative = [...zip.entries.keys()].some(n => n.startsWith("lib/") && n.endsWith(".so"));
  // אזהרות
  const sens = out.perms.filter(p => SENSITIVE[p]);
  out.sensitive = sens;
  if (!out.sigs.length) out.warnings.push("הקובץ לא חתום. אנדרואיד לא יתקין קובץ לא חתום.");
  if (out.debuggable) out.warnings.push("האפליקציה מסומנת כ\"ניתנת לניפוי שגיאות\" (debuggable). לא תקין לגרסה מפורסמת.");
  if (out.flags.webview) out.warnings.push("מכילה דפדפן פנימי (WebView). שים לב: יכול לפתוח אתרים בלי סינון.");
  if (out.flags.customtabs) out.warnings.push("יכולה לפתוח קישורים בדפדפן חיצוני.");
  if (out.flags.ads) out.warnings.push("מכילה ספריות פרסומות.");
  if (out.flags.dynload) out.warnings.push("טוענת קוד בזמן ריצה. אי אפשר לבדוק מה תריץ בפועל.");
  if (sens.some(p => /ACCESSIBILITY|DEVICE_ADMIN|SMS|CALL_LOG|INSTALL_PACKAGES|VPN|NOTIFICATION_LISTENER|MANAGE_EXTERNAL/.test(p))) out.warnings.push("הרשאות רגישות מאוד: " + sens.filter(p => /ACCESSIBILITY|DEVICE_ADMIN|SMS|CALL_LOG|INSTALL_PACKAGES|VPN|NOTIFICATION_LISTENER|MANAGE_EXTERNAL/.test(p)).map(p => SENSITIVE[p]).join(", ") + ".");
  say("הניתוח הסתיים");
  return out;
}

function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }

// שם גרסת אנדרואיד מגרסת SDK
export function sdkName(n) {
  const m = { 21: "5.0", 22: "5.1", 23: "6.0", 24: "7.0", 25: "7.1", 26: "8.0", 27: "8.1", 28: "9", 29: "10", 30: "11", 31: "12", 32: "12L", 33: "13", 34: "14", 35: "15", 36: "16" };
  return n >= 21 ? "אנדרואיד " + (m[n] || ("API " + n)) + " ומעלה" : n ? "API " + n : "";
}
