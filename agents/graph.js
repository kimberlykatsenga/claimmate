// Claim graph, stored in Relate by Neo4j (an embedded graph database: no server, one file).
//
// Every claim becomes part of ONE connected graph:
//
//   (:Case)-[:CLAIMANT]->(:Person)            the driver using the app
//   (:Case)-[:OTHER_PARTY]->(:Person)         the other driver
//   (:Person)-[:DROVE {caseId}]->(:Vehicle)
//   (:Case)-[:INVOLVES {role}]->(:Vehicle)    role = "mine" or "other"
//   (:Vehicle)-[:INSURED_BY {caseId, policyNumber}]->(:Insurer)
//   (:Case)-[:REPORTED_IN]->(:PoliceReport)-[:FILED_AT]->(:Station)
//   (:PoliceReport)-[:CHARGED]->(:Person)
//   (:Case)-[:HAS_QUOTE]->(:Quote)-[:FROM]->(:PanelBeater)
//   (:Quote)-[:FOR_VEHICLE]->(:Vehicle)
//   (:Case)-[:HAS_PHOTO]->(:Photo)-[:PROVES]->(any of the above)
//
// People, vehicles, insurers, stations and panel beaters are SHARED between claims, so
// the Graph Agent can see things one claim alone cannot: the same other driver or car in
// earlier claims, the same panel beater quoting again and again, the same photo reused,
// or a fact in the claim that no photo actually proves.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

let conn = null;
let loadError = '';

export const normPlate = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const normLicence = (l) => String(l || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const nameWords = (n) => String(n || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
const clean = (s) => String(s || '').trim();

// A person is the same person across claims if the licence number matches.
// Without a licence we fall back to the surname (weaker, so findings say "may be").
function personKey(p) {
  const lic = normLicence(p?.licenceNumber);
  if (lic) return `lic:${lic}`;
  const words = nameWords(p?.name);
  return words.length ? `name:${[...words].sort().join(' ')}` : '';
}

function moneyValue(text) {
  const m = String(text || '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : 0;
}

// ---------- open the database ----------
export function openGraph(file = process.env.RELATE_PATH || path.resolve('data', 'claimmate-graph.rl')) {
  if (conn) return true;
  try {
    const { Database } = require('@relate/relate');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    conn = Database.open(file).connect();
    for (const [label, prop] of [['Case', 'id'], ['Person', 'key'], ['Vehicle', 'plate'], ['Insurer', 'name'],
      ['Station', 'name'], ['PoliceReport', 'number'], ['PanelBeater', 'name'], ['Photo', 'id'], ['Quote', 'id']]) {
      conn.query(`CREATE CONSTRAINT ${label.toLowerCase()}_${prop} IF NOT EXISTS FOR (n:${label}) REQUIRE n.${prop} IS UNIQUE`);
    }
    console.log(`Relate graph ready: ${file}`);
    return true;
  } catch (error) {
    loadError = error.message;
    conn = null;
    console.warn('Relate graph is OFF (the app still works without it):', error.message);
    return false;
  }
}

export const graphReady = () => Boolean(conn);
export const graphError = () => loadError;

function q(cypher, params = {}) {
  return conn.query(cypher, params).rows;
}

// ---------- sample claims ----------
// Claims made with the FAKE photos in sample-data/ (the "Try with sample photos" button) are
// marked sample: true. They never link to each other, so every judge who tries the samples
// sees the same clean picture: their claim plus the DEMO history, and no "reused photo" noise.
let sampleHashes = null;
function getSampleHashes() {
  if (sampleHashes) return sampleHashes;
  sampleHashes = new Set();
  try {
    const dir = path.resolve('sample-data');
    for (const f of fs.readdirSync(dir)) if (/\.(jpe?g|png|webp)$/i.test(f)) sampleHashes.add(fileHash(path.join(dir, f)));
  } catch { /* no sample folder: nothing is a sample */ }
  return sampleHashes;
}
export function isSampleCase(caseFile) {
  const hashes = getSampleHashes();
  return (caseFile.photos || []).some((p) => p.hash && hashes.has(p.hash));
}

// ---------- write one claim into the graph ----------
function fileHash(filePath) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex'); } catch { return ''; }
}

function addPerson(caseId, rel, p) {
  const key = personKey(p);
  if (!key) return '';
  q(`MATCH (c:Case {id: $caseId})
     MERGE (p:Person {key: $key})
     SET p.name = CASE WHEN $name <> '' THEN $name ELSE p.name END,
         p.licenceNumber = CASE WHEN $lic <> '' THEN $lic ELSE p.licenceNumber END
     MERGE (c)-[:${rel}]->(p)`, { caseId, key, name: clean(p.name), lic: clean(p.licenceNumber) });
  return key;
}

function addVehicle(caseId, role, personKeyValue, v) {
  const plate = normPlate(v?.plate);
  if (!plate) return '';
  q(`MATCH (c:Case {id: $caseId})
     MERGE (v:Vehicle {plate: $plate})
     SET v.label = $label, v.car = CASE WHEN $car <> '' THEN $car ELSE v.car END
     MERGE (c)-[:INVOLVES {role: $role}]->(v)`, { caseId, plate, label: clean(v.plate), car: clean(v.car), role });
  if (personKeyValue) {
    q(`MATCH (p:Person {key: $key}), (v:Vehicle {plate: $plate}) MERGE (p)-[:DROVE {caseId: $caseId}]->(v)`,
      { key: personKeyValue, plate, caseId });
  }
  if (clean(v.insurer)) {
    q(`MATCH (v:Vehicle {plate: $plate})
       MERGE (i:Insurer {name: $insurer})
       MERGE (v)-[r:INSURED_BY {caseId: $caseId}]->(i)
       SET r.policyNumber = $policy`, { plate, insurer: clean(v.insurer), caseId, policy: clean(v.policyNumber) });
  }
  return plate;
}

// Removes this claim's own nodes (case, photos, quotes, police report link) and rebuilds
// them, so re-running the agents never leaves old facts behind. Shared people, cars,
// insurers and panel beaters stay, because other claims point to them too.
export function syncCase(caseFile, { demo = false } = {}) {
  if (!conn) return null;
  const caseId = caseFile.caseId;
  const s = caseFile.scene || {};
  fingerprintPhotos(caseFile);
  const sample = !demo && isSampleCase(caseFile);
  conn.begin();
  try {
    q(`MATCH (c:Case {id: $caseId})
       OPTIONAL MATCH (c)-[:HAS_PHOTO]->(ph:Photo)
       OPTIONAL MATCH (c)-[:HAS_QUOTE]->(qt:Quote)
       DETACH DELETE c, ph, qt`, { caseId });
    q(`MATCH ()-[r:DROVE|INSURED_BY]->() WHERE r.caseId = $caseId DELETE r`, { caseId });

    q(`CREATE (c:Case {id: $caseId, date: $date, place: $place, claimType: $claimType, status: $status, demo: $demo, sample: $sample})`, {
      caseId, date: clean(s.date), place: clean(s.location), claimType: clean(caseFile.claimType), status: clean(caseFile.status), demo, sample,
    });

    const meKey = addPerson(caseId, 'CLAIMANT', caseFile.me);
    const otherKey = addPerson(caseId, 'OTHER_PARTY', caseFile.otherDriver);
    const myPlate = addVehicle(caseId, 'mine', meKey, caseFile.me);
    const otherPlate = addVehicle(caseId, 'other', otherKey, caseFile.otherDriver);

    const police = caseFile.police || {};
    const reportNo = clean(police.reportNumber);
    if (reportNo) {
      q(`MATCH (c:Case {id: $caseId})
         MERGE (r:PoliceReport {number: $no})
         MERGE (c)-[:REPORTED_IN]->(r)`, { caseId, no: reportNo });
      if (clean(police.station)) {
        q(`MATCH (r:PoliceReport {number: $no}) MERGE (st:Station {name: $station}) MERGE (r)-[:FILED_AT]->(st)`,
          { no: reportNo, station: clean(police.station) });
      }
      // Who was charged? Link the report to the matching driver in this claim.
      const charged = nameWords(police.chargedDriver);
      const match = (p) => charged.length && nameWords(p?.name).some((w) => charged.includes(w));
      const chargedKey = match(caseFile.otherDriver) ? otherKey : match(caseFile.me) ? meKey : '';
      if (chargedKey) q(`MATCH (r:PoliceReport {number: $no}), (p:Person {key: $key}) MERGE (r)-[:CHARGED]->(p)`, { no: reportNo, key: chargedKey });
    }

    (caseFile.quotations || []).forEach((quote, i) => {
      const beater = clean(quote.panelBeater);
      if (!beater) return;
      const quoteId = `${caseId}#Q${quote.photoNo || i + 1}`;
      q(`MATCH (c:Case {id: $caseId})
         CREATE (qt:Quote {id: $quoteId, amount: $amount, value: $value, photoNo: $photoNo})
         MERGE (b:PanelBeater {name: $beater})
         CREATE (c)-[:HAS_QUOTE]->(qt)
         CREATE (qt)-[:FROM]->(b)`, { caseId, quoteId, amount: clean(quote.amount), value: moneyValue(quote.amount), photoNo: quote.photoNo || 0, beater });
      const plate = normPlate(quote.plate);
      if (plate) {
        q(`MATCH (qt:Quote {id: $quoteId}) MERGE (v:Vehicle {plate: $plate}) ON CREATE SET v.label = $label MERGE (qt)-[:FOR_VEHICLE]->(v)`,
          { quoteId, plate, label: clean(quote.plate) });
      }
    });

    // Evidence: which photo proves which fact.
    for (const photo of caseFile.photos || []) {
      if (!['read', 'unclear'].includes(photo.status) || !photo.docType || photo.docType === 'other') continue;
      q(`MATCH (c:Case {id: $caseId})
         CREATE (ph:Photo {id: $id, no: $no, docType: $docType, hash: $hash})
         CREATE (c)-[:HAS_PHOTO]->(ph)`, { caseId, id: photo.id, no: photo.no, docType: photo.docType, hash: photo.hash || '' });
      const f = photo.fields || {};
      const proves = (cypherMatch, params) => q(`MATCH (ph:Photo {id: $pid}) ${cypherMatch} MERGE (ph)-[:PROVES]->(x)`, { pid: photo.id, ...params });
      if (photo.docType === 'driver_licence') {
        for (const key of [meKey, otherKey]) {
          if (key && (key === `lic:${normLicence(f.licenceNumber)}` || key === personKey({ name: f.name }))) proves('MATCH (x:Person {key: $key})', { key });
        }
      }
      if (['number_plate', 'insurance_disc'].includes(photo.docType) && normPlate(f.plate)) {
        proves('MATCH (x:Vehicle {plate: $plate})', { plate: normPlate(f.plate) });
      }
      if (photo.docType === 'police_report' && reportNo) proves('MATCH (x:PoliceReport {number: $no})', { no: reportNo });
      if (photo.docType === 'quotation') proves('MATCH (x:Quote {id: $qid})', { qid: `${caseId}#Q${photo.no}` });
      if (photo.docType === 'damage' && myPlate) proves('MATCH (x:Vehicle {plate: $plate})', { plate: myPlate });
    }
    conn.commit();
  } catch (error) {
    try { conn.rollback(); } catch { /* ignore */ }
    throw error;
  }
  return caseId;
}

// Called by the server before syncing, so each photo carries a fingerprint (SHA-256).
export function fingerprintPhotos(caseFile) {
  for (const p of caseFile.photos || []) if (!p.hash && p.path) p.hash = fileHash(p.path);
}

// ---------- read the graph: what the Graph Agent looks for ----------
export function findConnections(caseId) {
  if (!conn) return [];
  const out = [];

  // 1. The other driver in earlier claims, and how often the police charged them.
  for (const r of q(`
    MATCH (c:Case {id: $caseId})-[:OTHER_PARTY]->(p:Person)<-[:CLAIMANT|OTHER_PARTY]-(k:Case)
    WHERE k.id <> $caseId AND NOT coalesce(k.sample, false)
    OPTIONAL MATCH (k)-[:REPORTED_IN]->(:PoliceReport)-[ch:CHARGED]->(p)
    RETURN p.name AS name, p.key AS key, collect(DISTINCT k.id) AS cases, count(DISTINCT ch) AS charged`, { caseId })) {
    if (!r.cases.length) continue;
    const sure = String(r.key).startsWith('lic:') ? 'the same licence number' : 'the same name (no licence to confirm)';
    out.push({
      kind: 'repeat_driver', warn: false,
      text: `The other driver, ${r.name}, appears in ${r.cases.length} earlier claim${r.cases.length === 1 ? '' : 's'} (${r.cases.join(', ')}), matched by ${sure}.`
        + (r.charged ? ` The police charged them in ${r.charged} of those. This supports your claim.` : ''),
      cases: r.cases,
    });
  }

  // 2. The other car in earlier claims (even with a different driver).
  for (const r of q(`
    MATCH (c:Case {id: $caseId})-[:INVOLVES {role: 'other'}]->(v:Vehicle)<-[:INVOLVES]-(k:Case)
    WHERE k.id <> $caseId AND NOT coalesce(k.sample, false)
    RETURN coalesce(v.label, v.plate) AS plate, collect(DISTINCT k.id) AS cases`, { caseId })) {
    if (!r.cases.length) continue;
    out.push({ kind: 'repeat_vehicle', warn: false, text: `The other car, ${r.plate}, was in ${r.cases.length} earlier claim${r.cases.length === 1 ? '' : 's'} (${r.cases.join(', ')}).`, cases: r.cases });
  }

  // 3. Panel beaters: how often they quote and at what price.
  for (const r of q(`
    MATCH (c:Case {id: $caseId})-[:HAS_QUOTE]->(:Quote)-[:FROM]->(b:PanelBeater)<-[:FROM]-(q2:Quote)<-[:HAS_QUOTE]-(k:Case)
    WHERE k.id <> $caseId AND NOT coalesce(k.sample, false)
    RETURN b.name AS beater, collect(DISTINCT k.id) AS cases, avg(q2.value) AS avgValue`, { caseId })) {
    if (!r.cases.length) continue;
    out.push({ kind: 'repeat_beater', warn: false, text: `${r.beater} has quoted on ${r.cases.length} earlier claim${r.cases.length === 1 ? '' : 's'} (average about US$${Math.round(r.avgValue).toLocaleString('en-US')}).`, cases: r.cases });
  }

  // 4. Pattern: the same other car AND the same panel beater together in earlier claims.
  for (const r of q(`
    MATCH (c:Case {id: $caseId})-[:INVOLVES {role: 'other'}]->(v:Vehicle)<-[:INVOLVES]-(k:Case),
          (c)-[:HAS_QUOTE]->(:Quote)-[:FROM]->(b:PanelBeater)<-[:FROM]-(:Quote)<-[:HAS_QUOTE]-(k)
    WHERE k.id <> $caseId AND NOT coalesce(k.sample, false)
    RETURN coalesce(v.label, v.plate) AS plate, b.name AS beater, collect(DISTINCT k.id) AS cases`, { caseId })) {
    if (r.cases.length < 2) continue;
    out.push({ kind: 'pattern', warn: true, text: `Pattern: car ${r.plate} and ${r.beater} appear together in ${r.cases.length} earlier claims. This is not proof of anything, but insurers check patterns like this, so expect questions.`, cases: r.cases });
  }

  // 5. The same photo (same file fingerprint) already used in another claim.
  for (const r of q(`
    MATCH (c:Case {id: $caseId})-[:HAS_PHOTO]->(ph:Photo)
    WHERE ph.hash <> ''
    MATCH (other:Photo {hash: ph.hash})<-[:HAS_PHOTO]-(k:Case)
    WHERE k.id <> $caseId AND NOT coalesce(k.sample, false)
    RETURN ph.no AS no, collect(DISTINCT k.id) AS cases ORDER BY no`, { caseId })) {
    out.push({ kind: 'reused_photo', warn: true, text: `Photo ${r.no} is exactly the same file as a photo in ${r.cases.join(', ')}. Insurers reject reused photos, so take a new one if this was a mistake.`, cases: r.cases });
  }

  // 6. Facts with no photo to prove them.
  const proof = q(`
    MATCH (c:Case {id: $caseId})
    OPTIONAL MATCH (c)-[:CLAIMANT]->(me:Person)
    OPTIONAL MATCH (c)-[:OTHER_PARTY]->(o:Person)
    OPTIONAL MATCH (c)-[:INVOLVES {role: 'mine'}]->(mv:Vehicle)
    OPTIONAL MATCH (c)-[:REPORTED_IN]->(r:PoliceReport)
    RETURN me IS NOT NULL AS hasMe, EXISTS { (c)-[:HAS_PHOTO]->(:Photo)-[:PROVES]->(me) } AS meProved,
           o IS NOT NULL AS hasOther, EXISTS { (c)-[:HAS_PHOTO]->(:Photo)-[:PROVES]->(o) } AS otherProved,
           mv IS NOT NULL AS hasCar, EXISTS { (c)-[:HAS_PHOTO]->(:Photo)-[:PROVES]->(mv) } AS carProved,
           r IS NOT NULL AS hasReport, EXISTS { (c)-[:HAS_PHOTO]->(:Photo)-[:PROVES]->(r) } AS reportProved`, { caseId })[0];
  if (proof) {
    const gaps = [];
    if (proof.hasMe && !proof.meProved) gaps.push('your name and licence');
    if (proof.hasOther && !proof.otherProved) gaps.push("the other driver's identity");
    if (proof.hasCar && !proof.carProved) gaps.push('your car');
    if (proof.hasReport && !proof.reportProved) gaps.push('the police report number');
    if (gaps.length) out.push({ kind: 'unproven', warn: true, text: `No photo proves ${gaps.join(', ')} yet (typed in by hand). Add a photo so the insurer can check it.` });
  }
  return out;
}

// Which photo proves which fact, read from the graph (used by the Claim Agent's email).
export function evidenceIndex(caseId) {
  if (!conn) return [];
  return q(`
    MATCH (c:Case {id: $caseId})-[:HAS_PHOTO]->(ph:Photo)
    OPTIONAL MATCH (ph)-[:PROVES]->(x)
    RETURN ph.no AS photoNo, ph.docType AS docType,
           collect(DISTINCT labels(x)[0] + ': ' + coalesce(x.label, x.name, x.number, x.amount, '')) AS proves
    ORDER BY photoNo`, { caseId }).map((r) => ({
    ...r,
    proves: r.proves.filter((t) => t && !t.endsWith(': ')).map((t) => t
      .replace(/^Person: /, 'identity of ').replace(/^Vehicle: /, 'car ').replace(/^PoliceReport: /, 'police report ')
      .replace(/^Quote: /, 'repair quotation ')),
  }));
}

// Small numbers for the agent log ("3 people, 2 cars, 5 photos").
export function caseCounts(caseId) {
  if (!conn) return null;
  return q(`
    MATCH (c:Case {id: $caseId})
    RETURN COUNT { (c)-[:CLAIMANT|OTHER_PARTY]->(:Person) } AS people,
           COUNT { (c)-[:INVOLVES]->(:Vehicle) } AS cars,
           COUNT { (c)-[:HAS_PHOTO]->(:Photo) } AS photos,
           COUNT { (c)-[:HAS_PHOTO]->(:Photo)-[:PROVES]->() } AS proofs,
           COUNT { (c)-[:HAS_QUOTE]->(:Quote) } AS quotes`, { caseId })[0] || null;
}

// Nodes and links around one claim, for the picture in the app.
// Photos are left out of the picture to keep it readable.
export function caseGraph(caseId) {
  if (!conn) return { nodes: [], links: [] };
  const res = conn.query(`
    MATCH (c:Case {id: $caseId})-[r1]->(n) WHERE NOT n:Photo
    OPTIONAL MATCH (n)-[r2]->(m) WHERE NOT m:Photo AND NOT m:Case
      AND (r2.caseId IS NULL OR r2.caseId = $caseId OR EXISTS { MATCH (kk:Case {id: r2.caseId}) WHERE NOT coalesce(kk.sample, false) })
    OPTIONAL MATCH (n)<-[r3]-(k:Case) WHERE k.id <> $caseId AND NOT coalesce(k.sample, false)
    RETURN c, r1, n, r2, m, r3, k`, { caseId }).graph();
  const label = (node) => {
    const p = node.properties || {};
    if (node.labels[0] === 'Quote') return p.amount || 'Quote';
    return p.id || p.label || p.plate || p.name || p.number || '';
  };
  return {
    nodes: res.nodes.map((node) => ({ id: node.elementId, type: node.labels[0], label: String(label(node)), demo: Boolean(node.properties?.demo), main: node.properties?.id === caseId })),
    links: res.relationships.map((r) => ({ source: r.startElementId, target: r.endElementId, type: r.type })),
  };
}

export function graphStats() {
  if (!conn) return { on: false, error: loadError };
  const r = q(`MATCH (n) RETURN count(n) AS nodes`)[0];
  const e = q(`MATCH ()-[r]->() RETURN count(r) AS links`)[0];
  const byLabel = q(`MATCH (n) RETURN labels(n)[0] AS label, count(*) AS n ORDER BY n DESC`);
  return { on: true, nodes: r.nodes, links: e.links, byLabel };
}

// ---------- demo history ----------
// Three FAKE earlier claims, so a judge trying the sample documents can see what the
// graph adds. They are marked demo: true and shown as "demo history" in the app.
// Turn off with CLAIMMATE_DEMO_HISTORY=off.
const DEMO_CASES = [
  {
    caseId: 'DEMO-20260412', status: 'sent', claimType: 'other_driver_insurer',
    scene: { date: '12/04/2026', location: 'Julius Nyerere Way, Harare' },
    me: { name: 'MOYO Rudo', licenceNumber: 'DL-50211-07', plate: 'ADB 1123', car: 'Nissan Note', insurer: 'Old Mutual Insurance' },
    otherDriver: { name: 'NCUBE Tendai', licenceNumber: 'DL-77310-42', plate: 'AFC 9102', car: 'Honda Fit', insurer: 'Mukuyu Mutual Assurance' },
    police: { reportNumber: 'RRB 1290/26', station: 'Harare Central', chargedDriver: 'Tendai NCUBE' },
    quotations: [{ panelBeater: 'Eastlea Panel Beaters', amount: 'US$1,480.00', plate: 'ADB 1123' }],
  },
  {
    caseId: 'DEMO-20260809', status: 'sent', claimType: 'other_driver_insurer',
    scene: { date: '09/08/2026', location: 'Seke Road, Harare' },
    me: { name: 'CHIKORE Farai', licenceNumber: 'DL-61842-15', plate: 'AEX 5530', car: 'Toyota Vitz', insurer: 'Cell Insurance' },
    otherDriver: { name: 'NCUBE Tendai', licenceNumber: 'DL-77310-42', plate: 'AFC 9102', car: 'Honda Fit', insurer: 'Mukuyu Mutual Assurance' },
    police: { reportNumber: 'RRB 3075/26', station: 'Harare Central', chargedDriver: 'Tendai NCUBE' },
    quotations: [{ panelBeater: 'Eastlea Panel Beaters', amount: 'US$1,390.00', plate: 'AEX 5530' }],
  },
  {
    caseId: 'DEMO-20251120', status: 'sent', claimType: 'own_insurer',
    scene: { date: '20/11/2025', location: 'Borrowdale Road, Harare' },
    me: { name: 'BANDA Sipho', licenceNumber: 'DL-33908-61', plate: 'AEW 7781', car: 'Mazda Demio', insurer: 'Old Mutual Insurance' },
    otherDriver: { name: 'MPOFU Grace', licenceNumber: 'DL-48120-33', plate: 'ACZ 2290', car: 'Toyota Hilux', insurer: 'Cell Insurance' },
    police: { reportNumber: 'TAB 0881/25', station: 'Borrowdale', chargedDriver: '' },
    quotations: [{ panelBeater: 'Borrowdale Auto Body', amount: 'US$2,100.00', plate: 'AEW 7781' }],
  },
];

export function seedDemoHistory() {
  if (!conn || String(process.env.CLAIMMATE_DEMO_HISTORY || '').toLowerCase() === 'off') return 0;
  for (const demo of DEMO_CASES) syncCase({ photos: [], ...demo }, { demo: true });
  return DEMO_CASES.length;
}
