#!/usr/bin/env node
// Sends only AUTH TLS (then encrypted QUIT); never reads or transmits credentials.
import net from 'node:net';
import tls from 'node:tls';
import { X509Certificate } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const HOST = 'broadcast.shoutstream.co.uk';
const PORT = 2121;
const bundleUrl = new URL('../../deployment/broadcast/public-ca/letsencrypt-yr2-chain.pem', import.meta.url);
const fail = code => { throw new Error(code); };
const validNow = (cert, now) => now >= Date.parse(cert.validFrom) && now <= Date.parse(cert.validTo);

/** Supplemental intermediates must chain to a root already trusted by Node. */
export function verifyOfficialChain(pem, now = Date.now()) {
  if (typeof pem !== 'string' || !Number.isSafeInteger(now) || now < 0) fail('unexpected_public_ca_bundle');
  const values = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
  if (values.length !== 3 || pem.replace(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g, '').trim()) fail('unexpected_public_ca_bundle');
  const [intermediate, cross, root] = values.map(value => new X509Certificate(value));
  const trustedRoot = tls.rootCertificates.map(value => new X509Certificate(value)).find(value => value.fingerprint256 === root.fingerprint256);
  if (!trustedRoot || !root.subject.endsWith('CN=ISRG Root X1') || !intermediate.subject.endsWith('CN=YR2') || !cross.subject.endsWith('CN=Root YR')
    || ![intermediate, cross, root].every(cert => cert.ca && validNow(cert, now))
    || !intermediate.checkIssued(cross) || !intermediate.verify(cross.publicKey)
    || !cross.checkIssued(trustedRoot) || !cross.verify(trustedRoot.publicKey)
    || !root.verify(trustedRoot.publicKey)) fail('public_ca_chain_not_verified');
  return { values, fingerprints: [intermediate, cross, root].map(cert => cert.fingerprint256) };
}

export function probeFtps(ca) {
  return new Promise((resolve, reject) => {
    let active, finished = false, buffer = '', stage = 'greeting';
    const socket = net.createConnection({ host: HOST, port: PORT });
    active = socket;
    const finish = (error, result) => {
      if (finished) return;
      finished = true; clearTimeout(timer); active.destroy(); socket.destroy();
      if (error) reject(error); else resolve(result);
    };
    const timer = setTimeout(() => finish(new Error('ftps_probe_timeout')), 15000);
    const onError = error => finish(new Error(/^[A-Z0-9_]+$/.test(error.code || '') ? error.code : 'ftps_probe_failed'));
    socket.on('error', onError);
    socket.on('end', () => { if (!finished && active === socket) finish(new Error('ftps_closed_before_tls')); });
    const receive = chunk => {
      buffer += chunk.toString('utf8');
      if (buffer.length > 16384) return finish(new Error('unexpected_ftp_greeting'));
      while (buffer.includes('\n')) {
        const index = buffer.indexOf('\n');
        const line = buffer.slice(0, index).replace(/\r$/, ''); buffer = buffer.slice(index + 1);
        const reply = /^(\d{3}) (.*)$/.exec(line);
        if (!reply) continue; // FTP multiline greetings finish with a code and space.
        if (stage === 'greeting') {
          if (reply[1] !== '220') return finish(new Error('ftp_greeting_rejected'));
          stage = 'upgrade'; socket.write('AUTH TLS\r\n');
        } else {
          if (reply[1] !== '234') return finish(new Error('explicit_tls_not_available'));
          socket.removeListener('data', receive);
          const secure = tls.connect({ socket, servername: HOST, rejectUnauthorized: true, minVersion: 'TLSv1.2', ...(ca ? { ca } : {}) });
          active = secure;
          secure.on('error', onError);
          secure.once('secureConnect', () => {
            if (!secure.authorized) return finish(new Error('tls_not_authorized'));
            const peer = secure.getPeerCertificate();
            const certificate = new X509Certificate(peer.raw);
            const result = { host: HOST, port: PORT, explicitTls: true, certificateVerified: true, hostnameVerified: true, protocol: secure.getProtocol(), subject: certificate.subject, issuer: certificate.issuer, sha256: certificate.fingerprint256, validFrom: certificate.validFrom, validTo: certificate.validTo, credentialsSent: false };
            secure.end('QUIT\r\n'); finish(null, result);
          });
          return;
        }
      }
    };
    socket.on('data', receive);
  });
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) { console.log('Usage: node scripts/broadcast/check-ftps.mjs [--with-official-chain]\nChecks service 332 explicit FTPS with certificate and hostname verification; sends no credentials.'); return; }
  if (args.length > 1 || args.length === 1 && args[0] !== '--with-official-chain') fail('invalid_arguments');
  const supplemental = args.length === 1 ? verifyOfficialChain(await readFile(bundleUrl, 'utf8')) : null;
  const proof = await probeFtps(supplemental ? [...tls.rootCertificates, ...supplemental.values] : undefined);
  console.log(JSON.stringify({ ...proof, supplementalOfficialChain: !!supplemental, ...(supplemental ? { publicCaFingerprints: supplemental.fingerprints } : {}) }, null, 2));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(JSON.stringify({ certificateVerified: false, credentialsSent: false, error: /^[A-Za-z0-9_]+$/.test(error.message) ? error.message : 'ftps_probe_failed' })); process.exitCode = 1; });
}
