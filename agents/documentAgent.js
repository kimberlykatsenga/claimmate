// Document Agent: looks at ONE photo, works out WHAT it is (licence, police report,
// quotation…) and copies out the details. The driver does not have to label anything.
// It never invents values: anything it can't read is left empty.
import { askGemini } from './gemini.js';

export const DOC_TYPES = {
  driver_licence: 'Driver\'s licence',
  number_plate: 'Number plate',
  police_report: 'Police report',
  insurance_disc: 'Insurance disc / certificate',
  damage: 'Damage photo',
  scene: 'Accident scene',
  quotation: 'Repair quotation',
  other: 'Something else',
};

const FIELD_HELP = {
  name: 'driver\'s licence: full name exactly as printed (surname first is fine)',
  licenceNumber: 'driver\'s licence: licence number',
  licenceExpiry: 'driver\'s licence: expiry date as printed',
  plate: 'number plate, insurance disc or quotation: the vehicle registration, e.g. AEZ 4821',
  insurer: 'insurance disc / certificate: insurance company name',
  policyNumber: 'insurance disc / certificate: policy or certificate number',
  coverExpiry: 'insurance disc / certificate: date the cover expires',
  reportNumber: 'police report: RRB or TAB number',
  station: 'police report: police station',
  accidentDate: 'police report: date of the accident as printed',
  accidentTime: 'police report: time of the accident',
  place: 'police report: place of the accident',
  vehicle1: 'police report: vehicle 1 line (plate, car, driver)',
  vehicle2: 'police report: vehicle 2 line (plate, car, driver)',
  chargedDriver: 'police report: name of the driver who was charged, if shown',
  injuries: 'police report: injuries, if shown',
  reportSummary: 'police report: the brief description, in one sentence',
  panelBeater: 'quotation: panel beater business name',
  amount: 'quotation: TOTAL amount with currency, e.g. US$1,250.00',
  vehicle: 'damage photo or quotation: make, model and colour of the car if visible',
  summary: 'damage or scene photo: one factual sentence (which parts are damaged and how badly; or what the scene shows)',
};

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    docType: { type: 'STRING', enum: Object.keys(DOC_TYPES) },
    fields: {
      type: 'OBJECT',
      properties: Object.fromEntries(Object.keys(FIELD_HELP).map((k) => [k, { type: 'STRING' }])),
    },
    confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
    problem: { type: 'STRING' },
  },
  required: ['docType', 'fields', 'confidence', 'problem'],
};

// Fields a claim really needs from each kind of document.
export const REQUIRED = {
  driver_licence: ['name', 'licenceNumber'],
  number_plate: ['plate'],
  police_report: ['reportNumber'],
  insurance_disc: ['insurer'],
  damage: ['summary'],
  scene: ['summary'],
  quotation: ['panelBeater', 'amount'],
  other: [],
};

export async function documentAgent(image, { onRetry } = {}) {
  const fieldList = Object.entries(FIELD_HELP).map(([k, v]) => `- ${k}: ${v}`).join('\n');
  const prompt = `You are the Document Agent in ClaimMate, a car-accident claim helper in Zimbabwe.
A driver has just uploaded this photo. Nobody told you what it is.

Step 1. Decide docType:
- driver_licence: a driver's licence card
- number_plate: a close photo of a car's number plate
- police_report: a Zimbabwe Republic Police (ZRP) accident report, RRB or TAB slip
- insurance_disc: an insurance disc, cover note or insurance certificate
- damage: a photo showing damage to a car
- scene: a wider photo of the accident scene / road
- quotation: a repair quotation from a panel beater
- other: anything else

Step 2. Fill ONLY the fields that belong to that docType (leave every other field as ""):
${fieldList}

Rules:
- Copy only what you can clearly see. NEVER guess or invent a value.
- If a field is blurry, cut off or missing, leave it "".
- "problem": one short plain-English sentence if the photo is blurry, cut off, too dark or not useful; otherwise "".
- confidence: how sure you are overall.`;

  try {
    const result = await askGemini({ prompt, images: [image], schema: SCHEMA, onRetry });
    const docType = DOC_TYPES[result.docType] ? result.docType : 'other';
    const fields = {};
    for (const key of Object.keys(FIELD_HELP)) {
      const value = String(result.fields?.[key] ?? '').trim();
      if (value) fields[key] = value;
    }
    const unreadable = (REQUIRED[docType] || []).filter((k) => !fields[k]);
    return {
      ok: true,
      docType,
      fields,
      unreadable,
      confidence: result.confidence || 'medium',
      problem: String(result.problem || '').trim(),
    };
  } catch (error) {
    console.warn('Document Agent could not read the photo:', error.message);
    return {
      ok: false,
      docType: 'other',
      fields: {},
      unreadable: [],
      confidence: 'low',
      problem: 'This photo could not be read right now. The agents will try it again next time you press "Run the agents".',
    };
  }
}
