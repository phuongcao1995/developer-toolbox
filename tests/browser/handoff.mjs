// Smart paste and "Send to…" in real Chrome: every detected sample lands in its tool and produces no console errors,
// existing text is not replaced without asking, and a result can be passed from one tool to another.
//   node tests/browser/handoff.mjs            (needs a static server, see harness.mjs)
import { start } from './harness.mjs';

const h = await start();
const { ev, sleep } = h;
const findings = [];
const check = (ok, message) => { if (!ok) findings.push(message); };
const b64 = s => Buffer.from(s).toString('base64url');

const home = async () => { await ev(`document.querySelector('.modal-overlay [aria-label="Close"]')?.click(); location.hash = '#/'`); await sleep(400); };
const paste = async text => { await ev(`(() => { const b = document.querySelector('.smart-input'); b.value = ${JSON.stringify(text)}; b.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(400); };

// [sample, tool, field that must hold it, expression that is true once the tool has reacted]
const has = (sel, text) => `(n => !!n && ((n.value || '') + n.textContent).includes(${JSON.stringify(text)}))(document.querySelector('.tool-root ${sel}'))`;
const cases = [
  [`${b64('{"alg":"HS256"}')}.${b64('{"sub":"probe-user"}')}.sig`, 'jwt-decoder', '[data-el="input"]', has('[data-el="payload"]', 'probe-user')],
  ['curl https://example.com/probe', 'curl-converter', '#cc-input', has('#cc-output', 'example.com/probe')],
  ['{"probe":1}', 'json-formatter', '[data-el="input"]', has('[data-el="output"]', '"probe": 1')],
  ['https://example.com/a?probe=1', 'url-encoder', '#urlenc-url', has('#urlenc-built', 'probe=1')],
  ['<root><probe>1</probe></root>', 'xml-formatter', '#xf-input', has('#xf-output', '<probe>1</probe>')],
  ['select probe from users', 'sql-formatter', '#sf-input', has('#sf-out-format', 'probe')],
  ['1700000000', 'timestamp-converter', '#ts-unix', has('#ts-unix-out', '2023')],
  ['2026-12-22T10:00:00Z', 'timestamp-converter', '#ts-iso', has('#ts-iso-out', '2026')],
  ['#ff8800', 'color-converter', '#cc-input', `[...document.querySelectorAll('.tool-root input, .tool-root textarea, .tool-root td, .tool-root code')].some(n => ((n.value || '') + n.textContent).includes('255, 136, 0') || ((n.value || '') + n.textContent).includes('255 136 0'))`],
  ['*/5 * * * *', 'cron-generator', '#cron-expr', `/every 5 minutes/i.test(document.querySelector('.tool-root').textContent)`],
  ['Content-Type: text/html\nCache-Control: no-cache', 'http-header-analyzer', '#ha-text', `document.querySelector('#ha-report').value.length > 0`],
  ['name: probe\nports:\n  - 80', 'yaml-formatter', '#yf-input', has('#yf-output', 'probe')],
  ['# Probe\n\nText', 'markdown-editor', '#me-input', `!!document.querySelector('.tool-root h1')`],
  [Buffer.from('hello, probe!').toString('base64'), 'base64-converter', '#b64-text-out', has('#b64-text-in', 'hello, probe!')],
  ['a &amp; b', 'html-entity-converter', '#hec-ent', has('#hec-text', 'a & b')],
];
for (const [text, id, field, reacted] of cases) {
  await ev('localStorage.clear()'); await home(); await paste(text);
  const before = h.errors.length;
  await ev(`document.querySelector('.suggest')?.click()`); await sleep(1800);
  check(await ev('location.hash') === `#/tool/${id}`, `${id}: opened ${await ev('location.hash')}`);
  // A tool that already shows a sample asks before replacing it.
  await ev(`[...document.querySelectorAll('.modal-foot button')].find(b => b.textContent === 'Replace')?.click()`); await sleep(800);
  check(await ev(`document.querySelector('.tool-root ${field}')?.value`) === text, `${id}: ${field} did not receive the text`);
  if (reacted) check(await ev(reacted) === true, `${id}: did not process the text`);
  for (const e of h.errors.slice(before)) findings.push(`${id}: ${e.slice(0, 160)}`);
}

// Existing work is kept when the user cancels.
await ev(`localStorage.clear(); location.hash = '#/tool/text-pad'`); await sleep(1500);
await ev(`(() => { const a = document.querySelector('#tp-area'); a.value = 'my notes'; a.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(1200);
await home(); await paste('other words');
await ev(`document.querySelector('.suggest[data-send="text-pad"]').click()`); await sleep(1500);
check(await ev(`!!document.querySelector('.modal-overlay')`) === true, 'text-pad: replaced without asking');
await ev(`[...document.querySelectorAll('.modal-foot button')].find(b => b.textContent === 'Cancel')?.click()`); await sleep(300);
check(await ev(`document.querySelector('#tp-area').value`) === 'my notes', 'text-pad: existing text lost after Cancel');

// Send to: Base64 decodes, then the decoded JSON goes on to the JSON Formatter.
const json = '{"sent":true}';
await ev('localStorage.clear()'); await home(); await paste(Buffer.from(json).toString('base64'));
await ev(`document.querySelector('.suggest[data-send="base64-converter"]').click()`); await sleep(1800);
await ev(`[...document.querySelectorAll('.modal-foot button')].find(b => b.textContent === 'Replace')?.click()`); await sleep(500);
await ev(`document.querySelector('.send-to')?.click()`); await sleep(400);
await ev(`document.querySelector('.modal .suggest[data-send="json-formatter"]')?.click()`); await sleep(1800);
await ev(`[...document.querySelectorAll('.modal-foot button')].find(b => b.textContent === 'Replace')?.click()`); await sleep(500);
check(await ev(`document.querySelector('.tool-root [data-el="input"]')?.value`) === json, 'send to: JSON Formatter did not get the decoded text');

// Ctrl+K: pasting keeps line breaks and opens the matching tool.
await ev('localStorage.clear()'); await home();
await ev(`document.querySelector('#open-search').click()`); await sleep(400);
await ev(`(() => { const d = new DataTransfer(); d.setData('text/plain', 'name: k\\nports:\\n  - 1');
  document.querySelector('.palette-input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`); await sleep(300);
await ev(`document.querySelector('.palette-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`); await sleep(1800);
await ev(`[...document.querySelectorAll('.modal-foot button')].find(b => b.textContent === 'Replace')?.click()`); await sleep(500);
check(await ev(`document.querySelector('#yf-input')?.value`) === 'name: k\nports:\n  - 1', 'palette: paste did not reach the YAML tool');

console.log(`${cases.length} smart-paste samples + replace guard, Send to and Ctrl+K`);
if (findings.length) { console.log('FINDINGS:'); findings.forEach(f => console.log('  - ' + f)); } else console.log('No findings.');
h.finish();
process.exit(findings.length ? 1 : 0);
