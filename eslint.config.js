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
        setTimeout: 'readonly',
        requestAnimationFrame: 'readonly',
        IntersectionObserver: 'readonly',
        console: 'readonly',
        Event: 'readonly',
        HTMLElement: 'readonly',
        HTMLImageElement: 'readonly',
        HTMLInputElement: 'readonly',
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
      'no-console': 'warn',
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
      'no-console': 'warn',
      'no-debugger': 'warn',
      'prefer-const': 'error',
      'no-var': 'error',
    },
  },
  
  // JavaScript files
  {
    files: ['**/*.{js,jsx,mjs}'],
    rules: {
      'no-console': 'warn',
      'no-debugger': 'warn',
      'prefer-const': 'error',
      'no-var': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  // The YouTube Worker and its Node 24 checks use standard Web/Node globals.
  {
    files: ['server/youtube/**/*.mjs', 'scripts/youtube-*.test.mjs', 'scripts/check-youtube-deployment.mjs'],
    languageOptions: {
      globals: Object.fromEntries([
        'AbortSignal', 'Buffer', 'Headers', 'Request', 'Response', 'URL',
        'clearTimeout', 'console', 'process', 'setTimeout',
      ].map(name => [name, 'readonly'])),
    },
  },
]
