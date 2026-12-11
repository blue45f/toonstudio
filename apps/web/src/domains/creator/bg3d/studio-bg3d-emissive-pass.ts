import * as THREE from "three";
import { hideStudioBg3dCaptureHelpers } from "./studio-bg3d-capture-exclusion";
import { createStudioBg3dEmissiveMaterials } from "./studio-bg3d-emissive-materials";
import { StudioBg3dRenderEffectsError } from "./studio-bg3d-render-effects-registry";

/** 검정 가림면과 원래 알파로 실제 발광 에너지만 그린다. blur와 beauty 합성은 기존 pass가 담당한다. */
export function createStudioBg3dEmissivePass(width: number, height: number, type: THREE.TextureDataType, samples = 0) {
  const target = new THREE.WebGLRenderTarget(width, height, { type, format: THREE.RGBAFormat,
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
    depthBuffer: true, stencilBuffer: false, samples });
  target.texture.colorSpace = THREE.NoColorSpace;
  const materials = createStudioBg3dEmissiveMaterials();
  let disposed = false;
  return {
    resize(width: number, height: number, samples: number) {
      if (disposed) throw new StudioBg3dRenderEffectsError("발광 렌더 자원이 이미 해제됐어요.");
      if (target.samples !== samples) {
        target.dispose();
        target.samples = samples;
      }
      target.setSize(width, height);
    },
    render(renderer: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera): THREE.WebGLRenderTarget {
      if (disposed || !(scene instanceof THREE.Scene)) throw new StudioBg3dRenderEffectsError("발광 렌더 장면을 준비하지 못했어요.");
      const previous = {
        target: renderer.getRenderTarget(), face: renderer.getActiveCubeFace(), mip: renderer.getActiveMipmapLevel(),
        viewport: renderer.getViewport(new THREE.Vector4()), scissor: renderer.getScissor(new THREE.Vector4()),
        scissorTest: renderer.getScissorTest(), clear: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(),
        autoClear: renderer.autoClear, xr: renderer.xr.enabled,
        shadowAutoUpdate: renderer.shadowMap.autoUpdate, shadowNeedsUpdate: renderer.shadowMap.needsUpdate,
        shaderErrors: renderer.debug.checkShaderErrors, onShaderError: renderer.debug.onShaderError,
        background: scene.background, fog: scene.fog,
      };
      // 캡처에서는 이미 선택 범위가 적용돼 있다. 라이브 화면에서는 선택 출력 설정을 섞지 않는다.
      const restoreHelpers = hideStudioBg3dCaptureHelpers(scene);
      let restoreMaterials: (() => void) | undefined;
      try {
        restoreMaterials = materials.begin(scene, camera);
        scene.background = null;
        scene.fog = previous.fog?.clone() ?? null;
        scene.fog?.color.set(0x000000);
        renderer.autoClear = true;
        renderer.xr.enabled = false;
        // 임시 발광 재질로 원래 장면의 shadow map을 덮어쓰지 않는다.
        renderer.shadowMap.autoUpdate = false;
        renderer.shadowMap.needsUpdate = false;
        renderer.debug.checkShaderErrors = true;
        renderer.debug.onShaderError = () => {
          throw new StudioBg3dRenderEffectsError("발광 렌더 셰이더를 실행하지 못했어요. 발광 재질만 번짐을 끄고 다시 시도해 주세요.");
        };
        renderer.setClearColor(0x000000, 0);
        renderer.setRenderTarget(target);
        renderer.setScissorTest(false);
        renderer.clear(true, true, true);
        renderer.render(scene, camera);
        if (renderer.getContext().isContextLost()) throw new StudioBg3dRenderEffectsError("발광 렌더 중 그래픽 장치 연결이 끊겼어요. 장면을 다시 열어 주세요.");
        return target;
      } finally {
        try {
          restoreMaterials?.();
          scene.background = previous.background;
          scene.fog = previous.fog;
          renderer.shadowMap.autoUpdate = previous.shadowAutoUpdate;
          renderer.shadowMap.needsUpdate = previous.shadowNeedsUpdate;
          renderer.debug.checkShaderErrors = previous.shaderErrors;
          renderer.debug.onShaderError = previous.onShaderError;
          renderer.setRenderTarget(previous.target, previous.face, previous.mip);
          renderer.setViewport(previous.viewport); renderer.setScissor(previous.scissor); renderer.setScissorTest(previous.scissorTest);
          renderer.setClearColor(previous.clear, previous.alpha);
          renderer.autoClear = previous.autoClear; renderer.xr.enabled = previous.xr;
        } finally { restoreHelpers(); }
      }
    },
    // 캡처 소유자는 제출한 readback을 모두 기다린 뒤, viewport는 scene binding 해제 때 호출한다.
    dispose() {
      if (disposed) return;
      disposed = true;
      try { materials.dispose(); } finally { target.dispose(); }
    },
  };
}
