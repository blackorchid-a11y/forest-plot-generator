const tseslint = require('typescript-eslint');
const reactHooks = require('eslint-plugin-react-hooks');

module.exports = tseslint.config(
  { ignores: ['.claude/**', 'node_modules/**', 'dist/**', 'out/**', 'gallery-output/**'] },
  {
    files: ['src/**/*.{ts,tsx}', 'test/**/*.{ts,tsx}', 'e2e/**/*.mjs', 'tools/**/*.mjs', '*.mts'],
    extends: [...tseslint.configs.recommended],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      '@typescript-eslint/no-non-null-assertion': 'off',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-console': ['error', { allow: ['error', 'warn'] }]
    }
  },
  {
    files: ['tools/**/*.mjs'],
    rules: { 'no-console': 'off' }
  },
  {
    // The drawing and statistics must run anywhere: no DOM, no Node, no app code.
    files: ['src/core/**/*.ts', 'src/charts/**/*.ts'],
    ignores: ['src/charts/inspector.ts', 'src/charts/inspectors.ts'],
    rules: {
      'no-restricted-globals': ['error', 'window', 'document', 'process', 'localStorage'],
      'no-restricted-imports': ['error', { patterns: ['node:*', 'electron', 'react', '@ui/*', '@app/*'] }]
    }
  }
);
