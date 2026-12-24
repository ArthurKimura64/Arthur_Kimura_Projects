/**
 * SyntaxHighlighter.js
 * Colorizador C# leve em passada única (zero dependências) com busca inline
 * compatível com termos compostos (ex.: "public void", "return this").
 * Para arquivos muito grandes (> 260 KB), pula a colorização por token e
 * mantém a busca inline instantânea no navegador.
 */

const CS_KEYWORDS = new Set([
  'abstract', 'as', 'base', 'bool', 'break', 'byte', 'case', 'catch', 'char', 'checked',
  'class', 'const', 'continue', 'decimal', 'default', 'delegate', 'do', 'double', 'else',
  'enum', 'event', 'explicit', 'extern', 'false', 'finally', 'fixed', 'float', 'for',
  'foreach', 'get', 'goto', 'if', 'implicit', 'in', 'int', 'interface', 'internal', 'is',
  'lock', 'long', 'namespace', 'new', 'null', 'object', 'operator', 'out', 'override',
  'params', 'private', 'protected', 'public', 'readonly', 'ref', 'return', 'sbyte',
  'sealed', 'set', 'short', 'sizeof', 'static', 'string', 'struct', 'switch', 'this',
  'throw', 'true', 'try', 'typeof', 'uint', 'ulong', 'ushort', 'using', 'var', 'virtual',
  'void', 'volatile', 'while'
]);

const TOKEN_RE = /(\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b0x[0-9a-fA-F]+[uUlL]*\b|\b\d+(?:\.\d+)?[fFdDmMlLuU]?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function findMatchRanges(code, query) {
  const q = (query || '').trim();
  if (!q || q.length < 2) return [];
  const lowerCode = code.toLowerCase();
  const lowerQ = q.toLowerCase();
  const qLen = lowerQ.length;
  const ranges = [];
  let from = 0;

  while (from <= lowerCode.length - qLen) {
    const idx = lowerCode.indexOf(lowerQ, from);
    if (idx === -1) break;
    ranges.push({ start: idx, end: idx + qLen });
    from = idx + qLen;
  }
  return ranges;
}

function renderPlainWithMatches(code, ranges) {
  if (!ranges.length) return escapeHtml(code);
  let out = '';
  let cursor = 0;
  for (const r of ranges) {
    if (r.start > cursor) out += escapeHtml(code.slice(cursor, r.start));
    out += `<mark class="find-hit">${escapeHtml(code.slice(r.start, r.end))}</mark>`;
    cursor = r.end;
  }
  if (cursor < code.length) out += escapeHtml(code.slice(cursor));
  return out;
}

function classifyToken(tok) {
  if (tok.startsWith('//')) return 'tok-com';
  if (tok[0] === '"' || tok[0] === "'") return 'tok-str';
  if (tok[0] >= '0' && tok[0] <= '9') return 'tok-num';
  if (CS_KEYWORDS.has(tok)) return 'tok-kw';
  if (tok[0] >= 'A' && tok[0] <= 'Z') return 'tok-type';
  return '';
}

function formatSlice(text, cls) {
  const esc = escapeHtml(text);
  return cls ? `<span class="${cls}">${esc}</span>` : esc;
}

export function highlightCSharp(code, searchQuery = '') {
  if (!code) return '';

  const matchRanges = findMatchRanges(code, searchQuery);

  // Fallback rápido para arquivos gigantes
  if (code.length > 260000) {
    return renderPlainWithMatches(code, matchRanges);
  }

  // Sem busca ativa: caminho rápido em passada única
  if (!matchRanges.length) {
    let out = '';
    let lastIdx = 0;
    TOKEN_RE.lastIndex = 0;
    let m;
    while ((m = TOKEN_RE.exec(code)) !== null) {
      if (m.index > lastIdx) out += escapeHtml(code.slice(lastIdx, m.index));
      const tok = m[0];
      out += formatSlice(tok, classifyToken(tok));
      lastIdx = m.index + tok.length;
    }
    if (lastIdx < code.length) out += escapeHtml(code.slice(lastIdx));
    return out;
  }

  // Com busca ativa: gera segmentos de cor e envolve cada ocorrência inteira em UM único <mark>
  const segs = [];
  let lastIdx = 0;
  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(code)) !== null) {
    if (m.index > lastIdx) segs.push({ start: lastIdx, end: m.index, cls: '' });
    const tok = m[0];
    segs.push({ start: m.index, end: m.index + tok.length, cls: classifyToken(tok) });
    lastIdx = m.index + tok.length;
  }
  if (lastIdx < code.length) segs.push({ start: lastIdx, end: code.length, cls: '' });

  let out = '';
  let segIdx = 0;
  let cursor = 0;

  const emitRange = (from, to) => {
    while (segIdx < segs.length && segs[segIdx].end <= from) segIdx++;
    let pos = from;
    let s = segIdx;
    while (pos < to && s < segs.length) {
      const seg = segs[s];
      const a = Math.max(pos, seg.start);
      const b = Math.min(to, seg.end);
      if (b > a) out += formatSlice(code.slice(a, b), seg.cls);
      pos = b;
      if (b >= seg.end) s++;
    }
    segIdx = s;
  };

  for (const r of matchRanges) {
    if (r.start > cursor) emitRange(cursor, r.start);
    out += '<mark class="find-hit">';
    emitRange(r.start, r.end);
    out += '</mark>';
    cursor = r.end;
  }
  if (cursor < code.length) emitRange(cursor, code.length);

  return out;
}
