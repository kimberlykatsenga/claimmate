import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { sceneAgent, runAgents, checklist, readPhotosInBackground } from './agents/orchestrator.js';
import { openGraph, graphReady, seedDemoHistory, syncCase, fingerprintPhotos, caseGraph, findConnections, graphStats } from './agents/graph.js';

const app = express();
const port = process.env.PORT || 3000;
const dataDir = path.resolve('data');
const uploadDir = path.join(dataDir, 'uploads');
const caseStore = new Map();

await fs.mkdir(uploadDir, { recursive: true });

// Load saved cases when the server starts.
try {
  const files = await fs.readdir(dataDir);
  await Promise.all(files.filter((file) => file.endsWith('.json')).map(async (file) => {
    const saved = JSON.parse(await fs.readFile(path.join(dataDir, file), 'utf8'));
    if (!saved.caseId || !Array.isArray(saved.activity)) return; // skip cases from the old version
    if (saved.agentStatus === 'running') saved.agentStatus = 'idle'; // server restarted mid-run
    for (const p of saved.photos || []) if (p.status === 'reading') p.status = 'waiting';
    caseStore.set(saved.caseId, saved);
  }));
} catch (error) {
  console.warn('Could not load saved cases:', error.message);
}

// Relate graph: open it, add the demo history, and (re)load every saved claim into it.
if (openGraph()) {
  try {
    seedDemoHistory();
    for (const saved of caseStore.values()) { fingerprintPhotos(saved); syncCase(saved); }
  } catch (error) {
    console.warn('Could not load claims into the graph:', error.message);
  }
}
function updateGraph(caseFile) {
  if (!graphReady()) return;
  try { syncCase(caseFile); } catch (error) { console.warn('Graph update failed:', error.message); }
}

app.use(express.json({ limit: '1mb' }));

// ---------- Rate limits: protect the Gemini key from spam ----------
// Every visitor (counted by internet address, "IP") gets a fair number of actions per hour,
// and the whole app has a daily total. Only POST requests count: they are the ones that
// start AI work (new claim, photo reading, running the agents). Viewing pages is never limited.
app.set('trust proxy', 1); // on Render, read the visitor's real address, not Render's
const PER_VISITOR_PER_HOUR = Number(process.env.LIMIT_PER_HOUR) || 60;  // about 4 full claims an hour
const WHOLE_APP_PER_DAY = Number(process.env.LIMIT_PER_DAY) || 600;     // about 40 full claims a day
const visitorCounts = new Map();
let appCount = 0;
let appDay = new Date().toDateString();
app.use('/api', (req, res, next) => {
  if (req.method !== 'POST') return next();
  const now = Date.now();
  const today = new Date().toDateString();
  if (today !== appDay) { appDay = today; appCount = 0; }
  if (appCount >= WHOLE_APP_PER_DAY) {
    return res.status(429).json({ error: 'ClaimMate has reached its demo limit for today. Please try again tomorrow.' });
  }
  const ip = req.ip || 'unknown';
  let entry = visitorCounts.get(ip);
  if (!entry || now - entry.start > 60 * 60 * 1000) entry = { start: now, count: 0 };
  if (entry.count >= PER_VISITOR_PER_HOUR) {
    const minutes = Math.ceil((entry.start + 60 * 60 * 1000 - now) / 60000);
    return res.status(429).json({ error: `Too many requests from your connection. Please try again in ${minutes} minutes.` });
  }
  entry.count += 1;
  visitorCounts.set(ip, entry);
  appCount += 1;
  next();
});
// Forget old visitors every 10 minutes so memory stays small.
setInterval(() => {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [ip, entry] of visitorCounts) if (entry.start < cutoff) visitorCounts.delete(ip);
}, 10 * 60 * 1000).unref();
app.get('/', (_req, res) => res.sendFile(path.resolve('public/index.html')));
app.use(express.static(path.resolve('public')));

// Sample photos (all FAKE, marked SPECIMEN) so judges can try ClaimMate with one tap.
app.use('/sample-data', express.static(path.resolve('sample-data')));
app.get('/api/samples', async (_req, res) => {
  try {
    const files = (await fs.readdir(path.resolve('sample-data'))).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort();
    res.json(files.map((f) => '/sample-data/' + encodeURIComponent(f)));
  } catch {
    res.json([]);
  }
});

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic', 'image/heif': '.heif' };
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 15 },
  fileFilter: (_req, file, callback) => {
    if (!EXT[file.mimetype]) {
      callback(new multer.MulterError('LIMIT_UNEXPECTED_FILE', 'photos'));
      return;
    }
    callback(null, true);
  },
});

function nextCaseId() {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  let number = 1;
  let id;
  do {
    id = `CM-${date}-${String(number).padStart(4, '0')}`;
    number += 1;
  } while (caseStore.has(id));
  return id;
}

function makeCase({ anyoneHurt = false, atScene = false, note = '' } = {}) {
  const caseFile = {
    caseId: nextCaseId(),
    createdAt: new Date().toISOString(),
    claimType: 'own_insurer',
    scene: { anyoneHurt: Boolean(anyoneHurt), atScene: Boolean(atScene), whatHappened: String(note).slice(0, 1000), date: '', time: '', location: '', policeSummary: '' },
    me: { name: '', licenceNumber: '', licenceExpiry: '', plate: '', car: '', insurer: '', policyNumber: '', coverExpiry: '' },
    otherDriver: { name: '', licenceNumber: '', licenceExpiry: '', plate: '', car: '', insurer: '', policyNumber: '', coverExpiry: '', phone: '' },
    police: { reportNumber: '', station: '', chargedDriver: '', injuries: '' },
    damage: [],
    quotations: [],
    photos: [],
    insurerAssessment: false,
    decisions: {},
    followUps: [],
    description: '',
    emailToInsurer: '',
    activity: [],
    agentStatus: 'idle',
    locked: [],
    status: 'in_progress',
  };
  caseFile.checklist = checklist(caseFile);
  return caseFile;
}

// Photos are kept on disk; the JSON only stores where they are.
function publicCase(caseFile) {
  return {
    ...caseFile,
    photos: (caseFile.photos || []).map(({ path: _p, ...rest }) => ({ ...rest, url: `/api/cases/${caseFile.caseId}/photos/${rest.id}` })),
  };
}

// Saves for the same case run one after another, so two saves never clash.
const saveQueue = new Map();
function saveCase(caseFile) {
  caseStore.set(caseFile.caseId, caseFile);
  const file = path.join(dataDir, `${caseFile.caseId}.json`);
  const previous = saveQueue.get(caseFile.caseId) || Promise.resolve();
  const next = previous.catch(() => {}).then(async () => {
    const tmp = `${file}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(caseFile, null, 2));
    try {
      await fs.rename(tmp, file);
    } catch {
      await fs.writeFile(file, JSON.stringify(caseFile, null, 2)); // Windows sometimes blocks rename
      await fs.unlink(tmp).catch(() => {});
    }
  });
  saveQueue.set(caseFile.caseId, next);
  return next;
}

// Only these fields can be edited by the driver on the review screen.
const EDITABLE = new Set([
  'me.name', 'me.licenceNumber', 'me.licenceExpiry', 'me.plate', 'me.car', 'me.insurer', 'me.policyNumber',
  'otherDriver.name', 'otherDriver.licenceNumber', 'otherDriver.plate', 'otherDriver.car', 'otherDriver.insurer', 'otherDriver.policyNumber', 'otherDriver.phone',
  'police.reportNumber', 'police.station', 'police.chargedDriver',
  'scene.date', 'scene.time', 'scene.location', 'scene.whatHappened',
  'description', 'claimType', 'insurerAssessment',
]);

function applyEdits(caseFile, edits) {
  for (const [key, raw] of Object.entries(edits || {})) {
    if (!EDITABLE.has(key)) continue;
    const value = typeof raw === 'boolean' ? raw : String(raw ?? '').trim().slice(0, 2000);
    if (key === 'claimType' && !['own_insurer', 'other_driver_insurer'].includes(value)) continue;
    const parts = key.split('.');
    let o = caseFile;
    for (let i = 0; i < parts.length - 1; i += 1) { o[parts[i]] = o[parts[i]] || {}; o = o[parts[i]]; }
    o[parts[parts.length - 1]] = value;
    if (key !== 'insurerAssessment') caseFile.locked = [...new Set([...(caseFile.locked || []), key])];
  }
}

function getCase(req, res) {
  const caseFile = caseStore.get(req.params.id);
  if (!caseFile) res.status(404).json({ error: 'Case not found.' });
  return caseFile;
}

// ---------- API ----------
app.post('/api/cases', async (req, res, next) => {
  try {
    const caseFile = makeCase(req.body);
    let scene = null;
    if (caseFile.scene.anyoneHurt || caseFile.scene.atScene) scene = await sceneAgent(caseFile.scene);
    await saveCase(caseFile);
    res.status(201).json({ case: publicCase(caseFile), scene });
  } catch (error) {
    next(error);
  }
});

app.get('/api/cases', (_req, res) => {
  const cases = [...caseStore.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  res.json(cases.map(publicCase));
});

app.get('/api/cases/:id', (req, res) => {
  const caseFile = getCase(req, res);
  if (caseFile) res.json(publicCase(caseFile));
});

// The claim's corner of the Relate graph (for the picture in the app) + what the Graph Agent found.
app.get('/api/cases/:id/graph', (req, res) => {
  const caseFile = getCase(req, res);
  if (!caseFile) return;
  if (!graphReady()) return res.json({ on: false, nodes: [], links: [], connections: [] });
  res.json({ on: true, ...caseGraph(caseFile.caseId), connections: findConnections(caseFile.caseId) });
});

app.get('/api/graph', (_req, res) => res.json(graphStats()));

app.post('/api/cases/:id/photos', (req, res, next) => {
  upload.array('photos', 15)(req, res, async (uploadError) => {
    if (uploadError) {
      res.status(400).json({ error: 'Please upload photos (JPG or PNG), each smaller than 15 MB, up to 15 at a time.' });
      return;
    }
    try {
      const caseFile = getCase(req, res);
      if (!caseFile) return;
      if (caseFile.agentStatus === 'running') return res.status(409).json({ error: 'The agents are busy. Add photos when they finish.' });
      if (!req.files?.length) return res.status(400).json({ error: 'Choose at least one photo.' });

      const dir = path.join(uploadDir, caseFile.caseId);
      await fs.mkdir(dir, { recursive: true });
      // Skip any photo that is already in this claim (same picture added twice, e.g.
      // "Try with sample photos" pressed twice). Photos are matched by their SHA-256 fingerprint.
      const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
      const have = new Set();
      for (const p of caseFile.photos) {
        if (!p.hash && p.path) { try { p.hash = sha(await fs.readFile(p.path)); } catch { /* file gone */ } }
        if (p.hash) have.add(p.hash);
      }
      let duplicatesSkipped = 0;
      for (const file of req.files) {
        const hash = sha(file.buffer);
        if (have.has(hash)) { duplicatesSkipped++; continue; }
        have.add(hash);
        const id = crypto.randomUUID();
        const filePath = path.join(dir, id + EXT[file.mimetype]);
        await fs.writeFile(filePath, file.buffer);
        caseFile.photos.push({
          id,
          no: caseFile.photos.length + 1,
          path: filePath,
          mimeType: file.mimetype,
          status: 'waiting',
          docType: '',
          fields: {},
          problem: '',
          hash,
        });
      }
      await saveCase(caseFile);
      res.json({ ...publicCase(caseFile), duplicatesSkipped });
      // Start reading the new photos straight away, quietly, while the driver adds more.
      readPhotosInBackground(caseFile, saveCase);
    } catch (error) {
      next(error);
    }
  });
});

// Remove one photo from the claim (e.g. one added by mistake). Photos are numbered again 1, 2, 3...
app.delete('/api/cases/:id/photos/:photoId', async (req, res, next) => {
  try {
    const caseFile = getCase(req, res);
    if (!caseFile) return;
    if (caseFile.agentStatus === 'running') return res.status(409).json({ error: 'The agents are busy. Remove photos when they finish.' });
    const i = (caseFile.photos || []).findIndex((p) => p.id === req.params.photoId);
    if (i < 0) return res.status(404).json({ error: 'Photo not found.' });
    const [gone] = caseFile.photos.splice(i, 1);
    caseFile.photos.forEach((p, k) => { p.no = k + 1; });
    if (gone.path) fs.unlink(gone.path).catch(() => {});
    await saveCase(caseFile);
    res.json(publicCase(caseFile));
  } catch (error) {
    next(error);
  }
});

app.get('/api/cases/:id/photos/:photoId', (req, res) => {
  const caseFile = getCase(req, res);
  if (!caseFile) return;
  const photo = (caseFile.photos || []).find((p) => p.id === req.params.photoId);
  if (!photo) return res.status(404).end();
  res.sendFile(photo.path, (err) => { if (err && !res.headersSent) res.status(404).end(); });
});

app.post('/api/cases/:id/run', async (req, res, next) => {
  try {
    const caseFile = getCase(req, res);
    if (!caseFile) return;
    if (caseFile.agentStatus !== 'running') {
      caseFile.agentStatus = 'running';
      await saveCase(caseFile);
      // Runs in the background; the app checks progress with GET /api/cases/:id.
      runAgents(caseFile, saveCase).catch((error) => console.error('Agent run failed:', error));
    }
    res.status(202).json(publicCase(caseFile));
  } catch (error) {
    next(error);
  }
});

app.patch('/api/cases/:id', async (req, res, next) => {
  try {
    const caseFile = getCase(req, res);
    if (!caseFile) return;
    applyEdits(caseFile, req.body);
    caseFile.checklist = checklist(caseFile);
    if (caseFile.status !== 'sent') caseFile.status = caseFile.checklist.every((c) => c.done) ? 'ready' : 'in_progress';
    updateGraph(caseFile);
    await saveCase(caseFile);
    res.json(publicCase(caseFile));
  } catch (error) {
    next(error);
  }
});

app.post('/api/cases/:id/approve', async (req, res, next) => {
  try {
    const caseFile = getCase(req, res);
    if (!caseFile) return;
    caseFile.checklist = checklist(caseFile);
    const missing = caseFile.checklist.filter((c) => !c.done).map((c) => c.item);
    if (missing.length) return res.status(400).json({ error: `Still missing: ${missing.join(', ')}.` });
    caseFile.status = 'sent';
    caseFile.sentAt = new Date().toISOString();
    caseFile.activity.push({ at: caseFile.sentAt, agent: 'You', text: 'Checked and approved the claim pack. Sent (demo).', kind: 'final' });
    updateGraph(caseFile);
    await saveCase(caseFile);
    res.json({ case: publicCase(caseFile), confirmation: 'Demo send complete. No real message was sent to an insurer.' });
  } catch (error) {
    next(error);
  }
});

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError) {
    res.status(400).json({ error: 'Please upload photos (JPG or PNG), each smaller than 15 MB.' });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'Something went wrong, please try again.' });
});

app.listen(port, () => {
  console.log(`ClaimMate server running at http://localhost:${port}`);
});
