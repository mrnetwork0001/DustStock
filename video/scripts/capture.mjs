// Records the live DustStock site (https://duststock.vercel.app) for the demo film.
//   node scripts/capture.mjs            desktop visit (1600x900 at device scale 2): ONE page load, several clips
//   BLINK=1 node scripts/capture.mjs    the two on-site Blink pages (/stock/NVDAx, /sweep/NVDAx): two page loads
//   PHONE=1 node scripts/capture.mjs    phone visit (390x844 at device scale 3): ONE page load, one clip
// Output: .cache/frames/<clip>/ (JPEG screencast + frames.json), .cache/marks.json (event times),
// .cache/meta.json (per clip: element rects in CSS px) and stills in public/stills/.
// scripts/encode.mjs turns the frames into public/footage/<clip>.mp4.
//
// Reads only. No wallet is connected and nothing is signed: every step is a page view, a scroll or a
// click inside the app's demo wallet (real tokens, live prices, pretend balances), whose "Preview sweep"
// builds no transaction. Each visit costs the site at most one round of CoinGecko calls (it caches).
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launch, sleep } from "./cdp.mjs";

const BASE = process.env.BASE || "https://duststock.vercel.app";
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const FRAMES = join(ROOT, ".cache/frames");
const STILLS = join(ROOT, "public/stills");
const PHONE = process.env.PHONE === "1";
const SCALE = PHONE ? 3 : 2;
const VIEW = PHONE ? { w: 390, h: 844 } : { w: 1600, h: 900 };
const ONLY = process.env.ONLY?.split(",");
const want = (clip) => !ONLY || ONLY.includes(clip);
mkdirSync(FRAMES, { recursive: true });
mkdirSync(STILLS, { recursive: true });

const t0 = Date.now();
const log = (...a) => console.log(`+${((Date.now() - t0) / 1000).toFixed(0)}s`, ...a);
const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {});
const marks = readJson(join(ROOT, ".cache/marks.json"));
const meta = readJson(join(ROOT, ".cache/meta.json"));
const mark = (k) => { marks[k] = Date.now() / 1000; log("mark", k); };
const save = () => {
  writeFileSync(join(ROOT, ".cache/marks.json"), JSON.stringify(marks, null, 1));
  writeFileSync(join(ROOT, ".cache/meta.json"), JSON.stringify(meta, null, 1));
};

// A visible pointer (headless Chrome draws none), a click ring and an eased scroll helper.
const OVERLAY = `(() => {
  window.__ease = (el, prop, to, ms) => new Promise((done) => {
    const from = el[prop]; const start = performance.now();
    const f = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const step = (now) => { const p = Math.min(1, (now - start) / ms); el[prop] = from + (to - from) * f(p); if (p < 1) requestAnimationFrame(step); else done(el[prop]); };
    requestAnimationFrame(step);
  });
  if (document.getElementById('__cur')) return;
  const s = document.createElement('style');
  s.textContent = 'html.__auto{scroll-behavior:auto!important}#__cur{position:fixed;left:-40px;top:-40px;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;background:rgba(255,255,255,.96);box-shadow:0 0 0 2px rgba(200,247,81,.9),0 4px 16px rgba(0,0,0,.5);z-index:2147483647;pointer-events:none;opacity:0;transition:opacity .3s ease,transform .12s ease-out,left .8s cubic-bezier(.22,1,.36,1),top .8s cubic-bezier(.22,1,.36,1)}#__cur.down{transform:scale(.7)}.__ring{position:fixed;width:48px;height:48px;margin:-24px 0 0 -24px;border-radius:50%;border:2px solid rgba(200,247,81,.95);z-index:2147483646;pointer-events:none;animation:__r .6s ease-out forwards}@keyframes __r{from{transform:scale(.3);opacity:1}to{transform:scale(1.6);opacity:0}}';
  document.head.appendChild(s); document.documentElement.classList.add('__auto');
  const c = document.createElement('div'); c.id = '__cur'; document.body.appendChild(c);
})()`;

let b;
const js = (e) => b.js(e);
async function overlay() { await js(OVERLAY); }
async function glide(x, y, settle = 900) {
  await js(`(() => { const k = document.getElementById('__cur'); if (k) { k.style.opacity = '1'; k.style.left = '${x}px'; k.style.top = '${y}px'; } })()`);
  await sleep(820);
  await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await sleep(Math.max(0, settle - 820));
}
async function cursorAt(x, y) {
  await js(`(() => { const k = document.getElementById('__cur'); if (!k) return; const t = k.style.transition; k.style.transition = 'opacity .3s ease'; k.style.left = '${x}px'; k.style.top = '${y}px'; k.offsetWidth; k.style.transition = t; k.style.opacity = '1'; })()`);
}
async function cursorHide() { await js(`(() => { const k = document.getElementById('__cur'); if (k) k.style.opacity = '0'; })()`); }
async function clickAt(x, y) {
  await js(`(() => { const k = document.getElementById('__cur'); k?.classList.add('down'); const r = document.createElement('div'); r.className = '__ring'; r.style.left = '${x}px'; r.style.top = '${y}px'; document.body.appendChild(r); setTimeout(() => { k?.classList.remove('down'); r.remove(); }, 650); })()`);
  await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
  await sleep(90);
  await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
}
const centerOf = (finder) => js(`(() => { const e = ${finder}; if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
const rectOf = async (finder) => { const r = await b.rectOf(finder); return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; };
/** Absolute document y of an element's top. */
const docY = (finder) => js(`(() => { const e = ${finder}; return e ? Math.round(e.getBoundingClientRect().top + scrollY) : null; })()`);
const scrollTo = (y, ms) => js(`window.__ease(document.scrollingElement, 'scrollTop', ${y}, ${ms})`);
const parkMouse = () => b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: VIEW.w - 4, y: VIEW.h - 4 });
/** Glide to an element and click it (real mouse events). */
async function press(finder, settle = 700) {
  const p = await centerOf(finder);
  if (!p) throw new Error("press: not found " + finder.slice(0, 90));
  await glide(p.x, p.y, 1000);
  await clickAt(p.x, p.y);
  await sleep(settle);
  return p;
}
/** Types text into the focused field, a key at a time, like a person. */
async function typeText(text, cps = 16) {
  for (const ch of text) {
    await b.send("Input.insertText", { text: ch });
    await sleep(1000 / cps + Math.random() * 30);
  }
}
const byText = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.textContent.trim().replace(/\\s+/g, ' ').startsWith(${JSON.stringify(text)}))`;
const byAria = (sel, label) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => (e.getAttribute('aria-label') || '').startsWith(${JSON.stringify(label)}))`;
const heading = (text) => byText("h1,h2,h3", text);
async function waitFor(cond, ms = 30000, what = cond) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await js(`!!(${cond})`).catch(() => false)) return true; await sleep(400); }
  throw new Error("timed out waiting for " + String(what).slice(0, 120));
}

let stopRec = null;
async function rec(name) {
  const dir = join(FRAMES, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  stopRec = await b.screencast(dir);
  if (meta[name]) meta[name].rects = {};
  mark(`${name}:start`);
}
async function endRec(name) {
  if (!stopRec) return;
  mark(`${name}:end`);
  const frames = await stopRec();
  stopRec = null;
  const span = frames.length > 1 ? frames[frames.length - 1].t - frames[0].t : 0;
  log(`${name}: ${frames.length} frames over ${span.toFixed(1)}s (${(frames.length / Math.max(span, 0.001)).toFixed(1)} fps)`);
}
function setMeta(clip, data) {
  const prev = meta[clip] || {};
  meta[clip] = { deviceScale: SCALE, viewport: VIEW, ...prev, ...data, rects: { ...(prev.rects || {}), ...(data.rects || {}) } };
}
async function still(name, finder) { await b.shot(join(STILLS, `${name}.png`), finder); log("still", name); }

/** Opens a route, waits for it to settle, adds the pointer. */
async function open(url, { settle = 5000 } = {}) {
  await b.goto(url.startsWith("http") ? url : BASE + url, settle);
  await overlay();
  await parkMouse();
}

const secTop = (id) => docY(`document.getElementById(${JSON.stringify(id)})`);
const dismiss = async (...labels) => { for (const l of labels) await js(`(() => { const e = [...document.querySelectorAll('button,a')].find((x) => x.textContent.trim() === ${JSON.stringify(l)}); if (e) e.click(); })()`).catch(() => {}); };


const sweep = (q) => `document.querySelector('#sweep ${q}')`;
const sweepAll = (q, i) => `document.querySelectorAll('#sweep ${q}')[${i}]`;
const auto = (on) => js(`document.documentElement.classList.toggle('__auto', ${on})`);
const topOf = (finder) => docY(finder);
const rects = async (clip, map) => { const out = {}; for (const [k, f] of Object.entries(map)) out[k] = await rectOf(f); setMeta(clip, { rects: out }); };
const leaf = (text) => `[...document.querySelectorAll('#sweep *')].find((x) => x.children.length === 0 && x.textContent.trim().toUpperCase().startsWith(${JSON.stringify(text.toUpperCase())}))`;

async function desktop() {
  await open("/", { settle: 1200 });
  setMeta("demo", { url: "duststock.vercel.app" });
  await rec("demo");
  await sleep(6500);                                   // the hero settles, live prices arrive
  await rects("demo", { title: `document.querySelector('h1')`, cta: byText("button", "Try it with a demo wallet") });
  await still("hero");
  await auto(false);                                   // let the site's own smooth scroll play
  mark("demo.press");
  await press(byText("button", "Try it with a demo wallet"), 300);
  mark("demo.click");
  await waitFor(`document.getElementById('sweep').innerText.includes('coins in this wallet')`, 30000);
  mark("demo.loaded");
  await sleep(2500);
  await auto(true);
  await parkMouse(); await cursorHide();
  const y0 = (await secTop("sweep")) - 76;
  await scrollTo(y0, 700);
  await sleep(600);
  mark("demo.settled");
  await rects("demo", { panel: `document.getElementById('sweep')`, summary: `[...document.querySelectorAll('#sweep p, #sweep div')].find((e) => e.children.length < 6 && /coins? in this wallet/.test(e.textContent) && e.textContent.length < 160)`, label: leaf("Demo wallet"), attribution: `[...document.querySelectorAll('#sweep span')].find((e) => e.textContent.trim().startsWith('Powered by'))` });
  await sleep(4500);
  await endRec("demo");
  await still("sweeper");
  meta.summaryText = await js(`document.getElementById('sweep').innerText.split('\\n').filter(Boolean).slice(0, 12).join(' | ')`);

  // tick, then choose a holding
  setMeta("pick", { url: "duststock.vercel.app" });
  await rec("pick");
  await sleep(800);
  await rects("pick", { coins: `document.querySelectorAll('#sweep input[type=checkbox]')[0].closest('ul,ol,fieldset,div[role=group]') || document.querySelectorAll('#sweep input[type=checkbox]')[0].closest('label').parentElement.parentElement`, targets: sweep(`[role=radiogroup]`) });
  mark("pick.untick");
  await press(`document.querySelectorAll('#sweep input[type=checkbox]')[4].parentElement`, 1300);
  mark("pick.retick");
  await clickAt(...Object.values(await centerOf(`document.querySelectorAll('#sweep input[type=checkbox]')[4].parentElement`)));
  await sleep(1300);
  const order = [["spy", 0], ["nvda", 1], ["aapl", 2], ["tsla", 3], ["meta", 4], ["gld", 5]];
  for (const [k, i] of order) {
    const f = sweepAll(`[role=radiogroup][aria-label="Convert them into"] [role=radio]`, i);
    const p = await centerOf(f);
    await glide(p.x, p.y, 560);
    mark(`pick.${k}`);
    await clickAt(p.x, p.y);
    await sleep(520);
  }
  await sleep(900);
  { const p = await centerOf(sweepAll(`[role=radiogroup][aria-label="Convert them into"] [role=radio]`, 1)); await glide(p.x, p.y, 900); mark("pick.final"); await clickAt(p.x, p.y); }
  await sleep(2600);
  await endRec("pick");

  // split between two, a ratio, the live preview
  setMeta("split", { url: "duststock.vercel.app" });
  const splitLabel = `[...document.querySelectorAll('#sweep label')].find((e) => e.textContent.trim() === 'Split between two')`;
  await rec("split");
  await scrollTo((await topOf(splitLabel)) - 250, 1100);
  await sleep(500);
  mark("split.on");
  await press(`${splitLabel}.querySelector('span') || ${splitLabel}`, 2300);
  await rects("split", { split: `${splitLabel}.closest('div')`, ratio: sweep(`[aria-label="How much into each"]`) });
  mark("split.ratio");
  await press(`[...document.querySelectorAll('#sweep button')].find((e) => e.textContent.trim() === '70 / 30')`, 3600);
  await cursorHide(); await parkMouse();
  const getAbout = leaf("You'll get about");
  await scrollTo((await topOf(getAbout)) - 300, 1200);
  await sleep(400);
  mark("split.preview");
  await rects("split", { preview: `${getAbout}.parentElement`, sixdays: `[...document.querySelectorAll('#sweep p, #sweep div')].find((e) => e.children.length < 8 && /for the past \d+ days/.test(e.textContent) && e.textContent.length < 400)`, button: byText("#sweep button", "Preview sweep") });
  meta.previewText = await js(`(() => { const t = document.getElementById('sweep').innerText; return t.slice(t.indexOf('HOW MUCH INTO EACH'), t.indexOf('Share this sweep')).replace(/\\n+/g, ' | '); })()`);
  await sleep(4500);
  await endRec("split");
  await still("preview");

  // the demo preview receipt
  setMeta("receipt", { url: "duststock.vercel.app" });
  await rec("receipt");
  await sleep(500);
  mark("receipt.press");
  await press(byText("#sweep button", "Preview sweep"), 1400);
  await cursorHide(); await parkMouse();
  const banner = leaf("Demo preview - nothing was sent");
  await waitFor(banner, 20000);
  await scrollTo((await topOf(banner)) - 110, 1300);
  mark("receipt.shown");
  await sleep(500);
  await rects("receipt", { card: `${banner}.closest('figure,article,section,div[class*=rounded]')`, banner });
  meta.receiptText = await js(`(() => { const t = document.getElementById('sweep').innerText; return t.slice(t.toUpperCase().indexOf('DEMO PREVIEW - NOTHING WAS SENT')).replace(/\\n+/g, ' | '); })()`);
  await sleep(5500);
  await endRec("receipt");
  await still("receipt");

  // the market
  setMeta("market", { url: "duststock.vercel.app/#market" });
  await js(`scrollTo(0, ${(await secTop("market")) - 400})`);
  await sleep(300);
  await rec("market");
  await scrollTo((await secTop("market")) - 84, 1200);
  await sleep(2600);
  const card = (sym) => `[...document.querySelectorAll('#market article, #market li, #market div')].find((e) => e.textContent.includes('${sym} ·') && e.textContent.includes('BEFORE YOU BUY') === false ? false : e.textContent.includes('${sym} ·') && e.querySelectorAll('button').length === 2)`;
  await rects("market", { section: `document.getElementById('market')`, nvda: card("NVDAx"), spy: card("SPYx"), pill: `[...document.querySelectorAll('#market *')].find((e) => e.children.length < 3 && /WALL STREET/i.test(e.textContent) && e.textContent.length < 80)`, before: `[...document.querySelectorAll('#market *')].filter((e) => e.children.length === 0 && /before you buy/i.test(e.textContent))[1]?.parentElement` });
  mark("market.card");
  { const p = await centerOf(card("NVDAx")); if (p) await glide(p.x, p.y - 40, 1200); }
  await sleep(5000);
  await cursorHide(); await parkMouse();
  await endRec("market");
  await still("market");
  meta.marketText = await js(`document.getElementById('market').innerText.replace(/\\n+/g, ' | ').slice(0, 2400)`);

  // safety
  setMeta("safety", { url: "duststock.vercel.app" });
  const safeY = await docY(`document.getElementById('safety-title')`);
  await js(`scrollTo(0, ${safeY - 420})`);
  await sleep(200);
  await rec("safety");
  await scrollTo(safeY - 120, 1100);
  await sleep(5000);
  await endRec("safety");
  await still("safety");
  meta.safetyText = await js(`document.getElementById('safety-title').closest('section').innerText.replace(/\\n+/g, ' | ').slice(0, 1800)`);
  const faqY = await docY(`document.getElementById('faq')`);
  await js(`scrollTo(0, ${faqY - 90})`); await sleep(1800); await still("faq");
  meta.faqText = await js(`document.getElementById('faq').innerText.replace(/\\n+/g, ' | ').slice(0, 2400)`);
  const blinkY = await docY(`document.getElementById('blink-title')`);
  await js(`scrollTo(0, ${blinkY - 140})`); await sleep(1800); await still("blink");
  meta.blinkText = await js(`document.getElementById('blink-title').closest('section').innerText.replace(/\\n+/g, ' | ').slice(0, 1500)`);
  const openY = await docY(`document.getElementById('always-open-title')`);
  await js(`scrollTo(0, ${openY - 140})`); await sleep(1800); await still("alwaysopen");
  meta.capturedAt = new Date().toISOString();
}

async function phone() {
  await open("/", { settle: 1200 });
  setMeta("phone", { url: "duststock.vercel.app", viewport: VIEW, deviceScale: SCALE });
  await rec("phone");
  await sleep(5000);
  await auto(false);
  mark("phone.press");
  const p = await centerOf(byText("button", "Try it with a demo wallet"));
  await clickAt(p.x, p.y);
  await waitFor(`document.getElementById('sweep').innerText.includes('coins in this wallet')`, 30000);
  mark("phone.loaded");
  await sleep(2200);
  await auto(true);
  const y0 = (await secTop("sweep")) - 70;
  await scrollTo(y0, 600);
  await sleep(1800);
  mark("phone.scroll");
  await scrollTo(y0 + 520, 3200);
  await sleep(1200);
  await scrollTo(y0 + 1150, 3200);
  await sleep(2500);
  await endRec("phone");
  await still("phone");
  meta.phoneCapturedAt = new Date().toISOString();
}


// The on-site Blink pages: the stock card and the sweep card. Pressing a button without a wallet
// only opens the wallet picker; nothing is connected or signed.
async function blinks() {
  for (const [clip, path, want] of [["blink_stock", "/stock/NVDAx", /^(Buy )?\$10$/], ["blink_sweep", "/sweep/NVDAx", /^Sweep my coins/]]) {
    await open(path, { settle: 1200 });
    setMeta(clip, { url: "duststock.vercel.app" + path });
    await rec(clip);
    await sleep(5000);
    const btns = await js(`[...document.querySelectorAll('button,a')].map((b) => b.textContent.trim().slice(0, 40))`);
    log(clip, "buttons:", JSON.stringify(btns));
    meta[clip + "Text"] = await js(`document.querySelector('main').innerText.replace(/\\n+/g, ' | ').slice(0, 1600)`);
    const f = `[...document.querySelectorAll('main button')].find((b) => ${want}.test(b.textContent.trim()))`;
    await rects(clip, { main: `document.querySelector('main')`, button: f });
    await still(clip);
    const p = await centerOf(f);
    if (p) { await glide(p.x, p.y, 1300); mark(`${clip}.press`); await clickAt(p.x, p.y); await sleep(3200); await still(clip + "_picker"); }
    else { log(clip, "button not found"); await sleep(2000); }
    await endRec(clip);
  }
  meta.blinkCapturedAt = new Date().toISOString();
}

// ---------------------------------------------------------------- run
const UA = PHONE
  ? "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
  : "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
b = await launch({ width: VIEW.w, height: VIEW.h, extraArgs: [`--force-device-scale-factor=${SCALE}`, "--disable-blink-features=AutomationControlled", `--user-agent=${UA}`] });
await b.send("Network.enable");
await b.send("Network.setUserAgentOverride", { userAgent: UA, platform: PHONE ? "iPhone" : "MacIntel" });
await b.send("Page.addScriptToEvaluateOnNewDocument", { source: "Object.defineProperty(navigator, 'webdriver', { get: () => undefined })" });
await b.send("Emulation.setDeviceMetricsOverride", { width: VIEW.w, height: VIEW.h, deviceScaleFactor: SCALE, mobile: PHONE });
const hardStop = setTimeout(() => { log("HARD TIMEOUT"); b.close(); process.exit(2); }, 600_000);
try {
  await (process.env.BLINK === "1" ? blinks() : PHONE ? phone() : desktop());
} catch (e) {
  log("FAILED", e.message);
  if (stopRec) await stopRec();
} finally {
  save();
  if (b.consoleLines.length) log("console:", b.consoleLines.slice(0, 12).join("\n"));
  clearTimeout(hardStop);
  b.close();
}
