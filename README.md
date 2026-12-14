# Sage

Sage is a local Socratic learning app. Start with a question, explain your reasoning, and build a map of the concepts you need to understand it.

- **Hint** streams a clue beneath the question. Ask for another or revisit earlier hints without adding replies to your trail.
- **I’m stuck** opens one simpler question. A separate assessment can also identify a missing prerequisite from your answers. Return to the original question when you’re ready.
- **Split** puts the interactive map on the left and the lesson on the right. **Modal** centers the lesson over the map.
- The map shows reply counts. Removing a topic keeps its children and conversation data. Use Undo or Command Z outside a text field to restore it.

## Run locally

Use Node.js 22.13 or newer, npm, and the Codex CLI on your PATH. Sign in with `codex login` if needed.

```sh
npm ci
npm run dev
```

Open the local address printed in the terminal. Press Command K or Control K to switch explorations and Option N to start one. Sage remembers tabs, drafts and layout in this browser. You can paste or attach up to four PNG, JPEG or WebP images per answer, up to 8 MB each.

## Data and privacy

Sage is designed for one trusted user. It has no authentication. Keep the server private.

Learning history, hints, attachments and recent diagnostics are stored in `learning.sqlite`. Set `DATABASE_PATH` to choose another location. Use SQLite’s backup facility to save a consistent copy while the app is running. Keep databases, backups and exported reports outside version control.

Sage uses your signed-in Codex account and its usage limits. Generating responses sends the relevant prompts, recent history and attached images to OpenAI. An answer may use separate tutor and assessment requests. The tutor runs with a restricted process-local configuration that leaves your global Codex settings unchanged.

The stopwatch opens the response inspector. The last 100 diagnostics can include prompts, timings, model settings, image fingerprints and token counts. Treat exports as private.

## Checks

```sh
npm run typecheck
npm run build
node scripts/smoke.cjs
node scripts/streaming.cjs
node scripts/persistent-sessions.cjs
node scripts/answer-recovery.cjs
node scripts/images-and-explorations.cjs
node scripts/guide-buffer.mjs
node scripts/map-undo.mjs
```

The integration checks above use temporary databases and a simulated tutor by default. Set `SAGE_REAL_CODEX=1` for a signed-in streaming check. The standalone runtime and latency benchmarks use the real provider. Set `SAGE_BENCHMARK_MODEL` to pin a model for comparisons.
