# Iron Log — handoff (updated 2026-11-28)

Workout logger: phone PWA (Vercel, auto-deploys from `main`) + Windows desktop (Electron) from one Vite + vanilla JS codebase. Data in the shared Supabase project "lifelog" (`jpsisvaprkrcyvwnmasb`), tables `iron_sessions` (row per session) and per-user jsonb blobs `iron_prefs` / `iron_bwlog` / `iron_checkins` / `iron_exerciselib`. README.md explains the architecture. `legacy/` is v1, ignore.

## Status
- **v2.6.0 pushed 2026-11-25** (phone live). Desktop not released since v2.4.0: run `npm run release` (needs `gh` logged in; asks nothing, publishes a public GitHub release, so confirm with the user first).
- v2.5.0: "How long do you have?" popup (`timeSheet()` in `src/main.js`) on every Start button: picks the routine day missed longest (`pickDay`), trims to time (`fitToTime`), ease-back after 4+ days off (`easeBack`/`applyEaseBack`: -1 set, never below 2, note "~10% / ~20% lighter", notes only, no auto weight change, user's choice), full-body mix at <= 30 min (`quickFullBody` = `holidaySession` without finisher), "I'm sick today" / "Mark day off" (`prefs.offDays`, counted in `weekStreak`).
- v2.6.0: Claude access, same model as Coin (`src/claudeAccess.js`, SQL in `CLAUDE_SQL` there). Helper account reads sessions/prefs/bw/check-ins; inside an edit window writes **only** sessions and the routine (routine via `iron_set_routine` function). `iron_delegate_log` + Undo in Settings. No suggest/approve queue (user's choice).
- **Not done yet (user):** run the SQL (Settings → Claude access → Copy SQL), connect the Coin helper email, run `node scripts/save-session.js` → `.iron-session.json` (gitignored; none on this PC as of 2026-11-28). Nothing has been tested against the live database.

## Claude's side
`node scripts/iron-claude.js status | export [--from] [--out] | sessions [--from --to] | session <id> | put-session <file> | delete-session <id> | routine [--out] | set-routine <file>`. Start with `status`. If editing is off, ask the user to open a window. Never ask for or accept passwords.

## Next steps (agreed order)
1. **Deep dive (requested 2026-11-28, suggested Opus 5.5 / high, not started):** explain the app's current exercise rules and logic (MUSCLES weekly min/optimal in `src/model.js`, primary 1 set / secondary ½, rep ranges + anchors in `prescription()` `src/planner.js`, rest timers, `suggestNext` double progression, `fitToTime`/`exercisesThatFit`, `minutesPerSet`, ease-back, catch-up ranking in `src/catchup.js`) with scientific backing, then give a **clear goal + standard session** for an irregular, time-constrained schedule (fixed minimum and full version, weekly targets, progression). Publish as a private Artifact page + short chat summary. End with suggestions/questions.
2. Once helper access works: re-run the audit on data after 2026-10-15 (sick ~5 days mid-Nov) and apply the routine changes.

## Audit (2026-11-25, HEVY export to 2026-10-15)
8-week avg sets/wk: Back 10.4, Biceps 8.4, Forearms 7.1, Triceps 6.2, Shoulders 6.1, Core 6, **Chest 4.3, Quads 1.4, Hamstrings 0.1, Glutes 0.1**. Legs day = 15-20 min, mostly leg extension. Stalls: Smith bench 60x6 since Aug, Smith incline 55x3-4 then 52.5x6. Seated cable row stuck at 34 kg (likely stack max) for 40 reps; decline crunch 0x40. Push days 80-124 min for ~15 sets; avg 10 working sets/session, ~49 min. Progressing: lat pulldown 32→50, lateral raise 7.5→10, close-grip 40→47.5. Arms day is the most consistent.
Proposed (user agreed, not applied): real Wed legs (Smith squat 3x6-10, DB RDL 3x8-12, leg curl 3x10-15, leg ext 2x12), RDL/back ext on Tue pull, 2nd chest exercise Sun (fly/pec deck) + Thu (chest press), heavier row variation or tempo instead of 34x40, weighted crunches 10-20, double progression (incline restart 50x8, flat 57.5), use rest timers on push day, eat ~200-300 kcal surplus + 1.6-2.2 g/kg protein.

## Gotchas
- Files mix CRLF/LF; multi-line string replacements in scripts must try both. No Python on this PC; use Node for scripted edits.
- `npm test` = node --test (23 tests). `npm run build` works now that `npm install` was run.
- Bump `version` in package.json on every change (shown in the app).
- Prefs blob writes are merge ops replayed on the freshest copy; Claude's routine change survives unless the user edits the routine from a stale device; "Load Claude's changes" / reopen refreshes.

## Working preferences
Suggest a model + effort after each new request and wait for "go" ("เน" on Thai layout). Windows; PowerShell/Git Bash. Ask before push/release.
