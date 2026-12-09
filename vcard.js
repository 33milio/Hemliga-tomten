/*
 * Läser kontakter ur vCard-text (.vcf), som Androids Kontakter-app
 * skapar när man delar kontakter. Returnerar [{ name, tels: [] }].
 */
(function (root) {
  'use strict';

  function decodeQP(str, charset) {
    const bytes = [];
    const s = str.replace(/=\r?\n/g, '');
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(s.substr(i + 1, 2))) {
        bytes.push(parseInt(s.substr(i + 1, 2), 16));
        i += 2;
      } else {
        bytes.push(s.charCodeAt(i) & 0xff);
      }
    }
    try {
      return new TextDecoder((charset || 'utf-8').toLowerCase()).decode(new Uint8Array(bytes));
    } catch (e) {
      return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
    }
  }

  function unescapeValue(v) {
    return v.replace(/\\n/gi, ' ').replace(/\\([,;:\\])/g, '$1');
  }

  function parse(text) {
    if (!text) return [];
    // Sätt ihop vikta rader (rader som börjar med mellanslag eller tabb)
    // och quoted-printable-rader som slutar med '='.
    const raw = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const lines = [];
    for (const line of raw) {
      const prev = lines.length - 1;
      if (prev >= 0 && /^[ \t]/.test(line)) {
        lines[prev] += line.slice(1);
      } else if (prev >= 0 && /ENCODING=QUOTED-PRINTABLE/i.test(lines[prev]) && /=$/.test(lines[prev])) {
        lines[prev] = lines[prev].slice(0, -1) + line;
      } else {
        lines.push(line);
      }
    }

    const cards = [];
    let cur = null;
    for (const line of lines) {
      if (/^BEGIN:VCARD/i.test(line)) { cur = { fn: '', n: '', tels: [] }; continue; }
      if (/^END:VCARD/i.test(line)) {
        if (cur) {
          let name = cur.fn.trim();
          if (!name && cur.n) {
            const [last, first, middle] = cur.n.split(';');
            name = [first, middle, last].filter(Boolean).join(' ').trim();
          }
          if (name || cur.tels.length) cards.push({ name, tels: cur.tels });
        }
        cur = null;
        continue;
      }
      if (!cur) continue;
      const idx = line.indexOf(':');
      if (idx < 0) continue;
      const head = line.slice(0, idx);
      let value = line.slice(idx + 1);
      const parts = head.split(';');
      const prop = parts[0].replace(/^item\d+\./i, '').toUpperCase();
      const params = parts.slice(1).join(';');
      if (/ENCODING=QUOTED-PRINTABLE/i.test(params)) {
        const cs = (params.match(/CHARSET=([^;]+)/i) || [])[1];
        value = decodeQP(value, cs);
      }
      value = unescapeValue(value).trim();
      if (prop === 'FN') cur.fn = value;
      else if (prop === 'N') cur.n = value;
      else if (prop === 'TEL' && value) cur.tels.push(value.replace(/^tel:/i, ''));
    }
    return cards;
  }

  const api = { parse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VCard = api;
})(this);
