import { defineConfig, loadEnv, type ProxyOptions } from 'vite';
import react from '@vitejs/plugin-react';

function normalizeBasePath(value: string | undefined): string {
  if (!value || value === '/') return '/';

  const withLeadingSlash = value.startsWith('/') ? value : `/${value}`;
  const withoutTrailingSlashes = withLeadingSlash.replace(/\/+$/, '');
  return withoutTrailingSlashes ? `${withoutTrailingSlashes}/` : '/';
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd());
  const base = normalizeBasePath(env.VITE_BASE_PATH);
  const apiProxy: ProxyOptions = {
    target: 'http://localhost:3001',
    changeOrigin: true,
  };
  const proxy: Record<string, ProxyOptions> = { '/api': apiProxy };

  if (base !== '/') {
    const basePrefix = base.slice(0, -1);
    proxy[`${basePrefix}/api`] = {
      ...apiProxy,
      rewrite: (path) => path.slice(basePrefix.length) || '/',
    };
  }

  return {
    base,
    plugins: [react()],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('react') || id.includes('scheduler')) return 'vendor-react';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      port: 5173,
      host: true,
      proxy,
    },
  };
});
