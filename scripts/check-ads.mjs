#!/usr/bin/env node
// The banner ads (Adsterra) follow the visitor's choice, stay out of crawlers' way and cannot reach the site.   npm run test:ads
//
// The loader lives in public/app.js (ADS, adZoneFor, hasSignInToken, adsAllowed, loadAdSlot, initAds); the slots are empty
// <div class="ad-slot" data-ad="..."> placeholders in three pages. The pure parts are lifted out of app.js and run here against
// a small fake page; the rest is read from the source and the pages.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const APP = read('public/app.js');

let passes = 0;
let failures = 0;
const check = (cond, msg) => { if (cond) passes++; else { failures++; console.error(`  ✗ ${msg}`); } };

const NAMES = ['isAutomatedVisitor', 'adZoneFor', 'hasSignInToken', 'adsAllowed', 'loadAdSlot', 'initAds'];
function load(globals) {
  const adsConst = APP.match(/\nconst ADS = \{[\s\S]*?\n\};\n/);
  if (!adsConst) { failures++; console.error('  ✗ const ADS is missing from app.js'); return null; }
  const code = [adsConst[0], ...NAMES.map((name) => {
    const m = APP.match(new RegExp(`\\nfunction ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}\\n`));
    if (!m) { failures++; console.error(`  ✗ function ${name} is missing from app.js`); return `function ${name}() { return undefined; }`; }
    return m[0];
  })].join('\n');
  return vm.runInNewContext(`${code}\n({ ADS, ${NAMES.join(', ')} })`, globals);
}

const CHROME = 'Mozilla/5.0 (Linux; Android 13; SM-A176B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const consent = (value) => ({ hasConsent: () => value === 'accepted' });

// ─── the zones ───────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('Zones');
const base = load({ navigator: { userAgent: CHROME }, window: { matchMedia: () => ({ matches: true }) }, CookieConsent: consent('accepted') });
const adPage = (zone) => read(`public${zone.page}.html`);
check(base.ADS.zones.rect.page === '/ads/rect' && base.ADS.zones.rect.width === 300 && base.ADS.zones.rect.height === 250, 'the 300x250 zone is the page /ads/rect');
check(base.ADS.zones.banner.page === '/ads/banner' && base.ADS.zones.banner.width === 728 && base.ADS.zones.banner.height === 90, 'the 728x90 zone is the page /ads/banner');
check(base.ADS.zones.mobile.page === '/ads/mobile' && base.ADS.zones.mobile.width === 320 && base.ADS.zones.mobile.height === 50, 'the 320x50 zone is the page /ads/mobile');
check(['rect', 'banner'].every((k) => base.adZoneFor(k === 'rect' ? 'rect' : 'auto') !== base.ADS.zones.mobile) && base.adZoneFor('mobile') === null, 'no ad slot of the site can ask for the 320x50: it is for the Support page only');
check(base.adZoneFor('rect') === base.ADS.zones.rect, 'rect is always the 300x250');
check(base.adZoneFor('auto') === base.ADS.zones.banner, 'auto is the 728x90 on a screen 768px wide or more');
check(base.adZoneFor('nonsense') === null, 'an unknown kind shows nothing');
const phone = load({ navigator: { userAgent: CHROME }, window: { matchMedia: (q) => ({ matches: !/min-width: 768px/.test(q) }) }, CookieConsent: consent('accepted') });
check(phone.adZoneFor('auto') === phone.ADS.zones.rect, 'auto is the 300x250 on a smaller screen (728 would not fit)');

// ─── who is shown ads ────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('Who is shown ads');
const allowed = (over = {}, adsOver = {}) => {
  const api = load({ navigator: { userAgent: CHROME, onLine: true, ...over.navigator }, window: {}, CookieConsent: 'CookieConsent' in over ? over.CookieConsent : consent('accepted'), localStorage: over.localStorage });
  Object.assign(api.ADS, adsOver);
  return api.adsAllowed();
};
check(allowed() === true, 'a person who chose "Accept All" is shown ads');
check(allowed({ CookieConsent: consent(null) }) === false, 'nobody is shown ads before choosing');
check(allowed({ CookieConsent: consent('essential') }) === false, '"Essential only" means no ads');
check(allowed({ CookieConsent: undefined }) === false, 'without the consent script there are no ads');
check(allowed({}, { enabled: false }) === false, 'ADS.enabled = false turns every ad off');
check(allowed({ navigator: { userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' } }) === false, 'Googlebot is never shown ads');
check(allowed({ navigator: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/130.0.0.0 Safari/537.36' } }) === false, 'headless Chrome is never shown ads (it would only create worthless impressions)');
check(allowed({ navigator: { webdriver: true } }) === false, 'a browser driven by automation is never shown ads');
check(allowed({ navigator: { onLine: false } }) === false, 'an offline browser is not shown ads');
check(allowed({ navigator: { connection: { saveData: true } } }) === false, 'a visitor in data-saver mode is not shown ads');
const withStorage = (items) => allowed({ localStorage: { getItem: (k) => (k in items ? items[k] : null) } });
check(withStorage({}) === true, 'a visitor with nothing secret in storage is shown ads');
check(withStorage({ ml_account_token: 'x.y.z' }) === false, 'a signed-in reader is never shown ads (the ad script could read their token)');
check(withStorage({ ml_admin_jwt: 'x.y.z' }) === false, 'a signed-in administrator is never shown ads');
check(withStorage({ ml_theme: 'dark', ml_lang: 'mrh' }) === true, 'preferences in storage do not stop ads');
check(allowed({ localStorage: { getItem: () => { throw new Error('blocked'); } } }) === true, 'a browser that blocks storage still gets ads (there is nothing to read)');

// ─── the frame ───────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('The ad frame');
const KEYS = { rect: 'f153307255a6deb45d276575444f536e', banner: 'e25b3cf6070320448a589dca18773f2c', mobile: '4db1d44e3f41eadfa33ec33b1e7f8ea7' };
for (const [name, zone] of Object.entries(base.ADS.zones)) {
  const doc = adPage(zone);
  const optionsMatch = doc.match(/<script>\s*atOptions = (\{[\s\S]*?\});\s*<\/script>/);
  const options = optionsMatch ? Function(`return (${optionsMatch[1]})`)() : null;
  check(options && options.key === KEYS[name] && options.format === 'iframe' && options.width === zone.width && options.height === zone.height && JSON.stringify(options.params) === '{}', `${zone.page}: atOptions is exactly what Adsterra gave (key, format iframe, ${zone.width} x ${zone.height}, empty params)`);
  check(doc.includes(`<script data-cfasync="false" src="https://bauval.org/22/${KEYS[name]}"></script>`), `${zone.page}: the invoke script is Adsterra's own tag`);
  check(/<base target="_blank">/.test(doc), `${zone.page}: links inside the ad open in a new tab`);
  check(/<meta name="robots" content="noindex, nofollow">/.test(doc), `${zone.page}: the frame page stays out of search results`);
  const others = Object.keys(KEYS).filter((k) => k !== name);
  check(others.every((k) => !doc.includes(KEYS[k])), `${zone.page}: carries its own zone only`);
}
check(/\/ads\/\*\n  X-Robots-Tag: noindex, nofollow/.test(read('public/_headers')), 'public/_headers also marks /ads/* noindex');
check(/\/ads\/\*\n(?:  .*\n)*?  Cache-Control: [^\n]*no-transform/.test(read('public/_headers')), 'and sends no-transform, so Cloudflare adds no analytics script to the frame pages (each ad would count as a page view)');

function fakeElement(extra = {}) {
  const el = { dataset: {}, children: [], style: {}, attrs: {}, classList: { add(c) { (el.classes ||= []).push(c); } }, ...extra };
  el.setAttribute = (k, v) => { el.attrs[k] = v; };
  el.getAttribute = (k) => el.attrs[k];
  el.append = (c) => el.children.push(c);
  el.prepend = (c) => el.children.unshift(c);
  el.querySelector = (sel) => el.children.find((c) => sel.includes(c.className)) || null;
  return el;
}
function fakeDocument(slots) {
  return {
    createElement: () => fakeElement(),
    querySelector: (sel) => (slots.length ? slots[0] : null),
    querySelectorAll: () => slots,
  };
}
const api = load({
  navigator: { userAgent: CHROME, onLine: true }, window: { matchMedia: () => ({ matches: true }) }, CookieConsent: consent('accepted'),
  document: fakeDocument([]), I18n: { t: (k) => k },
});
const slot = fakeElement();
api.loadAdSlot(slot, api.ADS.zones.rect);
const frame = slot.children[0];
check(slot.children.length === 1 && frame && frame.width === '300' && frame.height === '250', 'loadAdSlot adds one frame of the zone\'s size');
const sandbox = (frame && frame.attrs.sandbox) || '';
check(/\ballow-scripts\b/.test(sandbox) && /\ballow-popups\b/.test(sandbox), 'the frame can run Adsterra\'s script and open a click in a new tab');
check(/\ballow-same-origin\b/.test(sandbox), 'the frame keeps its own origin: without it the browser sends Adsterra no Referer (tested), and Adsterra needs it to see the site');
check(/\ballow-top-navigation-by-user-activation\b/.test(sandbox) && !/(^|\s)allow-top-navigation(\s|$)/.test(sandbox), 'the ad can send the page elsewhere only after a click, never by itself');
check(!/allow-forms|allow-modals|allow-downloads|allow-pointer-lock/.test(sandbox), 'no forms, dialogs, downloads or pointer lock');
check(frame && frame.src === '/ads/rect' && frame.srcdoc === undefined, 'the frame loads our own page /ads/rect, not a document built inside the host page (that sends Adsterra no Referer)');
api.loadAdSlot(slot, api.ADS.zones.rect);
check(slot.children.length === 1, 'loading the same slot twice adds no second frame');
const bad = fakeElement();
for (const page of ['https://evil.example/ads/x', '/ads/x/../../admin', '//evil.example/ads/x', '/other', '"><script>alert(1)</script>']) api.loadAdSlot(bad, { page, width: 300, height: 250 });
check(bad.children.length === 0, 'a zone whose page is not one of our /ads/ pages is refused');

// ─── the slots on the page ───────────────────────────────────────────────────────────────────────────────────────────────
console.log('The slots on the page');
function run({ allow, slots, intersects = true }) {
  const observed = [];
  const g = {
    navigator: { userAgent: CHROME, onLine: true }, window: { matchMedia: () => ({ matches: true }), IntersectionObserver: true }, CookieConsent: consent(allow ? 'accepted' : 'essential'),
    document: fakeDocument(slots), I18n: { t: (k) => k }, IntersectionObserver: class { constructor(cb, opts) { this.cb = cb; this.opts = opts; observed.push(this); } observe() { if (intersects) this.cb([{ isIntersecting: true }]); } disconnect() {} },
  };
  g.window.IntersectionObserver = g.IntersectionObserver;
  g.document.querySelectorAll = () => slots.filter((s) => !s.dataset.adReady);
  const a = load(g);
  a.initAds();
  return { observed, a };
}
let s1 = fakeElement({ dataset: { ad: 'rect' } });
run({ allow: false, slots: [s1] });
check(s1.children.length === 0 && !s1.style.minHeight && !s1.classes, 'without "Accept All" a slot stays empty: no label, no space, no frame');
s1 = fakeElement({ dataset: { ad: 'rect' } });
let r = run({ allow: true, slots: [s1], intersects: false });
check(s1.children.length === 1 && s1.children[0].className === 'ad-slot__label' && /250px/.test(s1.style.minHeight) && s1.classes.includes('ad-slot--on'), 'with consent the slot reserves its height and shows the "Advertisement" label at once');
check(s1.children.every((c) => c.className !== 'ad-slot__frame') && r.observed.length === 1, 'but the ad itself waits until the slot is near the screen');
check(r.observed[0].opts.rootMargin === '300px 0px', 'it starts loading 300px before the slot is seen');
r.observed[0].cb([{ isIntersecting: true }]);
check(s1.children.some((c) => c.className === 'ad-slot__frame'), 'then the frame is added');
const s2 = fakeElement({ dataset: { ad: 'auto' } });
run({ allow: true, slots: [s2] });
check(/728x90|\b90px/.test(s2.style.minHeight) && s2.children.some((c) => c.className === 'ad-slot__frame' && c.width === '728'), 'an "auto" slot on a wide screen gets the 728x90');
const s3 = fakeElement({ dataset: { ad: 'rect', adReady: '1' } });
run({ allow: true, slots: [s3] });
check(s3.children.length === 0, 'a slot that is already set up is not set up twice (consent event after init)');

// ─── the pages and the rest of the site ──────────────────────────────────────────────────────────────────────────────────
console.log('Pages and files');
const pages = fs.readdirSync(path.join(ROOT, 'public')).filter((f) => f.endsWith('.html'));
const slotsIn = (f) => [...read(`public/${f}`).matchAll(/<div class="ad-slot" data-ad="(\w+)"><\/div>/g)].map((m) => m[1]);
check(JSON.stringify(slotsIn('songview.html')) === '["rect"]', 'the song page has one 300x250 slot, below the lyrics');
check(JSON.stringify(slotsIn('articleview.html')) === '["rect"]', 'the article page has one 300x250 slot, below the article');
check(JSON.stringify(slotsIn('index.html')) === '["auto"]', 'the home page has one slot: 728x90 on desktop, 300x250 on phones');
check(pages.filter((f) => !['songview.html', 'articleview.html', 'index.html'].includes(f)).every((f) => slotsIn(f).length === 0), 'no other page has a slot (sign-in, account, downloads, reports, legal pages stay ad-free)');
check(/id="songLyrics"><\/div>\s*<!--[^>]*-->\s*<div class="ad-slot"/.test(read('public/songview.html')), 'on the song page the slot sits after the lyrics, never inside them');
const withAdCode = fs.readdirSync(path.join(ROOT, 'public')).filter((f) => /\.(html|js|css|json|txt)$/.test(f) && /bauval\.org|atOptions\s*=/.test(read(`public/${f}`)));
check(withAdCode.length === 0, `Adsterra's address and options appear in no page or script of the site (found: ${withAdCode.join(', ') || 'nowhere'})`);
check(['rect', 'banner', 'mobile'].every((n) => /bauval\.org/.test(read(`public/ads/${n}.html`))) && fs.readdirSync(path.join(ROOT, 'public/ads')).length === 3, 'they live only in the three frame pages public/ads/rect.html, banner.html and mobile.html');
check(/ml_account_token/.test(read('public/app.js').match(/TOKEN_KEY: '([^']+)'/)?.[0] ?? '') && /'ml_admin_jwt'/.test(read('public/admin/index.js').match(/const TOKEN_KEY = '[^']+'/)?.[0] ?? '') , 'the two sign-in token names the ad check looks for are the ones the site really uses');
check(!pages.some((f) => /adsbygoogle|googlesyndication|google-adsense-account|pagead/.test(read(`public/${f}`))) && !/google\.com, pub-/.test(read('public/ads.txt')), 'no Google AdSense tag, meta tag or ads.txt line is left');
const consentJs = read('public/consent.js');
check(/function accept\(\)[\s\S]*?dispatchEvent\(new CustomEvent\('ml:consent-accepted'\)\)[\s\S]*?\n  \}/.test(consentJs) && !/function decline\(\)[\s\S]*?ml:consent-accepted[\s\S]*?\n  \}\n\n  \/\*\* Hide/.test(consentJs), 'accepting announces itself to the page; declining does not');
check(APP.includes("document.addEventListener('ml:consent-accepted', initAds)"), 'app.js starts the ads when that announcement arrives');
check(/\n  initAds\(\);\n/.test(APP), 'initAds also runs at start-up, for a visitor who accepted on an earlier visit');
const privacy = read('public/privacy.html').replace(/<[^>]+>/g, ' ');
check(/Adsterra/.test(privacy) && !/AdSense|Google Ads/.test(privacy), 'the Privacy Policy names Adsterra, not Google AdSense');
check(/Ads are never loaded while you are signed in/.test(privacy) && !/kept apart from the rest of the Site/.test(privacy), 'and says ads are never loaded while signed in (no claim of isolation)');
check(/Adsterra/.test(read('public/terms.html')) && !/AdSense/.test(read('public/terms.html')), 'the Terms name Adsterra, not Google AdSense');

console.log(`\n${failures ? '✗' : '✓'} ${passes} checks passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
