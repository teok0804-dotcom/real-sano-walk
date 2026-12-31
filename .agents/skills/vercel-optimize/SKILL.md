---
name: vercel-optimize
description: Free static-site and Core Web Vitals optimization checklist adapted from vercel-labs/agent-skills/skills/vercel-optimize (excludes paid Vercel Observability Plus / billing CLI lock-in). Use for Vite static bundle splitting, caching headers, LCP/INP/CLS diagnosis, and zero-cost hosting tuning (GitHub Pages / Vercel Hobby free tier).
---

# Static Web & Core Web Vitals Optimization (Free / Zero-SaaS Edition)

> **Free/Open-Source Adaptation (`real-sano-walk`)**: Upstream `vercel-labs/agent-skills/skills/vercel-optimize` requires `vercel login`, `vercel link`, and paid **Observability Plus** metrics. Those SaaS steps are **excluded** per project policy (`絶対に無料なものだけ使用`). This skill retains only the free, vendor-neutral Core Web Vitals and static-asset optimization doctrine.

## Core Doctrine (Free Local Evidence First)

1. **Measure first before editing**: Capture a real Vite build report (`npx vite build`), local Lighthouse / Chrome DevTools trace, or headless Chromium `request` + `performance` timings — never guess bottlenecks.
2. **Candidate-bound scope**: Investigate only measured slow paths (LCP asset, heavy main-thread JS chunk, CLS layout shift, or uncached `.json`/`.glb`/`.webp` fetches).
3. **Zero paid SaaS**: Rely solely on local profiling, GitHub Actions CI, and free static HTTP caching headers (`vercel.json` or GitHub Pages defaults).

## Core Web Vitals Playbook

Read [references/core-web-vitals-client-bottlenecks.md](references/core-web-vitals-client-bottlenecks.md) for metric-specific investigation rules.

- **LCP (Largest Contentful Paint)**: Parallelize critical fetches (`meta.json`, `terrain.json`, `chunks_core.json`) with WebGL renderer initialization; defer non-critical chunks (`chunks_rest.json`, distant LODs) until after first frame.
- **INP (Interaction to Next Paint)**: Split heavy synchronous geometry builds across frames or workers; keep touch/joystick event handlers lightweight (zero layout thrash, `passive: true` listeners, `touch-action: none` on controls).
- **CLS (Cumulative Layout Shift)**: Reserve explicit fixed dimensions for HUD panels, minimap canvas, and mobile controls; never inject floating shop-info popup cards during gameplay.
- **Static Asset Delivery**: Keep `base: './'` for subpath compatibility (`/real-sano-walk/`), split vendor chunks (`three`, `geo-ai-audio`) in `vite.config.js`, and serve immutable cache headers for pre-baked `data/`, `models/`, and `textures/` assets.
- **Zero-Cost Verification**: Confirm exact bundle sizes and chunk warnings (`0` errors, `0` oversized chunks) via `npx vite build`, and verify zero console/network 404s locally before deploying.
