import fs from 'fs';
import path from 'path';
import * as esbuild from 'esbuild';

const rootDir = process.cwd();
const outFile = path.join(rootDir, 'www', 'bridge.js');

fs.mkdirSync(path.dirname(outFile), { recursive: true });

await esbuild.build({
  entryPoints: [path.join(rootDir, 'src', 'bridge-entry.ts')],
  outfile: outFile,
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  format: 'iife',
  sourcemap: false,
});

console.log(`Built mobile-pos diagnostic bridge -> ${outFile}`);
