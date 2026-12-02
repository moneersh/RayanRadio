import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { compileCountryRanges } from '../../../scripts/build-radio-geo.mjs';
import { decodeRadioCountryDatabase, loadRadioCountryLookup } from '../../../server/cms/radio-geo.mjs';
import manifest from '../../../admin/public/radio-geo/manifest.json' with { type: 'json' };

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const artifact = new Uint8Array(await readFile(new globalThis.URL(`../../../admin/public/radio-geo/${manifest.filename}`, import.meta.url)));
const metadataFor = bytes => ({ bytes: bytes.byteLength, sha256: sha256(bytes), databaseDate: '2026-12-01' });
const unavailable = error => error.code === 'radio_country_database_unavailable' && !error.message.includes('8.8.8.8');

// Deliberately synthetic country ranges: independently specified answers below
// exercise inclusive ends, gaps, adjacent changes and address-family boundaries.
const fixture = compileCountryRanges([
  ['8.8.8.0', '8.8.8.255', 'US'],
  ['8.8.9.0', '8.8.9.127', 'CA'],
  ['8.8.10.0', '8.8.10.255', 'CA'],
  ['10.0.0.0', '10.255.255.255', 'US'],
  ['192.0.2.0', '192.0.2.255', 'US'],
  ['192.31.196.0', '192.31.196.255', 'US'],
  ['192.52.193.0', '192.52.193.255', 'US'],
  ['192.175.48.0', '192.175.48.255', 'US'],
  ['2001:db8::', '2001:db8::ffff', 'CA'],
  ['2001:4860::', '2001:4860::ff', 'US'],
  ['2001:4860::200', '2001:4860::2ff', 'CA'],
  ['2002::', '2002::ffff', 'US'],
  ['2620:4f:8000::', '2620:4f:8000::ffff', 'CA'],
  ['2a00:1450::', '2a00:1450::ff', 'IE'],
  ['3fff::', '3fff::ffff', 'CA'],
]);
const fixtureLookup = await decodeRadioCountryDatabase(fixture.bytes, metadataFor(fixture.bytes));

test('official December asset matches its pinned provenance and observed CSV samples', async () => {
  assert.equal(manifest.databaseDate, '2026-12-01');
  assert.equal(manifest.source.records, 711243);
  assert.equal(manifest.source.csvSha256, 'e6737dffa9fa0b5586ae25ccfebfd8fcc3d81bcc85e842735d414495a1c50fa0');
  assert.equal(manifest.source.vendorCsvMd5, '5e117aaaf41be5df502c02ca224088d0');
  assert.equal(manifest.bytes, artifact.byteLength);
  assert.ok(artifact.byteLength < 25 * 1024 * 1024);
  assert.equal(sha256(artifact), manifest.sha256);
  const lookup = await decodeRadioCountryDatabase(artifact, manifest);
  assert.equal(lookup.countryForAddress('8.8.8.8'), 'US');
  assert.equal(lookup.countryForAddress('1.1.1.1'), 'AU');
  // This edition places the source range 2001:4860:3100::–:6dff:... in CA.
  assert.equal(lookup.countryForAddress('2001:4860:4860::8888'), 'CA');
  for (const [address, expected] of [
    ['8.8.236.0', 'CA'], ['8.8.239.255', 'CA'], ['8.8.240.0', 'US'],
    ['2001:4860:1bff:ffff:ffff:ffff:ffff:ffff', 'CA'],
    ['2001:4860:1c00::', 'US'], ['2001:4860:1dff:ffff:ffff:ffff:ffff:ffff', 'US'],
    ['2001:4860:1e00::', 'CA'],
  ]) assert.equal(lookup.countryForAddress(address), expected, address);
  assert.equal(lookup.databaseDate, '2026-12-01');
  assert.ok(Object.isFrozen(lookup));
});

test('binary lookup preserves inclusive IPv4/IPv6 boundaries and unknown gaps', () => {
  for (const [address, country] of [
    ['8.8.7.255', null], ['8.8.8.0', 'US'], ['8.8.8.255', 'US'],
    ['8.8.9.0', 'CA'], ['8.8.9.127', 'CA'], ['8.8.9.128', null],
    ['8.8.9.255', null], ['8.8.10.0', 'CA'], ['8.8.10.255', 'CA'], ['8.8.11.0', null],
    ['2001:485f:ffff:ffff:ffff:ffff:ffff:ffff', null],
    ['2001:4860::', 'US'], ['2001:4860::ff', 'US'], ['2001:4860::100', null],
    ['2001:4860::1ff', null], ['2001:4860::200', 'CA'], ['2001:4860::2ff', 'CA'],
    ['2001:4860::300', null], ['2a00:1450::ff', 'IE'], ['2a00:1450::100', null],
  ]) assert.equal(fixtureLookup.countryForAddress(address), country, address);
});

test('IPv6 spellings, bracketed literals and IPv4-mapped literals share the correct country', () => {
  for (const address of ['2001:4860:0:0:0:0:0:00FF', '[2001:4860::ff]']) assert.equal(fixtureLookup.countryForAddress(address), 'US');
  for (const address of ['::ffff:8.8.8.8', '::FFFF:0808:0808', '[::ffff:8.8.8.8]']) assert.equal(fixtureLookup.countryForAddress(address), 'US');
});

test('private, shared, reserved, documentation and transition addresses stay unknown', () => {
  for (const address of [
    '0.0.0.0', '0.1.2.3', '10.0.0.1', '100.64.0.1', '100.127.255.255', '127.0.0.1',
    '169.254.1.1', '172.16.0.1', '172.31.255.255', '192.0.0.9', '192.0.2.1', '192.88.99.1',
    '192.31.196.1', '192.52.193.1', '192.168.0.1', '192.175.48.1',
    '198.18.0.1', '198.19.255.255', '198.51.100.1', '203.0.113.1',
    '224.0.0.1', '239.255.255.255', '240.0.0.1', '255.255.255.255',
    '::', '::1', '::8.8.8.8', '::ffff:10.0.0.1', '::ffff:c000:0201', '64:ff9b::808:808',
    '100::1', '2001::1', '2001:100::1', '2001:db8::1', '2002::1', '2620:4f:8000::1', '3fff::1',
    'fc00::1', 'fdff::1', 'fe80::1', 'fec0::1', 'ff02::1',
  ]) assert.equal(fixtureLookup.countryForAddress(address), null, address);
});

test('hostnames, ports, ambiguous or malformed addresses never trigger a lookup', () => {
  for (const address of [
    undefined, null, {}, 134744072, '', 'dns.google', '8.8.8.8.in-addr.arpa', '8.8.8.8:443',
    '8.8.8.8/32', ' 8.8.8.8', '8.8.8.8\n', '008.8.8.8', '0x08080808', '134744072',
    '8.8.8', '8.8.8.256', '-1.8.8.8', '[8.8.8.8]', '2001:4860::ff%eth0',
    '[2001:4860::ff]:80', '2001:::4860', '2001:4860::1::2', '2001:4860:1',
    '2001:4860:0:0:0:0:0:0:1', '2001:4860:0:0:0:0::0:1', '::ffff:8.08.8.8', ':2001:4860::',
  ]) assert.equal(fixtureLookup.countryForAddress(address), null, String(address));
});

test('builder refuses unordered, overlapping, cross-family or malformed ranges', () => {
  const row = ['8.8.8.0', '8.8.8.255', 'US'];
  for (const rows of [
    [row, row], [row, ['8.8.7.0', '8.8.7.255', 'CA']],
    [['8.8.8.255', '8.8.8.0', 'US']], [['8.8.8.0', '2001:4860::', 'US']],
    [['dns.google', 'dns.google', 'US']], [['8.8.8.0', '8.8.8.255', 'USA']],
  ]) assert.throws(() => compileCountryRanges(rows));
  const result = compileCountryRanges([['8.8.8.0', '8.8.8.255', 'ZZ']]);
  assert.equal(result.unknownRows, 1);
});

test('loader uses only the fixed local ASSETS URL, coalesces and caches the database', async () => {
  let calls = 0;
  const env = { ASSETS: { async fetch(request) {
    calls++;
    assert.equal(request.url, 'https://admin.rayanfm.net/radio-geo/dbip-country-lite-2026-12.rgdb');
    assert.equal(request.redirect, 'manual');
    return new globalThis.Response(artifact, { headers: { 'Content-Length': String(artifact.byteLength) } });
  } } };
  const [first, second] = await Promise.all([loadRadioCountryLookup(env), loadRadioCountryLookup(env)]);
  assert.equal(first, second);
  assert.equal(await loadRadioCountryLookup(env), first);
  assert.equal(first.countryForAddress('8.8.8.8'), 'US');
  assert.equal(first.countryForAddress('dns.google'), null);
  assert.equal(calls, 1);
});

test('asset errors are sanitized, bounded and retried rather than cached', async () => {
  await assert.rejects(loadRadioCountryLookup({}), unavailable);
  for (const response of [
    () => new globalThis.Response('not found', { status: 404 }),
    () => new globalThis.Response(null, { status: 302, headers: { Location: 'https://example.com' } }),
    () => new globalThis.Response('x', { headers: { 'Content-Length': String(30 * 1024 * 1024) } }),
    () => new globalThis.Response('x'),
    () => { const corrupt = artifact.slice(); corrupt[100] ^= 1; return new globalThis.Response(corrupt); },
  ]) await assert.rejects(loadRadioCountryLookup({ ASSETS: { fetch: async () => response() } }), unavailable);
  let calls = 0;
  const env = { ASSETS: { fetch: async () => ++calls === 1 ? new globalThis.Response('', { status: 503 }) : new globalThis.Response(artifact) } };
  await assert.rejects(loadRadioCountryLookup(env), unavailable);
  assert.equal((await loadRadioCountryLookup(env)).countryForAddress('1.1.1.1'), 'AU');
  assert.equal(calls, 2);
});

test('decoder rejects bad digests, truncated data and inconsistent binary headers', async () => {
  const badDigest = fixture.bytes.slice();
  badDigest[60] ^= 1;
  await assert.rejects(decodeRadioCountryDatabase(badDigest, metadataFor(fixture.bytes)), unavailable);
  for (const mutate of [
    bytes => { bytes[0] = 0; }, bytes => { bytes[9] = 2; }, bytes => { bytes[11] = 47; },
    bytes => { bytes[15] = 0; }, bytes => { bytes[27] = 49; },
    bytes => { bytes[31] = 0; }, bytes => { bytes[33] = 7; }, bytes => { bytes[40] = 1; },
  ]) {
    const bytes = fixture.bytes.slice(); mutate(bytes);
    await assert.rejects(decodeRadioCountryDatabase(bytes, metadataFor(bytes)), unavailable);
  }
  const truncated = fixture.bytes.slice(0, -1);
  await assert.rejects(decodeRadioCountryDatabase(truncated, metadataFor(truncated)), unavailable);
});

test('asset fetch and stalled streams stop at the deadline even when the binding ignores abort', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const neverResponds = loadRadioCountryLookup({ ASSETS: { fetch: () => new Promise(() => {}) } });
  const firstCheck = assert.rejects(neverResponds, unavailable);
  context.mock.timers.tick(8000);
  await firstCheck;
  const stalled = loadRadioCountryLookup({ ASSETS: { fetch: async () => new globalThis.Response(new globalThis.ReadableStream({ start() {} })) } });
  const secondCheck = assert.rejects(stalled, unavailable);
  context.mock.timers.tick(8000);
  await secondCheck;
});
