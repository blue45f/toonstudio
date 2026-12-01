/**
 * VRM 1.0 MToon(`VRMC_materials_mtoon`) → VRM 0.0 `materialProperties`(셰이더 "VRM/MToon").
 *
 * three-vrm 의 VRM 0.0 호환 플러그인(three-vrm-materials-v0compat 3.5.5, REA 증거 원장 참고)이 읽는 식을
 * 거꾸로 푼다. 색은 감마 2.2 로 저장하고 알파만 선형이다. 셰이딩은
 *   toony₁ = lerp(toony₀, 1, 0.5 + 0.5·shift₀),  shift₁ = −shift₀ − (1 − toony₁)
 * 이므로 shift₀ = −shift₁ − (1 − toony₁), toony₀ = (toony₁ − a) / (1 − a), a = 0.5 + 0.5·shift₀ 이다.
 * 외곽선 폭은 0.01·`_OutlineWidth`, 간접광은 1 − `_IndirectLightIntensity`, UV 세로 스크롤은 부호가 반대다.
 */

type Json = Record<string, unknown>;

const OUTLINE_WIDTH_MODES = ["none", "worldCoordinates", "screenCoordinates"] as const;

/** three-vrm 의 VRM 0.0 호환 플러그인은 색을 `e^2.2` 로 되돌린다 — 같은 감마로 저장해야 값이 그대로 돌아온다. */
function gammaOetf(linear: number): number {
  return Math.min(1, Math.max(0, linear)) ** (1 / 2.2);
}

function numbers(value: unknown, fallback: readonly number[]): number[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "number") ? [...(value as number[])] : [...fallback];
}

function number(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function srgbColor(value: unknown, fallback: readonly number[], alpha = 1): number[] {
  const [r, g, b, a] = numbers(value, fallback);
  return [gammaOetf(r ?? 0), gammaOetf(g ?? 0), gammaOetf(b ?? 0), a ?? alpha];
}

/** VRM 1.0 셰이딩(shift₁, toony₁) → VRM 0.0 의 `_ShadeShift`·`_ShadeToony`. */
export function studioVrm0ShadingFromVrm1(shift1: number, toony1: number): { shift: number; toony: number } {
  const shift = Math.min(1, Math.max(-1, -shift1 - (1 - toony1)));
  const a = 0.5 + 0.5 * shift;
  const toony = 1 - a < 1e-6 ? 1 : Math.min(1, Math.max(0, (toony1 - a) / (1 - a)));
  return { shift, toony };
}

function textureIndex(info: unknown): number | undefined {
  const index = (info as Json | undefined)?.index;
  return typeof index === "number" ? index : undefined;
}

/** 재질 하나의 VRM 0.0 `materialProperties` 항목. MToon 이 없는 재질은 glTF 셰이더를 그대로 쓰게 한다. */
export function buildStudioVrm0MaterialProperty(material: Json): Json {
  const name = typeof material.name === "string" ? material.name : "";
  const mtoon = ((material.extensions as Json | undefined)?.VRMC_materials_mtoon ?? null) as Json | null;
  if (!mtoon) {
    return { name, shader: "VRM_USE_GLTFSHADER", renderQueue: -1, floatProperties: {}, vectorProperties: {}, textureProperties: {}, keywordMap: {}, tagMap: {} };
  }
  const pbr = (material.pbrMetallicRoughness ?? {}) as Json;
  const alphaMode = material.alphaMode === "MASK" || material.alphaMode === "BLEND" ? material.alphaMode : "OPAQUE";
  const zWriteTransparent = alphaMode === "BLEND" && mtoon.transparentWithZWrite === true;
  const shading = studioVrm0ShadingFromVrm1(number(mtoon.shadingShiftFactor, 0), number(mtoon.shadingToonyFactor, 0.9));
  const outlineMode = OUTLINE_WIDTH_MODES.indexOf(
    (OUTLINE_WIDTH_MODES as readonly unknown[]).includes(mtoon.outlineWidthMode)
      ? (mtoon.outlineWidthMode as (typeof OUTLINE_WIDTH_MODES)[number])
      : "none",
  );
  const outlineLightingMix = number(mtoon.outlineLightingMixFactor, 1);
  const baseQueue = alphaMode === "BLEND" ? (zWriteTransparent ? 2501 : 3000) : alphaMode === "MASK" ? 2450 : 2000;

  const textureProperties: Record<string, number> = {};
  const assign = (key: string, index: number | undefined) => {
    if (index !== undefined) textureProperties[key] = index;
  };
  assign("_MainTex", textureIndex(pbr.baseColorTexture));
  assign("_ShadeTexture", textureIndex(mtoon.shadeMultiplyTexture));
  assign("_BumpMap", textureIndex(material.normalTexture));
  assign("_EmissionMap", textureIndex(material.emissiveTexture));
  assign("_SphereAdd", textureIndex(mtoon.matcapTexture));
  assign("_RimTexture", textureIndex(mtoon.rimMultiplyTexture));
  assign("_OutlineWidthTexture", textureIndex(mtoon.outlineWidthMultiplyTexture));
  assign("_UvAnimMaskTexture", textureIndex(mtoon.uvAnimationMaskTexture));

  const keywordMap: Record<string, boolean> = {};
  // three-vrm 은 `_ALPHABLEND_ON` 키가 **있기만 해도** 반투명 렌더 큐로 본다 — 켤 때만 적는다.
  if (alphaMode === "BLEND") keywordMap._ALPHABLEND_ON = true;
  if (alphaMode === "MASK") keywordMap._ALPHATEST_ON = true;
  if (textureProperties._BumpMap !== undefined) keywordMap._NORMALMAP = true;
  if (outlineMode === 1) keywordMap.MTOON_OUTLINE_WIDTH_WORLD = true;
  if (outlineMode === 2) keywordMap.MTOON_OUTLINE_WIDTH_SCREEN = true;
  if (outlineMode > 0) keywordMap[outlineLightingMix > 0 ? "MTOON_OUTLINE_COLOR_MIXED" : "MTOON_OUTLINE_COLOR_FIXED"] = true;

  return {
    name,
    shader: "VRM/MToon",
    renderQueue: baseQueue + Math.round(number(mtoon.renderQueueOffsetNumber, 0)),
    floatProperties: {
      _Cutoff: number(material.alphaCutoff, 0.5),
      _BlendMode: alphaMode === "BLEND" ? (zWriteTransparent ? 3 : 2) : alphaMode === "MASK" ? 1 : 0,
      _CullMode: material.doubleSided === true ? 0 : 2,
      _ZWrite: alphaMode === "BLEND" && !zWriteTransparent ? 0 : 1,
      _SrcBlend: alphaMode === "BLEND" ? 5 : 1,
      _DstBlend: alphaMode === "BLEND" ? 10 : 0,
      _BumpScale: number((material.normalTexture as Json | undefined)?.scale, 1),
      _ReceiveShadowRate: 1,
      _ShadingGradeRate: 1,
      _ShadeShift: shading.shift,
      _ShadeToony: shading.toony,
      _LightColorAttenuation: 0,
      _IndirectLightIntensity: 1 - number(mtoon.giEqualizationFactor, 0.9),
      _RimLightingMix: number(mtoon.rimLightingMixFactor, 1),
      _RimFresnelPower: number(mtoon.parametricRimFresnelPowerFactor, 5),
      _RimLift: number(mtoon.parametricRimLiftFactor, 0),
      _OutlineWidthMode: outlineMode,
      _OutlineWidth: 100 * number(mtoon.outlineWidthFactor, 0),
      _OutlineScaledMaxDistance: 1,
      _OutlineColorMode: outlineLightingMix > 0 ? 1 : 0,
      _OutlineLightingMix: outlineLightingMix,
      _UvAnimScrollX: number(mtoon.uvAnimationScrollXSpeedFactor, 0),
      _UvAnimScrollY: -number(mtoon.uvAnimationScrollYSpeedFactor, 0),
      _UvAnimRotation: number(mtoon.uvAnimationRotationSpeedFactor, 0),
      _MToonVersion: 38,
      _DebugMode: 0,
    },
    vectorProperties: {
      _Color: srgbColor(pbr.baseColorFactor, [1, 1, 1, 1]),
      _ShadeColor: srgbColor(mtoon.shadeColorFactor, [0, 0, 0]),
      _EmissionColor: srgbColor(material.emissiveFactor, [0, 0, 0]),
      _RimColor: srgbColor(mtoon.parametricRimColorFactor, [0, 0, 0]),
      _OutlineColor: srgbColor(mtoon.outlineColorFactor, [0, 0, 0]),
    },
    textureProperties,
    keywordMap,
    tagMap: { RenderType: alphaMode === "BLEND" ? "Transparent" : alphaMode === "MASK" ? "TransparentCutout" : "Opaque" },
  };
}
