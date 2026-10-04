import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(__dirname) },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    // `.tsx` belongs here: a component test written as .tsx was silently not
    // collected (`passWithNoTests` then exits 0, which reads like a green run).
    include: ['tests/**/*.test.{ts,tsx}'],
    passWithNoTests: true,
  },
});
