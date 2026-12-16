import js from '@eslint/js';
import parser from '@typescript-eslint/parser';

export default [
  { ignores: ['**/node_modules/**', '**/dist/**', '**/build/**', '**/coverage/**', '**/.*/**', 'android/**', 'ios/**', 'docs/**', 'web-build/**', 'test-results/**'] },
  {
    files: ['**/*.{js,jsx,cjs,mjs,ts,tsx}'],
    languageOptions: { parser },
    rules: {
      ...js.configs.recommended.rules,
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-undef': 'off', // TypeScript resolves platform globals and type declarations.
      'no-unused-vars': 'off', // TypeScript declarations include type-only parameters.
    },
  },
  {
    files: ['cms/**/*.mjs', 'cms/web/**/*.tsx'],
    rules: { 'preserve-caught-error': 'off' }, // Provider errors can contain private request details.
  },
];
