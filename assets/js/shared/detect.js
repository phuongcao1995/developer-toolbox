// Guess what a piece of text is and which tools can take it. Pure (no DOM), used by "smart paste" and "Send to…".
// detect(text) returns suggestions, best first: [{ id, label, field?, run? }]. `field` and `run` override the tool's default
// input and action when a kind of text belongs in a different box (for example Base64 goes in the box that gets decoded).

const MAX_SCAN = 200_000; // detection only needs the start of very large input

const tryJson = s => { try { return { ok: true, value: JSON.parse(s) }; } catch { return { ok: false }; } };

const base64UrlJson = part => {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) return false;
  try { return tryJson(atob(part.replace(/-/g, '+').replace(/_/g, '/'))).ok; } catch { return false; }
};

/** Base64 that decodes to readable text. Short or binary results are ignored to avoid matching ordinary words. */
function isTextBase64(s) {
  const c = s.replace(/\s+/g, '');
  if (c.length < 12 || c.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(c)) return false;
  try {
    const bytes = Uint8Array.from(atob(c), ch => ch.charCodeAt(0));
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return !/[\u0000-\u0008\u000e-\u001f]/.test(text);
  } catch { return false; }
}

const CRON_FIELD = /^(\*|\?|\d+|[A-Z]{3})([-/,#](\*|\d+|[A-Z]{3})|[LW])*$/i;
const isCron = s => {
  if (/^@(yearly|annually|monthly|weekly|daily|midnight|hourly|reboot)$/.test(s)) return true;
  const f = s.split(/\s+/);
  return f.length === 5 && f.every(x => CRON_FIELD.test(x)) && /[*\d]/.test(f[0]) && s.includes('*');
};

export function detect(input) {
  const s = String(input ?? '').trim().slice(0, MAX_SCAN);
  if (!s) return [];
  const out = [];
  const add = (label, id, field, run) => { if (!out.some(x => x.id === id)) out.push({ id, label, ...(field && { field, run: run || null }) }); };
  const oneLine = !s.includes('\n');
  const json = /^[[{]/.test(s) ? tryJson(s) : { ok: false };
  const jwt = s.replace(/^Bearer\s+/i, '').split('.');

  if (oneLine && jwt.length === 3 && base64UrlJson(jwt[0]) && base64UrlJson(jwt[1])) add('JSON Web Token', 'jwt-decoder');
  else if (/^curl(\.exe)?\s/i.test(s)) { add('cURL command', 'curl-converter'); }
  else if (json.ok && json.value && typeof json.value === 'object') {
    if (json.value.openapi || json.value.swagger) add('OpenAPI spec', 'openapi-viewer');
    add('JSON', 'json-formatter');
    add('JSON', 'ts-interface-generator');
    add('JSON', 'table-converter');
    add('JSON', 'yaml-formatter');
  } else if (/^[[{]\s*["[{\]}]/.test(s)) {
    add('JSON with errors', 'json-formatter');
  } else if (oneLine && /^https?:\/\/\S+$/i.test(s)) {
    add('URL', 'url-encoder', '#urlenc-url');
    add('URL', 'qr-code');
  } else if (/^<(\?xml|!DOCTYPE|[a-zA-Z])/.test(s) && />$/.test(s)) {
    const html = /^<(!DOCTYPE html|html|head|body|div|span|p|ul|table|section)\b/i.test(s);
    if (html) { add('HTML', 'code-beautifier'); add('HTML', 'html-entity-converter'); }
    add(html ? 'Markup' : 'XML', 'xml-formatter');
  } else if (/^(select\s[\s\S]+\sfrom\s|insert\s+into\s|update\s+\S+\s+set\s|delete\s+from\s|create\s+(table|view|index)\s|alter\s+table\s|with\s+\w+\s+as\s*\()/i.test(s)) {
    add('SQL', 'sql-formatter');
    add('SQL', 'sql-query-analyzer');
  } else if (/^\d{10}(\d{3})?$/.test(s)) {
    add('Unix timestamp', 'timestamp-converter');
  } else if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.test(s)) {
    add('Date and time', 'timestamp-converter', '#ts-iso');
  } else if (/^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(rgb|hsl|hwb|lab|lch|oklab|oklch)a?\([^)]*\))$/i.test(s)) {
    add('Colour', 'color-converter');
  } else if (oneLine && isCron(s)) {
    add('Cron expression', 'cron-generator');
  } else if (/^(HTTP\/[\d.]+\s+\d{3}|(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\S+\s+HTTP\/)/.test(s) ||
    /^(content-type|cache-control|set-cookie|authorization|strict-transport-security|content-security-policy|access-control-[a-z-]+):\s/im.test(s)) {
    add('HTTP headers', 'http-header-analyzer');
  } else if (/^(openapi|swagger):\s/m.test(s)) {
    add('OpenAPI spec', 'openapi-viewer');
    add('YAML', 'yaml-formatter');
  } else if (/^(#{1,6}\s|```)/m.test(s) && !oneLine) {
    add('Markdown', 'markdown-editor');
  } else if (!oneLine && /^(---\s*$|[\w.-]+:(\s|$))/.test(s) && /^\s*(-\s|[\w.-]+:(\s|$))/m.test(s.slice(s.indexOf('\n') + 1))) {
    add('YAML', 'yaml-formatter');
  } else if (oneLine && /%[0-9a-f]{2}/i.test(s) && !/\s/.test(s)) {
    add('URL-encoded text', 'url-encoder', '#urlenc-out', '[data-action="decode"]');
  } else if (/&(#\d+|#x[0-9a-f]+|[a-z]{2,8});/i.test(s)) {
    add('HTML entities', 'html-entity-converter', '#hec-ent');
  } else if (isTextBase64(s)) {
    add('Base64', 'base64-converter', '#b64-text-out', '[data-action="text-decode"]');
    add('Base64', 'cyberchef');
  }
  // Anything can be kept, compared or hashed.
  add('Text', 'text-pad');
  add('Text', 'diff-checker');
  add('Text', 'file-hash-generator');
  return out;
}

/** True when detect() recognised something more specific than plain text. */
export const isRecognised = suggestions => suggestions.length > 0 && suggestions[0].label !== 'Text';
