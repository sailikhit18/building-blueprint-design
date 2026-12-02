# Blueprint Designer – what was fixed

## v6 (29 Nov) – backend: Supabase + Vercel
- **Accounts:** sign-up with email confirmation, log-in, log-out and password reset through Supabase Auth. Guest designs move into the new account.
- **Cloud saving:** projects sync to the Supabase `projects` table. They're kept locally too, so the editor still works offline; the newest copy wins, and deletions sync. The editor shows "Saved to your account".
- **Database:** a migration with `profiles`, `projects` and `ai_usage`, plus row-level security on every table. It was tested on Postgres 16: users can't see, edit, delete or forge each other's data.
- **Gemini protected:** `api/ai.js` only answers signed-in users and enforces a daily allowance (`AI_DAILY_LIMIT`). The key stays on the server.
- **Zero-config deploy:** `/api/config` gives the browser its public settings from Vercel environment variables, `/api/health` checks the deployment, and `vercel.json` adds security headers.
- **DEPLOY.md:** a step-by-step guide for Supabase, Gemini, GitHub and Vercel.
- Without any configuration the app still runs entirely in the browser, as before.


## v5 (29 Nov) – NBC minimums, no road, AI that builds and repairs
- **Minimum sizes from NBC 2016.** Check C ("Minimum room size") now tests area **and** width. Habitable rooms need 9.5 m² and 2.4 m; kitchens 5.0 m² and 1.8 m; bathrooms 1.8 m²; WCs 1.1 m²; combined bath + WC 2.8 m². Values are stored in metric in `ROOM_MINIMUMS`. Every default room size now meets its minimum.
- **No road.** The road selector and road label are gone. Setbacks are north/south/east/west margins, and old projects are converted automatically.
- **AI builds from requirements:**
  - The brief now includes adjacency wishes ("office next to the entrance", "quiet bedrooms", "laundry near the garage").
  - Each style is the best of about 60 scored layouts.
  - Every option shows which wishes it met.
- **AI helps fix every error:**
  - A repair engine proposes edits, tests each on a copy, and only offers ones that create no new problems.
  - Each failing check shows ranked fix options, and the root cause is highlighted.
  - "Fix all problems" runs a repair loop and reports every change, plus advice for what's left.
  - With Gemini connected, AI repair ideas are tested the same way.
- **Gemini uses fixed JSON schemas** for the brief, chat actions, repair ideas and explanations. Chat actions work like function calling.
- **Test set:** `node tests/run-ai-tests.cjs` (20 briefs, 71 broken plans) prints the results.
- Added `package.json` (`"type": "module"`) so `api/ai.js` deploys on Vercel.


## v4 (29 Nov) – blank plans, template library, wall editing, six checks, safer AI
- **Start with a blank plan** from the requirements page or the template page. No template needed; the guest/account rules are unchanged.
- **13 template layouts** stored as structured data in `js/templates.js` (replacing the three hard-coded ones). They're ranked and filterable by your plot and rooms, open as editable rooms, doors and windows, and pass all six checks. Templates that don't fit the plot say what size they need.
- **Walls, doors and windows**: walls are split into sections ("8 ft → Kitchen", "6 ft → outside"). You can add, move (slider or drag on the plan), resize and remove openings, and they always snap onto a valid section. You can also move a wall, shift a shared wall, split a room with a new wall, and remove the wall between two rooms that line up.
- **Exactly six checks** (A–F) replace the eleven older ones. Setbacks, essential rooms, natural light, bathroom privacy and furniture fit are no longer checks. Setbacks still appear on the plot and are respected by the AI layouts.
  - A shows cells and area live while you resize.
  - C reads minimums from `ROOM_MINIMUMS` in `js/catalog.js`.
  - F won't count a path through another bedroom or bathroom.
- **AI edits are checked before they're kept.** If an edit would add a problem it isn't applied; you can apply the engine's safe version or apply it anyway. AI output and engine results are labelled separately, the AI endpoint receives only the text and room sizes, and replies are validated.
- The AI layout generator now opens outdoor spaces off a living space instead of a bedroom. AI-added rooms avoid blocking the main entrance and prefer a wall they can get a door through.
- New room types: "Studio living & sleeping" and "Courtyard". Old projects load as they are.


## Bugs
- Plot length was never read: `form.elements.length` is the number of form fields, not the "length" input, so the length was saved as NaN/null. Now uses `elements.namedItem("length")`; old saved data is repaired on load.
- Logging in without an account silently created one with no password, which then blocked the next login. Login now asks you to sign up.
- Passwords were stored as plain text in localStorage. They are now stored as a SHA-256 hash (still demo-only: no server).
- "Log out" didn't log you out, and app pages opened without logging in. There is now a session, a real logout, and app pages redirect to login and back.
- Choosing the same template twice overwrote the earlier project (projects were matched by title). Projects now have unique IDs.
- Rename dialog: "Cancel" did nothing when the name field was empty (required-field check). Fixed with `formnovalidate`.
- "Fix overlap" could move rooms outside the plot or onto other rooms. It now searches for free space.
- Templates were built for a ~40×60 ft plot; on small plots rooms spilled outside. Rooms are now placed inside the plot, and templates that don't fit are flagged.
- Room sizes could be set larger than the plot. Inputs are now limited to the plot size.
- Collapse palette, Door mode and the empty-plan hint used CSS classes that didn't exist.
- Dragging rooms on touch screens scrolled the page instead (`touch-action: none`).

## Fake data replaced with real data
- Dashboard: name, greeting by time of day, project count, validated count and room total come from your saved projects; project cards show a live mini plan; projects can be deleted.
- Header shows the logged-in user instead of "Alex Morgan"; footer year is automatic.

## Usability and accessibility
- Text was as small as 6–9px in many places; minimum is now 11px, mostly 12–14px.
- About 100 grey text colours raised to WCAG AA contrast (4.5:1).
- Rooms can be selected with Tab, moved with the arrow keys (Shift = 3 cells), deleted with Delete; Ctrl+Z / Ctrl+Y for undo and redo.
- Visible focus outlines, disabled states, ARIA roles on tabs and toggles, labelled form fields, reduced-motion support.
- The editor zooms to fit the plot on small screens.

## New features (28 Nov)
### 1. Guest mode – try it without signing up
- Requirements, templates, editor and dashboard all work without an account. A banner and a "Sign up to save" button explain that the design is kept in this browser only.
- Guests can keep one design. Starting a second one asks them to create a free account (or replace the guest design).
- On sign-up or log-in, the guest's designs move into their account automatically.
- Projects now belong to an owner, so after logging out you don't see the account's projects.

### 2. Playable demo on the home page
- The floor plan on the home page can be dragged (mouse, touch or arrow keys).
- A live status shows "Plan checks out" or "Two rooms overlap", and overlapping rooms turn red.
- "Reset" puts it back; "Open in editor" carries the layout into the real editor.
- "Free to try · No sign-up needed" under the main buttons.

## Editor upgrade and AI architect (28 Nov)

### Editor
- **A1 · Room types with styles:** 11 room categories and 41 international room styles (master bedroom, en-suite, galley/island kitchen, great room, home office, walk-in closet, mudroom, deck, double garage…). Each style has its own default size and minimum area/width.
- **A2 · Doors & windows on walls:** doors (with swing), windows, open archways, a main entrance and garage doors, placed on any wall with a position slider and width. New checks: main entrance, every room reachable, natural light, bathroom privacy.
- **A3 · Plot settings:** road side (N/E/S/W) with a compass, front/back/side setbacks drawn on the plan, plus plot area, built-up area, living area and plot coverage.
- **A4 · Furniture:** 31 pieces (beds, sofas, dining tables, kitchen units, bathroom fittings, desks, cars…), drag, nudge, rotate (R), duplicate; "Furnish" fills a room automatically; check that furniture fits.
- **A5 · Editing tools:** resize handles, rotate, duplicate (Ctrl+D), shift-click multi-select with align, alignment guides while dragging, lock, double-click to rename, select all (Ctrl+A).

### AI (built-in engine – works offline, no API key)
- **B1 · Describe it and the AI designs it** (also from the requirements page: "Design it with AI").
- **B2 · Three layout options** – Classic, Open plan, Split bedrooms – each scored against the design checks.
- **B3 · Chat to edit** – "add a study next to the living room", "make the kitchen bigger", "swap…", "furnish everything", with Undo on every change.
- **B4 · Ask AI why** on any failed check, with a specific suggested fix and "Fix all problems".
- **B6 · Rough build cost** – currency, finish quality and your own rate per sq ft, with a breakdown.
- **B8 · 3D view** – orbit, zoom, cutaway walls, furniture. "AI style render" works once an image AI service is connected.
- Optional: connect Google Gemini through `api/ai.js` (see README).

### Design checks (11)
(Replaced by the six checks A–F in v4.) R1 overlap · R2 inside plot · R3 setbacks · R4 room sizes · R5 room widths · R6 essential rooms · R7 main entrance · R8 reachable · R9 natural light · R10 bathroom privacy · R11 furniture fits
