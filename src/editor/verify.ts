import type { LevelDef, Replay } from '../sim/level';
import { runReplay } from '../sim/replay';

export interface Verdict {
  status: 'none' | 'won' | 'lost' | 'error';
  saved?: number;
  message: string;
}

/**
 * Replays a recorded solution against the level as it is now. The simulation is
 * deterministic, so a solution that wins here wins in the game (and in CI).
 */
export function verify(level: LevelDef, solution: Replay | null): Verdict {
  if (!solution) return { status: 'none', message: 'Not verified: play the level and win to record a solution.' };
  try {
    const w = runReplay(level, { ...solution, level: level.id });
    const r = w.result;
    if (!r) return { status: 'lost', message: 'The recorded solution never finishes.' };
    if (r.won) return { status: 'won', saved: r.saved, message: `Verified: the solution saves ${r.saved} of ${r.total} (needs ${r.required}).` };
    return { status: 'lost', saved: r.saved, message: `The recorded solution no longer wins: it saves ${r.saved} of ${r.total} (needs ${r.required}).` };
  } catch (e) {
    return { status: 'error', message: `Can't run the level: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** A solution file in the repo's style (as scripts/record-solutions.ts writes them). */
export function formatSolution(solution: Replay, levelId: string): string {
  return JSON.stringify({ ...solution, level: levelId }, null, 2) + '\n';
}

/** localStorage keys the editor and its play-test tab talk through. */
export const PLAYTEST_KEY = 'critter-explorer.editor.playtest.v1';
export const SOLUTION_KEY = 'critter-explorer.editor.solution.v1';

export interface PlaytestMessage {
  level: LevelDef;
}

export interface SolutionMessage {
  id: string;
  replay: Replay;
  at: number;
}
