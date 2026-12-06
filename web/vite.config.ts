/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the browser talks to Vite, which proxies /api to the .NET API.
// That keeps one origin locally; production CORS is restricted to the configured frontend origin.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: process.env.VITE_API_PROXY ?? 'http://localhost:5021', changeOrigin: false } },
  },
  test: { environment: 'jsdom', globals: true },
});
