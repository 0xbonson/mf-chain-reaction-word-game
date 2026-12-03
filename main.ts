/**
 * Chain Reaction hand-in entrypoint (Node 22, standard library only).
 * Copies game/ and screenshots/ to $MAKEFUN_OUTPUT_DIR (default /output)
 * and generates dossier.json via the vendored makefun-game library.
 */

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DossierError, buildDossier, type DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const GATE_CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function runHandIn(): void {
  mkdirSync(outDir, { recursive: true });
  cpSync(join(repoRoot, 'game'), join(outDir, 'game'), { recursive: true });

  const targetShots = join(outDir, 'screenshots');
  mkdirSync(targetShots, { recursive: true });
  const sourceShots = join(repoRoot, 'screenshots');
  if (existsSync(sourceShots)) {
    cpSync(sourceShots, targetShots, { recursive: true });
  }

  try {
    const dossierBytes = buildDossier(outDir, GATE_CAPS);
    writeFileSync(join(outDir, 'dossier.json'), dossierBytes);
  } catch (err) {
    if (err instanceof DossierError) {
      console.error(`main.ts: buildDossier rejected output (${err.limit ?? 'gate'}): ${err.message}`);
      process.exitCode = 1;
      return;
    }
    throw err;
  }
}

runHandIn();
