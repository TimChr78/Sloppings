import { PLANKS_PER_BUILD, TICK_RATE } from '../sim/constants';
import type { CritterState } from '../sim/critter';
import { SKILLS, type LevelDef, type Replay, type Skill } from '../sim/level';
import type { Progress } from '../sim/progress';
import { makeReplay } from '../sim/replay';
import type { World } from '../sim/world';
import type { GameView, HoverDisplay, Speed } from './game-view';
import { Minimap } from './minimap';

const STATE_LABELS: Record<CritterState, string> = {
  walk: 'Walker',
  fall: 'Falling',
  float: 'Floater',
  climb: 'Climber',
  hoist: 'Climbing',
  block: 'Blocker',
  build: 'Builder',
  shrug: 'Done',
  bash: 'Basher',
  mine: 'Miner',
  dig: 'Digger',
  ohno: 'Oh no!',
  splat: 'Splat',
  drown: 'Drown',
  burn: 'Burn',
  exiting: 'Saved!',
  dead: 'Dead',
};

const SPEAKER_ON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9H4zm12.5 3a4.5 4.5 0 0 0-2.5-4.03v8.05A4.49 4.49 0 0 0 16.5 12zm-2.5-8.77v2.06A7 7 0 0 1 19 12a7 7 0 0 1-5 6.71v2.06A9 9 0 0 0 21 12a9 9 0 0 0-7-8.77z"/></svg>';
const SPEAKER_OFF =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9H4zm13.41 3 2.3-2.29-1.42-1.42L16 10.59l-2.29-2.3-1.42 1.42L14.59 12l-2.3 2.29 1.42 1.42L16 13.41l2.29 2.3 1.42-1.42L17.41 12z"/></svg>';
const REWIND_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M11 18V6l-8.5 6 8.5 6zm.5-6 8.5 6V6l-8.5 6z"/></svg>';
const MAP_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M15 5.1 9 3 3 5.02v15.48l6-2.1 6 2.1 6-2.02V3.02L15 5.1zm0 13.79-6-2.11V5.11l6 2.11v11.67z"/></svg>';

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

/** Debug tools (level dropdown, solutions, replay export) show in dev builds or with `?dev`. */
export const DEV_TOOLS = import.meta.env.DEV || new URL(location.href).searchParams.has('dev');

/**
 * HUD as an HTML overlay (crisp at any DPI): wood-and-brass bars from the HUD
 * kit, skill cards with portraits, the level select and results panels, plus
 * a small strip of debug tools.
 */
export class Hud {
  private readonly top: HTMLElement;
  private readonly skillButtons = new Map<Skill, HTMLButtonElement>();
  private readonly rewindBtn: HTMLButtonElement;
  private readonly mapBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly minimap: Minimap;
  private readonly toast: HTMLElement;
  private readonly nukeBtn: HTMLButtonElement;
  private readonly hoverTag: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly results: HTMLElement;
  private readonly menu: HTMLElement;
  private nukeArmedAt = 0;
  private nukeTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  /** The attempt the results panel was last filled for, so each attempt is recorded once. */
  private resultFor: World | null = null;
  /** Whether the game was paused before the level select opened over it. */
  private pausedBeforeMenu = false;
  /** What Enter does on the results panel. */
  private primary: (() => void) | null = null;
  /** An extra line for the results panel, e.g. that a play-test's solution went to the editor. */
  resultNote = '';

  constructor(
    root: HTMLElement,
    private readonly view: GameView,
    private readonly levels: LevelDef[],
    private readonly solutions: Record<string, Replay>,
    private readonly progress: Progress,
    private readonly start: (level: LevelDef, replay?: Replay) => Promise<void>,
  ) {
    hudImages();
    const portraits = `${import.meta.env.BASE_URL}assets/hud/portrait-`;
    this.top = el('div', 'hud-top');
    this.top.innerHTML = `
      <button class="plaque left" title="Levels (Esc)"><span class="tier"></span><span class="name"></span></button>
      <div class="watch"><span class="time"></span></div>
      <div class="patch"><span class="stat"><label>Out</label><b class="out"></b></span><span class="stat"><label>Saved</label><b class="saved"></b></span></div>
      <div class="plaque right"><button class="rate-btn" data-rate="-1" title="Slower release (−)">−</button><span class="stat"><label>Rate</label><b class="rate"></b></span><button class="rate-btn" data-rate="1" title="Faster release (+)">+</button></div>`;
    this.top.querySelector('.plaque.left')!.addEventListener('click', () => this.openMenu());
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
    const nukeBtn = roundButton('<span class="icon nuke"></span><span class="nuke-tip">Confirm?</span>', 'Nuke (N twice)', () => this.nuke(), 'nuke');
    this.nukeBtn = nukeBtn;
    right.append(
      nukeBtn,
      roundButton('<span class="glyph">↻</span>', 'Restart (R)', () => this.restart(), 'restart'),
    );
    bottom.append(left, skills, right);
    const topTools = el('div', 'top-tools');
    const rewindBtn = el('button', 'tool-btn rewind-btn') as HTMLButtonElement;
    rewindBtn.innerHTML = REWIND_ICON;
    rewindBtn.title = 'Rewind 5 seconds (Z or Backspace)';
    rewindBtn.addEventListener('click', () => this.rewind());
    this.rewindBtn = rewindBtn;

    this.minimap = new Minimap(view);
    const mapBtn = el('button', 'tool-btn map-btn') as HTMLButtonElement;
    mapBtn.innerHTML = MAP_ICON;
    mapBtn.addEventListener('click', () => this.toggleMinimap());
    this.mapBtn = mapBtn;
    this.syncMapButton();

    const muteBtn = el('button', 'tool-btn audio-btn') as HTMLButtonElement;
    muteBtn.addEventListener('click', () => this.toggleMute());
    this.muteBtn = muteBtn;
    this.syncMuteButton();
    topTools.append(rewindBtn, mapBtn, muteBtn);

    this.toast = el('div', 'hud-toast');
    this.toast.setAttribute('aria-live', 'polite');
    this.hoverTag = el('div', 'hover-tag');
    this.hoverTag.setAttribute('aria-hidden', 'true');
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
    this.results = el('div', 'results');
    this.results.setAttribute('role', 'dialog');
    this.menu = el('div', 'menu');
    this.menu.setAttribute('role', 'dialog');
    this.menu.setAttribute('aria-label', 'Choose a level');
    const rotate = el('div', 'rotate');
    rotate.innerHTML = '<div class="rotate-icon" aria-hidden="true"></div><p>Turn your phone sideways to play</p>';
    root.append(this.top, topTools, this.minimap.element, bottom, this.toast, this.hoverTag, this.banner, this.results, this.menu);
    if (DEV_TOOLS) root.append(debug);
    root.append(rotate);
    this.view.onHover = (info) => this.updateHoverTag(info);
    this.view.onFrame = () => this.minimap.render();
    this.watchOrientation();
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
    this.rewindBtn.disabled = !!v.playback || w.tick === 0;
    const r = w.result;
    if (r && this.resultFor !== w) this.showResults(w);
    const menuOpen = this.menu.classList.contains('show');
    if (menuOpen || r) this.hoverTag.classList.remove('show');
    this.minimap.setSuppressed(menuOpen || !!r);
    this.results.classList.toggle('show', !!r && !menuOpen);
    this.banner.classList.toggle('show', !r && v.paused && !menuOpen);
    if (!r && v.paused) this.banner.innerHTML = '<h2>Paused</h2><p class="hint">Space to resume · Z rewind 5s · Tab map · M mute · Esc levels</p>';
  }

  private updateHoverTag(info: HoverDisplay | null): void {
    const blocked = !info || this.menu.classList.contains('show') || !!this.view.world?.result;
    if (blocked) {
      this.hoverTag.classList.remove('show');
      return;
    }
    const c = info.critter;
    const arrow = c.dir === 1 ? '▶' : '◀';
    const role =
      c.state === 'build'
        ? `Builder · ${Math.max(0, PLANKS_PER_BUILD - c.planks)} left`
        : STATE_LABELS[c.state];
    const badges: string[] = [];
    if (c.climber && c.state !== 'climb' && c.state !== 'hoist') badges.push('Climber');
    if (c.floater && c.state !== 'float') badges.push('Floater');
    const extra = badges.length ? ` · ${badges.join(' · ')}` : '';
    const filterNote = info.filter ? ` [${info.filter}]` : '';
    this.hoverTag.textContent = `${arrow} ${role}${extra}${filterNote}`;
    this.hoverTag.classList.toggle('ready', info.canAssign);
    this.hoverTag.classList.toggle('blocked', !info.canAssign);
    this.hoverTag.classList.add('show');
    const x = Math.max(70, Math.min(window.innerWidth - 70, info.screenX));
    const y = Math.max(54, info.screenY);
    this.hoverTag.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  }

  private toggleMute(): void {
    this.view.sound.toggleMuted();
    this.syncMuteButton();
  }

  private syncMuteButton(): void {
    const muted = this.view.sound.isMuted;
    this.muteBtn.innerHTML = muted ? SPEAKER_OFF : SPEAKER_ON;
    this.muteBtn.classList.toggle('muted', muted);
    this.muteBtn.setAttribute('aria-pressed', String(muted));
    this.muteBtn.title = muted ? 'Unmute sound (M)' : 'Mute sound (M)';
  }

  private toggleMinimap(): void {
    this.minimap.toggle();
    this.view.sound.playUi('click');
    this.syncMapButton();
  }

  private syncMapButton(): void {
    const on = this.minimap.isVisible;
    this.mapBtn.classList.toggle('off', !on);
    this.mapBtn.setAttribute('aria-pressed', String(on));
    this.mapBtn.title = on ? 'Hide minimap (Tab)' : 'Show minimap (Tab)';
  }

  private rewind(): void {
    if (!this.view.rewind(5)) return;
    this.clearNukeArm();
    this.resultFor = null;
    this.view.sound.playUi('rewind');
    this.showToast('⏪ Rewound 5s');
  }

  private showToast(text: string): void {
    this.toast.textContent = text;
    this.toast.classList.add('show');
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toast.classList.remove('show');
      this.toastTimer = null;
    }, 950);
  }

  /**
   * Levels are wide, so phones play in landscape. In portrait the CSS shows a "turn your phone"
   * overlay; the game pauses under it and resumes as it was when the phone turns back.
   */
  private watchOrientation(): void {
    const portrait = matchMedia('(orientation: portrait) and (pointer: coarse) and (max-width: 900px)');
    let pausedBefore = false;
    const apply = (on: boolean) => {
      if (on) (pausedBefore = this.view.paused), (this.view.paused = true);
      else this.view.paused = pausedBefore;
      this.update();
    };
    if (portrait.matches) apply(true);
    portrait.addEventListener('change', (e) => apply(e.matches));
  }

  // ---- results and level select ---------------------------------------------

  private showResults(w: World): void {
    this.resultFor = w;
    const r = w.result!;
    const level = w.level;
    const watching = !!this.view.playback;
    const prevBest = this.progress.get(level.id)?.best;
    const newBest = !watching && this.progress.record(level.id, r.saved, r.won);
    const nextId = r.won && !watching ? this.progress.next(level.id) : null;
    const next = nextId ? this.levels.find((l) => l.id === nextId) : undefined;
    const title = watching ? 'Replay finished' : r.won ? 'Level complete!' : r.timeUp ? 'Out of time' : 'Not enough saved';
    const best = watching
      ? ''
      : newBest && prevBest !== undefined
        ? '<p class="best new">New best!</p>'
        : prevBest !== undefined
          ? `<p class="best">Best: ${Math.max(prevBest, r.saved)} saved</p>`
          : '';
    this.results.className = `results ${r.won ? 'won' : 'lost'}`;
    this.results.innerHTML = `
      <h2>${title}</h2>
      <p class="score"><b>${r.saved}</b> of ${r.total} saved <span>· needed ${r.required}</span></p>
      ${best}
      ${this.resultNote ? `<p class="best new">${this.resultNote}</p>` : ''}
      <div class="actions"></div>`;
    const actions = this.results.querySelector('.actions')!;
    const retry = () => void this.start(level);
    const levels = () => this.openMenu();
    if (next) actions.append(panelButton(`Next: ${next.name}`, 'Enter', () => void this.start(next), 'primary'));
    if (!r.won && !watching && w.tick > 0) actions.append(panelButton('Rewind 5s', 'Z', () => this.rewind(), 'primary'));
    actions.append(panelButton('Retry', next || (!r.won && !watching && w.tick > 0) ? 'R' : 'Enter', retry, next || (!r.won && !watching && w.tick > 0) ? '' : 'primary'));
    actions.append(panelButton('Levels', 'Esc', levels, ''));
    this.primary = next ? () => void this.start(next) : retry;
  }

  openMenu(): void {
    if (this.menu.classList.contains('show')) return;
    this.pausedBeforeMenu = this.view.paused;
    this.view.paused = true;
    const current = this.view.world?.level.id;
    let cleared = 0;
    let totalSaved = 0;
    for (const l of this.levels) {
      const rec = this.progress.get(l.id);
      if (rec?.won) cleared++;
      if (rec) totalSaved += rec.best;
    }
    const pct = Math.round((cleared / Math.max(1, this.levels.length)) * 100);
    const savedNote = totalSaved > 0 ? ` · ${totalSaved} rescued` : '';
    this.menu.innerHTML = `
      <div class="menu-panel">
        <div class="menu-head">
          <div>
            <h1>Whispering Forest</h1>
            <p class="sub">${cleared} of ${this.levels.length} cleared${savedNote}</p>
          </div>
          ${this.view.world ? '<button class="menu-close" title="Resume (Esc)" aria-label="Close">✕</button>' : ''}
        </div>
        <div class="menu-progress" aria-hidden="true"><div class="menu-progress-fill" style="width:${pct}%"></div></div>
        <div class="level-grid"></div>
      </div>`;
    const closeBtn = this.menu.querySelector('.menu-close');
    closeBtn?.addEventListener('click', () => {
      this.view.sound.playUi('click');
      this.closeMenu(true);
    });
    const grid = this.menu.querySelector('.level-grid')!;
    this.levels.forEach((l, i) => {
      const open = this.progress.unlocked(l.id);
      const rec = this.progress.get(l.id);
      const card = el('button', `level-card tier-${l.tier}${open ? '' : ' locked'}${rec?.won ? ' won' : ''}${l.id === current ? ' current' : ''}`) as HTMLButtonElement;
      card.disabled = !open;
      const status = !open ? 'Locked' : rec ? `Best ${rec.best}/${l.total}${rec.won ? ' ✓' : ''}` : `Save ${l.required} of ${l.total}`;
      card.innerHTML = `<span class="num">${open ? i + 1 : '🔒'}</span><span class="lname">${l.name}</span><span class="ltier">${l.tier}</span><span class="lstatus">${status}</span>`;
      card.addEventListener('click', () => {
        this.view.sound.playUi('click');
        this.closeMenu(false);
        void this.start(l);
      });
      grid.appendChild(card);
    });
    this.menu.classList.add('show');
    this.update();
    const focus = (grid.querySelector('.level-card.current:not(:disabled)') ?? grid.querySelector('.level-card:not(:disabled)')) as HTMLElement | null;
    focus?.focus();
  }

  /** Closes the level select; `resume` puts the game back as it was (unpaused unless it was paused). */
  private closeMenu(resume: boolean): void {
    this.menu.classList.remove('show');
    if (resume) this.view.paused = this.pausedBeforeMenu;
    this.update();
  }

  private select(s: Skill): void {
    if (this.view.selected !== s) this.view.sound.playUi('skill');
    this.view.selected = s;
    this.update();
  }

  private cycleSpeed(): void {
    const next: Record<Speed, Speed> = { 1: 2, 2: 4, 4: 1 };
    this.view.speed = next[this.view.speed];
    this.view.sound.playUi('speed');
    this.update();
  }

  private togglePause(): void {
    this.view.paused = !this.view.paused;
    this.view.sound.playUi(this.view.paused ? 'pause' : 'resume');
    this.update();
  }

  private rate(delta: number): void {
    if (this.view.command({ type: 'rate', value: this.view.world.releaseRate + delta })) {
      this.view.sound.playUi('click');
    }
  }

  private clearNukeArm(): void {
    this.nukeArmedAt = 0;
    this.nukeBtn.classList.remove('armed');
    if (this.nukeTimer !== null) {
      clearTimeout(this.nukeTimer);
      this.nukeTimer = null;
    }
  }

  private nuke(): void {
    const now = performance.now();
    if (now - this.nukeArmedAt < 1500) {
      this.clearNukeArm();
      if (this.view.command({ type: 'nuke' })) this.view.sound.playUi('nuke-go');
    } else {
      this.nukeArmedAt = now;
      this.nukeBtn.classList.add('armed');
      this.view.sound.playUi('nuke-arm');
      if (this.nukeTimer !== null) clearTimeout(this.nukeTimer);
      this.nukeTimer = setTimeout(() => this.clearNukeArm(), 1500);
    }
  }

  private restart(): void {
    this.clearNukeArm();
    this.view.sound.playUi('click');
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
    if (this.menu.classList.contains('show')) {
      // Arrow keys and Enter move through the cards as focused buttons; Esc goes back to the game.
      if (e.key === 'Escape' && this.view.world) this.closeMenu(true);
      return;
    }
    if (e.key === 'Escape') return this.openMenu();
    if (this.view.world?.result) {
      if (e.key === 'Enter') {
        e.preventDefault();
        return this.primary?.();
      }
      if ((e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') && !this.view.world.result.won) {
        e.preventDefault();
        return this.rewind();
      }
    }
    const n = Number(e.key);
    if (n >= 1 && n <= 8) this.select(SKILLS[n - 1]);
    else if (e.key === ' ') (e.preventDefault(), this.togglePause());
    else if (e.key === 'f' || e.key === 'F') this.cycleSpeed();
    else if (e.key === 'r' || e.key === 'R') this.restart();
    else if (e.key === 'n' || e.key === 'N') this.nuke();
    else if (e.key === 'm' || e.key === 'M') this.toggleMute();
    else if (e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') (e.preventDefault(), this.rewind());
    else if (e.key === 'Tab') (e.preventDefault(), this.toggleMinimap());
    else if (e.key === '+' || e.key === '=') this.rate(5);
    else if (e.key === '-') this.rate(-5);
  }
}

function el(tag: string, cls: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}

function panelButton(label: string, key: string, onClick: () => void, cls: string): HTMLButtonElement {
  const b = el('button', `panel-btn ${cls}`.trim()) as HTMLButtonElement;
  b.innerHTML = `<span>${label}</span><kbd>${key}</kbd>`;
  b.addEventListener('click', onClick);
  return b;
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
