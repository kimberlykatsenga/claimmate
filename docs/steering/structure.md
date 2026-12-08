# Project structure

```
claimmate/
├── docs/
│   ├── steering/          product.md, tech.md, structure.md
│   └── specs/             requirements.md, design.md, tasks.md
├── agents/
│   ├── gemini.js          shared Gemini client + helper askGemini(prompt, images, schema)
│   ├── sceneAgent.js      Scene Agent
│   ├── documentAgent.js   Document Agent
│   ├── claimAgent.js      Claim Agent
│   └── orchestrator.js    runs the agents in order and keeps the case file up to date
├── public/
│   ├── index.html         the single-page app (4 screens)
│   ├── style.css          mobile-first styles + print styles for the claim pack
│   └── app.js             screen switching, form handling, calls to the API
├── sample-data/           fake licences, fake police report, fake damage photos for the demo
├── data/                  saved case JSON files (git-ignored)
├── server.js              Express server and API routes
├── test.js                quick check that the Gemini key works
├── .env                   GEMINI_API_KEY (never committed)
├── .gitignore
├── package.json
└── README.md              setup, how it works, architecture, credits
```

## Naming
- Files: camelCase (`sceneAgent.js`).
- API routes start with `/api/`.
- One agent per file. Each agent exports one async function.
