// Quick check of the Relate graph, no Gemini key needed:  npm test
// Builds a throw-away graph with the demo history plus a claim made from the
// sample documents, then prints what the Graph Agent finds.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openGraph, seedDemoHistory, syncCase, findConnections, caseCounts, evidenceIndex, graphStats } from '../agents/graph.js';

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'claimmate-')), 'check.rl');
if (!openGraph(file)) {
  console.error('Relate could not start on this computer. See the README (Node 20+, Windows x64 / macOS / Linux x64 or arm64).');
  process.exit(1);
}
seedDemoHistory();

const read = (no, docType, fields) => ({ id: `photo-${no}`, no, status: 'read', docType, fields, hash: `sample-${no}` });
const sample = {
  caseId: 'CM-SAMPLE-0001', status: 'in_progress', claimType: 'other_driver_insurer',
  scene: { date: '05/12/2026', location: 'Samora Machel Ave & 2nd Street, Harare' },
  me: { name: 'KATSENGA K.', licenceNumber: 'DL-20915-88', plate: 'AEZ 4821', car: 'Toyota Corolla', insurer: 'Zimnat' },
  otherDriver: { name: 'NCUBE Tendai', licenceNumber: 'DL-77310-42', plate: 'AFC 9102', car: 'Honda Fit', insurer: 'Mukuyu Mutual Assurance' },
  police: { reportNumber: 'RRB 4417/26', station: 'Harare Central', chargedDriver: 'Tendai NCUBE' },
  quotations: [{ photoNo: 4, panelBeater: 'Eastlea Panel Beaters', amount: 'US$1,250.00', plate: 'AEZ 4821' }],
  photos: [
    read(1, 'driver_licence', { name: 'KATSENGA K.', licenceNumber: 'DL-20915-88' }),
    read(2, 'driver_licence', { name: 'NCUBE Tendai', licenceNumber: 'DL-77310-42' }),
    read(3, 'police_report', { reportNumber: 'RRB 4417/26' }),
    read(4, 'quotation', { panelBeater: 'Eastlea Panel Beaters', plate: 'AEZ 4821' }),
  ],
};
syncCase(sample);

console.log('Graph:', JSON.stringify(graphStats()));
console.log('This claim:', JSON.stringify(caseCounts(sample.caseId)));
console.log('\nEvidence (which photo proves what):');
for (const e of evidenceIndex(sample.caseId)) console.log(`  Photo ${e.photoNo}: ${e.proves.join(', ') || '(nothing linked)'}`);
console.log('\nGraph Agent findings:');
const found = findConnections(sample.caseId);
for (const f of found) console.log(`  ${f.warn ? '!' : '-'} ${f.text}`);
if (!found.some((f) => f.kind === 'repeat_driver')) { console.error('\nFAIL: expected a repeat-driver link'); process.exit(1); }
console.log('\nOK: Relate graph works.');
