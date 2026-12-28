import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

export default defineConfig(
  globalIgnores(['**/dist', '**/generated', '**/test-results', '.data', 'docs']),
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['vitest.config.ts'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      // 网页事件可以直接用 async 函数，出错由 useAction 统一提示。
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: false }],
      // Yjs 的节点有自己的 toString。
      '@typescript-eslint/no-base-to-string': ['error', { ignoredTypeNames: ['YXmlFragment', 'YXmlElement'] }],
    },
  },
  { files: ['apps/web/src/**'], extends: [reactHooks.configs.flat['recommended-latest']] },
  {
    // 测试里直接读 JSON 和数据库的原始结果，类型是 any 没有关系。
    files: ['**/test/**', '**/e2e/**'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },
)
