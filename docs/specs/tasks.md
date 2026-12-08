# Tasks: ClaimMate

Deadline: Mon 7 Dec 2026, 10:30am IST = 7:00am Harare. Aim to submit Sunday night.

## Saturday (today)
- [x] 1. Project setup
  - [x] 1.1 Install packages, create .env and .gitignore
  - [x] 1.2 Test the Gemini key with test.js
  - [x] 1.3 Add `"start": "node server.js"` to package.json scripts
- [x] 2. Shared Gemini helper (`agents/gemini.js`)
  - [x] 2.1 `askGemini({ prompt, images, schema })` returns parsed JSON, retries once on bad JSON
- [x] 3. Server and case storage (`server.js`)
  - [x] 3.1 Express app, serves `/public`, JSON body, multer memory upload (images, 5 MB)
  - [x] 3.2 Case store: Map + save to `/data/<caseId>.json`
  - [x] 3.3 All API routes from design.md (agents can be stubs at first)
- [x] 4. Scene Agent + Start and Scene screens
  - [x] 4.1 `sceneAgent.js` with emergency shortcut (Req 1.3)
  - [x] 4.2 Screens 1 and 2 in index.html / app.js (designed in Google Stitch)
- [x] 5. Document Agent + Evidence screen
  - [x] 5.1 `documentAgent.js` with one schema per label (Req 2)
  - [x] 5.2 Screen 3: upload, label picker, editable fields, live checklist

## Sunday morning
- [x] 6. Claim Agent + Claim pack screen
  - [x] 6.1 `claimAgent.js` + code check that blocks "ready" when items are missing (Req 3.3)
  - [x] 6.2 Screen 4: claim type, full pack, print-to-PDF styles, simulated send
- [x] 7. Orchestrator ties everything together (`orchestrator.js`)
- [x] 8. Make fake demo documents in `/sample-data` (fake licences, fake police report, damage photos)

## Sunday afternoon
- [ ] 9. Test the 3 cases in design.md and fix bugs
- [ ] 10. README.md: what it does, setup, architecture diagram, how the agents work, credits
- [ ] 11. Push to a public GitHub repo (no .env!)
- [ ] 12. Deploy on Render, add GEMINI_API_KEY in Render's environment settings, test the live link

## Sunday evening
- [ ] 13. Record demo video (2–3 min): problem → scene → photos → missing items → claim pack
- [ ] 14. Write the Devpost submission (summary, architecture explanation, links) and SUBMIT
