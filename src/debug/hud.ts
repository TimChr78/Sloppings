import { TICK_RATE } from '../sim/constants';
import { SKILLS, type LevelDef, type Replay, type Skill } from '../sim/level';
import { makeReplay } from '../sim/replay';
import type { GameView, Speed } from './game-view';

const LABELS: Record<Skill, string> = {
  climber: 'Climber',
  floater: 'Floater',
  bomber: 'Bomber',
  blocker: 'Blocker',
  builder: 'Builder',
  basher: 'Basher',
  miner: 'Miner',
  digger: 'Digger',
};

const HUD_IMAGES = ['panel-top', 'panel-bottom', 'card', 'card-active', 'button', 'button-pressed', 'icon-ff', 'icon-nuke'];

/**
 * Points CSS variables (--img-panel-top, …) at the HUD art. CSS alone can't add the app's base path,
 * and a relative url() in a variable resolves against the stylesheet, so the URLs are made absolute.
 */
function hudImages(): void {
  for (const n of HUD_IMAGES) {
    const href = new URL(`${import.meta.env.BASE_URL}assets/hud/${n}.webp`, document.baseURI).href;
    document.documentElement.style.setProperty(`--img-${n}`, `url("${href}")`);
  }
}

/**
 * HUD as an HTML overlay (crisp at any DPI): wood-and-brass bars from the HUD
 * kit, skill cards with portraits, plus a small strip of debug tools.
 */
export class Hud {
  private readonly top: HTMLElement;
  private readonly skillButtons = new Map<Skill, HTMLButtonElement>();
  private readonly banner: HTMLElement;
  private nukeArmedAt = 0;

  constructor(
    root: HTMLElement,
    private readonly view: GameView,
    private readonly levels: LevelDef[],
    private readonly solutions: Record<string, Replay>,
    private readonly start: (level: LevelDef, replay?: Replay) => void,
  ) {
    hudImages();
    const portraits = `${import.meta.env.BASE_URL}assets/hud/portrait-`;
    this.top = el('div', 'hud-top');
    this.top.innerHTML = `
      <div class="plaque left"><span class="tier"></span><span class="name"></span></div>
      <div class="watch"><span class="time"></span></div>
      <div class="patch"><span class="stat"><label>Out</label><b class="out"></b></span><span class="stat"><label>Saved</label><b class="saved"></b></span></div>
      <div class="plaque right"><button class="rate-btn" data-rate="-1" title="Slower release (−)">−</button><span class="stat"><label>Rate</label><b class="rate"></b></span><button class="rate-btn" data-rate="1" title="Faster release (+)">+</button></div>`;
    this.top.querySelectorAll<HTMLButtonElement>('[data-rate]').forEach((b) =>
      b.addEventListener('click', () => this.rate(Number(b.dataset.rate) * 5)),
    );
    const bottom = el('div', 'hud-bottom');
    const left = el('div', 'box');
    left.append(
      roundButton('<span class="glyph pause-glyph">❚❚</span>', 'Pause (Space)', () => this.togglePause(), 'pause'),
      roundButton('<span class="icon ff"></span><span class="speed" data-speed></span>', 'Speed (F)', () => this.cycleSpeed(), 'speed'),
    );
    const skills = el('div', 'skills');
    SKILLS.forEach((s, i) => {
      const b = el('button', 'skill') as HTMLButtonElement;
      b.title = `${LABELS[s]} (${i + 1})`;
      b.innerHTML = `<img class="portrait" src="${portraits}${s}.webp" alt="" draggable="false"><span class="name">${LABELS[s]}</span><span class="key">${i + 1}</span><span class="count"></span>`;
      b.addEventListener('click', () => this.select(s));
      skills.appendChild(b);
      this.skillButtons.set(s, b);
    });
    const right = el('div', 'box');
    right.append(
      roundButton('<span class="icon nuke"></span>', 'Nuke (N twice)', () => this.nuke(), 'nuke'),
      roundButton('<span class="glyph">↻</span>', 'Restart (R)', () => this.restart(), 'restart'),
    );
    bottom.append(left, skills, right);
    const debug = el('div', 'debug-tools');
    const picker = el('select', 'level-picker') as HTMLSelectElement;
    for (const l of levels) picker.add(new Option(`${l.name} (${l.id})`, l.id));
    picker.addEventListener('change', () => {
      const l = levels.find((x) => x.id === picker.value);
      if (l) this.start(l);
      picker.blur();
    });
    debug.append(
      picker,
      button('▶ Solution', 'Watch the recorded solution', () => this.watchSolution()),
      button('⤓ Replay', 'Download this attempt as a replay', () => this.exportReplay()),
    );
    this.banner = el('div', 'banner');
    root.append(this.top, bottom, debug, this.banner);
    // Let the camera scroll the level clear of the bottom bar.
    new ResizeObserver(() => this.view.setBottomInset(window.innerHeight - bottom.getBoundingClientRect().top)).observe(bottom);
    this.picker = picker;
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  private readonly picker: HTMLSelectElement;

  update(): void {
    const v = this.view;
    const w = v.world;
    if (!w) return;
    this.picker.value = w.level.id;
    const secs = Math.ceil(w.timeLeftTicks / TICK_RATE);
    const time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    const q = (sel: string) => this.top.querySelector(sel) as HTMLElement;
    q('.tier').textContent = v.playback ? `${w.level.tier} · replay` : w.level.tier;
    q('.name').textContent = w.level.name;
    q('.time').textContent = time;
    q('.out').textContent = `${w.alive}/${w.level.total}`;
    q('.saved').textContent = `${w.saved}/${w.level.required}`;
    q('.saved').classList.toggle('ok', w.saved >= w.level.required);
    q('.rate').textContent = String(w.releaseRate);
    for (const [s, b] of this.skillButtons) {
      (b.querySelector('.count') as HTMLElement).textContent = String(w.skills[s]);
      b.classList.toggle('active', s === v.selected);
      b.classList.toggle('empty', w.skills[s] === 0);
    }
    const speed = this.top.ownerDocument.querySelector('[data-speed]');
    if (speed) speed.textContent = v.speed > 1 ? `${v.speed}×` : '';
    this.top.ownerDocument.querySelector('.round.pause')?.classList.toggle('on', v.paused);
    this.top.ownerDocument.querySelector('.round.speed')?.classList.toggle('on', v.speed > 1);
    const r = w.result;
    this.banner.classList.toggle('show', !!r || v.paused);
    if (r) {
      this.banner.innerHTML = `<h2>${r.won ? 'Level complete' : r.timeUp ? 'Out of time' : 'Not enough saved'}</h2>
        <p>Saved ${r.saved} of ${r.total}, needed ${r.required}.</p><p class="hint">R to retry</p>`;
    } else if (v.paused) {
      this.banner.innerHTML = '<h2>Paused</h2>';
    }
  }

  private select(s: Skill): void {
    this.view.selected = s;
    this.update();
  }

  private cycleSpeed(): void {
    const next: Record<Speed, Speed> = { 1: 2, 2: 4, 4: 1 };
    this.view.speed = next[this.view.speed];
    this.update();
  }

  private togglePause(): void {
    this.view.paused = !this.view.paused;
    this.update();
  }

  private rate(delta: number): void {
    this.view.command({ type: 'rate', value: this.view.world.releaseRate + delta });
  }

  private nuke(): void {
    const now = performance.now();
    if (now - this.nukeArmedAt < 1500) {
      this.view.command({ type: 'nuke' });
      this.nukeArmedAt = 0;
    } else {
      this.nukeArmedAt = now;
    }
  }

  private restart(): void {
    this.start(this.view.world.level);
  }

  private watchSolution(): void {
    const level = this.view.world.level;
    const sol = this.solutions[level.id];
    if (sol) this.start(level, sol);
  }

  private exportReplay(): void {
    const w = this.view.world;
    const blob = new Blob([JSON.stringify(makeReplay(w.level, w.log), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${w.level.id}.replay.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.target instanceof HTMLSelectElement) return;
    const n = Number(e.key);
    if (n >= 1 && n <= 8) this.select(SKILLS[n - 1]);
    else if (e.key === ' ') (e.preventDefault(), this.togglePause());
    else if (e.key === 'f') this.cycleSpeed();
    else if (e.key === 'r') this.restart();
    else if (e.key === 'n') this.nuke();
    else if (e.key === '+' || e.key === '=') this.rate(5);
    else if (e.key === '-') this.rate(-5);
  }
}

function el(tag: string, cls: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}

function roundButton(html: string, title: string, onClick: () => void, cls: string): HTMLButtonElement {
  const b = button(html, title, onClick);
  b.className = `round ${cls}`;
  return b;
}

function button(html: string, title: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', 'util') as HTMLButtonElement;
  b.innerHTML = html;
  b.title = title;
  b.addEventListener('click', onClick);
  return b;
}
