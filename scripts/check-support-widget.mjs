#!/usr/bin/env node
// The "Buy me a coffee" widget loads for real visitors only, where it is safe, and exactly as Buy Me a Coffee gave it.   npm run test:support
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

function load(globals) {
  const konst = APP.match(/\nconst BMC_WIDGET = \{[\s\S]*?\n\};\n/);
  if (!konst) { failures++; console.error('  ✗ const BMC_WIDGET is missing from app.js'); return null; }
  const names = ['loadSupportWidget', 'initSupportWidget'];
  const fns = names.map((n) => (APP.match(new RegExp(`\\nfunction ${n}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}\\n`)) || [`function ${n}() {}`])[0]);
  return vm.runInNewContext(`${konst[0]}\n${fns.join('\n')}\n({ BMC_WIDGET, ${names.join(', ')} })`, globals);
}

function page({ pathname = '/', pageType = 'home', responded = true, hasConsentScript = true } = {}) {
  const state = { appended: [], dispatched: [], afterFirst: [], listeners: [] };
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
check(t.state.afterFirst.length === 1 && t.state.afterFirst[0].fn === t.api.loadSupportWidget && t.state.appended.length === 0, 'it waits for the first interaction (afterFirstInteraction never fires for crawlers or automated browsers)');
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
for (const p of ['/', '/song/falling', '/articles', '/article/x', '/mara-idol', '/downloads']) {
  t = page({ pathname: p });
  t.api.initSupportWidget();
  check(t.state.afterFirst.length === 1, `on ${p}`);
}
t = page({ hasConsentScript: false });
t.api.initSupportWidget();
check(t.state.afterFirst.length === 1, 'without the consent script it still waits only for the first interaction');

console.log('Wiring');
check(/\n  initSupportWidget\(\);\n/.test(APP) && !/initSupportLink|SUPPORT_URL/.test(APP), 'app.js starts the widget; the plain footer link is gone');
const consent = read('public/consent.js');
check((consent.match(/ml:consent-chosen/g) || []).length === 2, 'consent.js announces a choice both when the visitor accepts and when they choose "Essential only"');
const withWidgetAddress = fs.readdirSync(path.join(ROOT, 'public')).filter((f) => /\.(html|js|css|json|txt)$/.test(f) && /buymeacoffee/.test(read(`public/${f}`)));
check(JSON.stringify(withWidgetAddress) === '["app.js","privacy.html"]' || JSON.stringify(withWidgetAddress) === '["app.js","locales/en.json","privacy.html"]' || withWidgetAddress.every((f) => ['app.js', 'privacy.html'].includes(f)), `the widget's address is only in app.js and the policy (found: ${withWidgetAddress.join(', ')})`);
check(/Buy Me a Coffee/.test(read('public/privacy.html')) && /Buy Me a Coffee/.test(read('public/locales/en.json')), 'the Privacy Policy names Buy Me a Coffee');
check(!/footer\.link_support/.test(APP) && !/link_support/.test(read('public/locales/en.json')), 'the footer link text is gone from the translations');

console.log(`\n${failures ? '✗' : '✓'} ${passes} checks passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
