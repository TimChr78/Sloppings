import './debug/style.css';
import type { LevelDef, Replay } from './sim/level';
import { Progress } from './sim/progress';

async function bootGame(): Promise<void> {
  // Levels are imported here, not at the top: the editor page must not depend on the level
  // files, or saving one would hot-reload it.
  const [{ GameView }, { Hud, DEV_TOOLS }, { LEVELS, SOLUTIONS }] = await Promise.all([import('./debug/game-view'), import('./debug/hud'), import('./sim/levels')]);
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
  const progress = new Progress(
    LEVELS.map((l) => l.id),
    storage,
  );
  const hud = new Hud(document.getElementById('hud')!, view, LEVELS, SOLUTIONS, progress, start);
  view.onChange = () => hud.update();
  // Dev hook for scripted checks (scripts drive the page through it).
  if (DEV_TOOLS) Object.assign(window, { critter: { view, hud, progress } });
  // A ?level= link goes straight into that level; otherwise the level select opens over the
  // level the player is up to.
  const wanted = LEVELS.find((l) => l.id === new URL(location.href).searchParams.get('level'));
  await start(wanted ?? LEVELS.find((l) => l.id === progress.resume()) ?? LEVELS[0]);
  if (!wanted) hud.openMenu();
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
