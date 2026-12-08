# ClaimMate: Project Context

> Read this file first. It explains what ClaimMate is, what it is built with, how it looks, and where every file lives.
> Last updated: 7 December 2026.

---

## 1. Project overview

**ClaimMate** turns car-accident photos into a complete insurance claim pack. A team of AI agents does the work, and a **Relate by Neo4j** graph connects every claim together.

**The problem:** After a car accident in Zimbabwe, a driver has to collect licences, number plates, a police report (RRB/TAB number), insurance details and three repair quotations, fill in claim forms, and carry the papers to insurers. It is slow and stressful, and mistakes delay payment.

**What the driver does (only two things):**

1. Answer 2 safety questions and take photos. No labelling, no typing.
2. Check the finished claim pack and press **Approve**.

The AI agents do everything in between.

**Why a graph:** One claim on its own is just a form. Claims share things like the same other driver, the same car, the same panel beater or the same police station. With every claim in one connected graph, the agents can spot:

- the other driver or car turning up in earlier claims, and whether police charged them
- how often a panel beater quotes, and at what average price
- the same car and panel beater appearing together again and again
- the exact same photo file reused in another claim (SHA-256 fingerprint)
- facts in the claim that no photo proves
- which photo proves which fact (used for the "Attached:" list in the insurer email)

**Screens** (each is a `data-screen` in `public/index.html`):

| Screen | What happens |
|---|---|
| `home` | Greeting, list of claims, start a new claim |
| `questions` | 2 safety questions |
| `scene` | Calm step-by-step advice at the accident scene |
| `photos` | Upload or take photos (camera or files) |
| `agents` | "Agents at work": live log of what each agent is doing |
| `review` | Claim pack: details, quotations, insurer email, follow-up messages, **Connections** graph card, PDF, Approve |
| `help` | Emergency and call sheets |

There is also an optional intro video (`intro`) that can be skipped or replayed.

**Hackathon:** Built for the **Relate by Neo4j Hackathon 2026** (theme: *Context, Connected*). Started 5 December 2026. Deadline **Friday 11 December 2026** on Devpost.

**Golden rules:**

- Nothing is sent without the driver's approval. Sending is simulated in this demo.
- The AI never decides whether a claim is "ready". Code does.
- The AI never invents values. Anything it can't read stays empty.
- All sample documents and demo claims are **fake** and marked SPECIMEN. Insurer and panel beater names in them are invented.

---

## 2. Tech stack

| Part | What we use | What it does |
|---|---|---|
| Language | JavaScript (ES modules, `"type": "module"`) | The only coding language |
| Runtime | Node.js 20 or newer | Runs the server |
| Server | Express 5 (`server.js`) | Serves the page and the API |
| Photo upload | Multer | Receives photos (images only, max 5 MB each) |
| AI | Google Gemini via `@google/genai` | Reads photos, matches documents, writes the claim |
| AI models | `gemini-3.5-flash`, back-up `gemini-3.5-flash-lite` | Back-up is used for a minute after a rate-limit error |
| Graph database | Relate by Neo4j (`@relate/relate`) | Embedded graph database (no server), one file, queried with Cypher |
| Secrets | `dotenv` + `.env` | Holds `GEMINI_API_KEY`. **Never commit `.env`** |
| Front end | Plain HTML + vanilla JavaScript (`public/`) | Single-page app, mobile-first, no framework |
| Styling | Tailwind CSS 3 (+ forms and container-queries plugins) | Built into `public/tailwind.css` |
| PDF | jsPDF (`public/vendor/jspdf.umd.min.js`) | Builds the claim pack PDF in the browser |
| Graph picture | Hand-drawn SVG | Draws the Connections card |
| UI design | Google Stitch | Screen designs saved in `stitch/` |
| Hosting | Render (Docker, free plan) | Public live link. Free plan resets claims and graph on restart |
| Code | GitHub `kimberlykatsenga/claimmate` | Public repo |

**The agents** (run in this order by `agents/orchestrator.js`):

| # | Agent | File | What it does | AI or code? |
|---|---|---|---|---|
| – | Scene Agent | `sceneAgent.js` | Calm advice at the scene (call ZRP 995, don't admit fault…) | Gemini, with safe fallback steps |
| 1 | Document Agent | `documentAgent.js` | Works out what each photo is (licence, plate, police report, insurance disc, damage, scene, quotation) and copies the details | Gemini vision |
| 2 | Case Agent | `caseAgent.js` | Works out who is who: which licence, plate and insurance disc belong to the driver and which to the other driver | Gemini; code only accepts values that really appear in the documents |
| 3 | Quote Agent | `quoteAgent.js` | Compares quotations, picks the lowest fair one, flags outliers and mixed currencies (US$, ZiG, ZAR) | Plain code (money must be exact) |
| 4 | Graph Agent | `graphAgent.js` | Writes the claim into the Relate graph, then runs Cypher queries for connections | Relate + Cypher, plain code |
| 5 | Checker | inside `orchestrator.js` | Checks the 6 required items, expired licences/insurance, wrong-car quotations, which insurer to claim from | Plain code |
| 6 | Claim Agent | `claimAgent.js` | Writes the accident description, the insurer email (with the evidence list) and WhatsApp follow-up messages | Gemini |

**Shared helpers:**

- `agents/gemini.js`: one Gemini client plus `askGemini()`. It handles JSON schemas, retries, pacing (`GEMINI_RPM`, default 12 a minute) and the back-up model.
- `agents/graph.js`: opens the Relate graph, the graph model, uniqueness constraints, demo history, and all Cypher queries.

**Graph model** (`agents/graph.js`):

```
(:Case)-[:CLAIMANT]->(:Person)                 the driver using the app
(:Case)-[:OTHER_PARTY]->(:Person)              the other driver
(:Person)-[:DROVE {caseId}]->(:Vehicle)
(:Case)-[:INVOLVES {role: "mine"|"other"}]->(:Vehicle)
(:Vehicle)-[:INSURED_BY {caseId, policyNumber}]->(:Insurer)
(:Case)-[:REPORTED_IN]->(:PoliceReport)-[:FILED_AT]->(:Station)
(:PoliceReport)-[:CHARGED]->(:Person)
(:Case)-[:HAS_QUOTE]->(:Quote)-[:FROM]->(:PanelBeater)
(:Quote)-[:FOR_VEHICLE]->(:Vehicle)
(:Case)-[:HAS_PHOTO]->(:Photo {docType, hash})-[:PROVES]->(Person | Vehicle | PoliceReport | Quote)
```

People are matched by licence number (or by name if there is no licence), vehicles by number plate, and insurers, stations and panel beaters by name.

**API routes** (`server.js`):

| Method | Route | What it does |
|---|---|---|
| GET | `/` | The app page |
| POST | `/api/cases` | Start a new claim |
| GET | `/api/cases` | List claims |
| GET | `/api/cases/:id` | Get one claim |
| GET | `/api/cases/:id/graph` | This claim's nodes, links and findings |
| GET | `/api/graph` | Graph totals |
| POST | `/api/cases/:id/photos` | Upload photos |
| GET | `/api/cases/:id/photos/:photoId` | Get one photo |
| POST | `/api/cases/:id/run` | Run the agents |
| POST | `/api/cases/:id/approve` | Driver approves the claim |

**Settings** (`.env`, see `.env.example`):

```
GEMINI_API_KEY=your_key_here          # required
GEMINI_MODEL=gemini-3.5-flash         # optional
RELATE_PATH=data/claimmate-graph.rl   # optional
CLAIMMATE_DEMO_HISTORY=off            # optional: turn off the 3 fake DEMO- claims
```

**Commands:**

| Command | What it does |
|---|---|
| `npm install` | Install packages |
| `npm start` | Run the app, then open http://localhost:3000 |
| `npm test` | Check the Relate graph with sample data (no Gemini key needed) |
| `npm run build:css` | Rebuild `public/tailwind.css` after changing styles |
| `node test.js` | Check that the Gemini key works |

---

## 3. Design system

Full details are in `stitch/stitch_claimmate_insurance_claim_assistant/claimmate_design_system.md`, and all tokens are in `tailwind.config.cjs`.

**Style:** Dark navy glassmorphism. A deep navy background with a soft neon-pear glow, and frosted-glass cards (10–15% ghost-white fill, backdrop blur, 20% ghost-white border). Calm, trustworthy and mobile-first, for a driver who has just had an accident.

### Colours

| Name | Hex | Use it for |
|---|---|---|
| Navy (background) | `#092742` | Page background; text on neon pear buttons |
| Ghost white | `#FEFFFA` | Main text, glass card fill and borders |
| Neon pear | `#D2FA00` | **Only** the main button on each screen, progress bars, active icons, glow, success ticks |
| Orange (warning) | `#FF8A3D` | Scene safety warnings, missing-evidence reminders |
| Red (emergency) | `#FF4D5E` | **Only** the "Emergency help" button |
| Surface low | `#0F3150` | Slightly raised areas |
| Surface | `#163D61` | Cards and containers |
| Surface high | `#1E4B73` | Higher containers |
| Outline | `#748FA9` | Borders |
| Outline variant | `#2B5175` | Soft dividers |

### Fonts

| Font | Use |
|---|---|
| **Alata** | Headings (`display-lg` 36px, `headline-lg` 26px, `headline-md` 22px) |
| **Lato** | Body text, buttons, labels (`body-lg` 16px, `body-md` 14px, `label-*` bold) |
| **Spline Sans Mono** | Claim numbers (`CM-0001`), licence numbers, number plates (`AEZ 4821`) |

Icons: Material Symbols.

### Spacing, shapes and motion

- Built for a **390px** phone screen, with **20px** page margins and 16–24px gaps between cards.
- Spacing tokens: `gutter-xs` 4px, `gutter-sm` 8px, `gutter-md` 12px, `gutter-lg` 16px, `gutter-xl` 24px, `section` 32px, `page-margin` 20px.
- Corners: cards `rounded-xl` (20px), buttons and inputs `rounded-lg`, badges `rounded-full` pills.
- Big tap targets: `min-h-12` to `min-h-14`, for one-handed use.
- Motion is gentle: taps 120ms ease-out, screens slide in over 220ms. Nothing bounces or loops.
- Depth comes from colour layers and thin outlines, not heavy shadows.

### Writing rules

- Calm, plain words, like a helpful friend: "Take a photo of their licence", not "Upload driver credentials".
- Sentence case everywhere.
- **One main action per screen.**
- Use local context: Zimbabwean places, plates like `AEZ 4821`, and USD.

---

## 4. File structure

```
claimmate/
├── server.js                 # Express server and all API routes
├── package.json              # Packages and scripts (start, test, build:css)
├── package-lock.json         # Exact package versions (don't edit by hand)
├── .env                      # SECRET Gemini key. Never commit
├── .env.example              # Template for .env (safe to commit)
├── .gitignore                # Keeps .env, data, uploads, .bak files out of GitHub
├── README.md                 # Project write-up for judges, how to run, credits
├── LICENSE                   # MIT licence
├── Dockerfile                # Container for Render (Debian trixie, needed by Relate)
├── .dockerignore
├── render.yaml               # Render deploy settings (Blueprint)
├── tailwind.config.cjs       # Design tokens: colours, fonts, spacing, corners, motion
├── tailwind.src.css          # Tailwind input file
├── test.js                   # Quick Gemini key check
├── context.md                # This file
│
├── agents/
│   ├── orchestrator.js       # Runs all agents in order + the Checker + activity log
│   ├── gemini.js             # Shared Gemini client: schemas, retries, pacing, back-up model
│   ├── graph.js              # Relate graph: model, constraints, demo history, Cypher queries
│   ├── sceneAgent.js         # Advice at the scene
│   ├── documentAgent.js      # Reads each photo
│   ├── caseAgent.js          # Works out who is who
│   ├── quoteAgent.js         # Compares quotations (plain code)
│   ├── graphAgent.js         # Adds claim to graph, finds connections
│   └── claimAgent.js         # Writes description, insurer email, follow-ups
│
├── public/                   # Everything the browser loads
│   ├── index.html            # The single page with all screens
│   ├── app.js                # Screen switching, uploads, agents log, review, graph card, PDF
│   ├── tailwind.css          # Built CSS (don't edit: run npm run build:css)
│   ├── splash.css / splash.js / splash-preview.html   # Old splash (not used)
│   ├── images/               # car-front.jpg, car-top.jpg
│   └── vendor/
│       └── jspdf.umd.min.js  # PDF library
│
├── scripts/
│   └── graph-check.js        # npm test: checks the graph with sample data
│
├── docs/
│   ├── steering/             # product.md, tech.md, structure.md
│   └── specs/                # requirements.md, design.md, tasks.md
│
├── sample-data/              # 8 FAKE test photos (SPECIMEN)
│   ├── licence-mine.jpg, licence-other-driver.jpg
│   ├── insurance-disc-mine.jpg, insurance-disc-other-driver.jpg
│   ├── police-report.jpg
│   └── quotation-1.jpg, quotation-2.jpg, quotation-3.jpg
│
├── data/                     # Created while running (git-ignored)
│   ├── CM-YYYYMMDD-000N.json # Saved claims
│   ├── claimmate-graph.rl    # The Relate graph file
│   └── uploads/              # Uploaded photos, one folder per claim
│
├── stitch/                   # Google Stitch screen designs + design system
│   └── stitch_claimmate_insurance_claim_assistant/
│       ├── claimmate_design_system.md
│       └── home_dashboard/, questions/, at_the_scene/, evidence/, claim_pack/, splash/ …
│
├── _to_delete/               # Old files waiting to be deleted (git-ignored)
└── node_modules/             # Installed packages (git-ignored)
```

**Backup files:** the `*.bak` files (e.g. `app.before-pdf.js.bak`, `server.before-bg.js.bak`) are old copies kept before big changes. They are git-ignored and can be deleted once everything works.

> Note: `docs/steering/structure.md` and `docs/steering/tech.md` are older and don't yet list the Case, Quote and Graph agents, Relate, or Tailwind. This file is the up-to-date version.

---

## 5. Credits

- **Relate by Neo4j**: claim graph, Cypher queries, transactions, uniqueness constraints
- **Google Gemini**: reading, matching and writing agents
- **Google Stitch**: UI design
- **Claude (Anthropic)**: coding assistant
- Intro video: Google's AI video tools (Veo)
- Open-source: Express, Multer, dotenv, jsPDF, Tailwind CSS (+ forms, container-queries)
- Icons: Material Symbols. Fonts: Alata, Lato, Spline Sans Mono (Google Fonts)
