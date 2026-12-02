import manifest from '../../admin/public/radio-geo/manifest.json' with { type: 'json' };

const DATABASE_URL = 'https://admin.rayanfm.net/radio-geo/dbip-country-lite-2026-12.rgdb';
const MAX_BYTES = 24 * 1024 * 1024;
const DEADLINE_MS = 8000;
const databases = new WeakMap();
const unavailable = () => Object.assign(new Error('The offline country database is unavailable'), { code: 'radio_country_database_unavailable' });

function ipv4(address) {
  const pieces = address.split('.');
  if (pieces.length !== 4 || pieces.some(piece => !/^(?:0|[1-9]\d{0,2})$/.test(piece) || Number(piece) > 255)) return null;
  return Uint8Array.from(pieces, Number);
}

function numericAddress(address) {
  if (typeof address !== 'string' || address.length > 64 || !address.length) return null;
  if (!address.includes(':')) {
    const bytes = ipv4(address);
    return bytes ? { family: 4, bytes } : null;
  }
  if (address.startsWith('[') && address.endsWith(']')) address = address.slice(1, -1);
  if (!/^[0-9a-f:.]+$/i.test(address) || address.includes(':::')) return null;
  if (address.includes('.')) {
    const lastColon = address.lastIndexOf(':');
    const embedded = ipv4(address.slice(lastColon + 1));
    if (!embedded) return null;
    address = `${address.slice(0, lastColon + 1)}${((embedded[0] << 8) | embedded[1]).toString(16)}:${((embedded[2] << 8) | embedded[3]).toString(16)}`;
  }
  const halves = address.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if ([...left, ...right].some(group => !/^[0-9a-f]{1,4}$/i.test(group))) return null;
  const count = left.length + right.length;
  if (halves.length === 1 ? count !== 8 : count >= 8) return null;
  const groups = halves.length === 1 ? left : [...left, ...Array(8 - count).fill('0'), ...right];
  const bytes = new Uint8Array(16);
  for (let index = 0; index < 8; index++) {
    const value = Number.parseInt(groups[index], 16);
    bytes[index * 2] = value >>> 8;
    bytes[index * 2 + 1] = value & 255;
  }
  if (bytes.slice(0, 10).every(byte => byte === 0) && bytes[10] === 255 && bytes[11] === 255) return { family: 4, bytes: bytes.slice(12) };
  return { family: 6, bytes };
}

function publicAddress({ family, bytes }) {
  if (family === 4) {
    const [a, b, c] = bytes;
    return !(a === 0 || a === 10 || a === 127 || a >= 224
      || a === 100 && b >= 64 && b <= 127 || a === 169 && b === 254
      || a === 172 && b >= 16 && b <= 31
      || a === 192 && (b === 0 && (c === 0 || c === 2) || b === 31 && c === 196
        || b === 52 && c === 193 || b === 88 && c === 99 || b === 168 || b === 175 && c === 48)
      || a === 198 && (b === 18 || b === 19 || b === 51 && c === 100)
      || a === 203 && b === 0 && c === 113);
  }
  // Use current global unicast only. Special-purpose/documentation/transition
  // blocks have no reliable listener country, even if the source assigns one.
  return (bytes[0] & 224) === 32
    && !(bytes[0] === 32 && bytes[1] === 1 && bytes[2] < 2)
    && !(bytes[0] === 32 && bytes[1] === 1 && bytes[2] === 13 && bytes[3] === 184)
    && !(bytes[0] === 32 && bytes[1] === 2)
    && !(bytes[0] === 38 && bytes[1] === 32 && bytes[2] === 0 && bytes[3] === 79 && bytes[4] === 128 && bytes[5] === 0)
    && !(bytes[0] === 63 && bytes[1] === 255 && (bytes[2] & 240) === 0);
}

function compare(view, offset, address) {
  for (let index = 0; index < address.length; index++) {
    const delta = view.getUint8(offset + index) - address[index];
    if (delta) return delta;
  }
  return 0;
}

/** Metadata is a build-time trust root, never request- or environment-controlled. */
export async function decodeRadioCountryDatabase(bytes, metadata) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 48 || bytes.byteLength > MAX_BYTES || bytes.byteLength !== metadata.bytes) throw unavailable();
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const checksum = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  if (checksum !== metadata.sha256) throw unavailable();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 8)) !== 'RAYANGEO' || view.getUint16(8) !== 1 || view.getUint16(10) !== 48
    || view.getUint32(12) !== Number(metadata.databaseDate.replaceAll('-', ''))
    || view.getUint16(32) !== 6 || view.getUint16(34) !== 18 || bytes.subarray(36, 48).some(byte => byte !== 0)) throw unavailable();
  const v4Count = view.getUint32(16);
  const v6Count = view.getUint32(20);
  const v4Offset = view.getUint32(24);
  const v6Offset = view.getUint32(28);
  if (v4Count > 1000000 || v6Count > 1000000 || v4Offset !== 48 || v6Offset !== 48 + v4Count * 6 || bytes.byteLength !== v6Offset + v6Count * 18) throw unavailable();
  // The pinned digest authenticates builder-validated ordering and country codes;
  // no million-record rescan is needed on the Worker's first request.
  return Object.freeze({
    databaseDate: metadata.databaseDate,
    countryForAddress(address) {
      const parsed = numericAddress(address);
      if (!parsed || !publicAddress(parsed)) return null;
      const width = parsed.family === 4 ? 6 : 18;
      const offset = parsed.family === 4 ? v4Offset : v6Offset;
      let low = 0;
      let high = (parsed.family === 4 ? v4Count : v6Count) - 1;
      let found = -1;
      while (low <= high) {
        const middle = Math.floor((low + high) / 2);
        if (compare(view, offset + middle * width, parsed.bytes) <= 0) { found = middle; low = middle + 1; }
        else high = middle - 1;
      }
      if (found < 0) return null;
      const codeOffset = offset + found * width + parsed.bytes.length;
      const first = view.getUint8(codeOffset);
      const second = view.getUint8(codeOffset + 1);
      return first && second ? String.fromCharCode(first, second) : null;
    },
  });
}

async function fetchDatabase(assets) {
  const controller = new globalThis.AbortController();
  let rejectDeadline;
  const deadline = new Promise((_, reject) => { rejectDeadline = reject; });
  const timeout = globalThis.setTimeout(() => { controller.abort(); rejectDeadline(unavailable()); }, DEADLINE_MS);
  let reader;
  const cancel = () => { void reader?.cancel().catch(() => {}); };
  controller.signal.addEventListener('abort', cancel, { once: true });
  try {
    const response = await Promise.race([assets.fetch(new globalThis.Request(DATABASE_URL, { signal: controller.signal, redirect: 'manual' })), deadline]);
    const declared = response.headers.get('Content-Length');
    if (!response.ok || !response.body || declared && (!/^\d+$/.test(declared) || Number(declared) !== manifest.bytes)) throw unavailable();
    reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      if (controller.signal.aborted) throw unavailable();
      const { done, value } = await Promise.race([reader.read(), deadline]);
      if (done) break;
      size += value.byteLength;
      if (size > manifest.bytes || size > MAX_BYTES) throw unavailable();
      chunks.push(value);
    }
    if (controller.signal.aborted || size !== manifest.bytes) throw unavailable();
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return await Promise.race([decodeRadioCountryDatabase(bytes, manifest), deadline]);
  } catch {
    cancel();
    throw unavailable();
  } finally {
    controller.signal.removeEventListener('abort', cancel);
    globalThis.clearTimeout(timeout);
    try { reader?.releaseLock(); } catch { /* An abandoned stream may still have a pending read. */ }
  }
}

/** Cache only this immutable database, never listener addresses or lookup results. */
export async function loadRadioCountryLookup(env) {
  const assets = env?.ASSETS;
  if (!assets || typeof assets.fetch !== 'function') throw unavailable();
  let pending = databases.get(assets);
  if (!pending) {
    pending = fetchDatabase(assets);
    databases.set(assets, pending);
    void pending.catch(() => { if (databases.get(assets) === pending) databases.delete(assets); });
  }
  return pending;
}
