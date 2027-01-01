import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {
  writeStaticSeoAndLegalAssets,
  renderPrerenderedLegalHtml,
  renderPrerendered404Html,
} from './server/legalAndSafetyEngine.ts';
import type { LegalDocumentId } from './src/legal/policiesData.ts';

function zenoStaticPrerenderPlugin() {
  const rootDir = import.meta.dirname;
  return {
    name: 'zeno-static-prerender',
    apply: 'build' as const,
    closeBundle() {
      try {
        writeStaticSeoAndLegalAssets(rootDir);
        const distDir = path.resolve(rootDir, 'dist');
        const indexHtmlPath = path.resolve(distDir, 'index.html');
        if (!fs.existsSync(indexHtmlPath)) return;
        const rawHtml = fs.readFileSync(indexHtmlPath, 'utf8');
        const docIds: LegalDocumentId[] = [
          'legal',
          'terms',
          'privacy',
          'refund',
          'acceptable-use',
          'cookies',
          'contact',
        ];
        for (const docId of docIds) {
          const html = renderPrerenderedLegalHtml(rawHtml, docId);
          fs.writeFileSync(path.resolve(distDir, `${docId}.html`), html, 'utf8');
        }
        const html404 = renderPrerendered404Html(rawHtml, '/404');
        fs.writeFileSync(path.resolve(distDir, '404.html'), html404, 'utf8');

        // Prune unreferenced upload screenshots from dist so web deploys and Android APKs stay lean
        const keepAistudioAssets = new Set([
          'kinich-icon-1024_544040c6.png',
          'IMG_b19e3948-9e9c-40a0-92b9-9924f87dff0f_d403c7fb.jpg',
          'IMG_f15b9024-053c-4665-9ad8-fde18e6bca08_1a22887e.jpg',
          'Screenshot_2026_1123_112035_23a228ec.jpg',
        ]);
        const distAistudioDir = path.resolve(distDir, 'assets', 'aistudio');
        if (fs.existsSync(distAistudioDir)) {
          for (const entry of fs.readdirSync(distAistudioDir)) {
            if (!keepAistudioAssets.has(entry)) {
              fs.rmSync(path.resolve(distAistudioDir, entry), { recursive: true, force: true });
            }
          }
        }
        // Remove duplicate legacy hitaishi-characters copy from dist (client uses /hitaishi-assets/characters)
        const distLegacyCharsDir = path.resolve(distDir, 'hitaishi-characters');
        if (fs.existsSync(distLegacyCharsDir)) {
          fs.rmSync(distLegacyCharsDir, { recursive: true, force: true });
        }
      } catch (err) {
        console.warn('[zeno-static-prerender] Warning:', err);
      }
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), zenoStaticPrerenderPlugin()],
    resolve: {
      dedupe: ['react', 'react-dom', '@base-ui/react'],
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        '@base-ui/react/button',
        '@base-ui/react/input',
        '@base-ui/react/menu',
        '@base-ui/react/merge-props',
        '@base-ui/react/use-render',
        'class-variance-authority',
        'cn',
        'three',
        'three/examples/jsm/environments/RoomEnvironment.js',
        '@livliv-dev/player',
        '@livliv-dev/player/body',
        'motion/react',
        'lucide-react',
        '@winkfold/avatars',
        'react-markdown',
        'remark-gfm',
        'remark-math',
        'rehype-katex',
        'rehype-raw',
        'katex',
        'katex/contrib/mhchem',
        'thinking-orbs',
        'prismjs',
      ],
      exclude: [
        'phonon-tts',
        '@huggingface/transformers',
        'kokoro-js',
        'onnxruntime-web',
        'onnxruntime-node',
        'phonemizer',
        'sharp',
      ],
    },
    worker: {
      format: 'es' as const,
    },
    build: {
      sourcemap: false,
      rolldownOptions: {
        external: [
          '@huggingface/transformers',
          'kokoro-js',
          'onnxruntime-node',
          'onnxruntime-web',
          'sharp',
        ],
        output: {
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined;
            if (/[\\/]node_modules[\\/](react|react-dom|react-is|scheduler|clsx|tailwind-merge|class-variance-authority)[\\/]/.test(id)) {
              return 'react-vendor';
            }
            if (/[\\/]node_modules[\\/](firebase|@firebase)[\\/]/.test(id)) {
              return 'firebase';
            }
            if (/[\\/]node_modules[\\/](motion|motion-dom|motion-utils|framer-motion)[\\/]/.test(id)) {
              return 'motion';
            }
            if (/[\\/]node_modules[\\/](@sentry|@vercel)[\\/]/.test(id)) {
              return 'telemetry';
            }
            if (/[\\/]node_modules[\\/](three|@pixiv[\\/]three-vrm|@livliv-dev[\\/]player)[\\/]/.test(id)) {
              return 'three-3d';
            }
            if (/[\\/]node_modules[\\/](pdfjs-dist|jspdf|fflate)[\\/]/.test(id)) {
              return 'pdf-export';
            }
            if (/[\\/]node_modules[\\/](recharts|d3-|victory-vendor|internmap|decimal\.js-light)[\\/]/.test(id)) {
              return 'charts';
            }
            if (/[\\/]node_modules[\\/]prismjs[\\/]/.test(id)) {
              return 'syntax-highlight';
            }
            if (/[\\/]node_modules[\\/](katex|react-markdown|remark-|rehype-|unified|micromark|mdast-|hast-|unist-|vfile|decode-named-character-reference|character-entities|property-information|html-url-attributes|space-separated-tokens|comma-separated-tokens|bail|trough|is-plain-obj)[\\/]/.test(id)) {
              return 'markdown-math';
            }
            if (/[\\/]node_modules[\\/](lucide-react|react-icons)[\\/]/.test(id)) {
              return 'icons';
            }
            if (/[\\/]node_modules[\\/](ai|@ai-sdk|@google[\\/]genai|zod)[\\/]/.test(id)) {
              return 'ai-sdk';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify--file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    test: {
      exclude: [
        '**/node_modules/**',
        '**/dist/**',
        '**/.agents/**',
        '**/tests/e2e/**',
        ...(process.env.FIRESTORE_EMULATOR_HOST ? [] : ['**/tests/firestore.emulator.test.ts']),
      ],
    },
  };
});
