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
1. **Deep dive: DONE 2026-11-28** → private page "Iron Log Playbook" https://claude.ai/artifact/36keR5pRiCfkkf1EJmrVoS. Proposal: replace the 5-day split with an A/B full-body rotation (A = Smith squat, incline+pulldown superset, leg curl/ext, lateral/fly, arms pair; B = DB RDL, Smith bench+single-arm cable row, leg press, lateral/weighted crunch, arms pair). MIN = first 5 slots × 2 sets (~30 min), FULL = 21–22 sets (~55 min). Tiered targets floor 4 / target 10 / plenty 15. Rest main 2:00, others 1:00. Proposed app changes: `pickDay` match by day name not program (A/B would otherwise collide), `fitToTime` trims sets before dropping exercises, tiered MUSCLES targets, streak min 2, superset slots, RIR targets, stall alert + stack-max tip in `suggestNext`. User answers (2026-11-29): no leg press, no seated leg curl, no injuries; trains 20–30 min × 3–5 days now, wants 45–60 min × 4–5; wants the app to calculate the workout (exercises/sets/reps) from minutes + weekly muscle needs.
   → **Planner design published 2026-11-29**: "Iron Log Planner" https://claude.ai/artifact/CfvUjMVeML39Nf8xQgmojr (Playbook updated: Bulgarian split squat for leg press, cable leg curl for seated leg curl; 12 weeks = Sun 29 Nov 2026 → Sat 20 Feb 2027, phases Habit/Extend/Full/Review on 21 Feb). Working prototype in `scripts/planner-proto/` (`node scripts/planner-proto/run.mjs`, untracked): floor/target/plenty tiers, per = sessionsLeft−1 buffer, half share if muscle had 4+ sets in last 2 days, main lift not repeated within 2 days (rotates to alternative), fill order 2 sets each → 3rd sets → toward plenty, anchors paired with small accessories, CAP 8 sets/muscle/session.
   → Rest sound: iPhone freezes the PWA off-screen (timer/beep/notify all page-side). Proposed v2.6.1: Vercel function waits ≤300 s then sends Web Push (VAPID keys in Vercel env, Supabase row for skip/±15 s); unverified whether iOS web-push plays sound — test first.
   → **Waiting on**: ankle strap at gym?, which device has the sound issue + iOS version, targets OK (arms lower)?, planned sessions = one number or ticked days?, build order (v2.6.1 push test → v2.7.0 planner), load fixed A/B routine now?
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
