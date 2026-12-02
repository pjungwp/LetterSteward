# LetterSteward

A reference writing concierge for Dr. Lin. Drop in a learner's personal statement, CV or anything else, scrub it of identifiers and PHI, get a rule-based summary with writing prompts, and, if you want, generate AI drafts in three tones to compare side by side.

Static site with no server, no build step and no account. Everything runs in the browser tab.

## How it works
1. **Upload.** Drop PDF, Word or text files, or paste text. The learner's name is optional and improves scrubbing.
2. **Scrubbed.** Everything potentially sensitive is removed by default. The learner always becomes `[name]`. Names, contacts, IDs, addresses, cities, states, countries, schools, hospitals, dates, titles, publications, gender, demographics, age, visa status, patient details and personal health disclosures are all removed. Click any highlight to keep or remove it.
3. **Summary & writing points.** Rule-based writing points from the learner's materials, general reference-letter prompts, and an at-a-glance count of CV sections.
4. **✨ AI assist (optional).** The AI first asks questions that draw out unique anecdotes and distinctive strengths, which you can answer. Then it writes drafts in Balanced, Enthusiastic or Neutral tone, side by side. Real names can be filled back in on this device only.

## Privacy design
- Files are read and scrubbed in the browser and kept only in memory. Reloading the tab erases them.
- Only scrubbed text leaves the browser (your answers to the AI's questions are scrubbed too, with the same numbering as the documents), and only to the provider you choose. File names are never sent, because they often contain the learner's name.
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
