import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';

/**
 * GTA IV inspired color grading pass operating in linear HDR space
 * right before OutputPass (ACESFilmic tone mapping + sRGB encode).
 * Keeps HDR highlights unclamped so bloom & sunlit skies roll off naturally.
 */
const GTA4ColorGradeShader = {
  name: 'GTA4ColorGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uContrast: { value: 1.06 },
    uSaturation: { value: 0.90 },
    uToeLift: { value: 0.0025 },
    uHighlightTint: { value: new THREE.Color('#fff4e2') },
    uShadowTint: { value: new THREE.Color('#d9e2ec') },
    uSplitStrength: { value: 0.24 },
    uVignette: { value: 0.13 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uToeLift;
    uniform vec3 uHighlightTint;
    uniform vec3 uShadowTint;
    uniform float uSplitStrength;
    uniform float uVignette;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = max(texel.rgb, vec3(0.0));

      // Gentle filmic contrast pivoted around photographic linear mid-grey (0.18),
      // keeping bright sky/emissive HDR headroom smooth and unclamped.
      vec3 pivoted = vec3(0.18) * pow(max(col, vec3(1e-5)) / 0.18, vec3(uContrast));
      float hdrGuard = smoothstep(0.65, 2.2, max(col.r, max(col.g, col.b)));
      col = mix(pivoted, col, hdrGuard * 0.55) + vec3(uToeLift);

      // Architectural urban desaturation (GTA IV overcast/afternoon clarity)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = max(mix(vec3(luma), col, uSaturation), vec3(0.0));

      // Subtle warm sunlit highlights vs cool slate shadows split-tone
      float tone = luma / (1.0 + luma);
      float shadowMask = 1.0 - smoothstep(0.08, 0.42, tone);
      float highlightMask = smoothstep(0.32, 0.78, tone);
      vec3 splitMul = mix(vec3(1.0), uShadowTint, shadowMask * uSplitStrength);
      splitMul = mix(splitMul, uHighlightTint, highlightMask * uSplitStrength);
      col *= splitMul;

      // Subtle optical edge vignette
      vec2 centered = (vUv - 0.5) * vec2(1.16, 1.0);
      float dist = length(centered);
      float vig = 1.0 - smoothstep(0.46, 1.12, dist) * uVignette;
      col *= vig;

      gl_FragColor = vec4(max(col, vec3(0.0)), texel.a);
    }
  `,
};

function hasSkipGtao(obj) {
  let cur = obj;
  while (cur) {
    if (cur.userData && cur.userData.skipGtao === true) return true;
    cur = cur.parent;
  }
  return false;
}

/**
 * Detects software WebGL renderers (SwiftShader, llvmpipe, basic software rasterizers).
 */
export function detectSoftwareWebGL(renderer) {
  try {
    const gl = renderer?.getContext?.();
    if (!gl) return false;
    const rendererStr = String(gl.getParameter(gl.RENDERER) || '');
    let unmaskedStr = '';
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugInfo) {
      unmaskedStr = String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '');
    }
    const combined = `${rendererStr} ${unmaskedStr}`;
    return /SwiftShader|llvmpipe|Software|Basic Render/i.test(combined);
  } catch {
    return false;
  }
}

/**
 * Builds the adaptive GTA IV Post-Processing pipeline:
 *   - Software WebGL (SwiftShader/llvmpipe): ALWAYS fast single-pass renderer.render(scene, camera)
 *     (never allocates or runs 15-pass EffectComposer / GTAOPass on CPU rasterizers).
 *   - Hardware GPU 'low' / 'medium': fast direct single-pass renderer.render(scene, camera)
 *     paired with shader-baked GTA IV crevice AO & split-tone in materials.js.
 *   - Hardware GPU 'high': lazily constructs EffectComposer
 *     (RenderPass -> half-res GTAOPass -> UnrealBloomPass -> GTA4ColorGradeShader -> OutputPass -> SMAAPass)
 *     with an automatic safety circuit-breaker that disables GTAOPass if rolling FPS < 24 for >1.5s.
 */
export function createPostProcessPipeline(renderer, scene, camera, initialQuality = 'medium', options = {}) {
  const isSoftwareRenderer =
    typeof options.isSoftwareRenderer === 'boolean'
      ? options.isSoftwareRenderer
      : detectSoftwareWebGL(renderer);

  const size = new THREE.Vector2();
  renderer.getSize(size);
  let lastWidth = Math.max(1, size.x);
  let lastHeight = Math.max(1, size.y);
  let lastPr = renderer.getPixelRatio();

  let composer = null;
  let gtaoPass = null;
  let bloomPass = null;
  let gradePass = null;
  let outputPass = null;
  let smaaPass = null;

  let currentQuality = initialQuality;
  let gtaoDisabledByBreaker = false;
  let lowFpsAccumSec = 0;

  const ensureComposer = () => {
    if (composer || isSoftwareRenderer) return composer;

    const initW = Math.max(1, Math.floor(lastWidth * lastPr));
    const initH = Math.max(1, Math.floor(lastHeight * lastPr));

    composer = new EffectComposer(renderer);
    composer.setPixelRatio(lastPr);

    const renderPass = new RenderPass(scene, camera);
    composer.addPass(renderPass);

    // Half-resolution GTAOPass with strict size locking and skipGtao exclusion
    const halfW = Math.max(1, Math.floor(initW * 0.5));
    const halfH = Math.max(1, Math.floor(initH * 0.5));
    gtaoPass = new GTAOPass(scene, camera, halfW, halfH);

    // Lock GTAOPass to half-resolution BEFORE composer.addPass() calls pass.setSize(fullW, fullH)
    const origGtaoSetSize = gtaoPass.setSize.bind(gtaoPass);
    gtaoPass.setSize = (w, h) => {
      origGtaoSetSize(
        Math.max(1, Math.floor(w * 0.5)),
        Math.max(1, Math.floor(h * 0.5))
      );
    };

    // Hide sky dome, mountain backdrops, alpha-tested leaf cards, translucent beams & decals
    // during GTAO depth/normal rendering to prevent solid-card AO halos.
    gtaoPass.overrideVisibility = function overrideVisibilityWithSkipGtao() {
      const cache = this._visibilityCache;
      this.scene.traverse((object) => {
        cache.set(object, object.visible);
        if (object.isPoints || object.isLine || object.isSprite || hasSkipGtao(object)) {
          object.visible = false;
        }
      });
    };

    gtaoPass.output = GTAOPass.OUTPUT.Default;
    gtaoPass.blendIntensity = 0.58;
    gtaoPass.updateGtaoMaterial({
      radius: 0.95,
      distanceExponent: 1.8,
      thickness: 1.25,
      distanceFallOff: 0.9,
      scale: 1.0,
      samples: 12,
    });
    gtaoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 4,
      rings: 2,
      samples: 12,
    });
    composer.addPass(gtaoPass);

    // Subtle UnrealBloomPass for sun halo, streetlights, neon signage, and vehicle lamps
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(initW, initH),
      0.14,
      0.36,
      0.94
    );
    composer.addPass(bloomPass);

    // GTA IV linear HDR color grade (contrast, natural architectural saturation, split-tone, vignette)
    gradePass = new ShaderPass(GTA4ColorGradeShader);
    composer.addPass(gradePass);

    // Single ACESFilmic tone mapping + sRGB encode pass
    outputPass = new OutputPass();
    composer.addPass(outputPass);

    // Anti-aliasing on tone-mapped sRGB LDR for crisp edges without HDR halo ringing
    smaaPass = new SMAAPass(initW, initH);
    composer.addPass(smaaPass);

    composer.setSize(lastWidth, lastHeight);
    return composer;
  };

  const usesComposer = () => !isSoftwareRenderer && currentQuality === 'high';

  const applyQuality = (q) => {
    currentQuality = q;
    lowFpsAccumSec = 0;

    if (usesComposer()) {
      ensureComposer();
      if (gtaoPass) {
        gtaoPass.enabled = !gtaoDisabledByBreaker;
        gtaoPass.updateGtaoMaterial({ samples: 12 });
        gtaoPass.updatePdMaterial({ samples: 12 });
      }
      if (bloomPass) bloomPass.enabled = true;
      if (gradePass) gradePass.enabled = true;
      if (smaaPass) smaaPass.enabled = true;
    } else if (composer) {
      if (gtaoPass) gtaoPass.enabled = false;
      if (bloomPass) bloomPass.enabled = false;
      if (gradePass) gradePass.enabled = false;
      if (smaaPass) smaaPass.enabled = false;
    }
  };

  applyQuality(initialQuality);

  const setSize = (w, h, pr = renderer.getPixelRatio()) => {
    const safeW = Math.max(1, Math.floor(w));
    const safeH = Math.max(1, Math.floor(h));
    const safePr = Math.max(0.5, pr);
    if (safeW === lastWidth && safeH === lastHeight && Math.abs(safePr - lastPr) < 0.001) {
      return;
    }
    lastWidth = safeW;
    lastHeight = safeH;
    lastPr = safePr;
    if (composer) {
      composer._pixelRatio = safePr;
      composer.setSize(safeW, safeH);
    }
  };

  const update = (nightMix = 0, duskMix = 0, dt = 0.016) => {
    if (!composer || !usesComposer()) return;

    const n = THREE.MathUtils.clamp(nightMix, 0, 1);
    const d = THREE.MathUtils.clamp(duskMix, 0, 1);

    const duskW = d;
    const nightW = THREE.MathUtils.clamp(n - d * 0.52, 0, 1);
    const dayW = Math.max(0, 1.0 - duskW - nightW);
    const wSum = Math.max(1e-4, dayW + duskW + nightW);

    const targetBloom = (dayW * 0.14 + duskW * 0.22 + nightW * 0.34) / wSum;
    const targetSat = (dayW * 0.90 + duskW * 0.95 + nightW * 0.93) / wSum;
    const targetSplit = (dayW * 0.24 + duskW * 0.30 + nightW * 0.22) / wSum;
    const targetVig = (dayW * 0.13 + duskW * 0.15 + nightW * 0.14) / wSum;

    const alpha = Math.min(1, dt > 0 ? 1.0 - Math.exp(-dt * 6.0) : 1.0);
    bloomPass.strength = THREE.MathUtils.lerp(bloomPass.strength, targetBloom, alpha);
    gradePass.uniforms.uSaturation.value = THREE.MathUtils.lerp(
      gradePass.uniforms.uSaturation.value,
      targetSat,
      alpha
    );
    gradePass.uniforms.uSplitStrength.value = THREE.MathUtils.lerp(
      gradePass.uniforms.uSplitStrength.value,
      targetSplit,
      alpha
    );
    gradePass.uniforms.uVignette.value = THREE.MathUtils.lerp(
      gradePass.uniforms.uVignette.value,
      targetVig,
      alpha
    );
  };

  /**
   * Automatic safety circuit-breaker for hardware GPU 'high' mode:
   * if rolling FPS stays below 24 for more than 1.5s, disable GTAOPass so no device freezes.
   */
  const checkSafety = (avgFps, windowSec) => {
    if (!usesComposer() || !gtaoPass || !gtaoPass.enabled || gtaoDisabledByBreaker) return false;
    if (avgFps < 24) {
      lowFpsAccumSec += Math.max(0, windowSec);
      if (lowFpsAccumSec > 1.5) {
        gtaoDisabledByBreaker = true;
        gtaoPass.enabled = false;
        lowFpsAccumSec = 0;
        console.warn(`[postProcess] GTAOPass auto-disabled (rolling FPS ${avgFps.toFixed(1)} < 24).`);
        return true;
      }
    } else {
      lowFpsAccumSec = 0;
    }
    return false;
  };

  const render = () => {
    if (!usesComposer() || !composer) {
      renderer.render(scene, camera);
      return;
    }
    composer.render();
  };

  const dispose = () => {
    if (composer) {
      gtaoPass?.dispose();
      gtaoPass?.gtaoMaterial?.dispose();
      gtaoPass?.blendMaterial?.dispose();
      bloomPass?.dispose?.();
      smaaPass?.dispose?.();
      outputPass?.dispose?.();
      gradePass?.dispose?.();
      composer.dispose();
      composer = null;
      gtaoPass = null;
      bloomPass = null;
      gradePass = null;
      outputPass = null;
      smaaPass = null;
    }
  };

  return {
    get composer() {
      return composer;
    },
    isSoftwareRenderer,
    get isComposerActive() {
      return Boolean(usesComposer() && composer);
    },
    get isGtaoEnabled() {
      return Boolean(gtaoPass?.enabled && usesComposer());
    },
    get isGtaoDisabledByBreaker() {
      return gtaoDisabledByBreaker;
    },
    setQuality: applyQuality,
    setSize,
    update,
    checkSafety,
    render,
    dispose,
  };
}
