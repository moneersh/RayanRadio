import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import vue from 'eslint-plugin-vue'

export default [
  {
    ignores: [
      'dist/**', 
      'dist-ssr/**', 
      'coverage/**', 
      'node_modules/**',
      '*.config.js',
      '*.config.ts'
    ],
  },
  
  js.configs.recommended,
  
  ...tseslint.configs.recommended,
  
  ...vue.configs['flat/recommended'],
  
  // Vue files with TypeScript
  {
    files: ['**/*.vue'],
    languageOptions: {
      globals: {
        document: 'readonly',
        window: 'readonly',
        fetch: 'readonly',
        AbortController: 'readonly',
        clearTimeout: 'readonly',
        crypto: 'readonly',
        setTimeout: 'readonly',
        requestAnimationFrame: 'readonly',
        IntersectionObserver: 'readonly',
        console: 'readonly',
        Event: 'readonly',
        MouseEvent: 'readonly',
        HTMLElement: 'readonly',
        HTMLImageElement: 'readonly',
        HTMLInputElement: 'readonly',
        URL: 'readonly',
        FormData: 'readonly',
        BeforeUnloadEvent: 'readonly',
        DOMParser: 'readonly', Window: 'readonly', HTMLScriptElement: 'readonly', HTMLFormElement: 'readonly', File: 'readonly',
        HTMLCanvasElement: 'readonly', KeyboardEvent: 'readonly',
      },
      parserOptions: {
        parser: tseslint.parser,
        extraFileExtensions: ['.vue'],
        sourceType: 'module',
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'no-debugger': 'warn',
      'prefer-const': 'error',
      'no-var': 'error',
      'vue/multi-word-component-names': 'off',
      'vue/no-unused-vars': 'error',
    },
  },
  
  // TypeScript files
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'no-debugger': 'warn',
      'prefer-const': 'error',
      'no-var': 'error',
    },
  },
  
  // JavaScript files
  {
    files: ['**/*.{js,jsx,mjs}'],
    rules: {
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'no-debugger': 'warn',
      'prefer-const': 'error',
      'no-var': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  // Test harnesses intentionally mount multiple lightweight components.
  {
    files: ['tests/unit/**/*.ts'],
    rules: { 'vue/one-component-per-file': 'off' },
  },
  // The YouTube Worker and its Node 24 checks use standard Web/Node globals.
  {
    files: ['server/youtube/**/*.mjs', 'tests/integration/youtube/**/*.mjs', 'scripts/youtube/check-deployment.mjs'],
    languageOptions: {
      globals: Object.fromEntries([
        'AbortSignal', 'Buffer', 'Headers', 'Request', 'Response', 'URL',
        'clearTimeout', 'console', 'process', 'setTimeout',
      ].map(name => [name, 'readonly'])),
    },
  },
  // Meta reporting runs in Workers; its Node 24 fixtures use the same Web APIs.
  {
    files: ['server/contact/staff-directory.mjs', 'server/cms/staff-directory-jobs.mjs', 'server/cms/staff-intake-webhook.mjs', 'tests/integration/contact/staff-*.test.mjs', 'tests/integration/cms/staff*.test.mjs', 'server/cms/breaking-news-public.mjs', 'tests/integration/cms/breaking-news-public.test.mjs', 'server/cms/announcement-translation.mjs', 'tests/integration/cms/announcement-translation.test.mjs', 'server/cms/newsroom*.mjs', 'server/contact/newsroom-email.mjs', 'tests/integration/cms/newsroom*.test.mjs', 'server/public-content/**/*.mjs', 'tests/integration/public-content/**/*.mjs', 'server/cms/worker.mjs', 'server/cms/radio.mjs', 'server/cms/radio-metadata.mjs', 'server/cms/radio-audience.mjs', 'server/cms/radio-widget.mjs', 'tests/integration/cms/radio-audience*.test.mjs', 'tests/integration/cms/radio-widget-route.test.mjs', 'tests/integration/cms/radio-metadata.test.mjs', 'server/cms/hr/**/*.mjs', 'server/cms/hr-access.mjs', 'server/contact/hr-email.mjs', 'server/contact/hr-contacts.mjs', 'server/contact/google.mjs', 'tests/integration/contact/applicant-google.test.mjs', 'server/contact/entry.mjs', 'tests/integration/hr/**/*.mjs', 'tests/integration/cms/hr-access.test.mjs', 'server/cms/programs*.mjs', 'server/cms/staff-public.mjs', 'server/cms/content-*.mjs', 'tests/integration/cms/programs*.test.mjs', 'tests/integration/cms/staff-public.test.mjs', 'tests/integration/cms/content-*.test.mjs', 'server/cms/publishing*.mjs', 'tests/integration/cms/publishing*.test.mjs', 'server/cms/facebook*.mjs', 'server/cms/instagram-analytics.mjs', 'server/cms/messenger.mjs', 'server/messenger/**/*.mjs', 'tests/integration/messenger/**/*.mjs', 'tests/integration/cms/messenger*.test.mjs', 'tests/integration/cms/facebook*.test.mjs', 'tests/integration/cms/instagram*.test.mjs'],
    languageOptions: {
      globals: Object.fromEntries([
        'AbortController', 'AbortSignal', 'Buffer', 'Headers', 'Request', 'Response',
        'ReadableStream', 'TextDecoder', 'TextEncoder', 'URL', 'URLSearchParams', 'crypto', 'btoa',
        'clearTimeout', 'console', 'fetch', 'process', 'setImmediate', 'setTimeout', 'structuredClone',
      ].map(name => [name, 'readonly'])),
    },
    // These boundary validators intentionally match forbidden control characters.
    rules: { 'no-control-regex': 'off' },
  },
]
