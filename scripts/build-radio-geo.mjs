import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const EDITION = '2026-12';
const DATE = '2026-12-01';
const SOURCE = `https://download.db-ip.com/free/dbip-country-lite-${EDITION}.csv.gz`;
const SOURCE_SHA256 = '903c1c7f052b5a42683c5b81190b4017a1f6356de6950fe7ef6218960684792d';
const CSV_SHA256 = 'e6737dffa9fa0b5586ae25ccfebfd8fcc3d81bcc85e842735d414495a1c50fa0';
const VENDOR_MD5 = '5e117aaaf41be5df502c02ca224088d0';
const VENDOR_SHA1 = '54e57bdfda449e0be2dc91c3331e1a6aa6f5d7ac';
const ISO = new Set(('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW').split(' '));
const hash = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');

function numericAddress(address, family) {
  if (family === 4) return address.split('.').reduce((value, octet) => value * 256n + BigInt(octet), 0n);
  const [left, right] = address.split('::');
  const prefix = left ? left.split(':') : [];
  const suffix = right ? right.split(':') : [];
  const groups = right === undefined ? prefix : [...prefix, ...Array(8 - prefix.length - suffix.length).fill('0'), ...suffix];
  return groups.reduce((value, group) => value * 65536n + BigInt(`0x${group}`), 0n);
}

/** Build-time validation guarantees ordered, non-overlapping inclusive ranges. */
export function compileCountryRanges(rows, databaseDate = DATE) {
  const boundaries = { 4: [], 6: [] };
  const previous = { 4: null, 6: null };
  let sourceRows = 0;
  let unknownRows = 0;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 3) throw new Error('Invalid country CSV row');
    const [start, end, code] = row;
    const family = isIP(start);
    if (!family || isIP(end) !== family || !/^[A-Z]{2}$/.test(code)) throw new Error('Invalid country CSV range');
    const first = numericAddress(start, family);
    const last = numericAddress(end, family);
    const before = previous[family];
    if (first > last || before && first <= before.end) throw new Error('Overlapping or unordered country CSV ranges');
    const country = ISO.has(code) ? code : null;
    if (!country) unknownRows++;
    if (before && before.end + 1n < first && boundaries[family].at(-1)?.country !== null) {
      boundaries[family].push({ start: before.end + 1n, country: null });
    }
    if (!before || before.end + 1n !== first || before.country !== country) {
      // Adjacent unknown regions have the same meaning and can share a boundary.
      if (boundaries[family].at(-1)?.country !== country || !boundaries[family].length) boundaries[family].push({ start: first, country });
    }
    previous[family] = { end: last, country };
    sourceRows++;
  }
  for (const family of [4, 6]) {
    const before = previous[family];
    const maximum = (1n << BigInt(family === 4 ? 32 : 128)) - 1n;
    if (before && before.end < maximum && boundaries[family].at(-1)?.country !== null) boundaries[family].push({ start: before.end + 1n, country: null });
  }
  const v4Count = boundaries[4].length;
  const v6Count = boundaries[6].length;
  const bytes = new Uint8Array(48 + v4Count * 6 + v6Count * 18);
  const view = new DataView(bytes.buffer);
  bytes.set(new globalThis.TextEncoder().encode('RAYANGEO'));
  view.setUint16(8, 1);
  view.setUint16(10, 48);
  view.setUint32(12, Number(databaseDate.replaceAll('-', '')));
  view.setUint32(16, v4Count);
  view.setUint32(20, v6Count);
  view.setUint32(24, 48);
  view.setUint32(28, 48 + v4Count * 6);
  view.setUint16(32, 6);
  view.setUint16(34, 18);
  let offset = 48;
  for (const family of [4, 6]) {
    const width = family === 4 ? 4 : 16;
    for (const boundary of boundaries[family]) {
      let address = boundary.start;
      for (let index = width - 1; index >= 0; index--) {
        bytes[offset + index] = Number(address & 255n);
        address >>= 8n;
      }
      if (boundary.country) {
        bytes[offset + width] = boundary.country.charCodeAt(0);
        bytes[offset + width + 1] = boundary.country.charCodeAt(1);
      }
      offset += width + 2;
    }
  }
  return { bytes, sourceRows, unknownRows, v4Count, v6Count };
}

async function main() {
  const argumentsList = globalThis.process.argv.slice(2);
  if (argumentsList.length !== 2 || argumentsList[0] !== '--source') throw new Error('Usage: node scripts/build-radio-geo.mjs --source /path/dbip-country-lite-2026-12.csv.gz');
  const compressed = await readFile(argumentsList[1]);
  if (compressed.byteLength > 16 * 1024 * 1024 || hash('sha256', compressed) !== SOURCE_SHA256) throw new Error('The downloaded country database does not match the pinned official December 2026 source');
  const csv = gunzipSync(compressed, { maxOutputLength: 64 * 1024 * 1024 });
  if (hash('sha256', csv) !== CSV_SHA256 || hash('md5', csv) !== VENDOR_MD5 || hash('sha1', csv) !== VENDOR_SHA1) throw new Error('Country CSV checksum mismatch');
  function* rows() {
    for (const line of csv.toString('utf8').trimEnd().split('\n')) {
      const match = /^([^,]+),([^,]+),([A-Z]{2})\r?$/.exec(line);
      if (!match) throw new Error('Unexpected country CSV format');
      yield match.slice(1);
    }
  }
  const result = compileCountryRanges(rows());
  if (result.sourceRows !== 711243 || result.bytes.byteLength > 24 * 1024 * 1024) throw new Error('Unexpected country database size');
  const output = new globalThis.URL('../admin/public/radio-geo/', import.meta.url);
  await mkdir(output, { recursive: true });
  const filename = `dbip-country-lite-${EDITION}.rgdb`;
  await writeFile(new globalThis.URL(filename, output), result.bytes);
  const manifest = {
    format: 'rayan-country-boundaries', formatVersion: 1, databaseDate: DATE, edition: EDITION,
    filename, bytes: result.bytes.byteLength, sha256: hash('sha256', result.bytes),
    source: { name: 'DB-IP IP to Country Lite', download: SOURCE, information: 'https://db-ip.com/db/download/ip-to-country-lite', compressedBytes: compressed.byteLength, compressedSha256: SOURCE_SHA256, csvBytes: csv.byteLength, csvSha256: CSV_SHA256, vendorCsvMd5: VENDOR_MD5, vendorCsvSha1: VENDOR_SHA1, records: result.sourceRows },
    license: { name: 'Creative Commons Attribution 4.0 International', url: 'https://creativecommons.org/licenses/by/4.0/', attribution: 'IP Geolocation by DB-IP', attributionUrl: 'https://db-ip.com' },
    conversion: { builder: 'scripts/build-radio-geo.mjs', description: 'Inclusive ranges converted to sorted start boundaries; adjacent identical ISO country regions merged; non-ISO country codes become unknown. No listener data included.', unknownSourceRows: result.unknownRows, ipv4Boundaries: result.v4Count, ipv6Boundaries: result.v6Count },
  };
  await writeFile(new globalThis.URL('manifest.json', output), `${JSON.stringify(manifest, null, 2)}\n`);
  globalThis.console.log(JSON.stringify({ filename, bytes: manifest.bytes, sha256: manifest.sha256, sourceRows: result.sourceRows, v4Count: result.v4Count, v6Count: result.v6Count }));
}

if (globalThis.process.argv[1] && fileURLToPath(import.meta.url) === globalThis.process.argv[1]) await main();
