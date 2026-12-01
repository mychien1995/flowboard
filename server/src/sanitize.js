/**
 * Very small HTML sanitizer for rich text coming from the editor.
 * The app only renders the user's own content, but stripping scripts and
 * event handlers keeps stored HTML safe to inject with innerHTML.
 */
export function sanitizeHtml(html) {
  if (typeof html !== 'string') return '';

  let out = html;

  // Remove dangerous elements together with their content.
  out = out.replace(
    /<\s*(script|style|iframe|object|embed|link|meta|form|input|textarea|select|button|svg|math)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    ''
  );
  // Remove self-closing / unclosed dangerous elements.
  out = out.replace(
    /<\s*(script|style|iframe|object|embed|link|meta|form|input|textarea|select|button|svg|math)\b[^>]*\/?>/gi,
    ''
  );
  // Remove inline event handlers (onclick, onerror, ...).
  out = out.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Remove javascript: / vbscript: / data:text/html URLs.
  out = out.replace(
    /\b(href|src)\s*=\s*("|')\s*(javascript|vbscript|data:text\/html)[^"']*\2/gi,
    '$1="#"'
  );
  // Remove CSS expressions.
  out = out.replace(/expression\s*\(/gi, '');

  return out.trim();
}
