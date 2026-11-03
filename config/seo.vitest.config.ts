import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({ plugins: [vue()], test: { environment: 'jsdom', include: ['src/components/__tests__/Program*.spec.ts', 'src/components/__tests__/Seo.spec.ts'], threads: false } });
