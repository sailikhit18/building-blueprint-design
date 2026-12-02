# Blueprint Designer (Smart Building Blueprint)

Design a home floor plan in the browser. You can start from:
- a blank plot
- one of 13 conceptual template layouts
- a description of the home you want: the AI architect builds layouts from it, no template needed

Then edit rooms, walls, doors, windows and furniture. Second Opinion checks geometry, bedroom windows, door-swing clearance, and bathroom access. The repair engine can offer fixes for the six core geometry and access checks. You can also see the plan in 3D and get a rough cost.

## Run it
There is no build step.
- **Local demo:** run `npm start` and open http://localhost:4173. The service worker caches the site on the first visit. Use the same browser and address to reopen local plans offline. My workspace can import JSON backups and download plans as JSON, PNG, or PDF without signing in.
- **Full version (accounts, cloud saving, Qwen):** deploy to Vercel with Supabase. Follow **[DEPLOY.md](DEPLOY.md)** step by step.

## Backend
| Piece | What it does |
| --- | --- |
| Supabase Auth | Sign-up with email confirmation, log-in, log-out, password reset |
| `projects` table | Your floor plans, as JSON. Row-level security: each user sees only their own |
| `profiles` table | Name, created automatically at sign-up |
| `ai_usage` table + `use_qwen_quota()` | Daily AI allowance per user |
| `js/backend.js` | Connects the browser to Supabase. Projects are kept locally and synced; the newest copy wins; it works offline |
| `api/config.js` | Gives the browser the public settings (from Vercel environment variables) |
| `api/ai.js` | Qwen proxy: checks the login and the allowance, and keeps the key secret |
| `api/health.js` | Deployment check at `/api/health` |
| `supabase/migrations/…sql` | The database schema, policies and functions. Run it once in the Supabase SQL Editor |

Guests can still try everything. When they sign up, their guest design moves into their account.

## Files
| File | What it does |
| --- | --- |
| `js/app.js` | Accounts, guest mode, dashboard, requirements, blank-plan start, template page, home-page demo |
| `js/catalog.js` | Room types, **`ROOM_MINIMUMS`** (NBC 2016 minimum sizes), furniture, auto-furnish rules |
| `js/plan-core.js` | The plan engine: geometry, wall sections, doors/windows, the **six checks**, wall editing, the **repair engine** |
| `js/templates.js` | 13 template layouts as structured data, with fitting and ranking |
| `js/ai.js` | AI architect: requirement brief, layout search, chat commands, explanations, cost, the optional Qwen connection |
| `js/editor.js` | The editor page, including the error assistant |
| `js/view3d.js` | 3D view (canvas, no libraries) |
| `js/backend.js` | Supabase connection: accounts and cloud sync (inactive until configured) |
| `api/ai.js`, `api/config.js`, `api/health.js` | Vercel functions: Qwen proxy, public config, deployment check |
| `supabase/migrations/` | Database schema with row-level security |
| `tests/` | AI test set: `briefs.json` and `run-ai-tests.cjs` |

## The geometry model
- The plot is a grid. **1 cell = 2 ft × 2 ft = 4 sq ft.** The top of the plan is north.
- There is no road setting. **Setbacks** are empty margins along the north, south, east and west edges of the plot. They are shaded on the plan, and the AI keeps rooms out of them. Old projects that used front/back/left/right are converted automatically.
- Every room is a rectangle of whole cells. **Walls are room edges**, split into *sections* by what's on the other side: another room, or the outside. Outdoor spaces count as outside.
- Doors, archways, windows, the main entrance and garage doors are **openings** on a room's wall (`side`, `offset`, `width`). A door links two rooms when at least 2.5 ft of it lies on their shared wall.
- **Wall edits:** add, move or remove openings (always snapped onto a valid section); move a wall; shift a shared wall; split a room with a new wall; remove the wall between two rooms that line up exactly. Every room stays a rectangle.

## The six design checks
| | Check | How it's calculated |
| --- | --- | --- |
| A | Room sizes on the grid | Whole cells; `w × h cells × 4 = sq ft` for every room, shown live while you resize |
| B | No overlapping rooms | Every pair of rooms; reports the shared cells by column and row |
| C | Minimum room size | Area (`cells × 4`) **and** width (shorter side) compared with `ROOM_MINIMUMS` |
| D | Every room has a door | Door, main entrance, archway or garage door on the room's boundary (its own or a neighbour's). Windows don't count |
| E | Inside the plot | No cell outside the plot; reports how many cells are past which edge |
| F | Reachable from the entrance | A walk from the main entrance through doors and archways. Bedrooms and bathrooms are dead ends except for their en-suite or walk-in closet |

### Minimum sizes (check C)
`ROOM_MINIMUMS` in `js/catalog.js` uses the **National Building Code of India 2016** values. They are stored in metric as the code states them and converted to feet:

| Room | Minimum |
| --- | --- |
| Habitable room (bedrooms, living, dining, study, office…) | 9.5 m², 2.4 m wide |
| Kitchen | 5.0 m², 1.8 m wide |
| Bathroom | 1.8 m², 1.2 m wide |
| WC | 1.1 m², 0.9 m wide |
| Combined bath + WC | 2.8 m², 1.2 m wide |

Spaces the code doesn't size (laundry, garage, patio…) use app defaults marked "app default".

Not modelled:
- the code's 7.5 m² allowance for the second room of a two-room unit
- ceiling heights and ventilation areas
- state or city bye-laws that change these values

Check the document your course or authority uses. **Passing the six checks is not building-code, structural or professional approval of a plan.**

## How the AI works
**The rule:** the AI proposes, the engine decides. Language models understand requests well but get exact geometry wrong, so:

| Part | Done by |
| --- | --- |
| Understanding the request | AI (Qwen) when connected, otherwise the built-in parser. Both produce the same brief |
| Room list, sizes and placement | Plan engine |
| Doors, windows, reachability | Plan engine |
| The six checks | Plan engine, always |
| Choosing a fix | Engine candidates, plus AI ideas that the engine tests |
| Explaining errors | AI, or built-in text |

### Goal 1: build from the user's requirements (no templates)
1. **Brief.** The description becomes a structured brief:
   - plot size, bedrooms, bathrooms, garage, style and features
   - **adjacency wishes**, such as "office next to the entrance", "bedrooms away from the kitchen" or "laundry near the garage" ("quiet bedrooms" = away from the living room and kitchen)
   - setbacks

   With Qwen connected, the reply must follow a fixed JSON schema (`TASKS` in `api/ai.js`), and the browser validates it again.
2. **Room program.** The brief becomes a room list. Every default size meets the NBC minimum, and "nice to have" rooms are dropped first if the plot is small.
3. **Search.** For each of three styles (Classic, Open plan, Split bedrooms), the engine tries about 60 layouts: different room orders, three placement strategies and mirrored versions. It scores each layout:
   - all six checks must pass (hard rule)
   - fewer rooms dropped
   - more wishes met
   - fewer long, thin rooms

   If the best layout still fails a check, the repair loop fixes it.
4. **Why this layout.** Each option lists which wishes were met (✓) and which weren't (✗), with the reason.

### Goal 2: help the user fix every validation error
- **Repair candidates.** For each failing check, the engine proposes concrete edits:
  - move a room to free space, or trim an overlap
  - grow a room, shift a shared wall, or relocate the room to a larger spot
  - add a door to a hall or living space, or an outside door
  - move a room back inside the plot, or trim it to fit
  - place the main entrance

  Each edit is applied to a **copy** of the plan and all six checks are re-run. Only edits that remove problems **without creating new ones** are offered.
- **Fix options.** Each failing check shows up to three ranked options with their effect ("Fixes B, D, F · 6/6 afterwards"). Unsafe options are shown greyed out, with the reason.
- **Root cause.** "Start here: the Kitchen is behind checks B and F".
- **AI ideas** (with Qwen). The model suggests fixes as actions from a fixed list. The editor runs each idea on the plan, checks it, and puts the plan back; only ideas that help without side effects can be applied.
- **Fix all problems.** A repair loop applies the best safe fix, re-checks, and repeats. It then reports every change it made, plus plain advice for anything it couldn't fix. One Undo reverses everything.

### Chat
Qwen chooses **actions from a fixed schema**, such as `add_room`, `resize_room`, `move_room`, `add_opening` and `add_door_between`. This works like function calling. Each action becomes one of the editor's own commands. The result is checked by the plan engine; if it adds a problem, it is not applied, and you can choose "Apply the safe version" or "Apply anyway".

### Privacy and safety
- The API key stays on the server (`QWEN_API_KEY`). Never put it in the website code, HTML or localStorage.
- Only the typed text and room names, types and sizes are sent. No account, email or project ids.
- Replies are schema-checked and length-limited on the server and again in the browser.
- AI output is labelled "AI suggestion", "AI idea" or "AI explanation"; engine results are labelled separately.
- If the AI service is missing or fails, the built-in parser and commands are used.

## Connect Supabase and Qwen
See **[DEPLOY.md](DEPLOY.md)**. In short: run both SQL migrations in order in Supabase, import the repo into Vercel, and set `SUPABASE_URL`, `SUPABASE_ANON_KEY` , `QWEN_BASE_URL` and `QWEN_API_KEY`. Then open `/api/health` to check. No code changes are needed.

## Test the AI
```
node tests/run-ai-tests.cjs
```
This runs 20 sample briefs through the AI architect and 71 deliberately broken plans through the repair loop, then prints the results. Latest results: 60/60 layouts pass all six checks, 32/32 wishes met, and 71/71 broken plans fully repaired with no new problems.

*Early design guidance only. Cost figures use sample rates.*
