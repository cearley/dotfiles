import tsPlugin from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';

export default [
  {
    files: ['hooks/**/*.ts', 'hooks/**/*.tsx'],
    languageOptions: {
      parser: tsParser,
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
    },
    rules: {
      ...tsPlugin.configs.recommended.rules,
      complexity: ['error', 10],
      'max-lines': ['error', { max: 100, skipComments: true, skipBlankLines: true }],
    },
  },
];
