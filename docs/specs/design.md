# Design: ClaimMate

## Overview
One web app (frontend + backend in the same Node project). The browser shows 4 screens.
The server holds the case file and calls three Gemini-powered agents through an orchestrator.

## Architecture

```mermaid
flowchart LR
  U[Driver's phone browser] -->|answers, photos| S[Express server]
  S --> O[Orchestrator]
  O --> A1[Scene Agent]
  O --> A2[Document Agent]
  O --> A3[Claim Agent]
  A1 & A2 & A3 -->|JSON| O
  O --> C[(Case file: memory + /data/*.json)]
  O -->|claim pack| S --> U
  A1 & A2 & A3 -.-> G[Gemini 3.5 Flash]
```

## The case file (shared memory between agents)

```json
{
  "caseId": "CM-20261205-0001",
  "createdAt": "ISO date",
  "claimType": "own_insurer | other_driver_insurer",
  "scene": { "anyoneHurt": false, "carsMoved": false, "policeCalled": true,
             "otherDriverPresent": true, "location": "", "dateTime": "", "whatHappened": "" },
  "me": { "name": "", "licenceNumber": "", "licenceExpiry": "", "plate": "", "insurer": "", "policyNumber": "" },
  "otherDriver": { "name": "", "licenceNumber": "", "plate": "", "insurer": "", "phone": "" },
  "police": { "reportNumber": "", "station": "", "chargedDriver": "" },
  "damage": [ { "vehicle": "mine | other", "summary": "" } ],
  "quotations": [ { "panelBeater": "", "amount": "" } ],
  "photos": [ { "id": "", "label": "", "status": "read | unreadable" } ],
  "checklist": [ { "item": "", "done": false } ],
  "description": "",
  "status": "in_progress | ready"
}
```

## Agents

### 1. Scene Agent (`agents/sceneAgent.js`)
- Input: `scene` answers.
- Output JSON: `{ "emergency": bool, "steps": [string], "photosToTake": [string], "warnings": [string] }`
- Rules in the prompt: Zimbabwe context (ZRP, report within 24 hours, don't admit fault,
  don't pay an admission of guilt fine before speaking to the insurer), short plain sentences.
- If `anyoneHurt` is true, the server returns emergency info without waiting for the AI.

### 2. Document Agent (`agents/documentAgent.js`)
- Input: one image + its label.
- Output JSON depends on the label, e.g. licence →
  `{ "fields": { "name": "", "licenceNumber": "", "expiry": "" }, "unreadable": [string], "confidence": "high|medium|low" }`
- Never invents values: unknown = empty string + listed in `unreadable`.

### 3. Claim Agent (`agents/claimAgent.js`)
- Input: the whole case file.
- Output JSON: `{ "checklist": [{ "item": "", "done": bool }], "missing": [string],
  "description": "", "ready": bool, "emailToInsurer": "" }`
- `ready` is double-checked in code: the server sets ready = false if any required item is missing,
  whatever the AI says.

### Orchestrator (`agents/orchestrator.js`)
- `startCase(sceneAnswers)` → creates case, runs Scene Agent.
- `addPhoto(caseId, image, label)` → runs Document Agent, merges fields into the case, re-runs a quick
  completeness check (code only, no AI).
- `buildClaim(caseId, edits)` → saves user corrections, runs Claim Agent, saves case.

## API

| Method | Route | What it does |
|---|---|---|
| POST | `/api/cases` | start a case (body: scene answers) → case + scene steps |
| POST | `/api/cases/:id/photos` | upload one photo (multipart: `photo`, `label`) → extracted fields |
| PATCH | `/api/cases/:id` | save user corrections / claim type |
| POST | `/api/cases/:id/claim` | run Claim Agent → checklist, description, ready |
| GET | `/api/cases/:id` | get the case file |
| POST | `/api/cases/:id/send` | simulated send → confirmation |

## Screens (frontend)
1. **Start** – big button "I've had an accident", 4 yes/no questions, place + time, what happened.
2. **At the scene** – Scene Agent checklist, warnings, list of photos to take.
3. **Evidence** – upload photo + choose label; each result shows editable fields and a
   ✅ / ⬜ checklist at the top.
4. **Claim pack** – choose claim type, see description and full pack, buttons:
   "Save as PDF" and "Send to insurer (demo)".

Look: mobile-first, one column, large buttons, calm blue/white colours, progress bar 1-2-3-4.

## Error handling
- AI or network fails → friendly message "Something went wrong, please try again" + Retry button.
- Photo too large / not an image → clear message before upload.
- Every agent output is checked against the expected JSON shape; bad output → retry once.

## Testing (for the demo)
- Use the fake documents in `/sample-data`.
- Test 3 cases: everything complete; police report missing; blurry licence photo.
