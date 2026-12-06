#!/usr/bin/env node
// The Support page (/support): a visitor who wants to help pays for the domain by choosing to see a few ads.   npm run test:supportpage
//
// It is not a reward scheme and it is not an ad slot of the site: nothing loads until the visitor presses "Show the ads", nothing is given
// in return, nothing is timed or refreshed, and nobody is asked to click. The logic is initSupportPage in public/app.js; it is lifted out
// and run here against a small fake page, together with the real loadAdSlot, so the frames it makes are the real ones.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const APP = read('public/app.js');
const PAGE = read('public/support.html');
const EN = JSON.parse(read('public/locales/en.json'));

let passes = 0;
let failures = 0;
const check = (cond, msg) => { if (cond) passes++; else { failures++; console.error(`  ✗ ${msg}`); } };

const NAMES = ['isAutomatedVisitor', 'hasSignInToken', 'loadAdSlot', 'initSupportPage'];
function load(globals) {
  const adsConst = APP.match(/\nconst ADS = \{[\s\S]*?\n\};\n/);
  if (!adsConst) { failures++; console.error('  ✗ const ADS is missing from app.js'); return null; }
  const code = [adsConst[0], ...NAMES.map((name) => {
    const m = APP.match(new RegExp(`\\nfunction ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}\\n`));
    if (!m) { failures++; console.error(`  ✗ function ${name} is missing from app.js`); return `function ${name}() { return undefined; }`; }
    return m[0];
  })].join('\n');
  return vm.runInNewContext(`${code}\n({ ADS, initSupportPage })`, globals);
}

// ─── a small fake page ──────────────────────────────────────────────────────────────────────────────────────────────
function fakeElement(extra = {}) {
  const el = { dataset: {}, children: [], style: {}, attrs: {}, handlers: {}, hidden: false, textContent: '', focused: false, ...extra };
  el.setAttribute = (k, v) => { el.attrs[k] = v; };
  el.append = (c) => el.children.push(c);
  el.replaceChildren = () => { el.children = []; };
  el.querySelector = (sel) => el.children.find((c) => c.className && sel.includes(c.className)) || null;
  el.addEventListener = (type, fn) => { (el.handlers[type] ||= []).push(fn); };
  el.click = () => (el.handlers.click || []).forEach((fn) => fn({ type: 'click' }));
  el.focus = () => { el.focused = true; };
  return el;
}
const CHROME = 'Mozilla/5.0 (Linux; Android 13; SM-A176B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';

// `room` is the width the page has for the frames (support__frames.clientWidth once the ads area is shown): 760 on a desktop, 326 on a 360px phone.
function open({ page = true, enabled = true, ua = CHROME, webdriver, online = true, room = 760, token = null } = {}) {
  const ids = ['supportPage', 'supportShow', 'supportNote', 'supportIntro', 'supportAds', 'supportFrames', 'supportFinish', 'supportThanks'];
  const els = Object.fromEntries(ids.map((id) => [id, fakeElement()]));
  // The page starts as support.html does: the note, the ads and the thanks are hidden.
  for (const id of ['supportNote', 'supportAds', 'supportThanks']) els[id].hidden = true;
  // A hidden element has no width: the script must read the room only after it has shown the ads area.
  Object.defineProperty(els.supportFrames, 'clientWidth', { get: () => (els.supportAds.hidden ? 0 : room) });
  const stored = [];
  const globals = {
    document: { getElementById: (id) => (page ? els[id] || null : null), createElement: () => fakeElement() },
    window: {},
    navigator: { userAgent: ua, webdriver, onLine: online },
    I18n: { t: (k) => k },
    localStorage: { getItem: (k) => (k === 'ml_account_token' ? token : null), setItem: (...a) => stored.push(a), removeItem: (...a) => stored.push(['remove', ...a]) },
  };
  const api = load(globals);
  api.ADS.enabled = enabled;
  api.initSupportPage();
  return { api, els, stored };
}
const frames = (els) => els.supportFrames.children.map((slot) => slot.children.find((c) => c.className === 'ad-slot__frame'));

// ─── the page ───────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('The page');
check(/<main class="static-page static-page--support container" id="supportPage">/.test(PAGE), 'support.html is a static page of the site with id="supportPage"');
// The 728x90 banner is wider than the usual 712px card. The page is wider (880px), and the banner is added only from 860px, where the card is about 820px.
const CSS = read('public/style.css');
check(/\.static-page\.static-page--support \{ max-width: 880px; \}/.test(CSS), 'the Support page is wider than the other static pages, so the 728px banner fits in its card');
check(/@media \(max-width: 479px\) \{ \.support__frames \{ margin-inline: -1rem; \} \}/.test(CSS), 'on a phone the frames may use the card\'s side padding (the card is only 294px wide inside on a 360px phone), so the 300x250 is not cut off');
check(/<meta name="robots" content="noindex, follow" \/>/.test(PAGE), 'it stays out of search results (a page with a button and no content of its own)');
check(/<link rel="canonical" href="https:\/\/maralyrics\.com\/support" \/>/.test(PAGE), 'its canonical address is /support');
for (const id of ['supportShow', 'supportNote', 'supportIntro', 'supportAds', 'supportFrames', 'supportFinish', 'supportThanks']) check(PAGE.includes(`id="${id}"`), `the page has #${id}, which the script needs`);
check(/id="supportNote"[^>]*\bhidden\b/.test(PAGE) && /id="supportAds"[^>]*\bhidden\b/.test(PAGE) && /id="supportThanks"[^>]*\bhidden\b/.test(PAGE), 'the note, the ads and the thanks start hidden: nothing is shown or loaded before the button is pressed');
check(!/class="ad-slot"|data-ad=|bauval\.org|atOptions|<iframe/.test(PAGE), 'the page has no ad slot, no ad script and no frame of its own (the ad frames are made only after the press)');
check(/<script src="\/app\.js\?v=\d+"><\/script>/.test(PAGE) && /<script src="\/consent\.js\?v=\d+"><\/script>/.test(PAGE), 'it loads the same scripts as the other pages, so the footer, language and cookie banner work');
check(/<a href="\/privacy">/.test(EN.support_page.privacy) && /rel="noopener noreferrer"/.test(EN.support_page.coffee) && EN.support_page.coffee.includes('https://buymeacoffee.com/laitei'), 'it links to the Privacy Policy, and to Buy Me a Coffee for anyone who prefers to give directly (opening safely)');
check(/support/.test(read('public/sw.js').match(/const PAGE_SHELLS = \[[\s\S]*?\];/)[0]) && read('public/sw.js').includes("'/support.html'"), 'the service worker keeps the page shell, like the other static pages');
check(!/'\/support'/.test(read('functions/sitemap.xml.js')), 'it is not in the sitemap');

// ─── the words ──────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('The words');
const words = Object.values(EN.support_page).join(' ').replace(/<[^>]+>/g, ' ');
check(!/click here|tap here|please click|click on the ad|click the ad/i.test(words), 'nothing asks anyone to click an ad');
check(/do not click an ad just to help us/i.test(EN.support_page.intro_2), 'and it says plainly not to click just to help');
check(!/\b(reward|earn|earns|prize|coins?|points|bonus|gift card|unlock)\b/i.test(words), 'nothing is promised in return: no reward, points or bonus');
check(/you get nothing in return/i.test(EN.support_page.intro_2) && /costs you nothing/i.test(EN.support_page.intro_2), 'it says so: it costs nothing and gives nothing');
check(/Adsterra/.test(EN.support_page.privacy) && /load only when you press/.test(EN.support_page.privacy), 'it says the ads come from Adsterra and load only on the press');
check(/domain/i.test(EN.support_page.title) && /domain name/i.test(EN.support_page.intro_1), 'it says honestly what the ads are for: the domain and the website');
check(/Thank you/.test(EN.support_page.thanks_title) && /given us life/.test(EN.support_page.thanks_text), 'the thank-you says thanks');
check(EN.footer.link_help_us === 'Support Us', 'the footer link has its text');
const pages = fs.readdirSync(path.join(ROOT, 'public')).filter((f) => f.endsWith('.html') && f !== 'app-auth.html');
const withFooter = pages.filter((f) => read(`public/${f}`).includes('footer.heading_support'));
check(withFooter.length >= 20 && withFooter.every((f) => read(`public/${f}`).includes('<li><a href="/support" data-i18n="footer.link_help_us">Support Us</a></li>')), `every page with a Support list links to /support (${withFooter.length} pages)`);
const privacy = read('public/privacy.html').replace(/<[^>]+>/g, ' ');
check(/The one exception is our Support page, where ads are loaded only after you press its "Show the ads" button/.test(privacy), 'the Privacy Policy says that ads load on the Support page after the press, the one exception to "only after Accept All"');

// ─── what the script does ───────────────────────────────────────────────────────────────────────────────────────────
console.log('The script');
const fn = APP.match(/\nfunction initSupportPage\(\) \{[\s\S]*?\n\}\n/)?.[0] || '';
check(fn && !/setInterval|setTimeout|requestAnimationFrame|location\.reload|\.reload\(|refresh/i.test(fn), 'no timer, no countdown and no refresh: an ad is never reloaded by the page');
check(fn && !/CookieConsent|localStorage\.setItem|document\.cookie/.test(fn), 'the press stores nothing and does not touch the cookie choice (the banner still asks on every other page)');
check(/\n  initSupportPage\(\);\n/.test(APP), 'it runs at start-up');
check(!/#supportPage|\.ad-slot\[data-ad\]/.test(fn), 'it does not use the site\'s own ad slots (initAds, which needs the cookie choice, never sees this page)');

let p = open({ page: false });
check(p.els.supportShow.handlers.click === undefined, 'on any other page it does nothing');

p = open({});
check(p.els.supportShow.handlers.click?.length === 1 && p.els.supportFinish.handlers.click?.length === 1, 'on this page the two buttons are wired');
check(p.els.supportFrames.children.length === 0 && p.els.supportAds.hidden === true, 'before the press nothing is loaded and nothing is shown');

p = open({ enabled: false });
check(p.els.supportShow.hidden === true && p.els.supportNote.hidden === false && p.els.supportNote.textContent === 'support_page.unavailable', 'with ADS.enabled off the button is gone and the page says ads are off');

for (const [what, over] of [['a crawler', { ua: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }], ['headless Chrome', { ua: 'Mozilla/5.0 HeadlessChrome/130.0.0.0 Safari/537.36' }], ['an automated browser', { webdriver: true }]]) {
  p = open(over);
  check(p.els.supportShow.hidden === true && p.els.supportShow.handlers.click === undefined && p.els.supportNote.hidden === true, `${what} gets no button and no ad`);
}

p = open({ token: 'x.y.z' });
p.els.supportShow.click();
check(p.els.supportNote.hidden === false && p.els.supportNote.textContent === 'support_page.signed_in' && p.els.supportFrames.children.length === 0 && p.els.supportShow.hidden === false && p.els.supportAds.hidden === true, 'a signed-in browser is told why, and gets no ad (the frame could read the sign-in token)');

p = open({ online: false });
p.els.supportShow.click();
check(p.els.supportNote.textContent === 'support_page.offline' && p.els.supportFrames.children.length === 0, 'an offline browser is told so, and gets no ad');

p = open({ room: 760 });
p.els.supportShow.click();
let f = frames(p.els);
check(p.els.supportShow.hidden === true && p.els.supportAds.hidden === false && p.els.supportNote.hidden === true, 'the press hides the button and shows the ads area');
check(f.length === 2 && f[0] && f[1] && f[0].src === '/ads/banner' && f[0].width === '728' && f[1].src === '/ads/rect' && f[1].width === '300', 'where the whole 728px banner fits, the 728x90 comes first and the 300x250 below it');
check(p.els.supportFrames.children.every((slot) => slot.children[0].className === 'ad-slot__label' && slot.children[0].textContent === 'ads.label'), 'each is labelled "Advertisement"');
const sandbox = (f[0] && f[0].attrs.sandbox) || '';
check(/\ballow-scripts\b/.test(sandbox) && /\ballow-same-origin\b/.test(sandbox) && /\ballow-popups\b/.test(sandbox) && /\ballow-top-navigation-by-user-activation\b/.test(sandbox) && !/(^|\s)allow-top-navigation(\s|$)/.test(sandbox) && !/allow-forms|allow-modals|allow-downloads/.test(sandbox), 'they are the site\'s own sandboxed frames (the same loadAdSlot), nothing more');
check(p.stored.length === 0, 'nothing was stored by the press');
p = open({ room: 727 });
p.els.supportShow.click();
f = frames(p.els);
check(f.length === 2 && f[0].src === '/ads/rect' && f[1].src === '/ads/mobile' && f[1].width === '320' && f[1].height === '50', 'one pixel short of the banner it is the 300x250 with the 320x50 under it (never a cut-off 728x90)');
p = open({ room: 326 });
p.els.supportShow.click();
f = frames(p.els);
check(f.length === 2 && f[0].src === '/ads/rect' && f[0].height === '250' && f[1].src === '/ads/mobile', 'on a 360px phone (326px of room) it is the 300x250 and the 320x50 below it');
p = open({ room: 319 });
p.els.supportShow.click();
f = frames(p.els);
check(f.length === 1 && f[0].src === '/ads/rect' && f[0].width === '300' && f[0].height === '250', 'where the 320x50 would not fit it is the 300x250 alone');

p.els.supportFinish.click();
check(p.els.supportFrames.children.length === 0 && p.els.supportAds.hidden === true && p.els.supportIntro.hidden === true, 'Finish removes the ads and the explanation');
check(p.els.supportThanks.hidden === false && p.els.supportThanks.focused === true, 'and shows the thank-you, which gets the focus (a screen reader reads it)');

console.log(`\n${failures ? '✗' : '✓'} ${passes} checks passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
