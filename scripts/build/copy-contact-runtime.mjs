import { cpSync } from 'node:fs';
cpSync('server/contact', 'dist/server/contact', { recursive: true });
