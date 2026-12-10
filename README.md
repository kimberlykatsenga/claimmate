# ClaimMate: from car crash to insurance claim, done by AI agents, connected by a graph

Built for the **Relate by Neo4j Hackathon 2026** (theme: *Context, Connected*).
Started on 5 December 2026, inside the contest period.

**▶ Demo video (1 min 27 s):** https://youtu.be/GnOQ0lo_AlY  
**Live app:** https://claimmate-fd5i.onrender.com (free hosting: the first visit can take up to a minute to wake up; tap *Try with sample photos*)

After a car accident in Zimbabwe, a driver has to collect licences, number plates, a police
report (RRB/TAB number), insurance details and three repair quotations, then fill in claim
forms and carry papers to insurers. It is slow and stressful, and mistakes delay payment.

**With ClaimMate the driver only does two things:**
1. Answer 2 safety questions and take photos (no labelling, no typing).
2. Check the finished claim pack and press **Approve**.

A team of AI agents does everything in between. A **Relate** graph gives them connected
context that a single claim on its own cannot show.

## Why a graph?

One claim on its own is just a form. But claims share things: the same other driver, the
same car, the same panel beater, the same police station. When every claim is stored in
one connected graph, the agents can see:

- **Repeat other drivers and cars**: "The other driver appears in 2 earlier claims, and the
  police charged them in both." That supports the driver's claim.
- **Panel beater history**: how often a panel beater quotes and at what average price.
- **Patterns insurers check**: the same car and the same panel beater turning up together
  again and again.
- **Reused photos**: the exact same photo file (SHA-256 fingerprint) used in another claim.
- **Evidence gaps**: facts in the claim that no photo proves (typed in by hand).
- **Evidence index**: which photo proves which fact. The Claim Agent uses this to write the
  "Attached:" list in the email to the insurer.

## How Relate is used

[Relate](https://relatedb.ai) is Neo4j's open-source embedded graph database. It runs inside
the Node.js server (`@relate/relate`), stores everything in one file
(`data/claimmate-graph.rl`), and is queried with Cypher. No database server to run.

**Relate mode: single file.** The saved graph is committed at `data/claimmate-graph.rl` (26 nodes, 41 links: the three fake DEMO claims), so judges can open it straight away. The app opens this same file when it starts and adds each new claim to it. A single file fits ClaimMate because the graph is the claim history itself: it must survive restarts, and one file is easy to ship, back up and inspect, with no database server to run.

**Graph model** (`agents/graph.js`):

```
(:Case)-[:CLAIMANT]->(:Person)              the driver using the app
(:Case)-[:OTHER_PARTY]->(:Person)           the other driver
(:Person)-[:DROVE {caseId}]->(:Vehicle)
(:Case)-[:INVOLVES {role: "mine"|"other"}]->(:Vehicle)
(:Vehicle)-[:INSURED_BY {caseId, policyNumber}]->(:Insurer)
(:Case)-[:REPORTED_IN]->(:PoliceReport)-[:FILED_AT]->(:Station)
(:PoliceReport)-[:CHARGED]->(:Person)
(:Case)-[:HAS_QUOTE]->(:Quote)-[:FROM]->(:PanelBeater)
(:Quote)-[:FOR_VEHICLE]->(:Vehicle)
(:Case)-[:HAS_PHOTO]->(:Photo {docType, hash})-[:PROVES]->(Person | Vehicle | PoliceReport | Quote)
```

People are matched across claims by licence number (or by name when there is no licence,
and the finding then says so). Vehicles by number plate. Insurers, stations and panel
beaters by name. Uniqueness constraints keep each one a single node.

**Example query** (the "repeat other driver" check):

```cypher
MATCH (c:Case {id: $caseId})-[:OTHER_PARTY]->(p:Person)<-[:CLAIMANT|OTHER_PARTY]-(k:Case)
WHERE k.id <> $caseId
OPTIONAL MATCH (k)-[:REPORTED_IN]->(:PoliceReport)-[ch:CHARGED]->(p)
RETURN p.name AS name, collect(DISTINCT k.id) AS cases, count(DISTINCT ch) AS charged
```

**Where it shows up in the app**
- "Agents at work" screen: a new **Graph Agent** writes what it found into the live log.
- Claim pack screen: a **Connections** card draws this claim's part of the graph and lists
  the findings.
- `GET /api/cases/:id/graph` returns the nodes, links and findings. `GET /api/graph` gives
  totals.

**Demo history.** So judges can see cross-claim links straight away, the graph starts with
three FAKE earlier claims (IDs start with `DEMO-`). Two of them involve the same other
driver and car as the sample police report. Turn them off with
`CLAIMMATE_DEMO_HISTORY=off`.

## The agents

| Agent | What it does | How |
|---|---|---|
| **Scene Agent** | Calm, step-by-step advice at the accident scene (call ZRP 995, don't admit fault…) | Gemini, structured output, safe fallback steps |
| **Document Agent** | Works out *what* each photo is (licence, plate, police report, insurance disc, damage, quotation) and copies the details | Gemini vision, JSON schema, never invents values |
| **Case Agent** | Works out *who is who*: which licence, plate and insurance disc belong to the driver and which to the other driver | Gemini reasoning; code only accepts values that really appear in the documents |
| **Quote Agent** | Compares repair quotations, recommends the lowest fair one, flags outliers and mixed currencies | Plain code (money decisions must be exact) |
| **Graph Agent** | Writes the claim into the Relate graph, then runs Cypher queries for connected context (see above) | Relate + Cypher, plain code |
| **Checker** | Checks the 6 required items, expired licences/insurance, quotations for the wrong car, and which insurer to claim from | Plain code (the AI never decides "ready") |
| **Claim Agent** | Writes the accident description, the email to the insurer (with the evidence list from the graph), and WhatsApp messages to get anything still missing | Gemini, structured output |

An **orchestrator** runs the agents in order in the background and writes every action to an
activity log that the app shows live.

### Reliability
- Every Gemini call uses a JSON response schema, with retries and a back-up model.
- If Gemini fails, each agent has a safe fallback. If Relate cannot start, the app still
  works and the Graph Agent says it skipped.
- Graph updates for a claim run in one transaction, and re-running the agents rebuilds that
  claim's part of the graph, so old facts never linger.
- On start, the server rebuilds the graph from the saved claims.
- Values the driver edits by hand are "locked" so later agent runs don't overwrite them.
- Nothing is sent without the driver's approval. Sending is simulated in this demo.

## Run it

You need **Node.js 20 or newer** on Windows x64, macOS, or Linux (x64 or arm64, glibc 2.39+,
e.g. Ubuntu 24.04).

```bash
git clone https://github.com/kimberlykatsenga/claimmate.git
cd claimmate
npm install
cp .env.example .env        # Windows: copy .env.example .env
# open .env and put your own Gemini API key after GEMINI_API_KEY=
npm start
```
Open http://localhost:3000

**Check the graph without a Gemini key:** `npm test` builds a throw-away Relate graph with
the demo history and a claim made from the sample documents, and prints what the Graph
Agent finds.

**Try the full app** with the fake documents in `sample-data/` (all marked SPECIMEN): start a
claim, upload all 8 photos, press "Let the agents work", then open the claim pack and
scroll to **Connections**.

### AI model and API key
ClaimMate uses **Google Gemini** (`gemini-3.5-flash`, back-up `gemini-3.5-flash-lite`) through
`@google/genai`. Judges enter their own key in the `.env` file (`GEMINI_API_KEY`). A free key
from Google AI Studio works. No key is committed to this repository.

### Deploy (Render)
The repo includes a `Dockerfile` (Debian trixie, because Relate needs glibc 2.39+) and a
`render.yaml`. On Render: New → Blueprint → pick this repo → set `GEMINI_API_KEY`. The free
plan has no permanent disk, so claims and the graph reset when the service restarts.

## Tech
Node.js + Express, **Relate by Neo4j** (`@relate/relate`, embedded graph database, Cypher),
Multer (photo upload), Google Gemini (`@google/genai`), Tailwind CSS, jsPDF, plain
JavaScript front end with a hand-drawn SVG graph view.

## Tools and credits
- **Relate by Neo4j**: claim graph, Cypher queries, transactions, uniqueness constraints
- **Google Gemini**: document reading, matching and writing agents
- **Google Stitch**: UI design
- **Claude (Anthropic)**: coding assistant during development
- Intro video made with Google's AI video tools (Veo)
- Open-source libraries: Express, Multer, dotenv, jsPDF, Tailwind CSS (+ forms and container-queries plugins)
- Icons: Material Symbols; fonts: Alata, Lato and Spline Sans Mono (Google Fonts)
- All sample documents and demo-history claims are fake. Insurer and panel beater names in
  them are invented.

## Privacy note
In this demo every claim on one server shares one graph. In real use, the graph would sit
with an insurer or assessor, and the cross-claim checks would only be shown to them.

General guidance only, not legal advice.
