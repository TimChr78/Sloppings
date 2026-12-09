import './debug/style.css';
import type { LevelDef, Replay } from './sim/level';
import { Progress } from './sim/progress';
import { makeReplay } from './sim/replay';
import type { World } from './sim/world';

async function bootGame(): Promise<void> {
  // Levels are imported here, not at the top: the editor page must not depend on the level
  // files, or saving one would hot-reload it.
  const [{ GameView }, { Hud, DEV_TOOLS }, bundled] = await Promise.all([import('./debug/game-view'), import('./debug/hud'), import('./sim/levels')]);
  // ?play=draft: a play-test from the editor, which handed the level over in localStorage.
  const playtest = new URL(location.href).searchParams.get('play') === 'draft' ? await import('./editor/verify') : null;
  let LEVELS = bundled.LEVELS;
  let SOLUTIONS = bundled.SOLUTIONS;
  if (playtest) {
    const msg = JSON.parse(localStorage.getItem(playtest.PLAYTEST_KEY) ?? 'null') as import('./editor/verify').PlaytestMessage | null;
    if (!msg) {
      document.body.textContent = 'Nothing to play-test: open the editor (?edit) and press Play.';
      return;
    }
    LEVELS = [msg.level];
    SOLUTIONS = {};
    document.title = `Play-test: ${msg.level.name}`;
  }
  const view = await GameView.create(document.getElementById('game')!);
  // iOS Safari zooms the page on pinch even over the canvas; the game handles pinch itself.
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  function start(level: LevelDef, replay?: Replay): Promise<void> {
    const url = new URL(location.href);
    url.searchParams.set('level', level.id);
    history.replaceState(null, '', url);
    return view.load(level, replay);
  }

  let storage: Storage | null = null;
  try {
    storage = window.localStorage;
  } catch {
    // Storage blocked (private mode, sandboxed frame): progress lasts for the session.
  }
  // A play-test doesn't touch the player's progress.
  const progress = new Progress(
    LEVELS.map((l) => l.id),
    playtest ? null : storage,
  );
  const hud = new Hud(document.getElementById('hud')!, view, LEVELS, SOLUTIONS, progress, start);
  let reported: World | null = null;
  view.onChange = () => {
    // A play-test win goes back to the editor as the level's solution (before the HUD shows the result).
    const w = view.world;
    if (playtest && w?.result?.won && !view.playback && reported !== w) {
      reported = w;
      const msg = { id: w.level.id, replay: makeReplay(w.level, w.log), at: Date.now() };
      localStorage.setItem(playtest.SOLUTION_KEY, JSON.stringify(msg));
      hud.resultNote = 'Solution sent to the editor: the level is verified.';
    } else if (!w?.result) hud.resultNote = '';
    hud.update();
  };
  // Dev hook for scripted checks (scripts drive the page through it).
  if (DEV_TOOLS) Object.assign(window, { critter: { view, hud, progress } });
  // A ?level= link goes straight into that level; otherwise the level select opens over the
  // level the player is up to.
  const wanted = LEVELS.find((l) => l.id === new URL(location.href).searchParams.get('level'));
  await start(wanted ?? LEVELS.find((l) => l.id === progress.resume()) ?? LEVELS[0]);
  if (!wanted && !playtest) hud.openMenu();
}

if (new URL(location.href).searchParams.has('edit')) {
  const { bootEditor } = await import('./editor/editor');
  const root = document.createElement('div');
  root.id = 'editor';
  document.body.appendChild(root);
  await bootEditor(root);
} else if (new URL(location.href).searchParams.has('rig')) {
  const { rigPreview } = await import('./debug/rig-preview');
  await rigPreview(document.getElementById('game')!);
} else {
  await bootGame();
}
