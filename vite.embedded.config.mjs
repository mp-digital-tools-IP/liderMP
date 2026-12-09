import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({plugins:[react()],build:{outDir:'dist/module',lib:{entry:'src/EmbeddedClub.jsx',formats:['es'],fileName:()=> 'club.mjs'},rollupOptions:{external:['react','react-dom','react/jsx-runtime']}}});
