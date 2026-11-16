#!/usr/bin/env node

import { resolveMx } from 'node:dns/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { GOOGLE_OWNER, assertGoogleOwner, assertGoogleScopes, googleJson, loadContactGoogleEnv, requireGoogleCredentials } from './contact-google-authorize.mjs';

export async function checkGoogle({ env = process.env } = {}) {
  requireGoogleCredentials(env, true);
  const token = await googleJson('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: env.GOOGLE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  });
  if (!token.access_token) throw new Error('Google did not return an access token. Reauthorize the backend.');
  const tokenInfoUrl = new URL('https://oauth2.googleapis.com/tokeninfo');
  tokenInfoUrl.searchParams.set('access_token', token.access_token);
  const tokenInfo = await googleJson(tokenInfoUrl);
  if (tokenInfo.aud !== env.GOOGLE_CLIENT_ID) throw new Error('Token belongs to a different OAuth client. Reauthorize with this backend client.');
  assertGoogleScopes(tokenInfo.scope);
  const profile = await googleJson('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${token.access_token}` },
  });
  assertGoogleOwner(profile);
  console.log(`Verified backend Google identity: ${GOOGLE_OWNER}.`);
  console.log('Verified Gmail send and Google Contacts permissions.');
  // This proves People API enablement without creating or changing any contact.
  await googleJson('https://people.googleapis.com/v1/people/me/connections?personFields=emailAddresses&pageSize=1', {
    headers: { Authorization: `Bearer ${token.access_token}` },
  });
  console.log('People API read succeeded. No contacts were changed.');
  const mailServers = await resolveMx('rayanfm.net');
  if (!mailServers.some(record => record.exchange && record.exchange !== '.')) {
    throw new Error('rayanfm.net has no usable MX record. Confirm domain mail routing with its administrator.');
  }
  console.log(`rayanfm.net MX records found (${mailServers.length}).`);
  console.log('Destination: inquiries@rayanfm.net, using the spelling confirmed by the owner. MX records do not verify that individual mailbox.');
  console.log('Before launch, confirm that spelling and mailbox/alias in the mail administrator, then run a controlled inquiry and verify inbox delivery and both Reply-To routes.');
  console.log('This read-only check sends no email. Gmail API enablement and delivery still require the controlled inquiry test.');
}

async function main() {
  if (process.argv.includes('--help')) {
    console.log('Usage: node scripts/contact-google-check.mjs\nRead-only checks for backend Google account, permissions, People API, and destination-domain MX. No email is sent.');
    return;
  }
  if (process.argv.length > 2) throw new Error('Use --help for supported options.');
  loadContactGoogleEnv();
  await checkGoogle();
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
