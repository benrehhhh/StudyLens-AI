const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function decodeBase64UrlToJson(input: string): Record<string, unknown> | null {
  try {
    const b64 = input.replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '=');
    let out = '';
    for (let i = 0; i < padded.length; i += 4) {
      const a = BASE64_CHARS.indexOf(padded[i]);
      const b = BASE64_CHARS.indexOf(padded[i + 1]);
      const c = padded[i + 2] ? BASE64_CHARS.indexOf(padded[i + 2]) : -1;
      const d = padded[i + 3] ? BASE64_CHARS.indexOf(padded[i + 3]) : -1;
      if (a < 0 || b < 0) break;
      out += String.fromCharCode((a << 2) | (b >> 4));
      if (c >= 0) out += String.fromCharCode(((b & 15) << 4) | (c >> 2));
      if (d >= 0) out += String.fromCharCode(((c & 3) << 6) | d);
    }
    return JSON.parse(out) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function jwtExpirySeconds(token: string): number | null {
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const decoded = decodeBase64UrlToJson(payload);
    const exp = decoded?.exp;
    return typeof exp === 'number' ? exp : null;
  } catch {
    return null;
  }
}
