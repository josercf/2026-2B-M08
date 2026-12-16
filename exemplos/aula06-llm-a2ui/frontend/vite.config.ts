import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

// O navegador só conversa com /api; o Vite repassa para o FastAPI.
// Assim a chave do LLM nunca chega ao front: ela vive no backend.
//
// fs.allow sobe até a raiz do acervo porque main.tsx importa os tokens da marca de
// assets/css/inteli-brand.css. No repositório do grupo, troque esse import pelo CSS
// do próprio grupo e apague o fs.allow.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {'/api': 'http://localhost:8000'},
    fs: {allow: ['..', '../../..']},
  },
});
