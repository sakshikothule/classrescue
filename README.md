# ClassRescue
Gemini understands the message. A deterministic engine finds the fix and checks for clashes.

## Run
Node 22.13+: `npm install`, copy `.env.example` to `.env`, add your AI Studio key, `npm start`, open http://localhost:3000. Test with `npm test`.

## Deploy (Render)
Push to GitHub (`.env` is ignored) → New Web Service → Build `npm install`, Start `npm start` → add env var `GEMINI_API_KEY`.

## Assumptions
Any free teacher may substitute. A class may move to a later period, never earlier. Free resources are only those listed. State and history are saved in SQLite (classrescue.db). On free hosting the file can be lost on restart. There is no login, so anyone with the link can edit.
