import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { X509Certificate } from 'node:crypto';
import { verifyOfficialChain } from '../../../scripts/broadcast/check-ftps.mjs';

const pem = readFileSync(new URL('../../../deployment/broadcast/public-ca/letsencrypt-yr2-chain.pem', import.meta.url), 'utf8');
const now = Date.parse('2026-11-27T12:00:00Z');
const certificateBlocks = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g);

test('official supplemental chain validates signatures through the identical built-in ISRG Root X1', () => {
  const result = verifyOfficialChain(pem, now);
  assert.equal(result.values.length, 3);
  assert.equal(result.fingerprints[2], '96:BC:EC:06:26:49:76:F3:74:60:77:9A:CF:28:C5:A7:CF:E8:A3:C0:AA:E1:1A:8F:FC:EE:05:C0:BD:DF:08:C6');
});

test('missing, duplicated, reordered or non-certificate trust data is rejected', () => {
  for (const value of ['', certificateBlocks[0], [certificateBlocks[0], certificateBlocks[0], certificateBlocks[2]].join('\n'), [...certificateBlocks].reverse().join('\n'), `${pem}\nnot-a-certificate`]) {
    assert.throws(() => verifyOfficialChain(value, now));
  }
});

test('a mutated intermediate signature cannot become trusted supplemental CA material', () => {
  const cert = new X509Certificate(certificateBlocks[0]);
  const mutated = Buffer.from(cert.raw);
  mutated[mutated.length - 1] ^= 1;
  const block = `-----BEGIN CERTIFICATE-----\n${mutated.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----`;
  assert.throws(() => verifyOfficialChain([block, ...certificateBlocks.slice(1)].join('\n'), now), /public_ca_chain_not_verified/);
});

test('expired or not-yet-valid CA chains fail instead of weakening TLS verification', () => {
  assert.throws(() => verifyOfficialChain(pem, Date.parse('2029-01-01T00:00:00Z')), /public_ca_chain_not_verified/);
  assert.throws(() => verifyOfficialChain(pem, Date.parse('2020-01-01T00:00:00Z')), /public_ca_chain_not_verified/);
});
