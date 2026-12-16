// Usage: SMARTQUEST_DB=./smartquest.db node scripts/import-questions.js [dir]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { importQuestions } from '../src/questions.js';
import { loadAll } from './validate-questions.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = process.argv[2] || path.join(here, '..', '..', 'content', 'questions');
const db = openDb(process.env.SMARTQUEST_DB || './smartquest.db');
const list = loadAll(dir).map(({ _file, ...q }) => q);
const r = importQuestions(db, list, null, Date.now());
console.log(`Imported ${r.imported} questions. Question bank version is now ${r.version}.`);
