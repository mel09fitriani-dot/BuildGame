// Validates every JSON file in content/questions. Exit code 1 on any problem.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { questionProblems } from '../src/questions.js';
import { MODULES, GRADES } from '../src/rules.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'content', 'questions');

export function loadAll(d = dir) {
  const all = [];
  for (const f of readdirSync(d).filter((x) => x.endsWith('.json')).sort()) {
    const list = JSON.parse(readFileSync(path.join(d, f), 'utf8'));
    for (const q of list) all.push({ ...q, _file: f });
  }
  return all;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const all = loadAll();
  let bad = 0;
  const ids = new Set();
  const texts = new Set();
  for (const q of all) {
    const probs = questionProblems(q);
    if (ids.has(q.id)) probs.push('duplicate id');
    ids.add(q.id);
    const t = `${q.grade}|${q.text}`.toLowerCase();
    if (texts.has(t)) probs.push('duplicate question text');
    texts.add(t);
    if (typeof q.id === 'string' && q.id.length >= 6) {
      const wantGrade = q.id.includes('-SMP-') ? 'SMP9' : q.id.includes('-SMA-') ? 'SMA11' : null;
      if (wantGrade && wantGrade !== q.grade) probs.push(`id suggests ${wantGrade} but grade is ${q.grade}`);
    }
    if (probs.length) {
      bad++;
      console.error(`✗ ${q._file} ${q.id}: ${probs.join('; ')}`);
    }
  }
  console.log(`\n${all.length} questions checked, ${bad} invalid.`);
  console.log('\nCoverage (questions per module × grade):');
  for (const m of MODULES) {
    console.log(`  ${m.padEnd(8)} ` + GRADES.map((g) => `${g}: ${all.filter((q) => q.module === m && q.grade === g).length}`).join('   '));
  }
  const dist = [0, 0, 0, 0];
  for (const q of all) dist[q.correctIndex]++;
  console.log(`\nCorrect-answer position A/B/C/D: ${dist.join(' / ')}`);
  process.exit(bad ? 1 : 0);
}
