import { fileURLToPath } from 'node:url'
import { mergeConfig } from 'vite'
import { configDefaults, defineConfig } from 'vitest/config'
import viteConfig from './vite.config'

export default defineConfig((env) => mergeConfig(
  viteConfig(env),
  {
    test: {
      environment: 'jsdom',
      include: ['src/**/__tests__/**/*.{test,spec}.{js,ts,jsx,tsx}'],
      exclude: [...configDefaults.exclude, 'e2e/*'],
      root: fileURLToPath(new URL('../', import.meta.url)),
      transformMode: {
        web: [/\.[jt]sx$/]
      }
    }
  }
))
