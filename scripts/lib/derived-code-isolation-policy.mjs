/**
 * 바이너리 유래 코드 격리 래칫 — 금지 목록과 표기 규칙(정책 정본).
 *
 * 근거: docs/reports/shaper-cleanroom-gap-analysis-2026-11-30.md 의 G07 과
 * docs/evidence/shaper-cleanroom-gaps-20261130.json 의 G07 항목(toonstudioToday · cleanroomDesign).
 * 여기 적은 모듈은 스스로 SHAPER 바이너리 분석·REA 원장에서 나왔다고 밝힌 코드다. 이 래칫은 그 코드에 기대는
 * 제품 코드가 더 늘지 않게 막을 뿐이고, 모듈을 다시 세우는 일(G07 4단계)은 하지 않는다.
 *
 * 금지 모듈 항목:
 * - `exports` 가 없으면 모듈 전체가 금지다. 어떤 가져오기(타입 전용·부수 효과 가져오기 포함)든 센다.
 * - `exports` 가 있으면 그 이름만 금지다. 같은 파일에 ToonStudio 자체 코드(예: 포즈 문서 계약, G01 의 PSD 계획)가
 *   함께 있어서, 모듈 전체를 막으면 클린룸 작업까지 막히기 때문이다. 목록은 파일 머리말·구역 배너·JSDoc 이
 *   SHAPER 분석을 근거로 든 export 다.
 * - `state: "deleted"` 는 이미 지운 모듈이다. 같은 경로에 다시 생기면 다시 금지로 센다.
 *
 * 표기 규칙(문서는 보지 않고, 제품 코드의 주석·문자열·JSX 텍스트만 본다):
 * - binary-token: `Assembly-CSharp` 와 .NET 메타데이터 토큰(0x0200xxxx 타입 · 0x0600xxxx 메서드). 위치와 상관없이 센다.
 * - analysis-marker: SHAPER 를 지목한 주석·문자열 한 덩어리 안의 분석 표기(REA, 역공학, reverse-engineering,
 *   REA 증거 ID, 디컴파일 멤버 표기 `Type::Member`, 네이티브 주소). SHAPER 와 상관없는 REA 표기는 세지 않는다.
 * - brand-text: 문자열·JSX 텍스트 안의 SHAPER 상표(대문자 SHAPER, 개발사 HORANG). 자체 기능 이름
 *   `CHARACTER SHAPER`(캐릭터 셰이퍼)와 식별자(CHARACTER_SHAPER_* 등)는 세지 않는다.
 * - 클린룸 정책만 설명하는 주석(클린룸 + 부정 표현, 바이너리 주소·토큰·디컴파일 표기·증거 ID 없음)은 어느 규칙에도 세지 않는다.
 */

/** @typedef {{ path: string, state: "live" | "deleted", exports?: readonly string[] }} DerivedModulePolicy */

const CREATOR = "apps/web/src/domains/creator";

/** @type {readonly DerivedModulePolicy[]} */
export const DERIVED_MODULES = Object.freeze([
  {
    path: `${CREATOR}/character-platform/sculpt-workspace/character-sculpt-ui-model.ts`,
    state: "live",
    // "SHAPER reverse-engineered UI/UX tokens, 3-style camera, Hangul IME, status" 구역.
    exports: Object.freeze([
      "ShaperCameraControlStyle", "ShaperCameraDragAction", "ShaperContextKeycapGuideItem",
      "SHAPER_STUDIO_UI_DESIGN_TOKENS", "resolveShaperThreeStyleCameraAction", "clampShaperColorPalettePicker2d",
      "composeShaperKoreanJamoInput", "resolveShaperContextKeycapStatusGuide",
    ]),
  },
  {
    path: `${CREATOR}/contracts/character-document/character-pose.ts`,
    state: "live",
    // 포즈 문서 계약(CharacterPoseDocumentV3 등) 뒤에 붙은 BoneAI·OrientationConstraint·BoneManager 구역.
    exports: Object.freeze([
      "SHAPER_BONE_AI_24_KEYPOINTS", "ShaperBoneAiFixVectorMode", "ShaperBoneAiConfidenceResult",
      "evaluateShaperBoneAiConfidenceGate", "cycleShaperBoneAiFixVector", "solveShaperOrientationConstraintHalfSlerp",
      "computeShaperGroundedBodyHeightCm", "computeShaperMuscleFatBlendShapeAttenuation", "mirrorShaperPoseEffectorOffset",
      "computeShaperMultiBonePivot", "computeShaperBoneWeightHighlightColor",
    ]),
  },
  {
    path: `${CREATOR}/character-platform/sculpt-workspace/character-sculpt-custom-quality.ts`,
    state: "live",
    // 1절(초점거리 프리셋) · 2절(정면광 고정) · 5절(신장·등신비 · 안구 하이라이트). 3·4·6절은 자체 코드다.
    exports: Object.freeze([
      "ShaperFocalLengthPreset", "focalLengthMmToVerticalFovDeg", "SHAPER_CAMERA_FOCAL_PRESETS",
      "applyCameraFocalLengthToCamera", "applyFrontLightLockToScene", "ShaperBodyMetrics", "computeShaperBodyMetrics",
      "ShaperEyeballHighlightMode", "ShaperEyeballHighlightSettings", "DEFAULT_SHAPER_EYEBALL_HIGHLIGHT",
      "SHAPER_EYEBALL_HIGHLIGHT_MODE_OPTIONS", "applyEyeballHighlightSettingsToVrm",
    ]),
  },
  { path: `${CREATOR}/character-shaper/character-shaper-mtoon-uniforms.ts`, state: "deleted" },
  { path: `${CREATOR}/character-shaper/character-shaper-gen3d-bridge.ts`, state: "deleted" },
  {
    path: `${CREATOR}/character-platform/assets/character-canonical-part-plan.ts`,
    state: "live",
    exports: Object.freeze([
      "computeShaperVertexKeyHashFnva", "recalculateShaperCreaseNormalsFnva", "interpolateShaperPartMorphTransition",
      "resolveShaperPresetClickModifierMode",
    ]),
  },
  { path: `${CREATOR}/character-platform/groom/character-shaper-hair-hybrid-spline.ts`, state: "deleted" },
  { path: `${CREATOR}/character-shaper/shaper-pro-ik-pose-engine.ts`, state: "deleted" },
  {
    path: `${CREATOR}/character-platform/export/character-export-preflight.ts`,
    state: "live",
    // 설치기·런처 매니페스트와 프리셋 서버 점검 구역. 내보내기 사전 점검과 머리카락 그룹 계획(G01)은 자체 코드다.
    exports: Object.freeze([
      "ShaperPresetAssetVersionCheck", "evaluateShaperPresetServerAssetUpdates", "ShaperInstallerEndpoints",
      "ShaperLauncherDiagnostics", "SHAPER_BUNDLE_MANIFEST_SPECS", "resolveShaperInstallerEndpointUrls",
      "rewriteShaperReleaseNoticeHtml", "evaluateShaperLauncherRuntimeDiagnostics",
    ]),
  },
  { path: `${CREATOR}/character-platform/surface-ink/character-shaper-barycentric-pen-line.ts`, state: "deleted" },
  {
    path: "packages/studio-project-model/src/character-kit/quality-gate/outline-policy.ts",
    state: "live",
    // 필압 외곽선 비등방 배율 · 헤어 내선 억제 · 선택 실루엣 구역. 앞쪽 외곽선 허용 규칙은 자체 코드다.
    exports: Object.freeze([
      "OutlinePressureAspect", "SHAPER_OUTLINE_PRESSURE_ON_ASPECT", "SHAPER_OUTLINE_PRESSURE_OFF_ASPECT",
      "resolveOutlinePressureAspect", "computeAnisotropicOutlineOffset", "shouldSuppressHairInline",
      "ShaperSelectionOutlineColorSlot", "ShaperSelectionOutlineEffectInput", "ShaperSelectionOutlineEffectConfig",
      "SHAPER_SELECTION_OUTLINE_COLORS", "computeShaperSelectionOutlineEffect",
    ]),
  },
  // 2026-12-03 G07: 제품 코드가 가져오지 않던 시험 전용 모듈. 시험과 함께 지웠다.
  { path: `${CREATOR}/character-shaper/character-shaper-native-preset-codec.ts`, state: "deleted" },
  { path: `${CREATOR}/character-shaper/character-shaper-modifier-apply.ts`, state: "deleted" },
  { path: `${CREATOR}/ai/studio-ai-shaper-bone-preset-engine.ts`, state: "deleted" },
  { path: `${CREATOR}/export/studio-shaper-multipass-psd-compositor.ts`, state: "deleted" },
  { path: `${CREATOR}/character-platform/render/character-shaper-eyeball-seam-mask.ts`, state: "deleted" },
  { path: `${CREATOR}/vrm/studio-vrm-shaper-shader-camera-controller.ts`, state: "deleted" },
  { path: `${CREATOR}/character-platform/groom/character-shaper-hair-planting.ts`, state: "deleted" },
]);

export const MARKER_RULES = Object.freeze(["binary-token", "analysis-marker", "brand-text"]);

export const RULE_LABELS = Object.freeze({
  "derived-import": "바이너리 유래 export 가져오기",
  "binary-token": "바이너리 토큰",
  "analysis-marker": "SHAPER 분석 표기",
  "brand-text": "SHAPER 상표 문구",
});

export const RULE_GUIDES = Object.freeze({
  "derived-import": "금지 목록(scripts/lib/derived-code-isolation-policy.mjs)의 export 를 새로 가져오지 마세요. 공개 자료로 다시 세운 자체 구현을 쓰거나 G07 재도출을 기다립니다.",
  "binary-token": "Assembly-CSharp 와 .NET 메타데이터 토큰(0x0200xxxx · 0x0600xxxx)은 바이너리 분석에서만 나옵니다. 새 코드·주석·문구에 넣지 마세요.",
  "analysis-marker": "SHAPER 를 지목하면서 REA · 역공학 · 증거 ID · 디컴파일 멤버 이름(Type::Member) · 네이티브 주소를 근거로 드는 표기를 더하지 마세요. 공개 가이드의 동작만 설명합니다.",
  "brand-text": "사용자에게 보이는 문구에 SHAPER 상표를 넣지 말고 제품 자체 표현(해요체)을 씁니다.",
});

// SHAPER 를 지목하는 표기. 자체 기능 이름 `CHARACTER SHAPER` 는 뺀다.
export const VENDOR_PATTERN = /(?<!CHARACTER )\bSHAPER\b|HORANG|Assembly-CSharp|\bShaper(?:Launcher|Installer)\b|\bShaper\.app\b|\b3D Shaper\b/u;
export const BINARY_TOKEN_PATTERN = /Assembly-CSharp(?:-firstpass)?|\b0x0[26]00[0-9A-Fa-f]{4}\b/gu;
export const ANALYSIS_MARKER_PATTERN =
  /\bREA\b|역공학|리버스\s?엔지니어링|[Rr]everse[- ]?[Ee]ngineer[a-z]*|\bev_[0-9a-f]{64}\b|\b[A-Z][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*|\b0x1[0-9A-Fa-f]{8}\b/gu;
export const BRAND_TEXT_PATTERN = /(?<!CHARACTER )\bSHAPER\b|HORANG/gu;
// 파일을 TypeScript 로 파싱할지 빠르게 거르는 힌트(문자열·주석 여부는 파싱 뒤에 가린다).
export const MARKER_FILE_HINT = /SHAPER|HORANG|Assembly-CSharp|Shaper(?:Launcher|Installer|\.app)|3D Shaper|\b0x0[26]00[0-9A-Fa-f]{4}\b/u;

const CLEAN_ROOM_PATTERN = /클린룸|clean[- ]?room/iu;
const NEGATION_PATTERN = /않|금지|없이|\bnot\b|\bnever\b|\bwithout\b|\bno\b/iu;
const HARD_EVIDENCE_PATTERN = /\b0x[0-9A-Fa-f]{8,}\b|\b[A-Z][A-Za-z0-9_]*::[A-Za-z_]|\bev_[0-9a-f]{64}\b/u;

/** 클린룸 정책만 설명하는 주석인지. 바이너리 주소·토큰·디컴파일 표기·증거 ID 가 섞이면 정책 주석으로 보지 않는다. */
export function isCleanRoomPolicyNote(commentText) {
  return CLEAN_ROOM_PATTERN.test(commentText) && NEGATION_PATTERN.test(commentText) && !HARD_EVIDENCE_PATTERN.test(commentText);
}

const CODE_FILE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u;
const DECLARATION_FILE = /\.d\.[cm]?ts$/u;
const TEST_FILE = /(?:\.test|\.spec)\.[cm]?[jt]sx?$|[.-]test-fixtures?\.[cm]?[jt]sx?$|\.test-(?:support|utils)\.[cm]?[jt]sx?$/u;
const TEST_DIRECTORIES = new Set(["__tests__", "__fixtures__", "__mocks__", "fixtures", "testing", "node_modules"]);
const PRODUCT_ROOT = /^(?:apps|packages)\/[^/]+\/src\//u;

/** 저장소 상대 POSIX 경로가 검사 대상 제품 코드인지(apps/<앱>/src · packages/<패키지>/src, 시험·선언 제외). */
export function isProductSourceFile(file) {
  if (!PRODUCT_ROOT.test(file) || !CODE_FILE.test(file) || DECLARATION_FILE.test(file) || TEST_FILE.test(file)) return false;
  return !file.split("/").slice(0, -1).some((segment) => TEST_DIRECTORIES.has(segment));
}
