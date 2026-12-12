# CodeZero development record

JeevanPath uses Frigga CodeZero (VS Code) to implement exactly four backend features. Everything else is
implemented by Claude. This folder holds the **genuine** record of each CodeZero activity - fill it in from
what actually happened. Never paste invented output.

| ID | Feature | Size | Stage | Record |
|---|---|---|---|---|
| CZ-1 | Geospatial ambulance discovery and ranking | Major | 2 | [CZ-1-ambulance-matching.md](CZ-1-ambulance-matching.md) |
| CZ-3 | Emergency request validation and error handling | Smaller | 3 | [CZ-3-request-validation.md](CZ-3-request-validation.md) |
| CZ-4 | Emergency status history and timeline API | Smaller | 4 | [CZ-4-status-timeline.md](CZ-4-status-timeline.md) |
| CZ-2 | Hospital suitability and matching engine | Major | 5 | [CZ-2-hospital-matching.md](CZ-2-hospital-matching.md) |

Execution order is CZ-1 -> CZ-3 -> CZ-4 -> CZ-2 because hospital matching runs only after the driver accepts,
which is a CZ-4 status transition.

## Process for every activity

1. **Before**: make a snapshot of the server code (the folder is not a Git repository; node_modules is skipped):
   `powershell -NoProfile -Command "Compress-Archive -Path server\src, server\scripts, server\tests, server\package.json, server\vitest.config.js -DestinationPath E:\Harshi\jeevanpath-before-CZ-n.zip"`
   (run from E:\Harshi\JeevanPath in cmd or PowerShell; replace n with the activity number).
2. Run all tests: `npm test` -> all must pass before CodeZero starts.
3. Open the project in VS Code, open CodeZero, let it index the repository.
4. Use **Planned** mode with a coding agent. Paste the prompt from the record file.
5. Review the plan: approve it **only** if it creates/edits just the files listed in the prompt.
6. Let it implement. Take screenshots of: the plan, the list of changed files, and each diff.
7. Run `npm test` yourself and save the output.
8. Share with Claude: the plan, CodeZero's final report, the list of changed files, and the test output.
9. Claude reviews the code; you fill in the record together with what really happened.

## Evidence checklist per activity

- [ ] Prompt used (exact text, already in the record file)
- [ ] Screenshot: CodeZero plan
- [ ] Screenshot: changed files / diffs
- [ ] CodeZero final report (copied text)
- [ ] Test output after CodeZero (copied text)
- [ ] Notes on your own inspection and any changes you made
- [ ] Claude's review findings and how they were resolved
