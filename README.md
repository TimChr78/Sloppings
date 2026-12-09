# Sloppings — Critter Explorer (working title)

A modern crowd-puzzle game: guide a troop of critters to the exit by giving
individual critters skills: climb, float, bomb, block, build, bash, mine, dig.

See [PLAN.md](PLAN.md) for the technology choice and roadmap, and
[ASSETS.md](ASSETS.md) for the art pipeline and asset requests.

## Quick start

```bash
npm install
npm run dev        # http://127.0.0.1:5173  (?level=forest-02 picks a level)
npm test           # game-logic, level and replay tests
npm run typecheck
npm run build      # production build in dist/
npm run smoke      # after build: headless Chromium plays a level (CHROME_PATH to override /usr/bin/chromium)
npm run solutions  # re-record level solutions from the scripted policies
```

## Layout

| Path | What |
| --- | --- |
| `src/sim/` | Deterministic game logic. No DOM, no `Math.random`, integer sim pixels, 40 ticks/s. |
| `src/debug/` | Game view: PixiJS renderer, HTML HUD, level select and results. |
| `src/editor/` | Level editor (`?edit`). |
| `levels/` | Level JSON plus `<id>.solution.json` replays; CI fails if a solution stops winning. |
| `scripts/` | Solution recorder and browser smoke test. |
| `tests/` | Vitest suites. |

## Controls (debug view)

| Input | Action |
| --- | --- |
| `1`–`8` / skill bar | select skill |
| click a critter | assign selected skill |
| drag / arrow keys / WASD | pan |
| mouse wheel | zoom |
| `Space` | pause |
| `F` | speed 1× / 2× / 4× |
| `+` / `-` | release rate |
| `N` twice | nuke |
| `R` | restart |

Animation preview: open `/?rig` for every critter state side by side
(`&t=12` freezes time, `&dir=left` flips facing, `&rest` shows the rest pose
with joints labelled).

## Level editor

Run `npm run dev` and open <http://127.0.0.1:5173/?edit> (or `?edit=forest-03` to open a level).

1. **Build**: draw terrain with the rectangle, ellipse and polygon tools in any material, or tick
   *Erase* to cut holes; later shapes cover earlier ones. Place the entrance, exit, water, fire,
   traps and decorations (they land on the ground under the click). The dashed frame is what a
   player first sees at 1080p; drag its edge to move it. With nothing selected, the right panel
   holds the level's settings and skills.
2. **Check**: the *Problems* list flags anything that would break the level; click one to select
   the culprit.
3. **Verify**: *▶ Play* (Ctrl+Enter) opens the level in the game in a second tab. Win it, and the
   run comes back as the level's solution. After every edit the editor replays the solution
   through the simulation and shows whether it still wins.
4. **Save** (Ctrl+S) writes `levels/<id>.json` and `<id>.solution.json`; commit both. The game
   lists the level on its next load. (A production build has no save endpoint: it downloads
   the files instead.)

Editing: drag to move, handles resize, arrows nudge (Shift: 16 px), `[`/`]` reorder shapes,
Ctrl+D duplicates, Delete removes, Ctrl+Z / Ctrl+Shift+Z undo and redo. Polygons: drag a point,
Alt-click deletes it, double-click an edge adds one. Snap to grid in the top bar (hold Alt to
place freely). Wheel zooms, Space-drag or right-drag pans, `F` fits the level. Work in progress
is kept in the browser, so a reload loses nothing.

## Game-logic rules of thumb

- Critter position is `(x, y)` = centre column, feet row; the body is the 24 rows above.
- Terrain is a material mask (`src/sim/materials.ts`); `orig` remembers what was solid at start so dug cuts can be drawn differently.
- All player input goes through `World.apply()`, which logs it. A log replays to the identical state (`tests/replay.test.ts`).
