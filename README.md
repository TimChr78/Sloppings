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
| `src/debug/` | Phase 0 debug view: PixiJS renderer with placeholder art, HTML HUD. |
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

Animation preview: open `/?rig` for every critter state side by side
(`&t=12` freezes time, `&dir=left` flips facing, `&rest` shows the rest pose
with joints labelled).
| `R` | restart |

## Game-logic rules of thumb

- Critter position is `(x, y)` = centre column, feet row; the body is the 24 rows above.
- Terrain is a material mask (`src/sim/materials.ts`); `orig` remembers what was solid at start so dug cuts can be drawn differently.
- All player input goes through `World.apply()`, which logs it. A log replays to the identical state (`tests/replay.test.ts`).
