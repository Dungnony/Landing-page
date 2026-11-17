import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const SERVER_ONLY_MESSAGE =
  'Không import module server (database, AI, commerce) vào component. Lấy dữ liệu ở page/route rồi truyền xuống qua props.';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Tham số bắt đầu bằng "_" là cố ý chưa dùng (giữ chữ ký hàm cho giai đoạn sau).
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
    },
  },
  {
    // Lint có kiểu: bắt promise không được chờ. Công việc dài không được chạy nền sau khi HTTP response kết thúc.
    files: ['src/**/*.{ts,tsx}', 'scripts/**/*.ts', 'tests/**/*.ts'],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { arguments: false } }],
    },
  },
  {
    // Component giao diện không được chạm vào tầng server.
    files: ['src/components/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['@/server', '@/server/*', '@/generated/*'], message: SERVER_ONLY_MESSAGE }] },
      ],
    },
  },
  globalIgnores(['.next/**', 'out/**', 'build/**', 'next-env.d.ts', 'src/generated/**', 'data/**', '.claude/**']),
]);
