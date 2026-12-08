#!/usr/bin/env node
// The "Buy me a coffee" widget loads for real visitors only, where it is safe, and exactly as Buy Me a Coffee gave it.   npm run test:support
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { looksLikeVpn } from '../worker/lib/network.js';
import app from '../worker/worker.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const APP = read('public/app.js');
let passes = 0;
let failures = 0;
const check = (cond, msg) => { if (cond) passes++; else { failures++; console.error(`  ✗ ${msg}`); } };

function load(globals) {
  const konst = APP.match(/\nconst BMC_WIDGET = \{[\s\S]*?\n\};\n/);
  if (!konst) { failures++; console.error('  ✗ const BMC_WIDGET is missing from app.js'); return null; }
  const names = ['loadSupportWidget', 'onVpnNetwork', 'startSupportWidget', 'initSupportWidget'];
  const fns = names.map((n) => (APP.match(new RegExp(`\\n(?:async )?function ${n}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}\\n`)) || [`function ${n}() {}`])[0]);
  return vm.runInNewContext(`${konst[0]}\n${fns.join('\n')}\n({ BMC_WIDGET, ${names.join(', ')} })`, globals);
}

function page({ pathname = '/', pageType = 'home', responded = true, hasConsentScript = true, fetchImpl } = {}) {
  const state = { appended: [], dispatched: [], afterFirst: [], listeners: [], fetched: [] };
  const document = {
    querySelector: (sel) => state.appended.find((s) => sel.includes('BMC-Widget') && s.attrs['data-name'] === 'BMC-Widget') || null,
    createElement: () => { const el = { attrs: {}, setAttribute(k, v) { el.attrs[k] = v; } }; return el; },
    body: { append: (el) => state.appended.push(el) },
    addEventListener: (name, fn, opts) => state.listeners.push({ name, fn, opts }),
  };
  class Ev { constructor(type) { this.type = type; } }
  const globals = {
    document, Event: Ev, Utils: { getPageType: () => pageType },
    window: { location: { pathname }, dispatchEvent: (e) => state.dispatched.push(e.type) },
    afterFirstInteraction: (fn, delay) => state.afterFirst.push({ fn, delay }),
    CONFIG: { API_BASE: 'https://api.example/api/v1' },
    AbortSignal: { timeout: (ms) => ({ timeout: ms }) },
    fetch: async (url, opts) => { state.fetched.push({ url, opts }); return fetchImpl ? fetchImpl(url, opts) : { ok: true, json: async () => ({ vpn: false }) }; },
  };
  if (hasConsentScript) globals.CookieConsent = { hasResponded: () => responded };
  return { state, api: load(globals) };
}

console.log('Exactly the snippet');
let t = page();
const A = t.api.BMC_WIDGET;
check(A.src === 'https://cdnjs.buymeacoffee.com/1.0.0/widget.prod.min.js', 'the script address is the one from Buy Me a Coffee');
const want = { 'data-name': 'BMC-Widget', 'data-cfasync': 'false', 'data-id': 'laitei', 'data-description': 'Support me on Buy me a coffee!', 'data-message': 'Help us to keep alive MaraLyrics.', 'data-color': '#FF813F', 'data-position': 'Right', 'data-x_margin': '18', 'data-y_margin': '18' };
check(JSON.stringify(A.attributes) === JSON.stringify(want), 'every data- attribute matches the snippet (id laitei, orange, bottom right, 18 / 18)');
t.api.loadSupportWidget();
const script = t.state.appended[0];
check(t.state.appended.length === 1 && script.src === A.src && script.async === true, 'loading adds one async script with that address');
check(Object.entries(want).every(([k, v]) => script.attrs[k] === v), 'the script carries all the attributes');
script.onload();
check(JSON.stringify(t.state.dispatched) === '["DOMContentLoaded"]', 'when it has loaded, the window is told DOMContentLoaded once more (the widget draws its button on that)');
t.api.loadSupportWidget();
check(t.state.appended.length === 1, 'loading twice adds no second script');
t = page({ pageType: 'song' });
t.api.loadSupportWidget();
check(t.state.appended[0].attrs['data-y_margin'] === '84' && t.state.appended[0].attrs['data-x_margin'] === '18', 'on a song page the button sits higher (clear of the Previous/Next bar)');

console.log('When it loads');
t = page();
t.api.initSupportWidget();
check(t.state.afterFirst.length === 1 && t.state.afterFirst[0].fn === t.api.startSupportWidget && t.state.appended.length === 0, 'it waits for the first interaction (afterFirstInteraction never fires for crawlers or automated browsers)');
t = page({ responded: false });
t.api.initSupportWidget();
check(t.state.afterFirst.length === 0 && t.state.listeners.length === 1 && t.state.listeners[0].name === 'ml:consent-chosen' && t.state.listeners[0].opts.once === true, 'while the cookie banner is unanswered it waits for the answer, once, so it never covers the banner');
t.state.listeners[0].fn();
check(t.state.afterFirst.length === 1, 'then it waits for the first interaction as usual');
for (const p of ['/account', '/account.html', '/my-profile', '/my-profile.html', '/account/']) {
  t = page({ pathname: p });
  t.api.initSupportWidget();
  check(t.state.afterFirst.length === 0 && t.state.listeners.length === 0, `never on ${p} (a password is typed there)`);
}
for (const p of ['/donate', '/donate.html', '/donate/']) {
  t = page({ pathname: p });
  t.api.initSupportWidget();
  check(t.state.afterFirst.length === 0 && t.state.listeners.length === 0, `never on ${p} (the donation page has the real Donate button; a second floating one would only crowd it)`);
}
for (const p of ['/', '/song/falling', '/articles', '/article/x', '/mara-idol', '/downloads']) {
  t = page({ pathname: p });
  t.api.initSupportWidget();
  check(t.state.afterFirst.length === 1, `on ${p}`);
}
t = page({ hasConsentScript: false });
t.api.initSupportWidget();
check(t.state.afterFirst.length === 1, 'without the consent script it still waits only for the first interaction');

console.log('VPN and hosting networks (the button cannot be opened from them)');
const ask = async (answer) => { const x = page({ fetchImpl: answer }); await x.api.startSupportWidget(); return x; };
let v = await ask(async () => ({ ok: true, json: async () => ({ vpn: true }) }));
check(v.state.appended.length === 0, 'on a VPN or hosting network the widget is not added');
v = await ask(async () => ({ ok: true, json: async () => ({ vpn: false }) }));
check(v.state.appended.length === 1, 'on an ordinary network it is');
check(v.state.fetched.length === 1 && v.state.fetched[0].url === 'https://api.example/api/v1/network' && v.state.fetched[0].opts.cache === 'no-store' && v.state.fetched[0].opts.signal.timeout === 4000, 'it asks our own API (never an outside service), is never answered from a cache and waits at most 4 seconds');
for (const [name, answer] of [
  ['the API is down (503)', async () => ({ ok: false, json: async () => ({ vpn: true }) })],
  ['the request fails', async () => { throw new Error('network'); }],
  ['the answer is not JSON', async () => ({ ok: true, json: async () => { throw new Error('bad json'); } })],
  ['the answer is something else', async () => ({ ok: true, json: async () => ({ vpn: 'yes' }) })],
]) {
  v = await ask(answer);
  check(v.state.appended.length === 1, `when ${name}, any doubt means "not a VPN": the widget is shown`);
}

console.log('Recognising the network');
const VPN_NETWORKS = [
  [{ asn: 13335, asOrganization: 'Cloudflare, Inc.' }, 'Cloudflare WARP'],
  [{ asn: 9009, asOrganization: 'M247 Europe SRL' }, 'M247'],
  [{ asn: 60068, asOrganization: 'Datacamp Limited' }, 'Datacamp / CDN77'],
  [{ asn: 14061, asOrganization: 'DigitalOcean, LLC' }, 'DigitalOcean'],
  [{ asn: 16509, asOrganization: 'Amazon.com, Inc.' }, 'Amazon AWS'],
  [{ asn: 15169, asOrganization: 'Google LLC' }, 'Google'],
  [{ asn: 24940, asOrganization: 'Hetzner Online GmbH' }, 'Hetzner'],
  [{ asn: 1, asOrganization: 'Tefincom co., Ltd.' }, 'NordVPN\'s hosting company, by name'],
  [{ asn: 1, asOrganization: 'Mullvad VPN AB' }, 'Mullvad, by name'],
  [{ asn: 1, asOrganization: 'Proton AG' }, 'Proton, by name'],
  [{ asn: 1, asOrganization: 'Surfshark Ltd.' }, 'Surfshark, by name'],
  [{ asn: 1, asOrganization: 'Private Internet Access' }, 'Private Internet Access, by name'],
  [{ asn: 1, asOrganization: 'Acme Web Hosting Ltd' }, 'any "hosting" network'],
  [{ asn: 1, asOrganization: 'Some VPN Services Inc' }, 'any "VPN" network'],
];
for (const [cf, name] of VPN_NETWORKS) check(looksLikeVpn(cf) === true, `${name} is recognised`);
const PEOPLE_NETWORKS = [
  [{ asn: 9988, asOrganization: 'Myanma Posts and Telecommunications' }, 'MPT (Myanmar)'],
  [{ asn: 133385, asOrganization: 'Ooredoo Myanmar' }, 'Ooredoo Myanmar'],
  [{ asn: 136255, asOrganization: 'Telenor Myanmar Limited' }, 'Telenor Myanmar'],
  [{ asn: 55836, asOrganization: 'Reliance Jio Infocomm Limited' }, 'Jio (India)'],
  [{ asn: 9829, asOrganization: 'National Internet Backbone' }, 'BSNL (India)'],
  [{ asn: 24560, asOrganization: 'Bharti Airtel Ltd., Telemedia Services' }, 'Airtel (India)'],
  [{ asn: 7922, asOrganization: 'Comcast Cable Communications, LLC' }, 'Comcast (US)'],
  [{ asn: 701, asOrganization: 'Verizon Business' }, 'Verizon (US)'],
  [{ asn: 7018, asOrganization: 'AT&T Services, Inc.' }, 'AT&T (US)'],
  [{ asn: 3320, asOrganization: 'Deutsche Telekom AG' }, 'Deutsche Telekom'],
];
for (const [cf, name] of PEOPLE_NETWORKS) check(looksLikeVpn(cf) === false, `${name} is NOT mistaken for a VPN`);
check(looksLikeVpn(undefined) === false && looksLikeVpn(null) === false && looksLikeVpn({}) === false && looksLikeVpn('x') === false, 'with no network details at all (not behind Cloudflare) the answer is "no"');

console.log('The API route');
const askApi = async (cf) => {
  const req = new Request('https://api.test/api/v1/network');
  if (cf) Object.defineProperty(req, 'cf', { value: cf });
  const res = await app.fetch(req, {});
  return { status: res.status, cache: res.headers.get('Cache-Control'), json: await res.json() };
};
let a = await askApi({ asn: 13335, asOrganization: 'Cloudflare, Inc.', country: 'MM' });
check(a.status === 200 && a.json.vpn === true && Object.keys(a.json).join() === 'vpn', 'GET /api/v1/network says vpn: true for a hosting network, and nothing else about the visitor');
check(a.cache === 'private, no-store', 'the answer is never kept by a browser or CDN');
a = await askApi({ asn: 9988, asOrganization: 'Myanma Posts and Telecommunications', country: 'MM' });
check(a.status === 200 && a.json.vpn === false, 'it says vpn: false for an ordinary network');
a = await askApi(undefined);
check(a.status === 200 && a.json.vpn === false, 'it says vpn: false when no network details are sent');

console.log('Wiring');
check(/\n  initSupportWidget\(\);\n/.test(APP) && !/initSupportLink|SUPPORT_URL/.test(APP), 'app.js starts the widget; the plain footer link is gone');
const consent = read('public/consent.js');
check((consent.match(/ml:consent-chosen/g) || []).length === 2, 'consent.js announces a choice both when the visitor accepts and when they choose "Essential only"');
const withWidgetAddress = fs.readdirSync(path.join(ROOT, 'public')).filter((f) => /\.(html|js|css|json|txt)$/.test(f) && /buymeacoffee/.test(read(`public/${f}`)));
// The widget's script is loaded by app.js alone. Other files may only NAME the Buy Me a Coffee address: the Privacy Policy, the English
// texts, the donation page (a plain link; see check-donate-page.mjs) and the release notes (public/releases.json, generated).
check(['app.js', 'privacy.html'].every((f) => withWidgetAddress.includes(f)) && withWidgetAddress.every((f) => ['app.js', 'privacy.html', 'donate.html', 'releases.json', 'locales/en.json'].includes(f)), `the widget's address is only in app.js, the policy, the donation page, the release notes and the English texts (found: ${withWidgetAddress.join(', ')})`);
check(!/cdnjs\.buymeacoffee|widget\.prod/.test(read('public/donate.html')), 'the donation page only links to Buy Me a Coffee; it never loads its script');
check(/Buy Me a Coffee/.test(read('public/privacy.html')) && /Buy Me a Coffee/.test(read('public/locales/en.json')), 'the Privacy Policy names Buy Me a Coffee');
check(/skips the button for VPN and hosting networks/.test(read('public/privacy.html')) && /skips the button for VPN and hosting networks/.test(read('public/locales/en.json')), 'and says the VPN check is made and that nothing about it is stored');
check(!/footer\.link_support/.test(APP) && !/link_support/.test(read('public/locales/en.json')), 'the footer link text is gone from the translations');

console.log(`\n${failures ? '✗' : '✓'} ${passes} checks passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
