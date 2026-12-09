import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Dev-server only: lets the level editor (?edit) list and save levels in levels/. Saving
 * accepts a level id and its files (.json, .solution.json) and writes nothing else.
 */
function editorSave(): Plugin {
  return {
    name: 'editor-save',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__editor/levels', (_req, res) => {
        const dir = resolve(server.config.root, 'levels');
        const levels = readdirSync(dir)
          .filter((f) => f.endsWith('.json') && !f.endsWith('.solution.json'))
          .sort()
          .map((f) => JSON.parse(readFileSync(resolve(dir, f), 'utf8')));
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(levels));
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
  };
}

export default defineConfig({
  base: './',
  plugins: [editorSave()],
  server: { host: '127.0.0.1', port: 5173 },
  build: { target: 'es2022', assetsInlineLimit: 0 },
  test: { include: ['tests/**/*.test.ts'] },
});
