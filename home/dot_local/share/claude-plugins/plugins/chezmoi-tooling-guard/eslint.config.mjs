import tsPlugin from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';

export default [
  {
    ignores: ['hooks/**/*.test.ts'],
  },
  {
    files: ['hooks/**/*.ts'],
    languageOptions: {
      parser: tsParser,
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
    },
    rules: {
      // complexity and max-lines moved to biome.json's noExcessiveCognitiveComplexity
      // and noExcessiveLinesPerFunction/File -- cognitive complexity scores nesting
      // more accurately than this rule's cyclomatic count, and biome's formatter
      // already runs on every file, so one tool now owns both checks.
      ...tsPlugin.configs.recommended.rules,
    },
  },
];
