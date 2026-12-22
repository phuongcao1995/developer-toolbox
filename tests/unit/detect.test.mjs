import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detect, isRecognised } from '../../assets/js/shared/detect.js';
import { TOOLS, getTool } from '../../assets/js/registry.js';
import { set, take } from '../../assets/js/handoff.js';

const b64 = s => Buffer.from(s).toString('base64url');
const jwt = `${b64('{"alg":"HS256"}')}.${b64('{"sub":"1"}')}.sig`;
const cases = [
  [jwt, 'jwt-decoder'], [`Bearer ${jwt}`, 'jwt-decoder'],
  ['curl -X POST https://example.com -d a=1', 'curl-converter'],
  ['{"a":1}', 'json-formatter'], ['[1,2]', 'json-formatter'], ['{"a":1,}', 'json-formatter'],
  ['{"openapi":"3.0.0"}', 'openapi-viewer'], ['openapi: 3.0.0\ninfo:\n  title: x', 'openapi-viewer'],
  ['https://example.com/a?b=1', 'url-encoder'], ['a%20b%2Fc', 'url-encoder'],
  ['<root><a>1</a></root>', 'xml-formatter'], ['<div>hi</div>', 'code-beautifier'],
  ['select id from users', 'sql-formatter'],
  ['1700000000', 'timestamp-converter'], ['1700000000000', 'timestamp-converter'], ['2026-12-22T10:00:00Z', 'timestamp-converter'],
  ['#ff8800', 'color-converter'], ['rgb(1, 2, 3)', 'color-converter'],
  ['*/5 * * * *', 'cron-generator'],
  ['Content-Type: text/html\nCache-Control: no-cache', 'http-header-analyzer'],
  ['# Title\n\nText', 'markdown-editor'],
  ['name: x\nports:\n  - 80', 'yaml-formatter'],
  ['a &amp; b', 'html-entity-converter'],
  [Buffer.from('hello, world!').toString('base64'), 'base64-converter'],
];
let n = 0;
for (const [text, id] of cases) {
  const r = detect(text);
  assert.equal(r[0]?.id, id, `${JSON.stringify(text)} -> ${r[0]?.id}, expected ${id}`);
  assert.ok(isRecognised(r)); n++;
}
for (const text of ['hello world', 'Authentication', 'version 1.2.3', '12345']) {
  assert.equal(isRecognised(detect(text)), false, `${text} should be plain text`); n++;
}
assert.deepEqual(detect('   '), []); n++;
assert.ok(isRecognised(detect('x'.repeat(500000))) === false); n++;

// Every suggestion can actually receive text, and every registered selector exists in that tool's page.
for (const [text] of cases) for (const s of detect(text)) { assert.ok(getTool(s.id)?.io?.in, `${s.id} has no input`); }
n++;
const exists = (html, sel) => {
  const id = sel.match(/^#([\w-]+)$/), attr = sel.match(/^\[(data-[a-z]+)="([\w-]+)"\]$/);
  return html.includes(id ? `id="${id[1]}"` : `${attr[1]}="${attr[2]}"`);
};
for (const tool of TOOLS.filter(t => t.io)) {
  const html = readFileSync(new URL(`../../tools/${tool.id}/index.html`, import.meta.url), 'utf8');
  for (const sel of [tool.io.in, tool.io.run, ...(tool.io.out || [])].filter(Boolean)) assert.ok(exists(html, sel), `${tool.id}: ${sel} not found`);
  n++;
}
for (const [text] of cases) for (const s of detect(text).filter(s => s.field)) {
  assert.ok(exists(readFileSync(new URL(`../../tools/${s.id}/index.html`, import.meta.url), 'utf8'), s.field), `${s.id}: ${s.field}`);
}

set('a', { text: 'x' }); assert.equal(take('b'), null); assert.equal(take('a'), null);
set('a', { text: 'x' }); assert.equal(take('a').text, 'x'); assert.equal(take('a'), null); n++;
console.log(`detect: ${n} passed`);
