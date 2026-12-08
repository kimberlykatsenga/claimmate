// Scene Agent: calm, step-by-step guidance for the driver at the accident scene.
import { askGemini } from './gemini.js';

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    steps: { type: 'ARRAY', items: { type: 'STRING' } },
    photosToTake: { type: 'ARRAY', items: { type: 'STRING' } },
    warnings: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['steps', 'photosToTake', 'warnings'],
};

const FALLBACK = {
  steps: [
    'Turn on your hazard lights and stay safe, away from moving traffic.',
    'Call the Zimbabwe Republic Police (995) and report the accident within 24 hours.',
    "Swap details with the other driver: name, phone, licence, number plate and insurer.",
    'Take photos of both cars, both number plates and the scene before anything is moved.',
    'Tell your insurer about the accident as soon as you can.',
  ],
  photosToTake: [
    'Wide shot of both cars and the road',
    'Both number plates, clearly visible',
    "Your licence and the other driver's licence",
    'Close-ups of all the damage',
  ],
  warnings: ["Don't admit fault or pay an admission of guilt fine before speaking to your insurer."],
};

export async function sceneAgent(scene = {}) {
  // Someone hurt: safety first, no AI needed.
  if (scene.anyoneHurt === true) {
    return {
      emergency: true,
      steps: [
        'Call 999 now (or 994 for an ambulance).',
        'Do not move an injured person unless they are in danger.',
        'Turn on your hazard lights and keep other people away from traffic.',
        'Come back to ClaimMate once everyone is safe.',
      ],
      photosToTake: [],
      warnings: [],
    };
  }

  const prompt = `You are the Scene Agent in ClaimMate, an app that helps drivers in Zimbabwe right after a car accident.
The driver may be shaken. Write short, calm, plain-English instructions (max 20 words each).

What the driver told us:
- Cars still where they stopped: ${scene.carsMoved ? 'no, the cars have been moved' : 'yes'}
- Police already called: ${scene.policeCalled ? 'yes' : 'no'}
- Other driver still at the scene: ${scene.otherDriverPresent ? 'yes' : 'no'}
- Place: ${scene.location || 'not given'}
- What happened: ${scene.whatHappened || 'not given'}

Rules:
- Zimbabwe context: Zimbabwe Republic Police (ZRP), police number 995, report the accident within 24 hours, a police report is needed for insurance claims.
- Tailor the steps to the answers above (e.g. if police not called, tell them to call; if the other driver left, tell them to note the number plate and report it).
- Give 4 to 6 steps in the order they should happen.
- Give 3 to 6 photos to take.
- Warnings: always include that they must not admit fault or pay an admission of guilt fine before speaking to their insurer. Add at most one other warning if it truly matters.
- Do not give legal advice or guess who was at fault.`;

  try {
    // Don't keep the driver waiting at the scene: if Gemini is slow or busy, use the ready-made steps.
    const tooSlow = new Promise((_, reject) => setTimeout(() => reject(new Error('Gemini took longer than 10 seconds')), 10000));
    const result = await Promise.race([askGemini({ prompt, schema: SCHEMA }), tooSlow]);
    return {
      emergency: false,
      steps: result.steps?.length ? result.steps : FALLBACK.steps,
      photosToTake: result.photosToTake?.length ? result.photosToTake : FALLBACK.photosToTake,
      warnings: result.warnings?.length ? result.warnings : FALLBACK.warnings,
    };
  } catch (error) {
    console.warn('Scene Agent fell back to default steps:', error.message);
    return { emergency: false, ...FALLBACK };
  }
}
