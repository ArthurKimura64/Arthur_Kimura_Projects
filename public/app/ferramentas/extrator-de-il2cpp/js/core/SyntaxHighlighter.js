/**
 * SyntaxHighlighter.js
 * Colorizador C# leve em passada única (zero dependências).
 * Para arquivos muito grandes (> 260 KB), retorna texto escapado sem spans
 * para manter a renderização instantânea no navegador.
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

export function highlightCSharp(code, searchQuery = '') {
  if (!code) return '';

  // Fallback rápido para arquivos gigantes
  if (code.length > 260000) {
    return applySearchHighlight(escapeHtml(code), searchQuery);
  }

  let out = '';
  let lastIdx = 0;
  TOKEN_RE.lastIndex = 0;

  let m;
  while ((m = TOKEN_RE.exec(code)) !== null) {
    if (m.index > lastIdx) {
      out += escapeHtml(code.slice(lastIdx, m.index));
    }

    const tok = m[0];
    const esc = escapeHtml(tok);

    if (tok.startsWith('//')) {
      out += `<span class="tok-com">${esc}</span>`;
    } else if (tok[0] === '"' || tok[0] === "'") {
      out += `<span class="tok-str">${esc}</span>`;
    } else if (tok[0] >= '0' && tok[0] <= '9') {
      out += `<span class="tok-num">${esc}</span>`;
    } else if (CS_KEYWORDS.has(tok)) {
      out += `<span class="tok-kw">${esc}</span>`;
    } else if (tok[0] >= 'A' && tok[0] <= 'Z') {
      out += `<span class="tok-type">${esc}</span>`;
    } else {
      out += esc;
    }

    lastIdx = m.index + tok.length;
  }

  if (lastIdx < code.length) {
    out += escapeHtml(code.slice(lastIdx));
  }

  return searchQuery ? applySearchHighlight(out, searchQuery) : out;
}

function applySearchHighlight(html, query) {
  const q = (query || '').trim();
  if (!q || q.length < 2) return html;
  const escapedQ = escapeHtml(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Ordem intencional: ignora tags HTML, casa a busca (inclusive com <, >, & ou aspas) e ignora entidades HTML soltas
  const re = new RegExp(`(<[^>]+>)|(${escapedQ})|(&[a-zA-Z0-9#]+;)`, 'gi');
  return html.replace(re, (match, tag, hit, entity) =>
    tag || entity ? match : `<mark class="find-hit">${hit}</mark>`
  );
}