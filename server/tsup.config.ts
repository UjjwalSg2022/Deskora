import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts', 'src/worker.ts'],
  format: 'esm',
  target: 'node24',
  clean: true,
  sourcemap: true,
  // The shared package is TypeScript source, so it is bundled into the output.
  noExternal: ['@deskora/shared'],
});
