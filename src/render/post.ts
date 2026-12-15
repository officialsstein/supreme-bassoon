// Round 5 rendering upgrade: image-based lighting and post-processing.
//
//  - Environment: a CC0 Poly Haven HDRI of a school hall (assets/env/school_hall_256.hdr, shrunk from the
//    1k file by tools/shrink-hdr.mjs), prefiltered with PMREM. It lights every PBR material with real
//    indoor bounce light and gives the floor, ball and skin believable reflections. Medium and High.
//  - High quality: an EffectComposer on a multisampled half-float target (MSAA kept), ground-truth
//    ambient occlusion (GTAOPass: contact shadows under players, in seat rows and around benches),
//    then OutputPass for tone mapping and sRGB.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const HDR_URL = new URL('../../assets/env/school_hall_256.hdr', import.meta.url).href;

let envTex: THREE.Texture | null = null;
let envLoading: Promise<THREE.Texture | null> | null = null;

/**
 * Loads and prefilters the gym environment map once. Resolves to null if it cannot load (the game then
 * keeps its plain lights). Safe to call repeatedly.
 */
export function loadEnvironment(renderer: THREE.WebGLRenderer): Promise<THREE.Texture | null> {
  if (envTex) return Promise.resolve(envTex);
  envLoading ??= new HDRLoader().loadAsync(HDR_URL).then((hdr) => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(renderer);
    envTex = pm.fromEquirectangular(hdr).texture;
    pm.dispose(); hdr.dispose();
    return envTex;
  }).catch(() => null);
  return envLoading;
}

/** How strongly the environment lights the scene, by how lit the gym is. */
export function envIntensity(dark: boolean): number { return dark ? 0.18 : 0.3; }

/** The High-quality frame pipeline: MSAA render, ambient occlusion, tone mapping. */
export class PostChain {
  readonly composer: EffectComposer;
  private gtao: GTAOPass;

  /** @param samples MSAA samples on the main target (WebGL2). */
  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, samples = 4) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    // Short radius: contact shading only, not a dark halo.
    this.gtao = new GTAOPass(scene, camera, Math.max(1, size.x >> 1), Math.max(1, size.y >> 1));
    this.gtao.blendIntensity = 0.85;
    this.gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1, scale: 1, samples: 12 });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    this.composer.addPass(this.gtao);
    this.composer.addPass(new OutputPass());
    this.resize(renderer);
  }

  /** Matches the renderer's drawing-buffer size. */
  resize(renderer: THREE.WebGLRenderer): void {
    const size = renderer.getSize(new THREE.Vector2());
    this.composer.setPixelRatio(renderer.getPixelRatio());
    this.composer.setSize(size.x, size.y);
  }

  /** Draws one frame. */
  render(): void { this.composer.render(); }

  /** Frees the render targets. */
  dispose(): void { this.composer.dispose(); this.gtao.dispose(); }
}
