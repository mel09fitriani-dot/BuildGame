// Consistent online backup using SQLite VACUUM INTO. Usage: node scripts/backup.js [outDir]
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const src = process.env.SMARTQUEST_DB || './smartquest.db';
const outDir = process.argv[2] || './backups';
mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const out = path.join(outDir, `smartquest-${stamp}.db`);
const db = new DatabaseSync(src);
db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
console.log(`Backup written to ${out}`);
