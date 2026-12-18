import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: [
        'src/server/app.ts',
        'src/middleware/auth.ts',
        'src/shared/money.ts',
        'src/shared/dates.ts',
        'src/shared/csv.ts',
        'src/shared/schemas.ts',
        'src/local/analytics.ts',
        'src/local/db.ts',
        'src/local/seed.ts',
        'src/local/syncEngine.ts',
        'src/hooks/usePWAInstall.ts',
        'src/components/CategoryIcon.tsx',
        'src/components/AddAccountModal.tsx',
        'src/components/AccountsView.tsx',
        'src/components/ImportsView.tsx',
      ],
      exclude: ['src/**/__tests__/**'],
      thresholds: {
        lines: 90,
        statements: 90,
        functions: 90,
      },
    },
  },
});
