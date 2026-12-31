/**
 * Extracts a table QR token from a scanned Chiya Godam table URL.
 * Accepts:
 *   - Full URLs: https://chiyagodam.pages.dev/t/<token>
 *   - Relative paths: /t/<token>
 * Rejects unrelated URLs or malformed strings so customers can never inject arbitrary routes.
 */
export function extractTableTokenFromQr(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  let pathname = '';
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      pathname = parsed.pathname;
    } else if (trimmed.startsWith('/t/')) {
      pathname = trimmed.split('?')[0].split('#')[0];
    } else if (trimmed.startsWith('t/')) {
      pathname = '/' + trimmed.split('?')[0].split('#')[0];
    } else {
      return null;
    }
  } catch {
    return null;
  }

  const match = pathname.match(/^\/t\/([A-Za-z0-9_-]{6,128})\/?$/);
  return match ? match[1] : null;
}
