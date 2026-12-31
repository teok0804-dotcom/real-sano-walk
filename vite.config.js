import { defineConfig } from 'vite';
import glsl from 'vite-plugin-glsl';
import viteCompression from 'vite-plugin-compression';
import { visualizer } from 'rollup-plugin-visualizer';

const enableCompress = process.env.COMPRESS === 'true';
const enableAnalyze = process.env.ANALYZE === 'true';

export default defineConfig({
  base: './',
  plugins: [
    glsl({
      include: ['**/*.glsl', '**/*.wgsl', '**/*.vert', '**/*.frag', '**/*.vs', '**/*.fs'],
      warnDuplicatedImports: true,
      defaultExtension: 'glsl',
    }),
    ...(enableCompress
      ? [
          viteCompression({
            algorithm: 'gzip',
            ext: '.gz',
            threshold: 4096,
          }),
        ]
      : []),
    ...(enableAnalyze
      ? [
          visualizer({
            filename: 'dist/stats.html',
            open: false,
            gzipSize: true,
            brotliSize: true,
          }),
        ]
      : []),
  ],
  server: {
    host: '0.0.0.0',
    port: 5173,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
  },
  build: {
    target: 'es2020',
    assetsInlineLimit: 4096,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/src/world/corridor')) {
            if (id.includes('corridorEkimae')) return 'world-corridor-ekimae';
            if (id.includes('corridorReiheishi')) return 'world-corridor-reiheishi';
            if (id.includes('corridorHoncho')) return 'world-corridor-honcho';
            if (id.includes('corridorSouthAndTaisho')) return 'world-corridor-south-taisho';
            if (id.includes('corridorYorozuTono')) return 'world-corridor-yorozu-tono';
            return 'world-corridors';
          }
          if (id.includes('/src/world/stationPlaza')) return 'world-station-plaza';
          if (id.includes('/src/world/landmarks')) return 'world-landmarks';
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules\/(three-stdlib|three-mesh-bvh|@three\.ez|three-custom-shader-material|@dgreenheck)\//.test(id)) {
            return 'three-addons';
          }
          if (/node_modules\/three\//.test(id)) {
            return 'three';
          }
          if (
            /node_modules\/(@turf|proj4|polygon-clipping|@mapbox|rbush|osmtogeojson|astronomy-engine|yuka|zzfx|howler|fflate|msgpackr|mitt|nanostores|stats-gl|detect-gpu|lil-gui)\//.test(
              id,
            )
          ) {
            return 'geo-ai-audio';
          }
          return 'vendor';
        },
      },
    },
  },
});
