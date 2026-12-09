import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Dev-server only: lets the level editor (?edit) list and save levels in levels/. Saving
 * accepts a level id and its files (.json, .solution.json) and writes nothing else.
 */
function editorSave(): Plugin {
  /** Files the editor just wrote: their change events must not reload open pages. */
  const written = new Map<string, number>();
  return {
    name: 'editor-save',
    apply: 'serve',
    // Last, so its hotUpdate has the final say over the glob import's reload of a new level file.
    enforce: 'post',
    configureServer(server) {
      server.middlewares.use('/__editor/levels', (_req, res) => {
        const dir = resolve(server.config.root, 'levels');
        const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
        const read = (f: string) => JSON.parse(readFileSync(resolve(dir, f), 'utf8'));
        const levels = files.filter((f) => !f.endsWith('.solution.json')).map(read);
        const solutions = Object.fromEntries(files.filter((f) => f.endsWith('.solution.json')).map((f) => [f.replace('.solution.json', ''), read(f)]));
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ levels, solutions }));
      });
      server.middlewares.use('/__editor/save', (req, res) => {
        if (req.method !== 'POST') return void ((res.statusCode = 405), res.end());
        let body = '';
        req.on('data', (c: Buffer) => (body += c));
        req.on('end', () => {
          try {
            const { id, files } = JSON.parse(body) as { id: string; files: Record<string, string> };
            if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) throw new Error(`bad level id "${id}"`);
            for (const [suffix, text] of Object.entries(files)) {
              if (suffix !== '.json' && suffix !== '.solution.json') throw new Error(`bad file "${suffix}"`);
              JSON.parse(text);
              const path = resolve(server.config.root, 'levels', id + suffix);
              written.set(path, Date.now());
              writeFileSync(path, text);
            }
            res.setHeader('content-type', 'application/json');
            res.end('{"ok":true}');
          } catch (e) {
            res.statusCode = 400;
            res.end(String(e instanceof Error ? e.message : e));
          }
        });
      });
    },
    // A saved level would otherwise reload every open page (the game's level list globs levels/),
    // including the editor itself. The game picks the level up on its next load.
    hotUpdate({ file }) {
      const t = written.get(file);
      if (t === undefined || Date.now() - t > 5000) return;
      // Still refresh the level list (it globs levels/) for the next page load.
      const graph = this.environment.moduleGraph;
      for (const m of graph.getModulesByFile(resolve(this.environment.config.root, 'src/sim/levels.ts')) ?? []) graph.invalidateModule(m);
      return [];
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [editorSave()],
  server: { host: '127.0.0.1', port: 5173 },
  build: { target: 'es2022', assetsInlineLimit: 0 },
  test: { include: ['tests/**/*.test.ts'] },
});
