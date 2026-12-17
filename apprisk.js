// הערכת סיכונים לאפליקציה לפני אישור ללקוח. היא רק מציגה אזהרות: שום אישור לא ניתן אוטומטית.
// הסיווג לפי מזהה חבילה, שם וקטגוריה ב-Google Play, ולפי נתוני APK (הרשאות ודגלים) כשיש. מה שלא ידוע מסומן כלא ידוע, לא כבטוח.
import { SENSITIVE } from "./apkparse.js";

const AI_PKGS = new Set(["com.openai.chatgpt", "com.google.android.apps.bard", "com.anthropic.claude", "ai.x.grok", "com.microsoft.copilot", "ai.perplexity.app.android",
  "ai.character.app", "com.deepseek.chat", "com.facebook.stella", "com.quora.poe", "com.mistral.chat", "com.snapchat.myai"]);
const SOCIAL_PKGS = new Set(["com.facebook.katana", "com.facebook.orca", "com.facebook.lite", "com.instagram.android", "com.zhiliaoapp.musically", "com.ss.android.ugc.trill", "com.snapchat.android",
  "com.twitter.android", "org.telegram.messenger", "org.thoughtcrime.securesms", "com.discord", "com.reddit.frontpage", "com.pinterest", "com.tumblr", "com.linkedin.android",
  "com.facebook.mlite", "com.instagram.barcelona", "com.whatsapp", "com.viber.voip", "tv.twitch.android.app", "com.vkontakte.android"]);
const VIDEO_PKGS = new Set(["com.google.android.youtube", "com.netflix.mediaclient", "com.disney.disneyplus", "com.amazon.avod.thirdpartyclient", "com.google.android.apps.youtube.music",
  "com.spotify.music", "com.hbo.hbonow", "com.apple.android.music", "tv.twitch.android.app", "com.google.android.youtube.tv"]);
const DATING_PKGS = new Set(["com.tinder", "com.bumble.app", "co.hinge.app", "com.badoo.mobile", "com.okcupid.okcupid", "com.grindrapp.android"]);
const BROWSER_RE = /(^|\.)(browser|firefox|fenix|opera|brave|duckduckgo|vivaldi|edge|chrome|kiwi|samsung\.android\.app\.sbrowser|uc\.browser|ucmobile|puffin|tor)(\.|$)/i;
const VPN_RE = /(^|[._])(vpn|proxy|tunnel|wireguard|openvpn|tor)([._]|$)/i;

const NAME_AI = /\b(ai|gpt|chatbot|copilot|gemini|grok|claude|llm)\b|בינה מלאכותית|צ'אט ?בוט/i;
const NAME_BROWSER = /browser|דפדפן|firefox|opera|brave/i;
const CATS_SOCIAL = new Set(["חברתי", "תקשורת"]);
const CATS_VIDEO = new Set(["וידאו", "בידור"]);

/**
 * @param {{p:string,name?:string,cats?:string[],perms?:string[],flags?:object,src?:string,sig?:string,onPlay?:boolean}} a
 * @returns {{level:"high"|"warn"|"info", code:string, text:string}[]} מסודר מהחמור לקל
 */
export function assessRisks(a) {
  const out = [];
  const p = String(a.p || a.pkg || ""), name = String(a.name || ""), cats = a.cats || [], perms = a.perms || [], fl = a.flags || {};
  const add = (level, code, text) => { if (!out.some(x => x.code === code)) out.push({ level, code, text }); };
  if (AI_PKGS.has(p) || NAME_AI.test(name) || /(^|\.)(ai|gpt|chatgpt|chatbot)(\.|$)/i.test(p))
    add("high", "ai", "בינה מלאכותית: מבצר לא יכול לסנן את התוכן שהיא מציגה, מחפשת או יוצרת (טקסט, תמונות, חיפוש באינטרנט).");
  if (SOCIAL_PKGS.has(p) || cats.some(c => CATS_SOCIAL.has(c)))
    add("high", "social", "רשת חברתית או תקשורת: תוכן משתמשים ושיחות עם זרים שמבצר לא יכול לסנן בתוך האפליקציה.");
  if (DATING_PKGS.has(p)) add("high", "dating", "אפליקציית הכרויות: תוכן והיכרות עם זרים. לא מתאימה לסינון.");
  if (VIDEO_PKGS.has(p) || cats.some(c => CATS_VIDEO.has(c)))
    add("warn", "video", "סרטונים ובידור: התוכן מוצג בתוך האפליקציה ולא ניתן לסנן אותו.");
  if (BROWSER_RE.test(p) || NAME_BROWSER.test(name)) add("high", "browser", "דפדפן: עוקף את הסינון של מבצר ופותח כל אתר.");
  else if (fl.webview) add("warn", "webview", "מכילה דפדפן פנימי (WebView): יכולה לפתוח אתרים בלי סינון.");
  if (fl.customtabs) add("info", "customtabs", "יכולה לפתוח קישורים בדפדפן חיצוני.");
  if (VPN_RE.test(p) || perms.some(x => /BIND_VPN_SERVICE/.test(x))) add("high", "vpn", "VPN או פרוקסי: עלולה לעקוף את סינון הרשת של מבצר.");
  const sens = perms.filter(x => /ACCESSIBILITY|DEVICE_ADMIN|SMS|CALL_LOG|INSTALL_PACKAGES|NOTIFICATION_LISTENER|MANAGE_EXTERNAL|SYSTEM_ALERT/.test(x));
  if (sens.length) add("high", "perm_high", "הרשאות רגישות מאוד: " + sens.map(x => SENSITIVE[x] || x.replace("android.permission.", "")).join(", ") + ".");
  const others = perms.filter(x => SENSITIVE[x] && !sens.includes(x));
  if (others.length) add("warn", "perm", "הרשאות רגישות: " + others.map(x => SENSITIVE[x]).join(", ") + ".");
  if (fl.ads) add("warn", "ads", "מכילה פרסומות (תוכן שאינו בשליטה).");
  if (fl.dynload) add("warn", "dynload", "טוענת קוד בזמן ריצה: אי אפשר לבדוק מה תריץ.");
  if (a.onPlay === false) add("warn", "noplay", "לא נמצאה ב-Google Play: הלקוח לא יוכל להתקין אותה מהחנות.");
  if (!perms.length && !fl.webview) add("info", "noapk", "לא נבדקו הרשאות ורכיבים (נדרש קובץ APK לבדיקה מלאה). הסיווג כאן לפי שם, חבילה וקטגוריה בלבד.");
  const rank = { high: 0, warn: 1, info: 2 };
  return out.sort((x, y) => rank[x.level] - rank[y.level]);
}

/** האם יש אזהרה שחובה לאשר במפורש לפני אישור. */
export const needsAck = risks => risks.some(r => r.level === "high" || r.level === "warn");

/** חישוב קל: האם גרסה חדשה מהשמורה. השוואה לפי טקסט מנורמל; גרסה ריקה בצד כלשהו = לא ידוע. */
export function versionChanged(stored, current) {
  const n = v => String(v || "").trim().toLowerCase().replace(/^v/, "");
  if (!n(stored) || !n(current)) return false;
  return n(stored) !== n(current);
}
