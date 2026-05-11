import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
  },
  format: ['esm', 'cjs'],
  dts: {
    resolve: true,
  },
  sourcemap: true,
  clean: true,
  outDir: 'dist',
  target: 'es2022',
  splitting: false,
  treeshake: true,
  tsconfig: 'tsconfig.json',
  skipNodeModulesBundle: true,
});
