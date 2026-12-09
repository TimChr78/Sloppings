import './debug/style.css';
import { GameView } from './debug/game-view';
import { Hud } from './debug/hud';
import type { LevelDef, Replay } from './sim/level';
import { LEVELS, SOLUTIONS } from './sim/levels';

const view = await GameView.create(document.getElementById('game')!);

function start(level: LevelDef, replay?: Replay): void {
  void view.load(level, replay);
  const url = new URL(location.href);
  url.searchParams.set('level', level.id);
  history.replaceState(null, '', url);
}

const hud = new Hud(document.getElementById('hud')!, view, LEVELS, SOLUTIONS, start);
view.onChange = () => hud.update();

const wanted = new URL(location.href).searchParams.get('level');
start(LEVELS.find((l) => l.id === wanted) ?? LEVELS[0]);
