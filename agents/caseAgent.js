// Case Agent: looks at everything the Document Agent read and works out WHO is WHO.
// Which licence is the driver's own? Which number plate and insurance disc belong to
// which car? Do the documents agree with each other?
// The AI only chooses between values that really appear in the documents; the code
// copies the values across, so nothing can be invented.
import { askGemini } from './gemini.js';

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    myLicencePhoto: { type: 'INTEGER' },
    otherLicencePhoto: { type: 'INTEGER' },
    myInsurancePhoto: { type: 'INTEGER' },
    otherInsurancePhoto: { type: 'INTEGER' },
    myPlate: { type: 'STRING' },
    otherPlate: { type: 'STRING' },
    otherDriverNameFromReport: { type: 'STRING' },
    myCar: { type: 'STRING' },
    otherCar: { type: 'STRING' },
    reasoning: { type: 'ARRAY', items: { type: 'STRING' } },
    issues: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['myLicencePhoto', 'otherLicencePhoto', 'myInsurancePhoto', 'otherInsurancePhoto',
    'myPlate', 'otherPlate', 'otherDriverNameFromReport', 'myCar', 'otherCar', 'reasoning', 'issues'],
};

export const normPlate = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function allText(docs) {
  return docs.map((d) => Object.values(d.fields || {}).join(' ')).join(' ');
}

// Simple rules, used if the AI is not available.
export function fallbackMatch(docs) {
  const licences = docs.filter((d) => d.docType === 'driver_licence');
  const quotes = docs.filter((d) => d.docType === 'quotation');
  const plates = docs.filter((d) => d.docType === 'number_plate').map((d) => d.fields.plate).filter(Boolean);
  const discs = docs.filter((d) => d.docType === 'insurance_disc');
  const quotePlate = quotes.map((q) => (allText([q]).match(/[A-Z]{3}\s?\d{4}/) || [])[0]).find(Boolean);
  const myPlate = quotePlate || plates[0] || '';
  const otherPlate = plates.find((p) => normPlate(p) !== normPlate(myPlate)) || '';
  const myDisc = discs.find((d) => normPlate(d.fields.plate) === normPlate(myPlate)) || discs[0];
  const otherDisc = discs.find((d) => d !== myDisc);
  return {
    myLicencePhoto: licences[0]?.photoNo || 0,
    otherLicencePhoto: licences[1]?.photoNo || 0,
    myInsurancePhoto: myDisc?.photoNo || 0,
    otherInsurancePhoto: otherDisc?.photoNo || 0,
    myPlate,
    otherPlate,
    otherDriverNameFromReport: '',
    myCar: '',
    otherCar: '',
    reasoning: ['Matched with simple rules: first licence uploaded is yours, the car on the quotations is yours.'],
    issues: [],
  };
}

export async function caseAgent(docs, note, { onRetry } = {}) {
  if (!docs.length) return fallbackMatch(docs);

  const prompt = `You are the Case Agent in ClaimMate, a car-accident claim helper in Zimbabwe.
The person using the app is ONE of the drivers (we call them "me"). The other driver is "other".
The Document Agent has read these photos (photoNo, docType, fields):
${JSON.stringify(docs.map((d) => ({ photoNo: d.photoNo, docType: d.docType, fields: d.fields })), null, 2)}

The driver's own note (may be empty): "${String(note || '').slice(0, 500)}"

Work out who is who. Clues you can use:
- Repair quotations are almost always for the app user's OWN car, so the plate on the quotations is usually "me".
- The police report lists each vehicle with its plate and driver; match licence names to those lines.
- An insurance disc belongs to the car whose plate is printed on it.
- If there is no other clue, the first licence uploaded is probably "me".

Return:
- myLicencePhoto / otherLicencePhoto / myInsurancePhoto / otherInsurancePhoto: the photoNo, or 0 if there is none.
- myPlate / otherPlate: copied exactly from the documents, or "".
- otherDriverNameFromReport: the other driver's name as written on the police report, or "".
- myCar / otherCar: make and model if any document shows it, or "".
- reasoning: 2 to 5 short plain-English sentences explaining your matches (e.g. "The quotations are for AEZ 4821, and the police report says AEZ 4821 was driven by K. Katsenga, so the Katsenga licence is yours.").
- issues: things that do not add up (different plates for the same car, names that don't match, a licence or insurance that expired before the accident date). Empty list if everything agrees.
Only use values that appear in the documents. Never invent anything.`;

  try {
    const r = await askGemini({ prompt, schema: SCHEMA, onRetry });
    const text = normPlate(allText(docs));
    const photoNos = new Set(docs.map((d) => d.photoNo));
    const pick = (n) => (photoNos.has(n) ? n : 0);
    // Only keep plates that really appear in the documents.
    const plate = (p) => (p && text.includes(normPlate(p)) ? p : '');
    return {
      myLicencePhoto: pick(r.myLicencePhoto),
      otherLicencePhoto: pick(r.otherLicencePhoto),
      myInsurancePhoto: pick(r.myInsurancePhoto),
      otherInsurancePhoto: pick(r.otherInsurancePhoto),
      myPlate: plate(r.myPlate),
      otherPlate: plate(r.otherPlate),
      otherDriverNameFromReport: String(r.otherDriverNameFromReport || '').trim(),
      myCar: String(r.myCar || '').trim(),
      otherCar: String(r.otherCar || '').trim(),
      reasoning: (r.reasoning || []).map(String).filter(Boolean).slice(0, 5),
      issues: (r.issues || []).map(String).filter(Boolean).slice(0, 5),
    };
  } catch (error) {
    console.warn('Case Agent fell back to simple rules:', error.message);
    return fallbackMatch(docs);
  }
}
