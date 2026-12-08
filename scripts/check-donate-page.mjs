#!/usr/bin/env node
// The donation page (/donate): one clear Donate button, honest words, and every "Support" road leads to it.   npm run test:donate
//
// The Adsterra ads and the old ads-only Support page are gone (see check-security.mjs for the guard that keeps them gone). This page is what
// /support and the footer's Donate link lead to. It is a plain link to Buy Me a Coffee: no script of theirs, no cookie, no payment form here.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
let passes = 0;
let failures = 0;
const check = (cond, msg) => { if (cond) passes++; else { failures++; console.error(`  ✗ ${msg}`); } };

const PAGE = read('public/donate.html');
const EN = JSON.parse(read('public/locales/en.json'));
const BMC = 'https://buymeacoffee.com/laitei';

console.log('The page');
check(/<title>Support MaraLyrics — Donate<\/title>/.test(PAGE), 'it has its own title');
check(/<link rel="canonical" href="https:\/\/maralyrics\.com\/donate" \/>/.test(PAGE), 'its canonical address is /donate');
check(!/noindex/i.test(PAGE), 'it can be found in a search (a donation page is public)');
check((PAGE.match(/<h1\b/g) || []).length === 1, 'it has exactly one main heading');
const buttons = [...PAGE.matchAll(/<a\b[^>]*class="donate-btn"[^>]*>/g)].map((m) => m[0]);
check(buttons.length === 1, 'it has exactly one Donate button');
check(buttons.length === 1 && buttons[0].includes(`href="${BMC}"`), `the Donate button goes to ${BMC}`);
check(buttons.length === 1 && /target="_blank"/.test(buttons[0]) && /rel="noopener noreferrer"/.test(buttons[0]), 'and opens in a new tab with rel="noopener noreferrer"');
const external = [...PAGE.matchAll(/<a\b[^>]*href="(https?:\/\/[^"]+)"[^>]*>/g)].map((m) => m[1]).filter((u) => !/^https:\/\/(www\.)?(youtube\.com|reddit\.com)\//.test(u));
check(external.length === 1 && external[0] === BMC, `the only outside link on the page (the footer's social links apart) is the donation link (found: ${external.join(', ') || 'none'})`);
const scripts = [...PAGE.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
check(scripts.length > 0 && scripts.every((s) => s.startsWith('/')), `it loads only the site's own scripts (found: ${scripts.join(', ')})`);
check(!/<iframe|<form|<input/i.test(PAGE.replace(/<header[\s\S]*?<\/header>/, '').replace(/<footer[\s\S]*?<\/footer>/, '')), 'there is no frame or form on the page: the payment happens on Buy Me a Coffee');
check(!/adsterra|bauval\.org|ad-slot|data-ad=|adsbygoogle|googlesyndication/i.test(PAGE), 'no advertising code');
// The service worker serves /style.css cache-first. A returning visitor who opens this page right after a deploy still has the OLD copy
// (without the .donate-* rules) until the new worker takes over, so the page asks for a versioned address that no old cache holds.
check(/<link rel="stylesheet" href="\/style\.css\?v=\d+" \/>/.test(PAGE), 'it asks for /style.css with a ?v= version, so an old cached copy cannot leave the page unstyled');

console.log('The words');
const keys = [...PAGE.matchAll(/data-i18n(?:-[a-z]+)?="(donate\.[\w.]+)"/g)].map((m) => m[1]);
check(keys.length >= 14, `the page's own texts come from the translations (${keys.length} found)`);
const flat = (o, pre = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, `${pre}${k}.`) : [`${pre}${k}`]));
const have = new Set(flat(EN));
check(keys.every((k) => have.has(k)), `every key the page uses exists in en.json (missing: ${keys.filter((k) => !have.has(k)).join(', ') || 'none'})`);
const text = Object.values(EN.donate).join(' ');
check(/never sees your card or payment details/.test(text), 'it says MaraLyrics never sees payment details (true: Buy Me a Coffee handles the payment)');
check(!/tax[- ]deductible|100%|every (cent|penny|dollar)|goal|\$\d/i.test(text), 'it makes no promise about taxes, percentages or amounts that nobody can check');
check(!/advert|adsterra/i.test(text.replace(/no ads and no paywall/g, '')), 'it says nothing else about ads');
check(PAGE.includes(EN.donate.title) && PAGE.includes('Help keep Mara music alive'), 'the English fallback in the page matches en.json');

console.log('Every Support road leads here');
const redirects = read('public/_redirects');
check(/^\/support\s+\/donate\s+302\s*$/m.test(redirects), '/support is redirected to /donate');
check(!fs.existsSync(path.join(PUBLIC, 'support.html')) && !fs.existsSync(path.join(PUBLIC, 'ads')), 'the old ads-only Support page and the ad frames are still gone');
const pages = fs.readdirSync(PUBLIC).filter((f) => f.endsWith('.html') && f !== 'app-auth.html');
const without = pages.filter((f) => !/<li><a href="\/donate" data-i18n="footer\.link_donate">Donate<\/a><\/li>/.test(read(`public/${f}`)));
check(without.length === 0, `every page's footer has the Donate link (without it: ${without.join(', ') || 'none'})`);
check(EN.footer.link_donate === 'Donate', 'the footer text is in en.json');
check(/'\/donate'/.test(read('functions/sitemap.xml.js')), 'the sitemap lists /donate');
check(/'\/donate\.html'/.test(read('public/sw.js')), 'the service worker lists the page shell');

console.log('Style');
const css = read('public/style.css');
for (const sel of ['.donate-hero', '.donate-btn', '.donate-card', '.donate-other']) check(css.includes(`${sel} {`) || css.includes(`${sel},`), `style.css styles ${sel}`);
check(/\.donate-btn:focus-visible \{[^}]*outline/.test(css), 'the button shows a clear keyboard focus ring');
check(/prefers-reduced-motion: reduce\) \{[^}]*\.donate-hero__badge/.test(css.replace(/\n/g, ' ')), 'the heart and the pulse stop for visitors who ask for less motion');
const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const stops = /\.donate-btn \{[^}]*linear-gradient\(135deg, (#[0-9a-f]{6}) 0%, (#[0-9a-f]{6}) 100%\)/.exec(css.replace(/\n/g, ' '));
check(!!stops && ratio('#ffffff', stops[1]) >= 4.5 && ratio('#ffffff', stops[2]) >= 4.5, `white text on both ends of the Donate button's rose gradient passes WCAG AA (${stops ? `${ratio('#ffffff', stops[1]).toFixed(2)} and ${ratio('#ffffff', stops[2]).toFixed(2)}` : 'gradient not found'})`);

console.log(`\n${failures ? '✗' : '✓'} ${passes} checks passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
