// Chunk-safe browser cookie storage adapter for Supabase Auth sessions.
// Splits values > 3000 bytes across <key>.0, <key>.1, ... so large JWT sessions
// never hit the 4 KB per-cookie browser limit.

const CHUNK_SIZE = 3000;
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

function parseCookies() {
  const out = {};
  if (typeof document === 'undefined' || !document.cookie) return out;
  for (const part of document.cookie.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = decodeURIComponent(part.slice(0, eq).trim());
    const v = decodeURIComponent(part.slice(eq + 1).trim());
    out[k] = v;
  }
  return out;
}

function cookieAttributes(maxAge = MAX_AGE_SECONDS) {
  const secure =
    typeof window !== 'undefined' && window.location.protocol === 'https:'
      ? '; Secure'
      : '';
  return `; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}

function writeRawCookie(name, value, maxAge = MAX_AGE_SECONDS) {
  if (typeof document === 'undefined') return;
  document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}${cookieAttributes(maxAge)}`;
}

function deleteRawCookie(name) {
  if (typeof document === 'undefined') return;
  document.cookie = `${encodeURIComponent(name)}=; Path=/; Max-Age=0; SameSite=Lax`;
}

export const cookieStorage = {
  getItem(key) {
    const cookies = parseCookies();
    if (cookies[key] !== undefined) {
      return cookies[key];
    }
    const chunks = [];
    for (let i = 0; ; i++) {
      const chunk = cookies[`${key}.${i}`];
      if (chunk === undefined) break;
      chunks.push(chunk);
    }
    return chunks.length > 0 ? chunks.join('') : null;
  },

  setItem(key, value) {
    this.removeItem(key);
    const str = String(value ?? '');
    const encoded = encodeURIComponent(str);
    if (encoded.length <= CHUNK_SIZE) {
      writeRawCookie(key, str);
      return;
    }
    // Split raw string into safe chunks so each encoded cookie stays under 4 KB
    let offset = 0;
    let index = 0;
    while (offset < str.length) {
      const slice = str.slice(offset, offset + 1800);
      writeRawCookie(`${key}.${index}`, slice);
      offset += 1800;
      index++;
    }
  },

  removeItem(key) {
    const cookies = parseCookies();
    if (cookies[key] !== undefined) {
      deleteRawCookie(key);
    }
    for (let i = 0; i < 20; i++) {
      if (cookies[`${key}.${i}`] !== undefined) {
        deleteRawCookie(`${key}.${i}`);
      } else if (i > 0) {
        break;
      }
    }
  },
};
