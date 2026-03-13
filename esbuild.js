const esbuild = require('esbuild');

const watch = process.argv.includes('--watch');

const extensionBuild = {
  entryPoints: ['src/extension.ts'],
  bundle: true,
  outfile: 'dist/extension.js',
  external: ['vscode'],
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  sourcemap: true,
};

const cliBuild = {
  entryPoints: ['cli/vsq.ts'],
  bundle: true,
  outfile: 'dist/cli/vsq.js',
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  sourcemap: true,
  banner: { js: '#!/usr/bin/env node' },
};

async function build() {
  if (watch) {
    const ctx1 = await esbuild.context(extensionBuild);
    const ctx2 = await esbuild.context(cliBuild);
    await ctx1.watch();
    await ctx2.watch();
    console.log('Watching...');
  } else {
    await esbuild.build(extensionBuild);
    await esbuild.build(cliBuild);
    console.log('Build complete');
  }
}

build().catch(() => process.exit(1));
