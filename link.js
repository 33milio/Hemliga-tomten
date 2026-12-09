/*
 * Kodar innehållet i den personliga länken så att namnet inte går att
 * läsa i klartext i sms:et. Det är ingen säker kryptering: den som har
 * länken kan alltid öppna den. Syftet är bara att namnet inte ska synas
 * i ett sms.
 */
(function (root) {
  'use strict';

  function keystream(seed, len) {
    // xorshift32
    let x = seed >>> 0 || 0x9e3779b9;
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      x ^= x << 13; x >>>= 0;
      x ^= x >>> 17;
      x ^= x << 5; x >>>= 0;
      out[i] = x & 0xff;
    }
    return out;
  }

  function toB64url(bytes) {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromB64url(str) {
    str = str.replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) str += '=';
    const s = atob(str);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function encode(data) {
    const plain = new TextEncoder().encode(JSON.stringify(data));
    const salt = new Uint8Array(4);
    (root.crypto || globalThis.crypto).getRandomValues(salt);
    const seed = (salt[0] | (salt[1] << 8) | (salt[2] << 16) | (salt[3] << 24)) >>> 0;
    const ks = keystream(seed, plain.length);
    const out = new Uint8Array(4 + plain.length);
    out.set(salt, 0);
    for (let i = 0; i < plain.length; i++) out[4 + i] = plain[i] ^ ks[i];
    return toB64url(out);
  }

  function decode(code) {
    try {
      const bytes = fromB64url(code);
      if (bytes.length < 5) return null;
      const seed = (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0;
      const ks = keystream(seed, bytes.length - 4);
      const plain = new Uint8Array(bytes.length - 4);
      for (let i = 0; i < plain.length; i++) plain[i] = bytes[4 + i] ^ ks[i];
      return JSON.parse(new TextDecoder().decode(plain));
    } catch (e) {
      return null;
    }
  }

  const api = { encode, decode };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TomteLink = api;
})(this);
