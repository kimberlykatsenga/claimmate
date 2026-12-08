// Claim Agent: writes the accident description, the email to the insurer, and short
// follow-up messages to get anything that is still missing.
// Whether the claim is "ready" is decided in code (orchestrator.js), never by the AI.
import { askGemini } from './gemini.js';

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    description: { type: 'STRING' },
    emailToInsurer: { type: 'STRING' },
    followUps: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { to: { type: 'STRING' }, why: { type: 'STRING' }, message: { type: 'STRING' } },
        required: ['to', 'why', 'message'],
      },
    },
  },
  required: ['description', 'emailToInsurer', 'followUps'],
};

export function insurerName(caseFile) {
  return caseFile.claimType === 'other_driver_insurer'
    ? (caseFile.otherDriver?.insurer || "the other driver's insurer")
    : (caseFile.me?.insurer || 'my insurer');
}

function fallback(caseFile, missing) {
  const s = caseFile.scene || {};
  return {
    description: s.policeSummary || s.whatHappened || 'Accident description not provided yet.',
    emailToInsurer: `Dear ${insurerName(caseFile)},\n\nPlease find attached the claim pack for case ${caseFile.caseId}.\n\nKind regards,\n${caseFile.me?.name || ''}`.trim(),
    followUps: missing.map((m) => ({ to: 'You', why: m, message: `Still needed for your claim: ${m}. Add a photo of it in ClaimMate.` })),
  };
}

export async function claimAgent(caseFile, missing, { onRetry } = {}) {
  const me = caseFile.me || {};
  const other = caseFile.otherDriver || {};
  const police = caseFile.police || {};
  const s = caseFile.scene || {};

  const facts = {
    caseId: caseFile.caseId,
    claimType: caseFile.claimType === 'other_driver_insurer' ? "claim against the other driver's insurer" : 'claim on my own insurance',
    insurer: insurerName(caseFile),
    when: [s.date, s.time].filter(Boolean).join(' '),
    where: s.location || '',
    driversOwnWords: s.whatHappened || '',
    policeReportSummary: s.policeSummary || '',
    me: { name: me.name, licenceNumber: me.licenceNumber, plate: me.plate, car: me.car, insurer: me.insurer, policyNumber: me.policyNumber },
    otherDriver: { name: other.name, licenceNumber: other.licenceNumber, plate: other.plate, car: other.car, insurer: other.insurer },
    police: { reportNumber: police.reportNumber, station: police.station, chargedDriver: police.chargedDriver },
    damage: (caseFile.damage || []).map((d) => d.summary).filter(Boolean),
    chosenQuotation: caseFile.decisions?.chosenQuote || null,
    insurerWillAssess: Boolean(caseFile.insurerAssessment),
    stillMissing: missing,
    // From the Relate graph: which photo proves which fact.
    evidence: (caseFile.decisions?.evidence || []).map((e) => ({ photo: e.photoNo, proves: e.proves })),
  };

  const prompt = `You are the Claim Agent in ClaimMate, which builds insurance claim packs for drivers in Zimbabwe.

Case facts (JSON):
${JSON.stringify(facts, null, 2)}

Write:
1. "description": a clear, factual accident description for the claim form, 3 to 5 sentences, first person ("I was driving..."). Use only the facts above (the police report summary is the best source). Don't guess speeds. Only say who was at fault if the police report shows who was charged.
2. "emailToInsurer": a short, polite email to ${facts.insurer} (under 160 words) saying the claim pack for case ${caseFile.caseId} is attached, with the date, place and police report number if known. If "evidence" has items, end with a short "Attached:" list, one line per photo, saying what it proves (e.g. "Photo 3: police report RRB 4417/26"). Sign off with the driver's name if known.
3. "followUps": one item for each thing in stillMissing (empty list if nothing is missing). "to" is who should receive it ("The other driver", "The police station", "A panel beater", or "You"). "why" is the missing item. "message" is a short, friendly WhatsApp/SMS message (under 50 words) the driver can send to get it. Use real names and numbers from the facts where you have them.

Plain English. No markdown.`;

  try {
    const r = await askGemini({ prompt, schema: SCHEMA, onRetry });
    const base = fallback(caseFile, missing);
    return {
      description: String(r.description || '').trim() || base.description,
      emailToInsurer: String(r.emailToInsurer || '').trim() || base.emailToInsurer,
      followUps: missing.length ? (r.followUps || []).slice(0, 6) : [],
    };
  } catch (error) {
    console.warn('Claim Agent used the simple version:', error.message);
    return fallback(caseFile, missing);
  }
}
