import { Camera, HalfFloatType, NearestFilter, NoBlending, NoColorSpace, RGBAFormat, type Scene, ShaderMaterial, Texture, Vector2, WebGLRenderer, WebGLRenderTarget } from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { hasStudioBg3dRenderEffects, type StudioBg3dRenderEffects } from "../contracts/studio-bg3d-render-effects";
import { resolveStudioBg3dDofOptics, STUDIO_BG3D_RENDER_EFFECTS_MAX_PIXELS, studioBg3dEffectFrameHeight } from "./studio-bg3d-render-effects-optics";
import { STUDIO_BG3D_BLOOM_BLUR_FRAGMENT, STUDIO_BG3D_DOF_FRAGMENT, STUDIO_BG3D_EFFECT_COMPOSITE_FRAGMENT, STUDIO_BG3D_EFFECT_VERTEX } from "./studio-bg3d-webgl-effect-shaders";
import { createStudioBg3dEmissivePass } from "./studio-bg3d-emissive-pass";
import { StudioBg3dRenderEffectsError } from "./studio-bg3d-render-effects-registry";

export function assertStudioBg3dWebglEffectsSupported(renderer: WebGLRenderer, camera: Camera, settings: StudioBg3dRenderEffects, width: number, height: number): void {
  if (!hasStudioBg3dRenderEffects(settings)) return;
  if (!("isWebGLRenderer" in renderer) || renderer.isWebGLRenderer !== true || renderer.capabilities.isWebGL2 !== true || renderer.extensions.has("EXT_color_buffer_float") !== true) throw new StudioBg3dRenderEffectsError("화면 효과에는 HDR 렌더 타깃을 지원하는 WebGL2가 필요해요.");
  if (renderer.xr.isPresenting) throw new StudioBg3dRenderEffectsError("XR 화면·출력에서는 심도·블룸·색 보정을 지원하지 않아요. 효과를 꺼 주세요.");
  if (renderer.capabilities.logarithmicDepthBuffer || renderer.capabilities.reversedDepthBuffer) throw new StudioBg3dRenderEffectsError("로그·역방향 깊이 렌더러에서는 화면 효과를 지원하지 않아요.");
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || width * height > STUDIO_BG3D_RENDER_EFFECTS_MAX_PIXELS
    || width > renderer.capabilities.maxTextureSize || height > renderer.capabilities.maxTextureSize) throw new StudioBg3dRenderEffectsError("화면 효과 출력은 4,194,304픽셀 이내의 장치 지원 해상도를 선택해 주세요.");
  if (settings.dof.enabled && settings.dof.maxBlurPx > 0) resolveStudioBg3dDofOptics(camera, settings.dof, height);
}

function target(): WebGLRenderTarget {
  const result = new WebGLRenderTarget(1, 1, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false, stencilBuffer: false,
    minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false });
  result.texture.colorSpace = NoColorSpace; return result;
}
function material(name: string, fragmentShader: string, uniforms: ShaderMaterial["uniforms"]): ShaderMaterial {
  return new ShaderMaterial({ name, vertexShader: STUDIO_BG3D_EFFECT_VERTEX, fragmentShader, uniforms,
    depthTest: false, depthWrite: false, blending: NoBlending, transparent: false, toneMapped: false });
}

/** 공통 선형 HDR 경로: DoF → Bloom → 색 보정. 각 결과의 alpha는 원본 픽셀을 보존한다. */
export function createStudioBg3dWebglRenderEffects() {
  const dofUniforms = { tColor: { value: null as Texture | null }, tDepth: { value: null as Texture | null }, texel: { value: new Vector2() },
    nearPlane: { value: 0.1 }, farPlane: { value: 1000 }, focusDistance: { value: 5 }, radiusCoefficient: { value: 0 }, maxRadius: { value: 0 } };
  const blurUniforms = { tColor: { value: null as Texture | null }, texel: { value: new Vector2() }, direction: { value: new Vector2() }, threshold: { value: 1 }, extractBright: { value: true } };
  const compositeUniforms = { tColor: { value: null as Texture | null }, tGlow: { value: null as Texture | null }, texel: { value: new Vector2() },
    bloomIntensity: { value: 0 }, gradeEnabled: { value: false }, brightness: { value: 0 }, contrast: { value: 1 }, saturation: { value: 1 } };
  const dofMaterial = material("Studio depth of field", STUDIO_BG3D_DOF_FRAGMENT, dofUniforms), dofQuad = new FullScreenQuad(dofMaterial);
  const blurMaterial = material("Studio bloom blur", STUDIO_BG3D_BLOOM_BLUR_FRAGMENT, blurUniforms), blurQuad = new FullScreenQuad(blurMaterial);
  const compositeMaterial = material("Studio color and glow", STUDIO_BG3D_EFFECT_COMPOSITE_FRAGMENT, compositeUniforms), compositeQuad = new FullScreenQuad(compositeMaterial);
  let dofTarget: WebGLRenderTarget | undefined, horizontal: WebGLRenderTarget | undefined, vertical: WebGLRenderTarget | undefined, output: WebGLRenderTarget | undefined;
  let emission: ReturnType<typeof createStudioBg3dEmissivePass> | undefined;
  let disposed = false;
  return {
    render(renderer: WebGLRenderer, source: WebGLRenderTarget, camera: Camera, settings: StudioBg3dRenderEffects, depthTexture: Texture | null = source.depthTexture, scene?: Scene): WebGLRenderTarget {
      if (disposed) throw new Error("해제된 화면 효과를 사용할 수 없어요.");
      if (!hasStudioBg3dRenderEffects(settings)) return source;
      const { width, height } = source;
      assertStudioBg3dWebglEffectsSupported(renderer, camera, settings, width, height);
      const bloom = settings.bloom.enabled && settings.bloom.intensity > 0;
      let emissiveSource: WebGLRenderTarget | undefined;
      if (bloom && settings.bloom.emissiveOnly) {
        if (!scene) throw new StudioBg3dRenderEffectsError("발광을 분리할 원본 장면을 확인하지 못했어요.");
        emission ??= createStudioBg3dEmissivePass(width, height, HalfFloatType, source.samples);
        emission.resize(width, height, source.samples);
        emissiveSource = emission.render(renderer, scene, camera);
      }
      let base = source;
      if (settings.dof.enabled && settings.dof.maxBlurPx > 0) {
        if (!depthTexture) throw new StudioBg3dRenderEffectsError("아웃포커싱에 실제 장면 깊이가 필요해요.");
        const optics = resolveStudioBg3dDofOptics(camera, settings.dof, height);
        dofTarget ??= target(); dofTarget.setSize(width, height);
        dofUniforms.tColor.value = source.texture; dofUniforms.tDepth.value = depthTexture; dofUniforms.texel.value.set(1 / width, 1 / height);
        dofUniforms.nearPlane.value = optics.near; dofUniforms.farPlane.value = optics.far; dofUniforms.focusDistance.value = optics.focusDistance;
        dofUniforms.radiusCoefficient.value = optics.radiusCoefficient; dofUniforms.maxRadius.value = optics.maxRadius;
        renderer.setRenderTarget(dofTarget); dofQuad.render(renderer); base = dofTarget;
      }
      if (bloom) {
        horizontal ??= target(); vertical ??= target(); horizontal.setSize(width, height); vertical.setSize(width, height);
        const radius = settings.bloom.radiusPx * studioBg3dEffectFrameHeight(camera, height) / 1080;
        blurUniforms.texel.value.set(1 / width, 1 / height); blurUniforms.threshold.value = settings.bloom.threshold;
        // 발광 전용 입력에도 본 화면과 동일한 렌즈·깊이를 적용한다. 세로 blur 전에는 해당 타깃을 임시로 쓸 수 있다.
        let bloomInput = emissiveSource ?? base;
        if (emissiveSource && base !== source) {
          dofUniforms.tColor.value = emissiveSource.texture;
          renderer.setRenderTarget(vertical); dofQuad.render(renderer);
          bloomInput = vertical;
        }
        blurUniforms.tColor.value = bloomInput.texture; blurUniforms.extractBright.value = true; blurUniforms.direction.value.set(radius, 0);
        renderer.setRenderTarget(horizontal); blurQuad.render(renderer);
        blurUniforms.tColor.value = horizontal.texture; blurUniforms.extractBright.value = false; blurUniforms.direction.value.set(0, radius);
        renderer.setRenderTarget(vertical); blurQuad.render(renderer);
      }
      if (!bloom && !settings.color.enabled) return base;
      output ??= target(); output.setSize(width, height);
      compositeUniforms.tColor.value = base.texture; compositeUniforms.tGlow.value = bloom && vertical ? vertical.texture : base.texture;
      compositeUniforms.texel.value.set(1 / width, 1 / height); compositeUniforms.bloomIntensity.value = bloom ? settings.bloom.intensity : 0;
      compositeUniforms.gradeEnabled.value = settings.color.enabled; compositeUniforms.brightness.value = settings.color.brightness;
      compositeUniforms.contrast.value = settings.color.contrast; compositeUniforms.saturation.value = settings.color.saturation;
      renderer.setRenderTarget(output); compositeQuad.render(renderer); return output;
    },
    dispose() {
      if (disposed) return; disposed = true;
      // FullScreenQuad의 공유 geometry는 다른 캡처가 사용하므로 소유 material과 target만 해제한다.
      try { emission?.dispose(); } finally {
        for (const value of [dofMaterial, blurMaterial, compositeMaterial, dofTarget, horizontal, vertical, output]) value?.dispose();
      }
    },
  };
}
