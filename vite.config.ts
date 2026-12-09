import path from 'path';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { createLocalChatbusRelayPlugin } from './server/chatbus-relay-vite';

export default defineConfig(({ mode }) => ({
      base: mode === 'pages' ? './' : '/',
      // Never embed local VITE_* credentials in the public browser build.
      envPrefix: mode === 'pages' ? 'VITE_NOITA_PUBLIC_' : 'VITE_',
      server: {
        // Match the Vercel same-origin BTTV rewrite while developing locally.
        proxy: {
          '/bttv-emote': {
            target: 'https://cdn.betterttv.net',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/bttv-emote\//, '/emote/'),
          },
        },
        port: 3000,
        host: '0.0.0.0',
        watch: {
          usePolling: true,
          interval: 1000,
        }
      },
      plugins: [
        {
          name: 'hitumote-license-notices',
          apply: 'build',
          generateBundle() {
            for (const fileName of ['LICENSE', 'NOTICE', 'licenses/pixeloe/LICENSE', 'vendor/chatbus/LICENSE', 'vendor/chatbus/NOTICE']) {
              this.emitFile({ type: 'asset', fileName, source: readFileSync(path.resolve(__dirname, fileName), 'utf8') });
            }
          },
        },
        ...(mode === 'pages' ? [] : [createLocalChatbusRelayPlugin()]),
        react(),
        tailwindcss(),
        nodePolyfills({
          globals: {
            Buffer: true,
            global: true,
            process: false,
          },
          protocolImports: true,
        }),
      ],
      define: {},
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      },
      build: {
        rollupOptions: {
          output: {
            manualChunks(id) {
              // Keep the classic and WebGPU Three entrypoints together. Splitting
              // `three/webgpu` from core creates a circular vendor chunk because the
              // WebGPU build shares Three's core types and TSL infrastructure.
              if (id.includes('node_modules/three/examples')) {
                return 'vendor-three-examples';
              }
              if (id.includes('node_modules/three')) {
                return 'vendor-three';
              }
              if (
                id.includes('node_modules/@react-three') ||
                id.includes('node_modules/@react-spring') ||
                id.includes('node_modules/@use-gesture')
              ) {
                return 'vendor-r3f';
              }
              if (
                id.includes('node_modules/postprocessing') ||
                id.includes('node_modules/maath')
              ) {
                return 'vendor-postfx';
              }
              if (id.includes('node_modules/tmi.js')) {
                return 'vendor-tmi';
              }
              return undefined;
            }
          }
        }
      }
    }));
