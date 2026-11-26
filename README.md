# P10 · Which Block Is 34? – Wayfinding Prototype (INT335)

A small Python + HTML/CSS/JS prototype. A first-time visitor picks the gate they came from and the place they need to reach, and gets a printable, landmark-based route card plus a simple map.

## Run it

**Local Python server:**

```
python app.py
```

Open http://localhost:8000. No packages to install (standard library only). Python 3.8+.

**Static hosting / Netlify:**

The front end (`index.html`, `style.css`, `app.js`, `campus.json`, `netlify.toml`) also runs purely in the browser without `app.py` (automatically loading `campus.json` client-side when `/api/nodes` is unavailable), so you can deploy the `p10_wayfinder` folder directly to Netlify Drop or Git-backed Netlify hosting.

## Files

| File | Purpose |
|---|---|
| `app.py` | Server + shortest-route logic (Dijkstra) + logging |
| `campus.json` | 71 places (Blocks 1–38, 4 gates, 8 hostels, messes, food, medical, ATM, library, sports, etc.). **Placeholder layout: verify on foot** |
| `index.html`, `style.css`, `app.js` | Front end |
| `lookups.csv` | Auto-created: every route searched (what newcomers look for) |
| `feedback.csv` | Auto-created: your test sessions from the Observer panel |

## Before you present this (important)

1. **Replace the sample data.** Every node, distance and landmark in `campus.json` is a placeholder. Walk the real routes from each gate, note the landmarks first-timers actually use (from your shadowing and guard-question logs), and update the file. For each path you can write direction-specific wording with `text_ab` / `text_ba`.
2. **Research comes first.** This prototype is only worth marks if it answers something your interviews and observations found. Write down what it is testing (the MVP page).
3. **Test on paper first.** Print the route card (Print button) and test it with first-time navigators before tuning the screen version. P10 itself says signage may beat screens.
4. **Stay silent while testing.** Use the Observer panel for the timer and the four-box feedback matrix (liked / criticised / asked / new ideas). Use tester codes such as V1, never real names.
5. **Say you used AI** in the AI-use statement of your report (this code was drafted with Claude), and be ready to explain how it works at the viva.

## Where it fits in the course

- Prototype (Weeks 9–10) and CP5: main path = gate → block route card, testable with a stranger.
- Test (Weeks 11–12) and CP6: `feedback.csv` holds your sessions, issue severity and time-to-reach; make at least one change from feedback and re-test with 2+ users.

## What is new in this version (Version 2 — Revised from Round 1 Feedback)

- **Room-code search:** type timetable room codes such as `34-205` (or `B34-205`, `34-G04`) to match `Block 34, Floor 2, Room 205` with indoor floor guidance.
- **Bold left/right turn cues & landmarks:** every turn names the junction landmark and computes clear **Turn left / Bear left / Turn right / Bear right / Go straight** directions instead of generic wording.
- **Last-50m entrance notes:** the final step includes an entrance-side note (and room/floor guidance when searching a room code).
- **One-tap "I'm here now" location update:** tap `I'm here now · Set <destination> as my location` on the route card to switch your starting point immediately; facility chips dynamically label `from <current location>`.
- **Two-way Swap (including gates):** swap start and destination freely in both directions to route back to Main Gate (Gate 1) or Gates 2–4 without error.
- **Enlarged active map labels & A/B pins:** auto-fitted route view, collision-avoiding active labels with crisp halos, and **A** (start) / **B** (destination) map pins.
- **Coverage & shortcuts:** every block 1–38, 4 gates, 8 hostels, messes, Admin, Mall, ATM row, Medical, Library, Auditorium, Sports, Photocopy, Help desk, **Nearest finder**, **Browse all places**, and **Recent** shortcuts.

Real LPU block-by-block locations were not available online, so positions, distances and landmarks in `campus.json` are placeholders. Edit `campus.json` as you verify routes on foot; nothing else needs to change.
