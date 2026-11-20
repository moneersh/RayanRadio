#!/usr/bin/env node
import path from 'node:path';
import { existsSync } from 'node:fs';
import { ContactStore } from '../../server/contact/store.mjs';
import { loadContactEnv } from '../../server/contact/runtime.mjs';

loadContactEnv();
const [command, ...args] = process.argv.slice(2);
let store;
try {
  if (!['status', 'retry'].includes(command) || args.includes('--help')) {
    console.log('Usage: node scripts/contact/ops.mjs status\n       node scripts/contact/ops.mjs retry --reference RFM-... --step staff|confirmation|contact [--resolve sent|not-sent]');
  } else {
    const dir = path.resolve(process.env.CONTACT_DATA_DIR || '.contact-data');
    if (!existsSync(path.join(dir, 'contacts.sqlite'))) throw new Error('No contact database exists at CONTACT_DATA_DIR.');
    store = new ContactStore(dir);
    if (command === 'status') {
      if (args.length) throw new Error('Status takes no arguments.');
      console.table(store.status());
      console.table(store.db.prepare("SELECT reference, kind, status, attempts, last_error, updated_at FROM actions WHERE status!='done' ORDER BY updated_at LIMIT 100").all());
    } else {
      const options = {};
      for (let i = 0; i < args.length; i += 2) {
        if (!['--reference', '--step', '--resolve'].includes(args[i]) || !args[i + 1]) throw new Error('Unsupported arguments; use --help.');
        options[args[i].slice(2)] = args[i + 1];
      }
      if (!options.reference || !['staff', 'confirmation', 'contact'].includes(options.step) || (options.resolve && !['sent', 'not-sent'].includes(options.resolve))) throw new Error('Supply --reference and --step; use --help.');
      store.retry(options.reference, options.step, options.resolve);
      console.log('Action updated. The running worker will process eligible work; successful steps are preserved.');
    }
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { store?.close(); }
