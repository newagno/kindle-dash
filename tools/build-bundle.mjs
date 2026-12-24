import fs from 'node:fs';
import path from 'node:path';
import esbuild from 'esbuild';
import * as babel from '@babel/core';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'dist');
const OUT_FILE = path.join(OUT_DIR, 'bundle.js');

async function build() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const bundled = await esbuild.build({
    entryPoints: [path.join(ROOT, 'js', 'app.js')],
    bundle: true,
    write: false,
    format: 'iife',
    target: ['es2015'],
    minify: false,
  });

  const es2015Code = bundled.outputFiles[0].text;
  const transformed = await babel.transformAsync(es2015Code, {
    assumptions: {
      iterableIsArray: true,
      setSpreadProperties: true,
      noDocumentAll: true,
    },
    presets: [
      [
        '@babel/preset-env',
        {
          targets: { safari: '5', chrome: '45' },
          modules: false,
        },
      ],
    ],
    compact: false,
    comments: false,
  });

  const minified = await esbuild.transform(transformed.code, {
    minify: true,
    target: 'es5',
  });

  fs.writeFileSync(OUT_FILE, minified.code + '\n', 'utf8');
  console.log(`Built ${OUT_FILE} (${(minified.code.length / 1024).toFixed(1)} KB, ES5 IIFE)`);
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
