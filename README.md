# LetterSteward

A reference writing concierge for Dr. Lin. Drop in a learner's personal statement, CV or anything else, scrub it of identifiers and PHI, get a rule-based summary with writing prompts, and, if you want, generate AI drafts in three tones to compare side by side.

Static site with no server, no build step and no account. Everything runs in the browser tab.

## How it works
1. **Learner & documents.** Paste text or drop PDF, Word (.docx) or .txt files. Enter the learner's name and nicknames so they are always removed. Pick the type of writing (reference letter, residency letter, narrative evaluation, award nomination, scholarship or admission, employment reference, custom) and add your own observations.
2. **Scrub & review.** Choose a level (*Identifiers only*, *Standard*, *Maximum*) or fine-tune categories. Click any highlight to keep or remove it, or select text to remove it everywhere. An independent leak check scans the finished text.
3. **Summary & prompts.** Themes with evidence, measurable accomplishments, leadership roles, CV sections, quotable lines, an outline for the chosen writing type, writing prompts and a tone phrase bank. Download it to write by hand. No AI is used in this step.
4. **AI drafts (optional).** Claude or ChatGPT, using your own API key. A warning and a four-item confirmation (PHI, HIPAA, FERPA, provider retention) come before anything is sent. Drafts come back as *Standard balanced positive*, *Enthusiastically positive* and *Cautiously neutral*, side by side. Real names can be filled back in on your device only.

## Privacy design
- Files are read and scrubbed in the browser and kept only in memory. Reloading the tab erases them.
- Only the scrubbed text shown in "Preview exactly what will be sent" leaves the browser, and only to the provider you choose. File names are never sent, because they often contain the learner's name.
- Before sending, the outgoing text is checked again for the learner's name, emails, phone numbers, SSNs and record numbers. If any are found, nothing is sent.
- The model is told to keep placeholders, not to infer identities, not to repeat sensitive details, and not to retain or reuse the content. Actual retention depends on the provider's API policy. OpenAI requests use `store: false`.
- `_headers` sets a Content-Security-Policy that allows network connections only to `api.anthropic.com` and `api.openai.com`.
- The API key is kept in memory unless you tick "Remember", which stores it in this browser's localStorage.

## Scrubbing engine
`engine/detect.js` and `engine/lists.js` are ported from **linsapporganizer** (Residency Application Organizer). LetterSteward adds, in `engine/scrub.js`:
- **Patient details:** MRN, account, health plan and device numbers, room and bed numbers near clinical context, patient initials ("Mrs. K."), IP addresses
- **Personal health disclosures:** the learner's or a family member's diagnoses ("my father was diagnosed with stage III colon cancer", "I was diagnosed with dyslexia"), but not clinical discussion such as "patients with diabetes"
- Scrub levels, numbered placeholders shared across documents ([PERSON 2] is the same person everywhere), a local re-identification key, and an independent leak check

`engine/summarize.js` builds the summary and prompts. `engine/ai.js` builds the prompts and calls the providers.

## Develop
```
node tests/unit.js          # engine tests (no dependencies)
python3 -m http.server      # then open http://localhost:8000
```
`samples/` holds a fictional learner for trying the app.

## Deploy
Netlify: build command blank, publish directory `/` (see `netlify.toml`).
