# LetterSteward

A reference writing concierge for Dr. Lin. Add a learner's materials and your own notes, and LetterSteward prepares a private, de-identified writing brief. AI help is optional and shows exactly what it will send first.

Static site with no server, no build step and no account. Everything runs in the browser tab.

## How it works
1. **Start a letter.** Add documents (PDF, Word, text) or paste text, jot your own observations, and optionally name the letter's purpose. Notes alone are enough. Scanned PDFs without a text layer are flagged so you can paste the text instead.
2. **Writing brief.** Up to 5 points worth using, each labelled by source (*Your observation*, *Learner's account*, *Third-party feedback*), with Use in letter, Edit and Dismiss. "Make it personal" asks 2–3 rule-based questions; answers become your observations.
3. **Panels open from the brief**, each with Back to brief:
   - **Review privacy:** an *assisted privacy review*, not a guarantee. "Removed automatically" and "Please check" groups, one document at a time, Keep/Remove on any highlight, "Remove another word or phrase", and download of the scrubbed text. Strength and category controls sit under Advanced settings.
   - **Manage documents**
   - **Start writing:** a local editor with a suggested structure and your selected points. It never writes the letter for you.
   - **Ask AI to help (optional):** "Ask me better questions" (2–4 questions, one at a time, "I don't remember" is fine) or "Draft from my approved points" (one editable draft, a "Check these claims" list, and Make warmer / Make more concise / Strengthen the opening). Three-tone comparison, model, length and provider are under More options.

## Password and AI on Dr. Lin's account
The app opens only with a password Dr. Lin hands out. AI requests then go through `netlify/edge-functions/ai.js` (served at `/api/ai`), which holds the Claude key on the server, checks the password on every request, streams the answer back, and stores nothing. Set these in Netlify (Project configuration → Environment variables), then redeploy:
- `ANTHROPIC_API_KEY`: the Claude API key
- `LETTERSTEWARD_PASSWORDS`: one or more passwords separated by commas; remove one to revoke it

People can still use their own key (More options → Provider), or **Copy a prompt for your own AI**, which builds a scrubbed, ready-to-paste prompt and sends nothing. On `localhost` the lock is skipped for development (add `?lock` to test it).

## Header
Dr. Lin's standard header from app-skins (`public/app-header.js`, copied unedited): the avatar goes home, then New letter, Text size, **Download** (writing brief, scrubbed documents, my letter, install), **Share** (QR code and link) and **About** (privacy, help, and forgetting the password). `shell.js` connects Download and install to the app. `manifest.webmanifest` and `sw.js` make the app installable and usable offline. The service worker caches only the app's own files, never documents or letters.

## Privacy design
- Files are read and scrubbed in the browser and kept only in memory. Reloading the tab erases them.
- By default every learner detail is removed: the learner becomes `[name]`, and names, contacts, IDs, addresses, places, countries, nationalities, schools, hospitals, dates, titles, publications, gender, demographics, age, visa status, patient details and personal health disclosures become placeholders. The learner's name is found automatically if you leave it blank.
- Before anything is sent, a checkpoint shows exactly what will go: by default only your approved points and answers. Items can be edited or unticked. Full scrubbed documents are a separate explicit choice. File names are never sent. Unresolved high-risk findings block sending.
- The outgoing text is checked once more for the learner's name, emails, phone numbers, SSNs and record numbers. If any are found, nothing is sent.
- The prompt forbids invented anecdotes, rankings, quotes, numbers and research contributions, and never turns the learner's own claims into "I observed". What a provider retains is set by its policy, which the app links to. OpenAI requests use `store: false`.
- `_headers` sets a Content-Security-Policy that allows network connections only to `api.anthropic.com` and `api.openai.com`.
- The API key is kept in memory for the session. "Remember my key" is under More options.

## Scrubbing engine
`engine/detect.js` and `engine/lists.js` are ported from **linsapporganizer** (Residency Application Organizer). LetterSteward adds, in `engine/scrub.js`:
- **Patient details:** MRN, account, health plan and device numbers, room and bed numbers near clinical context, patient initials ("Mrs. K."), IP addresses
- **Unusual places and identity details:** squares, provinces and districts, nationalities and languages, "Saint …" institutions, and words with accents flagged for review
- **Personal health disclosures:** the learner's or a family member's diagnoses ("my father was diagnosed with stage III colon cancer", "I was diagnosed with dyslexia"), but not clinical discussion such as "patients with diabetes"
- Scrub levels, numbered placeholders shared across documents ([PERSON 2] is the same person everywhere), a local re-identification key, and an independent leak check

`engine/summarize.js` builds the summary and prompts. `engine/ai.js` builds the prompts and calls the providers.

## Develop
```
node tests/unit.js          # engine tests (no dependencies)
python3 -m http.server -d public   # then open http://localhost:8000
```
`samples/` holds fictional materials for trying the app: a CV and personal statement, an evaluation with patient details, and a statement with unusual places.

## Deploy
Netlify: build command blank, publish directory `public/` (see `netlify.toml`). Only `public/` is served; `netlify/edge-functions/ai.js` runs on the server.
