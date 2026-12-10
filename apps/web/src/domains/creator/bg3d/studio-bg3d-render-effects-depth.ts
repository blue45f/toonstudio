import { Color, DepthTexture, Material, MeshDepthMaterial, NearestFilter, NoBlending, NoColorSpace, RGBADepthPacking, ShaderMaterial, UnsignedIntType, Vector4, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from "three";
import { beginStudioMToonGeometryScope, type StudioMToonGeometryScope } from "../mesh-materials/studio-mtoon-geometry-scope";
import { createStudioMToonWebGlGeometryPass } from "../mesh-materials/studio-mtoon-webgl-geometry-pass";
import { createStudioBg3dAlphaGeometryMaterial } from "./studio-bg3d-alpha-geometry";
import { hideStudioBg3dCaptureExcludedObjects, hideStudioBg3dDepthExcludedObjects } from "./studio-bg3d-capture-exclusion";
import { StudioBg3dRenderEffectsError } from "./studio-bg3d-render-effects-registry";

/** BLEND 원본을 바꾸지 않고 알파가 남은 첫 표면의 깊이를 별도 텍스처로 제출한다. */
export function createStudioBg3dRenderEffectsDepth() {
  const target = new WebGLRenderTarget(1, 1, { depthBuffer: true, stencilBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false });
  target.texture.colorSpace = NoColorSpace;
  const texture = new DepthTexture(1, 1, UnsignedIntType); target.depthTexture = texture;
  const fallback = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, blending: NoBlending }); fallback.toneMapped = false;
  let disposed = false;
  return {
    render(renderer: WebGLRenderer, scene: Scene, camera: Camera, width: number, height: number): DepthTexture {
      if (disposed) throw new Error("해제된 심도 깊이 타깃을 사용할 수 없어요.");
      if (scene.overrideMaterial) throw new StudioBg3dRenderEffectsError("장면 전체 override 재질의 심도는 지원하지 않아요. 아웃포커싱을 꺼 주세요.");
      const previous = { target: renderer.getRenderTarget(), cube: renderer.getActiveCubeFace(), mip: renderer.getActiveMipmapLevel(),
        viewport: renderer.getViewport(new Vector4()), scissor: renderer.getScissor(new Vector4()), scissorTest: renderer.getScissorTest(),
        clear: renderer.getClearColor(new Color()), alpha: renderer.getClearAlpha(), autoClear: renderer.autoClear, xr: renderer.xr.enabled,
        shadow: renderer.shadowMap.enabled, background: scene.background, rotation: scene.backgroundRotation.clone() };
      const restoreCapture = hideStudioBg3dCaptureExcludedObjects(scene), restoreDepth = hideStudioBg3dDepthExcludedObjects(scene);
      let scope: StudioMToonGeometryScope | undefined;
      try {
        target.setSize(width, height); renderer.xr.enabled = false; renderer.shadowMap.enabled = false;
        renderer.autoClear = false; renderer.setRenderTarget(target); renderer.setScissorTest(false);
        renderer.setClearColor(0xffffff, 1); renderer.clear(true, true, false); scene.background = null;
        scope = beginStudioMToonGeometryScope({ scene, backend: "webgl", fallbackMaterial: fallback,
          createCoveragePass: (object, source) => {
            const coverage = createStudioBg3dAlphaGeometryMaterial(object, source, "depth");
            if (!coverage && (source instanceof ShaderMaterial || source.onBeforeCompile !== Material.prototype.onBeforeCompile
              || source.transparent || source.alphaTest > 0 || source.alphaHash)) throw new StudioBg3dRenderEffectsError("이 사용자 셰이더·투명 기하의 심도 경계는 아직 지원하지 않아요. 아웃포커싱을 꺼 주세요.");
            return coverage;
          },
          createBodyPass: (source) => createStudioMToonWebGlGeometryPass(source, "depth") });
        scope.submit(() => renderer.render(scene, camera));
        return texture;
      } finally {
        try {
          scene.background = previous.background; scene.backgroundRotation.copy(previous.rotation);
          renderer.xr.enabled = previous.xr; renderer.shadowMap.enabled = previous.shadow; renderer.autoClear = previous.autoClear;
          renderer.setRenderTarget(previous.target, previous.cube, previous.mip); renderer.setClearColor(previous.clear, previous.alpha);
          renderer.setViewport(previous.viewport); renderer.setScissor(previous.scissor); renderer.setScissorTest(previous.scissorTest);
        } finally { try { restoreDepth(); restoreCapture(); } finally { scope?.dispose(); } }
      }
    },
    dispose() { if (disposed) return; disposed = true; try { fallback.dispose(); } finally { target.dispose(); } },
  };
}
