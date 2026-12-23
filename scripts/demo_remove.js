#!/usr/bin/env node
/**
 * Removes everything scripts/demo_seed.js added (and what the app created
 * because of it during a demo).
 *
 *   node scripts/demo_remove.js        # dry run: counts what would be deleted
 *   node scripts/demo_remove.js --go   # deletes it
 *
 * Deletes:
 *  - every document with `demo: true` in the collections below;
 *  - documents for demo people created by the app during the demo: users /
 *    studentStats with a `demo_` id, attendance and notifications of a
 *    `demo_` student, counseling bookings by them;
 *  - the two caches the seeder cleared (courseStats of the demo courses,
 *    studentStats of the real students), so the app recounts without demo data.
 * Never touches anything else.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const PROJECT = 'sajib-73b14';
const GO = process.argv.includes('--go');
const token = JSON.parse(
  fs.readFileSync(path.join(os.homedir(), '.config', 'configstore', 'firebase-tools.json'), 'utf8'),
).tokens.access_token;
const DB = `projects/${PROJECT}/databases/(default)/documents`;
const API = `https://firestore.googleapis.com/v1/${DB}`;
const H = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

const COLLECTIONS = [
  'users', 'attendance', 'attendanceSessions', 'exams', 'classChanges', 'feedback', 'feedbackIdentities',
  'counselingSlots', 'counselingBookings', 'semesterUpgradeRequests', 'signupRequests', 'notices', 'demoManifest',
];

async function query(col, where) {
  // Demo data is small (a few thousand documents), so one query per filter.
  const body = { structuredQuery: { from: [{ collectionId: col }], where } };
  const r = await fetch(`${API}:runQuery`, { method: 'POST', headers: H, body: JSON.stringify(body) });
  const rows = await r.json();
  if (!Array.isArray(rows)) throw new Error(`${col}: ${JSON.stringify(rows).slice(0, 200)}`);
  const docs = rows.filter((x) => x.document).map((x) => x.document);
  return { names: docs.map((d) => d.name), docs };
}
const eq = (field, value) => ({ fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value } });
const startsDemo = (field) => ({
  compositeFilter: { op: 'AND', filters: [
    { fieldFilter: { field: { fieldPath: field }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: 'demo_' } } },
    { fieldFilter: { field: { fieldPath: field }, op: 'LESS_THAN', value: { stringValue: 'demo`' } } },
  ] },
});

(async () => {
  console.log(`JnU EduPortal demo removal — ${GO ? 'DELETING' : 'DRY RUN (add --go to delete)'}\n`);
  const targets = new Set();
  const counts = {};
  const add = (label, names) => { counts[label] = (counts[label] || 0) + names.length; names.forEach((n) => targets.add(n)); };

  // Caches listed by the seeder.
  const manifest = await query('demoManifest', eq('demo', { booleanValue: true }));
  for (const d of manifest.docs) {
    const arr = (f) => (d.fields?.[f]?.arrayValue?.values || []).map((v) => v.stringValue);
    add('courseStats (cache)', arr('touchedCourses').map((id) => `${DB}/courseStats/${id}`));
    add('studentStats (cache, real students)', arr('realStudents').map((id) => `${DB}/studentStats/${id}`));
  }

  for (const col of COLLECTIONS) add(col, (await query(col, eq('demo', { booleanValue: true }))).names);
  // Created by the app for demo people during the demo (not tagged).
  add('attendance of demo students', (await query('attendance', startsDemo('studentId'))).names);
  add('notifications to demo students', (await query('notifications', startsDemo('userId'))).names);
  add('counseling bookings by demo students', (await query('counselingBookings', startsDemo('studentId'))).names);
  add('semester requests by demo students', (await query('semesterUpgradeRequests', startsDemo('studentId'))).names);
  // Documents whose id starts with demo_ (accounts made by approving a demo signup, their caches).
  for (const col of ['users', 'studentStats', 'signupRequests']) {
    const r = await fetch(`${API}/${col}?pageSize=1000&mask.fieldPaths=__name__`, { headers: H });
    const j = await r.json();
    add(`${col} with a demo_ id`, (j.documents || []).map((d) => d.name).filter((n) => n.split('/').pop().startsWith('demo_')));
  }

  Object.entries(counts).filter(([, c]) => c).forEach(([k, c]) => console.log(`  ${k}: ${c}`));
  const all = [...targets];
  console.log(`\nDocuments to delete (no duplicates): ${all.length}`);
  if (!GO) { console.log('Dry run only. Run again with --go to delete.'); return; }
  for (let i = 0; i < all.length; i += 400) {
    const r = await fetch(`${API.replace('/documents', '/documents:commit')}`, {
      method: 'POST', headers: H, body: JSON.stringify({ writes: all.slice(i, i + 400).map((n) => ({ delete: n })) }),
    });
    const j = await r.json();
    if (j.error) throw new Error(j.error.message);
    process.stdout.write(`\r  deleted ${Math.min(i + 400, all.length)} / ${all.length}`);
  }
  console.log('\nDone. The app recounts attendance on its own.');
})().catch((e) => { console.error('\nFailed:', e.message); process.exit(1); });
