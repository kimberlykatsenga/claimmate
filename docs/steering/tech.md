# Tech stack

- Language: JavaScript (ES modules, `"type": "module"` in package.json)
- Runtime: Node.js (v24+ on the dev laptop)
- Backend: Express
- File uploads: multer (memory storage, images only, max 5 MB each)
- AI: Google Gemini via `@google/genai`, model `gemini-3.5-flash`
  - Use structured JSON output (responseMimeType "application/json" + a response schema)
    so every agent returns predictable JSON.
  - Images are sent as inline base64 parts.
- Secrets: `GEMINI_API_KEY` in `.env`, loaded with `dotenv`. Never sent to the browser.
- Frontend: plain HTML + CSS + vanilla JavaScript in `/public` (no framework, no build step).
  Mobile-first layout.
- Storage: in-memory Map of cases, also saved as JSON files in `/data` for the demo.
- PDF: the claim pack page uses a print stylesheet; the user saves it as PDF from the browser.
- Hosting: Render (free web service) from a public GitHub repo.

## Commands
- Install: `npm install`
- Run locally: `npm start` (runs `node server.js`), then open http://localhost:3000
- Test the AI key: `node test.js`

## Rules
- All Gemini calls happen on the server, never in the browser.
- Every agent call has a try/catch and returns a friendly error message.
- Credit all open-source libraries in README.md (hackathon rule).
- Use only fake sample data and fake documents in the demo.
