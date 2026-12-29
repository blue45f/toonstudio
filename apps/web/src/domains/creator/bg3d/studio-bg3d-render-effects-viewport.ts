import { Camera, Color, HalfFloatType, NearestFilter, NoColorSpace, PerspectiveCamera, Scene, Vector4, WebGLRenderer, WebGLRenderTarget } from "three";
import type { StudioBg3dRenderEffects } from "../contracts/studio-bg3d-render-effects";
import { createStudioBg3dStraightAlphaOutputPass } from "./studio-bg3d-straight-alpha-output-pass";
import { assertStudioBg3dWebglEffectsSupported, createStudioBg3dWebglRenderEffects } from "./studio-bg3d-webgl-render-effects";
import { createStudioBg3dRenderEffectsDepth } from "./studio-bg3d-render-effects-depth";

interface Entry { readonly draw: (camera: Camera) => void; readonly fail: (cause: unknown) => void }
interface Owner { readonly original: WebGLRenderer["render"]; readonly wrapper: WebGLRenderer["render"]; readonly scenes: Map<Scene, Entry> }
const renderers = new WeakMap<WebGLRenderer, Owner>();

/** 현재 canvas viewport만 감싼다. 별도 render target·다른 Scene·원본 데이터 패스는 가로채지 않는다. */
export function mountStudioBg3dRenderEffectsViewport(renderer: WebGLRenderer, scene: Scene, settings: StudioBg3dRenderEffects, onError: (message: string) => void) {
  let owner = renderers.get(renderer);
  if (!owner) {
    const original = renderer.render, scenes = new Map<Scene, Entry>();
    const wrapper: WebGLRenderer["render"] = function (object, camera) {
      const entry = object instanceof Scene ? scenes.get(object) : undefined;
      if (!entry || renderer.getRenderTarget() !== null) return original.call(renderer, object, camera);
      try { entry.draw(camera); }
      catch (cause) { entry.fail(cause); original.call(renderer, object, camera); }
    };
    owner = { original, wrapper, scenes }; renderers.set(renderer, owner); renderer.render = wrapper;
  }
  const acquired = owner;
  const source = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: true, stencilBuffer: false,
    minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false,
    samples: renderer.getContextAttributes()?.antialias ? Math.min(4, renderer.capabilities.maxSamples) : 0 });
  source.texture.colorSpace = NoColorSpace;
  const depth = settings.dof.enabled && settings.dof.maxBlurPx > 0 ? createStudioBg3dRenderEffectsDepth() : undefined;
  const effects = createStudioBg3dWebglRenderEffects();
  const output = createStudioBg3dStraightAlphaOutputPass({ premultiplyOutput: renderer.getContextAttributes()?.premultipliedAlpha !== false });
  output.renderToScreen = true;
  let disposed = false, failed = false, lastError: string | null = null;
  const entry: Entry = {
    draw(camera) {
      if (settings.dof.enabled && settings.dof.maxBlurPx > 0 && !(camera instanceof PerspectiveCamera)) {
        // 원근 전용 DoF는 직교 뷰에서 오류 상태를 건드리지 않고 원본 씬 렌더로 우회한다.
        acquired.original.call(renderer, scene, camera);
        return;
      }
      const viewport = renderer.getViewport(new Vector4()), currentViewport = renderer.getCurrentViewport(new Vector4());
      const width = Math.floor(currentViewport.z), height = Math.floor(currentViewport.w);
      if (width < 1 || height < 1) return;
      assertStudioBg3dWebglEffectsSupported(renderer, camera, settings, width, height);
      const target = renderer.getRenderTarget(), cubeFace = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
      const scissor = renderer.getScissor(new Vector4()), scissorTest = renderer.getScissorTest();
      const clear = renderer.getClearColor(new Color()), alpha = renderer.getClearAlpha(), autoClear = renderer.autoClear;
      try {
        source.setSize(width, height);
        renderer.setRenderTarget(source); renderer.autoClear = true;
        if (alpha === 0) renderer.setClearColor(0, 0);
        renderer.clear(true, true, false); acquired.original.call(renderer, scene, camera);
        const depthTexture = depth?.render(renderer, scene, camera, width, height);
        const processed = effects.render(renderer, source, camera, settings, depthTexture ?? null, scene);
        renderer.setViewport(viewport); renderer.setScissor(scissor); renderer.setScissorTest(scissorTest);
        renderer.autoClear = false; output.render(renderer, source, processed, 0, false);
        failed = false; lastError = null;
      } finally {
        renderer.setRenderTarget(target, cubeFace, mip); renderer.setClearColor(clear, alpha); renderer.autoClear = autoClear;
        renderer.setViewport(viewport); renderer.setScissor(scissor); renderer.setScissorTest(scissorTest);
      }
    },
    fail(cause) {
      failed = true; const message = cause instanceof Error ? cause.message : "화면 효과를 그리지 못했어요.";
      if (lastError !== message) { lastError = message; onError(message); }
    },
  };
  acquired.scenes.set(scene, entry);
  return { isApplied: () => !disposed && !failed && acquired.scenes.get(scene) === entry && !renderer.xr.isPresenting,
    dispose() {
      if (disposed) return; disposed = true;
      if (acquired.scenes.get(scene) === entry) acquired.scenes.delete(scene);
      if (acquired.scenes.size === 0 && renderer.render === acquired.wrapper) { renderer.render = acquired.original; renderers.delete(renderer); }
      try { depth?.dispose(); } finally { try { effects.dispose(); } finally { try { source.dispose(); } finally { output.material.dispose(); } } }
    } };
}
