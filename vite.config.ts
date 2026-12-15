// npm run build        -> dist/: the folder build, for shipping (itch.io, a website)
// npm run build:single -> dist-single/index.html: one file with everything
//                         inlined, which every check opens from disk
// Vitest reads the test block; Playwright has its own config.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * `virtual:logo-pack`: school id -> logo data URI, read from assets/logos-local/ (gitignored,
 * filled by tools/fetch-logos.mjs). Empty when the folder is absent, under test, or with
 * LOGO_PACK=off (how the committed release is built), so the game uses its original marks.
 */
function logoPack(enabled: boolean): Plugin {
  const id = 'virtual:logo-pack', rid = '\0' + id, dir = resolve(__dirname, 'assets/logos-local');
  return {
    name: 'logo-pack',
    resolveId: (s) => (s === id ? rid : null),
    load(s) {
      if (s !== rid) return null;
      const map: Record<string, string> = {};
      if (enabled && existsSync(dir)) {
        for (const f of readdirSync(dir).filter((n) => n.endsWith('.png'))) {
          this.addWatchFile(resolve(dir, f));
          map[f.slice(0, -4)] = `data:image/png;base64,${readFileSync(resolve(dir, f)).toString('base64')}`;
        }
      }
      return `export default ${JSON.stringify(map)};`;
    },
  };
}

export default defineConfig(({ mode }) => ({
  // Relative paths, so the build works from any folder, itch.io included.
  base: './',
  // Assets are imported in the code (new URL('../assets/x.png', import.meta.url)),
  // so Vite hashes them and the single file inlines them. A public folder would
  // not be inlined, so there is none.
  publicDir: false,
  plugins: [logoPack(mode !== 'test' && process.env.LOGO_PACK !== 'off'), ...(mode === 'single' ? [viteSingleFile()] : [])],
  // The game's page only: other pages in the project (one-shots in prototypes/)
  // are not scanned for packages.
  optimizeDeps: { entries: ['index.html'] },
  build: {
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    emptyOutDir: true,
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
  },
}));
