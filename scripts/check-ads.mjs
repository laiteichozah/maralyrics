#!/usr/bin/env node
// The banner ads (Adsterra) follow the visitor's choice, stay out of crawlers' way and cannot reach the site.   npm run test:ads
//
// The loader lives in public/app.js (ADS, adZoneFor, adsAllowed, adFrameDocument, loadAdSlot, initAds); the slots are empty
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

const NAMES = ['isAutomatedVisitor', 'adZoneFor', 'adsAllowed', 'adFrameDocument', 'loadAdSlot', 'initAds'];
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
check(base.ADS.zones.rect.key === 'f153307255a6deb45d276575444f536e' && base.ADS.zones.rect.width === 300 && base.ADS.zones.rect.height === 250, 'the 300x250 zone is the one from the Adsterra dashboard');
check(base.ADS.zones.banner.key === 'e25b3cf6070320448a589dca18773f2c' && base.ADS.zones.banner.width === 728 && base.ADS.zones.banner.height === 90, 'the 728x90 zone is the one from the Adsterra dashboard');
check(base.ADS.host === 'https://bauval.org/22/', 'the ad script comes from the host Adsterra gave');
check(base.adZoneFor('rect') === base.ADS.zones.rect, 'rect is always the 300x250');
check(base.adZoneFor('auto') === base.ADS.zones.banner, 'auto is the 728x90 on a screen 768px wide or more');
check(base.adZoneFor('nonsense') === null, 'an unknown kind shows nothing');
const phone = load({ navigator: { userAgent: CHROME }, window: { matchMedia: (q) => ({ matches: !/min-width: 768px/.test(q) }) }, CookieConsent: consent('accepted') });
check(phone.adZoneFor('auto') === phone.ADS.zones.rect, 'auto is the 300x250 on a smaller screen (728 would not fit)');

// ─── who is shown ads ────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('Who is shown ads');
const allowed = (over = {}, adsOver = {}) => {
  const api = load({ navigator: { userAgent: CHROME, onLine: true, ...over.navigator }, window: {}, CookieConsent: 'CookieConsent' in over ? over.CookieConsent : consent('accepted') });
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

// ─── the frame ───────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('The ad frame');
const doc = base.adFrameDocument(base.ADS.zones.rect);
const optionsMatch = doc.match(/<script>atOptions = (\{.*?\});<\/script>/);
const options = optionsMatch ? JSON.parse(optionsMatch[1]) : null;
check(options && options.key === base.ADS.zones.rect.key && options.format === 'iframe' && options.width === 300 && options.height === 250 && JSON.stringify(options.params) === '{}', 'atOptions is exactly what Adsterra gave: key, format iframe, 300 x 250, empty params');
check(doc.includes(`<script data-cfasync="false" src="https://bauval.org/22/${base.ADS.zones.rect.key}"></script>`), 'the invoke script is Adsterra\'s own tag (data-cfasync="false", its address)');
check(/<base target="_blank">/.test(doc), 'links inside the ad open in a new tab');
const doc2 = base.adFrameDocument(base.ADS.zones.banner);
check(doc2.includes('"width":728') && doc2.includes('"height":90') && doc2.includes(base.ADS.zones.banner.key) && !doc2.includes(base.ADS.zones.rect.key), 'the 728x90 frame carries its own key and size only');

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
check(!/allow-same-origin/.test(sandbox), 'the frame is NOT same-origin: the ad cannot read the site\'s storage (the account token) or its page');
check(frame && frame.srcdoc === api.adFrameDocument(api.ADS.zones.rect), 'the frame\'s page is the generated ad document');
api.loadAdSlot(slot, api.ADS.zones.rect);
check(slot.children.length === 1, 'loading the same slot twice adds no second frame');
const bad = fakeElement();
api.loadAdSlot(bad, { key: '"><script>alert(1)</script>', width: 300, height: 250 });
check(bad.children.length === 0, 'a zone whose key is not 32 hex characters is refused');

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
const withAdCode = fs.readdirSync(path.join(ROOT, 'public')).filter((f) => /\.(html|js|css|json|txt)$/.test(f) && /bauval\.org|atOptions/.test(read(`public/${f}`)));
check(JSON.stringify(withAdCode) === '["app.js"]', `Adsterra's address and options appear only in app.js (found: ${withAdCode.join(', ') || 'nowhere'})`);
check(!pages.some((f) => /adsbygoogle|googlesyndication|google-adsense-account|pagead/.test(read(`public/${f}`))) && !/google\.com, pub-/.test(read('public/ads.txt')), 'no Google AdSense tag, meta tag or ads.txt line is left');
const consentJs = read('public/consent.js');
check(/function accept\(\)[\s\S]*?dispatchEvent\(new CustomEvent\('ml:consent-accepted'\)\)[\s\S]*?\n  \}/.test(consentJs) && !/function decline\(\)[\s\S]*?ml:consent-accepted[\s\S]*?\n  \}\n\n  \/\*\* Hide/.test(consentJs), 'accepting announces itself to the page; declining does not');
check(APP.includes("document.addEventListener('ml:consent-accepted', initAds)"), 'app.js starts the ads when that announcement arrives');
check(/\n  initAds\(\);\n/.test(APP), 'initAds also runs at start-up, for a visitor who accepted on an earlier visit');
const privacy = read('public/privacy.html').replace(/<[^>]+>/g, ' ');
check(/Adsterra/.test(privacy) && !/AdSense|Google Ads/.test(privacy), 'the Privacy Policy names Adsterra, not Google AdSense');
check(/Adsterra/.test(read('public/terms.html')) && !/AdSense/.test(read('public/terms.html')), 'the Terms name Adsterra, not Google AdSense');

console.log(`\n${failures ? '✗' : '✓'} ${passes} checks passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
