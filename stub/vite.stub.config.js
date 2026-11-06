import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react'; import path from 'node:path';
const stub = path.resolve('stub/stub.js');
export default defineConfig({
  plugins: [{ name: 'stub-supabase', enforce: 'pre', resolveId(src) { if (/supabase\.js$/.test(src) && !src.includes('stub')) return stub; } }, react()],
  define: { 'import.meta.env.VITE_SUPABASE_URL': '"x"', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '"x"' },
})
