// Orchestrator: runs the team of agents on a case, one step after another, and writes
// every action to the case's activity log so the driver can watch the agents work.
//
//   1. Document Agent  – reads each new photo, decides what it is, copies the details
//   2. Case Agent      – works out which licence / plate / insurance belongs to whom
//   3. Quote Agent     – compares repair quotations (exact code, no AI guessing)
//   4. Graph Agent     – puts the claim into the Relate graph and looks at how it connects
//                        to other claims (same driver, car, panel beater, reused photos)
//   5. Checker         – checks what is missing and what doesn't add up (code)
//   6. Claim Agent     – writes the description, the insurer email and follow-up messages
//
// The driver only uploads photos and approves the result at the end.
import fs from 'node:fs/promises';
import { sceneAgent } from './sceneAgent.js';
import { documentAgent, DOC_TYPES } from './documentAgent.js';
import { caseAgent, normPlate } from './caseAgent.js';
import { quoteAgent } from './quoteAgent.js';
import { claimAgent, insurerName } from './claimAgent.js';
import { graphAgent } from './graphAgent.js';

export { sceneAgent };

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------- small helpers ----------
function parseDate(text) {
  const t = String(text || '').trim();
  let m = t.match(/(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})/); // 05/12/2026 (day first, as in Zimbabwe)
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d;
}

function words(name) {
  return String(name || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
}
function sameName(a, b) {
  const wa = new Set(words(a));
  return words(b).some((w) => wa.has(w));
}

// Set a value unless the driver typed their own value for it (locked).
function setField(caseFile, path, value) {
  if (!value) return;
  if ((caseFile.locked || []).includes(path)) return;
  const parts = path.split('.');
  let o = caseFile;
  for (let i = 0; i < parts.length - 1; i += 1) { o[parts[i]] = o[parts[i]] || {}; o = o[parts[i]]; }
  o[parts[parts.length - 1]] = value;
}

export function checklist(caseFile) {
  const me = caseFile.me || {};
  const other = caseFile.otherDriver || {};
  const police = caseFile.police || {};
  const insurerKnown = caseFile.claimType === 'other_driver_insurer' ? Boolean(other.insurer) : Boolean(me.insurer);
  return [
    { item: 'Your driver\'s licence', done: Boolean(me.name && me.licenceNumber) },
    { item: 'Police report number', done: Boolean(police.reportNumber) },
    { item: 'Other driver\'s name and number plate', done: Boolean(other.name && other.plate) },
    { item: caseFile.claimType === 'other_driver_insurer' ? 'Other driver\'s insurance details' : 'Your insurance details', done: insurerKnown },
    { item: 'Damage photos', done: (caseFile.damage || []).length > 0 },
    { item: 'Three quotations (or insurer assessment)', done: (caseFile.quotations || []).length >= 3 || Boolean(caseFile.insurerAssessment) },
  ];
}


// ---------- Document Agent: read one photo ----------
function resultLine(photo) {
  const label = DOC_TYPES[photo.docType];
  const f = photo.fields || {};
  const key = f.reportNumber || f.name || f.plate || f.insurer
    || (f.panelBeater && `${f.panelBeater}, ${f.amount || ''}`) || f.summary || '';
  if (photo.status === 'error') return { kind: 'warn', text: `Photo ${photo.no}: couldn't read it right now. I'll try again on the next run.` };
  if (photo.docType === 'other') return { kind: 'warn', text: `Photo ${photo.no}: this doesn't look like an accident document. I'll leave it out.` };
  if ((photo.unreadable || []).length) return { kind: 'warn', text: `Photo ${photo.no}: ${label}, but I couldn't read the ${photo.unreadable.join(', ')}. ${photo.problem || 'A clearer photo would help.'}` };
  return { kind: 'done', text: `Photo ${photo.no}: ${label}${key ? ` — ${key}` : ''}.` };
}

async function readOnePhoto(caseFile, photo, log, retry, quiet = false) {
  photo.status = 'reading';
  if (!quiet) await log('Document Agent', `Looking at photo ${photo.no}…`, 'busy');
  let image;
  try {
    image = { mimeType: photo.mimeType, data: (await fs.readFile(photo.path)).toString('base64') };
  } catch {
    photo.status = 'error';
    photo.problem = 'The photo file is missing. Please upload it again.';
    if (!quiet) await log('Document Agent', `Photo ${photo.no}: the file is missing. Please upload it again.`, 'warn');
    return;
  }
  const r = await documentAgent(image, { onRetry: retry });
  photo.docType = r.docType;
  photo.fields = r.fields;
  photo.problem = r.problem;
  photo.unreadable = r.unreadable || [];
  photo.status = !r.ok ? 'error' : (photo.unreadable.length || r.docType === 'other') ? 'unclear' : 'read';
  if (!quiet) {
    const line = resultLine(photo);
    await log('Document Agent', line.text, line.kind);
    photo.reported = true;
  }
}

// ---------- background reading while the driver is still adding photos ----------
// Reads new photos quietly, one at a time, so the work is spread out and Gemini's
// per-minute limit is not hit all at once when the driver taps "Let the agents work".
const backgroundReads = new Map();
const stopBackground = new Set();
export function readPhotosInBackground(caseFile, save) {
  if (backgroundReads.has(caseFile.caseId) || caseFile.agentStatus === 'running') return;
  const job = (async () => {
    for (;;) {
      if (stopBackground.has(caseFile.caseId)) break;
      const photo = (caseFile.photos || []).find((p) => p.status === 'waiting');
      if (!photo) break;
      try {
        await readOnePhoto(caseFile, photo, null, () => {}, true);
      } catch {
        photo.status = 'waiting'; // leave it for the main run
        break;
      }
      await save(caseFile);
      await wait(1500);
    }
  })().finally(() => backgroundReads.delete(caseFile.caseId));
  backgroundReads.set(caseFile.caseId, job);
}

// ---------- the run ----------
export async function runAgents(caseFile, save) {
  caseFile.activity = caseFile.activity || [];
  const log = async (agent, text, kind = 'info') => {
    caseFile.activity.push({ at: new Date().toISOString(), agent, text, kind });
    await save(caseFile);
  };
  const onRetry = (agent) => (msg) => { log(agent, msg, 'warn').catch(() => {}); };

  caseFile.agentStatus = 'running';
  caseFile.runCount = (caseFile.runCount || 0) + 1;
  // If the Document Agent is still reading photos in the background, let it finish first.
  const bg = backgroundReads.get(caseFile.caseId);
  if (bg) { stopBackground.add(caseFile.caseId); await bg.catch(() => {}); stopBackground.delete(caseFile.caseId); }
  const todo = (caseFile.photos || []).filter((p) => ['waiting', 'error', 'reading'].includes(p.status));
  await log('Orchestrator', todo.length
    ? `Starting run ${caseFile.runCount}. ${todo.length} photo${todo.length === 1 ? '' : 's'} still to read. Handing ${todo.length === 1 ? 'it' : 'them'} to the Document Agent.`
    : `Starting run ${caseFile.runCount}. No new photos, so I'll re-check the case with what we have.`);

  try {
    // 1. Document Agent. Photos read in the background while the driver was still adding them
    //    are reported straight away; only the rest are read now, one at a time.
    for (const photo of (caseFile.photos || []).filter((p) => !p.reported && ['read', 'unclear'].includes(p.status))) {
      await log('Document Agent', `${resultLine(photo).text} (read while you were adding photos)`, resultLine(photo).kind);
      photo.reported = true;
    }
    for (const photo of todo) {
      await readOnePhoto(caseFile, photo, log, onRetry('Document Agent'));
      await wait(400);
    }

    // 2. Case Agent: who is who.
    const docs = (caseFile.photos || [])
      .filter((p) => (p.status === 'read' || p.status === 'unclear') && p.docType && p.docType !== 'other')
      .map((p) => ({ photoNo: p.no, docType: p.docType, fields: p.fields || {} }));
    await log('Case Agent', 'Matching the documents: whose licence, whose car, whose insurance…', 'busy');
    const match = await caseAgent(docs, caseFile.scene?.whatHappened, { onRetry: onRetry('Case Agent') });
    const byNo = (n) => docs.find((d) => d.photoNo === n);

    const myLic = byNo(match.myLicencePhoto);
    const otherLic = byNo(match.otherLicencePhoto);
    const myIns = byNo(match.myInsurancePhoto);
    const otherIns = byNo(match.otherInsurancePhoto);
    const report = docs.find((d) => d.docType === 'police_report');

    if (myLic) {
      setField(caseFile, 'me.name', myLic.fields.name);
      setField(caseFile, 'me.licenceNumber', myLic.fields.licenceNumber);
      setField(caseFile, 'me.licenceExpiry', myLic.fields.licenceExpiry);
    }
    if (otherLic) {
      setField(caseFile, 'otherDriver.name', otherLic.fields.name);
      setField(caseFile, 'otherDriver.licenceNumber', otherLic.fields.licenceNumber);
      setField(caseFile, 'otherDriver.licenceExpiry', otherLic.fields.licenceExpiry);
    } else if (match.otherDriverNameFromReport) {
      setField(caseFile, 'otherDriver.name', match.otherDriverNameFromReport);
    }
    setField(caseFile, 'me.plate', match.myPlate || myIns?.fields.plate);
    setField(caseFile, 'otherDriver.plate', match.otherPlate || otherIns?.fields.plate);
    setField(caseFile, 'me.car', match.myCar);
    setField(caseFile, 'otherDriver.car', match.otherCar);
    if (myIns) {
      setField(caseFile, 'me.insurer', myIns.fields.insurer);
      setField(caseFile, 'me.policyNumber', myIns.fields.policyNumber);
      setField(caseFile, 'me.coverExpiry', myIns.fields.coverExpiry);
    }
    if (otherIns) {
      setField(caseFile, 'otherDriver.insurer', otherIns.fields.insurer);
      setField(caseFile, 'otherDriver.policyNumber', otherIns.fields.policyNumber);
      setField(caseFile, 'otherDriver.coverExpiry', otherIns.fields.coverExpiry);
    }
    if (report) {
      const f = report.fields;
      setField(caseFile, 'police.reportNumber', f.reportNumber);
      setField(caseFile, 'police.station', f.station);
      setField(caseFile, 'police.chargedDriver', f.chargedDriver);
      setField(caseFile, 'police.injuries', f.injuries);
      setField(caseFile, 'scene.date', f.accidentDate);
      setField(caseFile, 'scene.time', f.accidentTime);
      setField(caseFile, 'scene.location', f.place);
      setField(caseFile, 'scene.policeSummary', f.reportSummary);
    }
    caseFile.damage = docs.filter((d) => d.docType === 'damage' && d.fields.summary)
      .map((d) => ({ photoNo: d.photoNo, summary: d.fields.summary, vehicle: d.fields.vehicle || '' }));
    caseFile.quotations = docs.filter((d) => d.docType === 'quotation' && (d.fields.panelBeater || d.fields.amount))
      .map((d) => ({ photoNo: d.photoNo, panelBeater: d.fields.panelBeater || '', amount: d.fields.amount || '', plate: d.fields.plate || '' }));

    for (const reason of match.reasoning) await log('Case Agent', reason, 'done');
    if (!match.reasoning.length) await log('Case Agent', 'Filled in the claim details from the documents.', 'done');

    // Who pays? Decided from the police report, in code.
    caseFile.decisions = caseFile.decisions || {};
    if (!(caseFile.locked || []).includes('claimType')) {
      const charged = caseFile.police?.chargedDriver;
      if (charged && sameName(charged, caseFile.otherDriver?.name)) {
        caseFile.claimType = 'other_driver_insurer';
        caseFile.decisions.claimTypeReason = `The police charged ${charged}, the other driver, so the claim goes to the other driver's insurer.`;
      } else if (charged && sameName(charged, caseFile.me?.name)) {
        caseFile.claimType = 'own_insurer';
        caseFile.decisions.claimTypeReason = `The police report says you (${charged}) were charged, so the claim goes to your own insurer.`;
      } else {
        caseFile.claimType = 'own_insurer';
        caseFile.decisions.claimTypeReason = charged
          ? `The police charged ${charged}, but I couldn't match that name to a driver, so I chose your own insurer for now. Please check.`
          : 'No driver was charged (or the police report is not here yet), so the claim goes to your own insurer.';
      }
    }
    await log('Case Agent', caseFile.decisions.claimTypeReason || `Claim type: ${caseFile.claimType}.`, 'done');

    // 3. Quote Agent.
    const q = quoteAgent(caseFile.quotations);
    caseFile.decisions.chosenQuote = q.chosen;
    caseFile.decisions.quoteSummary = q.summary;
    if (q.summary) await log('Quote Agent', q.summary, 'done');
    for (const w of q.warnings) await log('Quote Agent', w, 'warn');

    // 4. Graph Agent: connected context from the Relate graph.
    caseFile.checklist = checklist(caseFile);
    caseFile.decisions.connections = await graphAgent(caseFile, log);

    // 5. Checker: what is missing, what doesn't add up.
    const issues = [...match.issues];
    const accident = parseDate(caseFile.scene?.date);
    const check = (who, label, value) => {
      const d = parseDate(value);
      if (accident && d && d < accident) issues.push(`${who} ${label} (${value}) expired before the accident date.`);
    };
    check('Your', 'licence', caseFile.me?.licenceExpiry);
    check('The other driver\'s', 'licence', caseFile.otherDriver?.licenceExpiry);
    check('Your', 'insurance cover', caseFile.me?.coverExpiry);
    check('The other driver\'s', 'insurance cover', caseFile.otherDriver?.coverExpiry);
    const myPlate = normPlate(caseFile.me?.plate);
    for (const quote of caseFile.quotations) {
      if (myPlate && quote.plate && normPlate(quote.plate) !== myPlate) {
        issues.push(`The quotation from ${quote.panelBeater || 'a panel beater'} is for ${quote.plate}, not your car (${caseFile.me.plate}).`);
      }
    }
    caseFile.decisions.issues = [...new Set(issues)];

    caseFile.checklist = checklist(caseFile);
    const missing = caseFile.checklist.filter((c) => !c.done).map((c) => c.item);
    await log('Checker', missing.length
      ? `${caseFile.checklist.length - missing.length} of ${caseFile.checklist.length} items done. Still missing: ${missing.join(', ')}.`
      : `All ${caseFile.checklist.length} required items are here.`, missing.length ? 'warn' : 'done');
    for (const issue of caseFile.decisions.issues) await log('Checker', issue, 'warn');

    // 6. Claim Agent.
    await log('Claim Agent', `Writing the accident description and the email to ${insurerName(caseFile)}…`, 'busy');
    const claim = await claimAgent(caseFile, missing, { onRetry: onRetry('Claim Agent') });
    caseFile.description = claim.description;
    caseFile.emailToInsurer = claim.emailToInsurer;
    caseFile.followUps = claim.followUps;
    await log('Claim Agent', 'Accident description and insurer email written.', 'done');
    if (claim.followUps.length) {
      await log('Claim Agent', `Drafted ${claim.followUps.length} message${claim.followUps.length === 1 ? '' : 's'} to help you get the missing item${claim.followUps.length === 1 ? '' : 's'}.`, 'done');
    }

    caseFile.status = caseFile.status === 'sent' ? 'sent' : missing.length ? 'in_progress' : 'ready';
    caseFile.agentStatus = 'done';
    await log('Orchestrator', missing.length
      ? 'Done for now. Add the missing photos and run the agents again, or check the claim pack.'
      : 'Done. Your claim pack is ready for you to check and approve.', missing.length ? 'warn' : 'final');
  } catch (error) {
    console.error(error);
    caseFile.agentStatus = 'error';
    await log('Orchestrator', 'Something went wrong while the agents were working. Press "Run the agents" to try again.', 'error');
  }
}
