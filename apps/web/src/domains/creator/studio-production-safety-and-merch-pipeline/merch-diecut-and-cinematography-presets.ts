/**
 * ToonStudio 캐릭터 레이어 → 굿즈 인쇄 칼선/도련 1클릭 컴파일러 ·
 * 제로-프롬프트 연출 UI 프리셋 · 감성 표현어 모션 커브 · 정수 KRW(BigInt 검증) 외주 자동 견적 ·
 * 한손 펜 작업용 한글 대사/효과음 매크로 키맵 통합 엔진.
 */

export type MerchProductKind = "diecut-sticker" | "acrylic-keyring" | "art-postcard";
export interface MerchProductSpec {
  readonly kind: MerchProductKind; readonly labelKo: string;
  readonly defaultWidthMm: number; readonly defaultHeightMm: number;
  readonly defaultCutOffsetMm: number; readonly defaultBleedMm: number;
  readonly minDpi: number; readonly safeMarginMm: number; readonly includeKeyringHole: boolean;
}
export interface MerchPreflightCheck {
  readonly checkId: "dpi-300" | "min-resolution" | "safe-margin" | "alpha-silhouette";
  readonly labelKo: string; readonly passed: boolean; readonly severity: "error" | "warning"; readonly detailKo: string;
}
export interface PointMm { readonly xMm: number; readonly yMm: number; }
export interface CompileMerchDiecutInput {
  readonly productKind: MerchProductKind; readonly widthPx: number; readonly heightPx: number;
  readonly rgba: Uint8ClampedArray | Uint8Array; readonly sourceDpi: number;
  readonly cutOffsetMm?: number; readonly bleedMm?: number; readonly alphaThreshold?: number;
}
export interface CompiledMerchDiecutPackage {
  readonly ok: boolean; readonly errorCode?: "INVALID_INPUT" | "EMPTY_ALPHA_LAYER"; readonly messageKo: string;
  readonly productSpec: MerchProductSpec; readonly printReady: boolean;
  readonly physicalWidthMm: number; readonly physicalHeightMm: number; readonly effectiveDpi: number;
  readonly cutOffsetMm: number; readonly bleedMm: number; readonly opaqueCoveragePct: number;
  readonly cutContourPolygonMm: readonly PointMm[]; readonly bleedPolygonMm: readonly PointMm[];
  readonly cutContourSvg: string; readonly preflightChecks: readonly MerchPreflightCheck[];
}

export type LensFocalMm = 24 | 35 | 50 | 85 | 135;
export type CameraAngleKind = "eye-level" | "low-angle" | "high-angle" | "dutch-tilt" | "over-shoulder";
export type LightingSetupKind = "rembrandt" | "rim-backlight" | "overcast-soft" | "noir-hard" | "golden-hour";
export type DepthOfFieldKind = "deep-focus" | "balanced" | "shallow-bokeh";
export interface CinematographyParameters {
  readonly lensFocalMm: LensFocalMm; readonly cameraAngle: CameraAngleKind;
  readonly lightingSetup: LightingSetupKind; readonly backlightIntensityPct: number; readonly depthOfField: DepthOfFieldKind;
}
export interface CinematographyPreset {
  readonly presetId: string; readonly labelKo: string; readonly moodTagKo: string;
  readonly params: CinematographyParameters; readonly recommendedFStop: number; readonly bokehBlurPx: number; readonly summaryKo: string;
}
export interface ComposedCinematographyRecipe {
  readonly params: CinematographyParameters; readonly fieldOfViewDeg: number; readonly recommendedFStop: number;
  readonly bokehBlurPx: number; readonly keyToFillRatio: string; readonly rimLightStrength: number; readonly summaryKo: string;
}

export type ExpressiveMotionId =
  | "hesitant-approach" | "tense-turnback" | "joyful-leap"
  | "heavy-collapse" | "calm-exhale" | "sudden-recoil";
export interface ExpressiveMotionPreset {
  readonly motionId: ExpressiveMotionId; readonly phraseKo: string; readonly emotionCategoryKo: string;
  readonly cubicBezier: readonly [number, number, number, number]; readonly durationMs: number;
  readonly anticipationRatio: number; readonly overshootPct: number;
  readonly secondarySettleMs: number; readonly cameraFollowLagMs: number; readonly directionTipKo: string;
}

export type OutsourceStageKind = "storyboard" | "lineart" | "flat-color" | "shading-fx" | "background-3d" | "full-finishing";
export type OutsourceRightsScope = "serial-only" | "global-multi-platform" | "full-ip-buyout";
export interface OutsourceQuoteInput {
  readonly cutCount: number; readonly stageKind: OutsourceStageKind;
  readonly turnaroundDays: number; readonly revisionRounds: number;
  readonly commercialRightsScope?: OutsourceRightsScope; readonly platformCommissionPct?: number;
}
export interface QuoteMilestoneKrw { readonly stageLabelKo: string; readonly ratioPct: number; readonly amountKrw: number; }
export interface OutsourceQuoteResult {
  readonly ok: boolean; readonly errorCode?: "INVALID_INPUT"; readonly messageKo: string; readonly currency: "KRW";
  readonly unitRatePerCutKrw: number; readonly baseCutSubtotalKrw: number;
  readonly rushSurchargeRatePct: number; readonly rushSurchargeKrw: number;
  readonly includedRevisionRounds: number; readonly extraRevisionFeeKrw: number;
  readonly rightsSurchargeKrw: number; readonly platformFeeKrw: number;
  readonly subtotalExclVatKrw: number; readonly vatKrw: number; readonly totalIncVatKrw: number;
  readonly milestones: readonly QuoteMilestoneKrw[];
}

export type OneHandMacroBankId = "dialogue-balloon" | "sfx-onomatopoeia";
export interface OneHandMacroBinding {
  readonly keyCode: string; readonly keyCap: string; readonly bankId: OneHandMacroBankId;
  readonly labelKo: string; readonly insertText: string; readonly actionHintKo: string;
}

export const MERCH_PRODUCT_SPECS: Readonly<Record<MerchProductKind, MerchProductSpec>> = Object.freeze({
  "diecut-sticker": Object.freeze({ kind: "diecut-sticker", labelKo: "다이컷 스티커 (70×70mm)", defaultWidthMm: 70, defaultHeightMm: 70, defaultCutOffsetMm: 2.5, defaultBleedMm: 3, minDpi: 300, safeMarginMm: 3, includeKeyringHole: false }),
  "acrylic-keyring": Object.freeze({ kind: "acrylic-keyring", labelKo: "아크릴 키링 (60×80mm)", defaultWidthMm: 60, defaultHeightMm: 80, defaultCutOffsetMm: 3, defaultBleedMm: 3, minDpi: 300, safeMarginMm: 4, includeKeyringHole: true }),
  "art-postcard": Object.freeze({ kind: "art-postcard", labelKo: "아트 엽서 (100×148mm)", defaultWidthMm: 100, defaultHeightMm: 148, defaultCutOffsetMm: 2, defaultBleedMm: 3, minDpi: 300, safeMarginMm: 5, includeKeyringHole: false }),
});

export const CINEMATOGRAPHY_PRESETS: readonly CinematographyPreset[] = Object.freeze([
  Object.freeze({ presetId: "hero-entrance", labelKo: "주인공 등장 로우앵글", moodTagKo: "위압감·결의", params: Object.freeze({ lensFocalMm: 24, cameraAngle: "low-angle", lightingSetup: "rim-backlight", backlightIntensityPct: 78, depthOfField: "balanced" }), recommendedFStop: 4, bokehBlurPx: 3, summaryKo: "24mm 광각 로우앵글과 78% 림 역광으로 주인공 실루엣을 강조합니다." }),
  Object.freeze({ presetId: "intimate-confession", labelKo: "감정 클로즈업", moodTagKo: "친밀·여운", params: Object.freeze({ lensFocalMm: 85, cameraAngle: "eye-level", lightingSetup: "golden-hour", backlightIntensityPct: 55, depthOfField: "shallow-bokeh" }), recommendedFStop: 1.8, bokehBlurPx: 9, summaryKo: "85mm 인물 망원과 얕은 심도로 시선과 미세한 표정에 집중합니다." }),
  Object.freeze({ presetId: "alley-tension", labelKo: "골목 긴장 더치틸트", moodTagKo: "불안·대치", params: Object.freeze({ lensFocalMm: 35, cameraAngle: "dutch-tilt", lightingSetup: "noir-hard", backlightIntensityPct: 85, depthOfField: "deep-focus" }), recommendedFStop: 8, bokehBlurPx: 1, summaryKo: "35mm 기울어진 수평선과 강한 누아르 명암으로 위기감을 압축합니다." }),
  Object.freeze({ presetId: "action-impact", labelKo: "타격 순간 오버숄더", moodTagKo: "속도·충격", params: Object.freeze({ lensFocalMm: 35, cameraAngle: "over-shoulder", lightingSetup: "rembrandt", backlightIntensityPct: 64, depthOfField: "balanced" }), recommendedFStop: 4, bokehBlurPx: 3, summaryKo: "어깨 너머 35mm 동선 구도로 충돌의 거리감과 타격 방향을 선명하게 보여 줍니다." }),
  Object.freeze({ presetId: "quiet-epilogue", labelKo: "여운 원경 하이앵글", moodTagKo: "고요·정리", params: Object.freeze({ lensFocalMm: 50, cameraAngle: "high-angle", lightingSetup: "overcast-soft", backlightIntensityPct: 30, depthOfField: "deep-focus" }), recommendedFStop: 8, bokehBlurPx: 1, summaryKo: "50mm 표준 화각과 확산광으로 회차 마무리의 여백을 살립니다." }),
]);

export const EXPRESSIVE_MOTION_PRESETS: readonly ExpressiveMotionPreset[] = Object.freeze([
  Object.freeze({ motionId: "hesitant-approach", phraseKo: "망설이며 다가가는", emotionCategoryKo: "주저·조심", cubicBezier: Object.freeze([0.42, 0.0, 0.28, 1.0] as const), durationMs: 1180, anticipationRatio: 0.22, overshootPct: 0, secondarySettleMs: 240, cameraFollowLagMs: 160, directionTipKo: "초반 40% 구간에 미세한 멈칫 정지를 두고 손끝이 몸통보다 2프레임 늦게 따라가게 배치합니다." }),
  Object.freeze({ motionId: "tense-turnback", phraseKo: "긴장하며 돌아보는", emotionCategoryKo: "경계·긴장", cubicBezier: Object.freeze([0.18, 0.88, 0.24, 1.0] as const), durationMs: 520, anticipationRatio: 0.14, overshootPct: 2, secondarySettleMs: 120, cameraFollowLagMs: 60, directionTipKo: "시선이 먼저 이동한 뒤 턱과 어깨가 순서대로 회전하고 반동 없이 단단히 정지합니다." }),
  Object.freeze({ motionId: "joyful-leap", phraseKo: "설레며 뛰어오르는", emotionCategoryKo: "기쁨·탄력", cubicBezier: Object.freeze([0.22, 1.0, 0.36, 1.0] as const), durationMs: 680, anticipationRatio: 0.18, overshootPct: 14, secondarySettleMs: 210, cameraFollowLagMs: 90, directionTipKo: "도약 전 짧은 웅크림 후 정점에서 14% 탄성 오버슈트와 머리카락 지연 팔로우를 적용합니다." }),
  Object.freeze({ motionId: "heavy-collapse", phraseKo: "힘없이 주저앉는", emotionCategoryKo: "상실·피로", cubicBezier: Object.freeze([0.55, 0.06, 0.85, 0.25] as const), durationMs: 940, anticipationRatio: 0.08, overshootPct: 0, secondarySettleMs: 320, cameraFollowLagMs: 180, directionTipKo: "중력 가속 곡선으로 떨어지고 바닥 접촉 후 320ms 동안 어깨가 천천히 가라앉게 처리합니다." }),
  Object.freeze({ motionId: "calm-exhale", phraseKo: "안도하며 숨 고르는", emotionCategoryKo: "안도·이완", cubicBezier: Object.freeze([0.16, 0.72, 0.3, 1.0] as const), durationMs: 1320, anticipationRatio: 0.12, overshootPct: 0, secondarySettleMs: 280, cameraFollowLagMs: 210, directionTipKo: "긴 감속 곡선으로 긴장을 풀며 어깨선 하강과 카메라 미세 줌아웃을 동기화합니다." }),
  Object.freeze({ motionId: "sudden-recoil", phraseKo: "놀라며 움찔 물러서는", emotionCategoryKo: "충격·반사", cubicBezier: Object.freeze([0.08, 0.94, 0.18, 1.0] as const), durationMs: 360, anticipationRatio: 0.04, overshootPct: 6, secondarySettleMs: 140, cameraFollowLagMs: 40, directionTipKo: "첫 2프레임에 즉각 반사 변위를 주고 짧은 진동 정착으로 충격감을 전달합니다." }),
]);

export const ONE_HAND_KOREAN_MACRO_PROFILES: Readonly<Record<OneHandMacroBankId, readonly OneHandMacroBinding[]>> = Object.freeze({
  "dialogue-balloon": Object.freeze<readonly OneHandMacroBinding[]>([
    { keyCode: "KeyQ", keyCap: "Q", bankId: "dialogue-balloon", labelKo: "기본 말풍선", insertText: "잠깐, 지금 뭐라고 했어?", actionHintKo: "표준 타원 말풍선 즉시 배치" },
    { keyCode: "KeyW", keyCap: "W", bankId: "dialogue-balloon", labelKo: "말줄임표", insertText: "…", actionHintKo: "한글 호환 말줄임표 삽입" },
    { keyCode: "KeyE", keyCap: "E", bankId: "dialogue-balloon", labelKo: "강조 반문", insertText: "?!", actionHintKo: "충격 반문 부호 쌍 입력" },
    { keyCode: "KeyR", keyCap: "R", bankId: "dialogue-balloon", labelKo: "속마음 괄호", insertText: "(설마… 그때 그 사람?)", actionHintKo: "구름형 독백 말풍선 배치" },
    { keyCode: "KeyA", keyCap: "A", bankId: "dialogue-balloon", labelKo: "나레이션 박스", insertText: "[그날 밤, 모든 약속이 바뀌었다.]", actionHintKo: "사각 나레이션 프레임 생성" },
    { keyCode: "KeyS", keyCap: "S", bankId: "dialogue-balloon", labelKo: "어절 줄바꿈", insertText: "\n", actionHintKo: "말풍선 중앙 균형 줄바꿈" },
    { keyCode: "KeyD", keyCap: "D", bankId: "dialogue-balloon", labelKo: "외침 말풍선", insertText: "멈춰!!", actionHintKo: "가시형 외침 말풍선 전환" },
    { keyCode: "KeyF", keyCap: "F", bankId: "dialogue-balloon", labelKo: "속삭임 대사", insertText: "들리지 않게 조용히…", actionHintKo: "점선 소곤거림 말풍선 전환" },
    { keyCode: "KeyZ", keyCap: "Z", bankId: "dialogue-balloon", labelKo: "직전 말풍선 복제", insertText: "[복제: 직전 말풍선 스타일]", actionHintKo: "폰트·여백 유지 연속 배치" },
    { keyCode: "KeyX", keyCap: "X", bankId: "dialogue-balloon", labelKo: "꼬리 좌우 반전", insertText: "[꼬리 방향 좌우 전환]", actionHintKo: "화자 위치에 맞춰 꼬리 반전" },
    { keyCode: "KeyC", keyCap: "C", bankId: "dialogue-balloon", labelKo: "글자 +2pt", insertText: "[대사 크기 +2pt]", actionHintKo: "감정 고조 대사 확대" },
    { keyCode: "KeyV", keyCap: "V", bankId: "dialogue-balloon", labelKo: "글자 -2pt", insertText: "[대사 크기 -2pt]", actionHintKo: "속삭임·방백 축소" },
  ]),
  "sfx-onomatopoeia": Object.freeze<readonly OneHandMacroBinding[]>([
    { keyCode: "KeyQ", keyCap: "Q", bankId: "sfx-onomatopoeia", labelKo: "심박 긴장", insertText: "두근…", actionHintKo: "세로 떨림 브러시 효과음" },
    { keyCode: "KeyW", keyCap: "W", bankId: "sfx-onomatopoeia", labelKo: "섬광 번쩍", insertText: "번쩍!", actionHintKo: "역광 외곽선 강조 효과음" },
    { keyCode: "KeyE", keyCap: "E", bankId: "sfx-onomatopoeia", labelKo: "강타 충격", insertText: "쿵!!", actionHintKo: "굵은 기울기 충격 효과음" },
    { keyCode: "KeyR", keyCap: "R", bankId: "sfx-onomatopoeia", labelKo: "스침 움직임", insertText: "스윽—", actionHintKo: "동선 방향 흐림 효과음" },
    { keyCode: "KeyA", keyCap: "A", bankId: "sfx-onomatopoeia", labelKo: "발소리", insertText: "타박… 타박…", actionHintKo: "원근 크기 점감 발소리" },
    { keyCode: "KeyS", keyCap: "S", bankId: "sfx-onomatopoeia", labelKo: "바람 소리", insertText: "휘이잉—", actionHintKo: "곡선 패스 바람 효과음" },
    { keyCode: "KeyD", keyCap: "D", bankId: "sfx-onomatopoeia", labelKo: "문 열림", insertText: "끼이익—", actionHintKo: "긴장 문틈 효과음" },
    { keyCode: "KeyF", keyCap: "F", bankId: "sfx-onomatopoeia", labelKo: "파열 스파크", insertText: "파직!", actionHintKo: "날카로운 지그재그 스파크" },
    { keyCode: "KeyZ", keyCap: "Z", bankId: "sfx-onomatopoeia", labelKo: "셔터·자물쇠", insertText: "찰칵", actionHintKo: "인서트 컷 정밀 효과음" },
    { keyCode: "KeyX", keyCap: "X", bankId: "sfx-onomatopoeia", labelKo: "옷깃 스침", insertText: "바스락", actionHintKo: "정적 장면 미세 생활음" },
    { keyCode: "KeyC", keyCap: "C", bankId: "sfx-onomatopoeia", labelKo: "외곽선 토글", insertText: "[효과음 흰 외곽선 4px]", actionHintKo: "어두운 배경 가독성 확보" },
    { keyCode: "KeyV", keyCap: "V", bankId: "sfx-onomatopoeia", labelKo: "동선 기울기", insertText: "[기울기 -12deg 적용]", actionHintKo: "속도감 기울기 즉시 반영" },
  ]),
});

const MAX_MERCH_PIXELS = 64_000_000;
const RADIAL_SECTORS = 32;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const STAGE_UNIT_RATE_KRW: Readonly<Record<OutsourceStageKind, number>> = Object.freeze({
  storyboard: 6_000, lineart: 14_000, "flat-color": 9_000, "shading-fx": 12_000, "background-3d": 18_000, "full-finishing": 42_000,
});
const RIGHTS_SURCHARGE_PCT: Readonly<Record<OutsourceRightsScope, number>> = Object.freeze({
  "serial-only": 0, "global-multi-platform": 25, "full-ip-buyout": 60,
});

/** XML 속성값 특수문자 이스케이프(SVG 속성 주입 차단). */
export function escapeXmlAttr(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

/** XML 본문 텍스트 특수문자 이스케이프(SVG/XML 태그 주입 차단). */
export function escapeXmlText(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function formatFiniteMm(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError("비유한 SVG 좌표는 출력할 수 없습니다.");
  return value.toFixed(2);
}

function buildSvgPolygonPath(points: readonly PointMm[]): string {
  if (points.length === 0) return "";
  return `${points.map((pt, i) => `${i === 0 ? "M" : "L"} ${formatFiniteMm(pt.xMm)} ${formatFiniteMm(pt.yMm)}`).join(" ")} Z`;
}

/** 투명 RGBA 캐릭터 레이어 알파 윤곽에서 2~3mm 오프셋 SVG CutContour 칼선과 3mm 도련·300DPI 검수를 수행한다. */
export function compileMerchDiecutPackage(input: CompileMerchDiecutInput): CompiledMerchDiecutPackage {
  const spec = MERCH_PRODUCT_SPECS[input.productKind];
  if (!spec) throw new Error("지원하지 않는 굿즈 규격입니다.");
  const cutOffsetMm = input.cutOffsetMm ?? spec.defaultCutOffsetMm;
  const bleedMm = input.bleedMm ?? spec.defaultBleedMm;
  const alphaThreshold = input.alphaThreshold ?? 16;

  // 버퍼 접근·연산 전 64MP 차원 상한을 BigInt로 선행 검증한다.
  const validDims =
    Number.isSafeInteger(input.widthPx) && Number.isSafeInteger(input.heightPx) &&
    input.widthPx >= 16 && input.heightPx >= 16 &&
    BigInt(input.widthPx) * BigInt(input.heightPx) <= BigInt(MAX_MERCH_PIXELS);

  const invalid =
    !validDims ||
    !(input.rgba instanceof Uint8ClampedArray || input.rgba instanceof Uint8Array) ||
    input.rgba.length !== input.widthPx * input.heightPx * 4 ||
    typeof input.sourceDpi !== "number" || !Number.isFinite(input.sourceDpi) || input.sourceDpi <= 0 || input.sourceDpi > 2400 ||
    typeof cutOffsetMm !== "number" || !Number.isFinite(cutOffsetMm) || cutOffsetMm < 2 || cutOffsetMm > 3 ||
    typeof bleedMm !== "number" || !Number.isFinite(bleedMm) || bleedMm < 1 || bleedMm > 10 ||
    !Number.isSafeInteger(alphaThreshold) || alphaThreshold < 1 || alphaThreshold > 254;

  if (invalid) {
    return Object.freeze({
      ok: false, errorCode: "INVALID_INPUT",
      messageKo: "픽셀 크기(64MP 이하), 유한 DPI(>0), 칼선 오프셋(2~3mm), 도련(1~10mm) 입력이 유효하지 않습니다.",
      productSpec: spec, printReady: false, physicalWidthMm: 0, physicalHeightMm: 0, effectiveDpi: 0,
      cutOffsetMm: Number.isFinite(cutOffsetMm) ? cutOffsetMm : spec.defaultCutOffsetMm,
      bleedMm: Number.isFinite(bleedMm) ? bleedMm : spec.defaultBleedMm,
      opaqueCoveragePct: 0, cutContourPolygonMm: Object.freeze([]), bleedPolygonMm: Object.freeze([]),
      cutContourSvg: "", preflightChecks: Object.freeze([]),
    });
  }

  const { widthPx, heightPx, rgba } = input;
  const mmPerPx = 25.4 / input.sourceDpi;
  const physicalWidthMm = Number((widthPx * mmPerPx).toFixed(2));
  const physicalHeightMm = Number((heightPx * mmPerPx).toFixed(2));
  let minX = widthPx; let minY = heightPx; let maxX = -1; let maxY = -1;
  let opaqueCount = 0; let sumX = 0; let sumY = 0;

  for (let y = 0; y < heightPx; y += 1) {
    const row = y * widthPx * 4;
    for (let x = 0; x < widthPx; x += 1) {
      if (rgba[row + x * 4 + 3] >= alphaThreshold) {
        opaqueCount += 1; sumX += x; sumY += y;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }

  if (opaqueCount === 0) {
    return Object.freeze({
      ok: false, errorCode: "EMPTY_ALPHA_LAYER",
      messageKo: "레이어 전체가 투명하여 굿즈 칼선을 생성할 수 없습니다.",
      productSpec: spec, printReady: false, physicalWidthMm, physicalHeightMm, effectiveDpi: input.sourceDpi,
      cutOffsetMm, bleedMm, opaqueCoveragePct: 0, cutContourPolygonMm: Object.freeze([]), bleedPolygonMm: Object.freeze([]),
      cutContourSvg: "",
      preflightChecks: Object.freeze([Object.freeze({ checkId: "alpha-silhouette", labelKo: "투명 알파 윤곽 존재", passed: false, severity: "error", detailKo: "불투명 픽셀이 감지되지 않아 칼선 윤곽을 추출할 수 없습니다." })]),
    });
  }

  const cx = sumX / opaqueCount;
  const cy = sumY / opaqueCount;
  const sectorMaxR = new Float64Array(RADIAL_SECTORS);
  const sectorHit = new Uint8Array(RADIAL_SECTORS);

  for (let y = minY; y <= maxY; y += 1) {
    const row = y * widthPx * 4;
    for (let x = minX; x <= maxX; x += 1) {
      if (rgba[row + x * 4 + 3] < alphaThreshold) continue;
      const dx = x - cx; const dy = y - cy;
      let angle = Math.atan2(dy, dx);
      if (angle < 0) angle += Math.PI * 2;
      const sector = Math.min(RADIAL_SECTORS - 1, Math.floor((angle / (Math.PI * 2)) * RADIAL_SECTORS));
      const dist = Math.hypot(dx, dy);
      if (dist >= sectorMaxR[sector]) { sectorMaxR[sector] = dist; sectorHit[sector] = 1; }
    }
  }

  const fallbackR = Math.max(1, Math.hypot((maxX - minX) / 2, (maxY - minY) / 2) * 0.72);
  for (let s = 0; s < RADIAL_SECTORS; s += 1) {
    if (sectorHit[s] === 0) {
      const prev = sectorMaxR[(s - 1 + RADIAL_SECTORS) % RADIAL_SECTORS];
      const next = sectorMaxR[(s + 1) % RADIAL_SECTORS];
      sectorMaxR[s] = prev > 0 && next > 0 ? (prev + next) / 2 : fallbackR;
    }
  }

  const cxMm = cx * mmPerPx;
  const cyMm = cy * mmPerPx;
  const cutPoly: PointMm[] = [];
  const bleedPoly: PointMm[] = [];
  for (let s = 0; s < RADIAL_SECTORS; s += 1) {
    const angle = ((s + 0.5) / RADIAL_SECTORS) * Math.PI * 2;
    const cutR = sectorMaxR[s] * mmPerPx + cutOffsetMm;
    const bleedR = cutR + bleedMm;
    cutPoly.push(Object.freeze({ xMm: Number((cxMm + Math.cos(angle) * cutR).toFixed(2)), yMm: Number((cyMm + Math.sin(angle) * cutR).toFixed(2)) }));
    bleedPoly.push(Object.freeze({ xMm: Number((cxMm + Math.cos(angle) * bleedR).toFixed(2)), yMm: Number((cyMm + Math.sin(angle) * bleedR).toFixed(2)) }));
  }

  const minEdgeMarginMm = Number(Math.min(minX * mmPerPx, minY * mmPerPx, (widthPx - 1 - maxX) * mmPerPx, (heightPx - 1 - maxY) * mmPerPx).toFixed(2));
  const reqPadMm = Number((cutOffsetMm + bleedMm).toFixed(2));
  const minW = Math.ceil((spec.defaultWidthMm / 25.4) * spec.minDpi);
  const minH = Math.ceil((spec.defaultHeightMm / 25.4) * spec.minDpi);
  const dpiPassed = input.sourceDpi >= spec.minDpi;
  const minResPassed = widthPx >= minW && heightPx >= minH;
  const safeMarginPassed = minEdgeMarginMm >= reqPadMm;
  const opaqueCoveragePct = Math.round((opaqueCount / (widthPx * heightPx)) * 1000) / 10;

  const preflightChecks: readonly MerchPreflightCheck[] = Object.freeze([
    Object.freeze({ checkId: "alpha-silhouette", labelKo: "투명 알파 윤곽 추출", passed: true, severity: "error", detailKo: `불투명 영역 ${opaqueCoveragePct}%에서 ${RADIAL_SECTORS}꼭짓점 칼선 윤곽을 추출했습니다.` }),
    Object.freeze({ checkId: "dpi-300", labelKo: "300 DPI 인쇄 해상도", passed: dpiPassed, severity: "error", detailKo: dpiPassed ? `현재 ${input.sourceDpi} DPI로 상업 인쇄 기준(${spec.minDpi} DPI)을 충족합니다.` : `현재 ${input.sourceDpi} DPI로 인쇄 기준(${spec.minDpi} DPI)에 미달합니다.` }),
    Object.freeze({ checkId: "min-resolution", labelKo: "굿즈 규격 최소 픽셀 크기", passed: minResPassed, severity: "error", detailKo: minResPassed ? `${widthPx}×${heightPx}px로 최소 권장(${minW}×${minH}px)을 충족합니다.` : `${widthPx}×${heightPx}px로 최소 권장(${minW}×${minH}px)보다 작습니다.` }),
    Object.freeze({ checkId: "safe-margin", labelKo: "칼선·도련 안전 여백", passed: safeMarginPassed, severity: "warning", detailKo: safeMarginPassed ? `최소 외곽 여백 ${minEdgeMarginMm}mm가 칼선+도련(${reqPadMm}mm)을 확보했습니다.` : `최소 외곽 여백 ${minEdgeMarginMm}mm로 칼선+도련(${reqPadMm}mm)보다 좁습니다.` }),
  ]);

  const printReady = preflightChecks.filter((c) => c.severity === "error").every((c) => c.passed);
  const safeW = escapeXmlAttr(formatFiniteMm(physicalWidthMm));
  const safeH = escapeXmlAttr(formatFiniteMm(physicalHeightMm));
  const holeSvg = spec.includeKeyringHole
    ? `<circle id="KeyringPunchHole" cx="${escapeXmlAttr(formatFiniteMm(cxMm))}" cy="${escapeXmlAttr(formatFiniteMm(Math.max(4, minY * mmPerPx - 1.5)))}" r="1.75" fill="none" stroke="#EC008C" stroke-width="0.25" />`
    : "";
  const cutContourSvg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${safeW}mm" height="${safeH}mm" viewBox="0 0 ${safeW} ${safeH}" data-product-kind="${escapeXmlAttr(spec.kind)}">` +
    `<title>${escapeXmlText(spec.labelKo)}</title>` +
    `<g id="BleedBox"><path d="${escapeXmlAttr(buildSvgPolygonPath(bleedPoly))}" fill="none" stroke="#00AEEF" stroke-width="0.25" stroke-dasharray="1.5 1.0" /></g>` +
    `<g id="CutContour"><path d="${escapeXmlAttr(buildSvgPolygonPath(cutPoly))}" fill="none" stroke="#EC008C" stroke-width="0.3" />${holeSvg}</g>` +
    `<g id="SafeZone"><rect x="${escapeXmlAttr(formatFiniteMm(spec.safeMarginMm))}" y="${escapeXmlAttr(formatFiniteMm(spec.safeMarginMm))}" width="${escapeXmlAttr(formatFiniteMm(Math.max(1, physicalWidthMm - spec.safeMarginMm * 2)))}" height="${escapeXmlAttr(formatFiniteMm(Math.max(1, physicalHeightMm - spec.safeMarginMm * 2)))}" fill="none" stroke="#2E7D32" stroke-width="0.2" stroke-dasharray="1.0 1.0" /></g>` +
    `</svg>`;

  return Object.freeze({
    ok: true,
    messageKo: printReady ? `${spec.labelKo} 인쇄용 칼선(${cutOffsetMm}mm)·도련(${bleedMm}mm) SVG 패키지를 생성했습니다.` : `${spec.labelKo} 칼선 미리보기를 생성했으나 인쇄 필수 검수 항목을 보완해야 합니다.`,
    productSpec: spec, printReady, physicalWidthMm, physicalHeightMm, effectiveDpi: input.sourceDpi,
    cutOffsetMm, bleedMm, opaqueCoveragePct, cutContourPolygonMm: Object.freeze(cutPoly), bleedPolygonMm: Object.freeze(bleedPoly),
    cutContourSvg, preflightChecks,
  });
}

/** 구조화 연출 파라미터(화각·앵글·광원·역광·심도)를 제로-프롬프트 카메라/조명 레시피로 조합한다. */
export function composeCinematographyRecipe(params: CinematographyParameters): ComposedCinematographyRecipe {
  if (typeof params.backlightIntensityPct !== "number" || !Number.isFinite(params.backlightIntensityPct)) {
    throw new RangeError("역광 강도는 유한한 백분율 숫자여야 합니다.");
  }
  const backlight = Math.max(0, Math.min(100, Math.round(params.backlightIntensityPct)));
  const fieldOfViewDeg = Number((((2 * Math.atan(36 / (2 * params.lensFocalMm))) * 180) / Math.PI).toFixed(1));
  const recommendedFStop = params.depthOfField === "shallow-bokeh" ? 1.8 : params.depthOfField === "balanced" ? 4 : 8;
  const bokehBlurPx = params.depthOfField === "shallow-bokeh" ? 9 : params.depthOfField === "balanced" ? 3 : 1;
  const keyToFillRatio = params.lightingSetup === "noir-hard" ? "8:1" : params.lightingSetup === "rim-backlight" ? "6:1" : params.lightingSetup === "rembrandt" ? "4:1" : params.lightingSetup === "golden-hour" ? "3:1" : "1.5:1";
  const angleKo: Record<CameraAngleKind, string> = { "eye-level": "아이레벨", "low-angle": "로우앵글", "high-angle": "하이앵글", "dutch-tilt": "더치틸트", "over-shoulder": "오버숄더" };
  const lightKo: Record<LightingSetupKind, string> = { rembrandt: "렘브란트 키라이트", "rim-backlight": "강조 림 역광", "overcast-soft": "확산 소프트광", "noir-hard": "하드 누아르 명암", "golden-hour": "골든아워 사광" };
  const dofKo: Record<DepthOfFieldKind, string> = { "deep-focus": "팬포커스", balanced: "균형 심도", "shallow-bokeh": "얕은 아웃포커싱" };

  return Object.freeze({
    params: Object.freeze({ ...params, backlightIntensityPct: backlight }),
    fieldOfViewDeg, recommendedFStop, bokehBlurPx, keyToFillRatio,
    rimLightStrength: Number((backlight / 100).toFixed(2)),
    summaryKo: `${params.lensFocalMm}mm(시야각 ${fieldOfViewDeg}°) · ${angleKo[params.cameraAngle]} · ${lightKo[params.lightingSetup]}(역광 ${backlight}%) · ${dofKo[params.depthOfField]}(F${recommendedFStop})`,
  });
}

/** 한국어 감성 표현어 또는 프리셋 ID로 2D/3D 모션 커브 프리셋을 조회한다. */
export function resolveExpressiveMotionPreset(phraseOrId: string): ExpressiveMotionPreset | null {
  if (typeof phraseOrId !== "string") return null;
  const query = phraseOrId.trim();
  if (!query) return null;
  return (
    EXPRESSIVE_MOTION_PRESETS.find((p) => p.motionId === query || p.phraseKo === query) ??
    EXPRESSIVE_MOTION_PRESETS.find((p) => p.phraseKo.includes(query) || query.includes(p.phraseKo)) ??
    null
  );
}

const BIG_ZERO = BigInt(0);
const BIG_FIVE = BigInt(5);
const BIG_TEN = BigInt(10);
const BIG_THIRTY = BigInt(30);
const BIG_FORTY = BigInt(40);
const BIG_FIFTY = BigInt(50);
const BIG_HUNDRED = BigInt(100);

const mulPctRoundBigInt = (amount: bigint, pct: bigint): bigint => (amount * pct + BIG_FIFTY) / BIG_HUNDRED;

function toSafeKrwNumber(value: bigint): number {
  if (value < BIG_ZERO || value > MAX_SAFE_BIGINT) throw new RangeError("KRW 금액 안전 정수 범위를 초과했습니다.");
  const num = Number(value);
  if (!Number.isSafeInteger(num)) throw new RangeError("KRW 금액이 안전 정수가 아닙니다.");
  return num;
}

/** 컷 수·공정·마감일·수정 횟수 기반 BigInt 검증 정수 KRW 외주 자동 견적과 3단계 마일스톤을 계산한다. */
export function calculateOutsourceQuoteKrw(input: OutsourceQuoteInput): OutsourceQuoteResult {
  const rightsScope: OutsourceRightsScope = input.commercialRightsScope ?? "serial-only";
  const commissionPct = input.platformCommissionPct ?? 0;
  const unitRatePerCutKrw = STAGE_UNIT_RATE_KRW[input.stageKind];

  const valid =
    typeof unitRatePerCutKrw === "number" &&
    Number.isSafeInteger(input.cutCount) && input.cutCount >= 1 && input.cutCount <= 500 &&
    Number.isSafeInteger(input.turnaroundDays) && input.turnaroundDays >= 1 && input.turnaroundDays <= 90 &&
    Number.isSafeInteger(input.revisionRounds) && input.revisionRounds >= 0 && input.revisionRounds <= 20 &&
    Number.isSafeInteger(commissionPct) && commissionPct >= 0 && commissionPct <= 30 &&
    typeof RIGHTS_SURCHARGE_PCT[rightsScope] === "number";

  if (!valid) {
    return Object.freeze({
      ok: false, errorCode: "INVALID_INPUT",
      messageKo: "컷 수(1~500), 마감일(1~90일), 수정 횟수(0~20회), 공정 및 수수료율은 안전 정수여야 합니다.",
      currency: "KRW", unitRatePerCutKrw: 0, baseCutSubtotalKrw: 0, rushSurchargeRatePct: 0, rushSurchargeKrw: 0,
      includedRevisionRounds: 2, extraRevisionFeeKrw: 0, rightsSurchargeKrw: 0, platformFeeKrw: 0,
      subtotalExclVatKrw: 0, vatKrw: 0, totalIncVatKrw: 0, milestones: Object.freeze([]),
    });
  }

  const includedRevisionRounds = 2;
  const rushSurchargeRatePct = input.turnaroundDays <= 2 ? 35 : input.turnaroundDays <= 4 ? 20 : input.turnaroundDays <= 6 ? 10 : 0;
  const baseBig = BigInt(input.cutCount) * BigInt(unitRatePerCutKrw);
  const rushBig = mulPctRoundBigInt(baseBig, BigInt(rushSurchargeRatePct));
  const extraRevBig = mulPctRoundBigInt(baseBig, BigInt(Math.max(0, input.revisionRounds - includedRevisionRounds) * 12));
  const rightsBig = mulPctRoundBigInt(baseBig, BigInt(RIGHTS_SURCHARGE_PCT[rightsScope]));
  const beforePlatformBig = baseBig + rushBig + extraRevBig + rightsBig;
  const platformFeeBig = mulPctRoundBigInt(beforePlatformBig, BigInt(commissionPct));
  const subtotalBig = beforePlatformBig + platformFeeBig;
  const vatBig = (subtotalBig + BIG_FIVE) / BIG_TEN;
  const totalBig = subtotalBig + vatBig;
  const m1Big = (totalBig * BIG_THIRTY) / BIG_HUNDRED;
  const m2Big = (totalBig * BIG_FORTY) / BIG_HUNDRED;
  const m3Big = totalBig - m1Big - m2Big;

  const totalIncVatKrw = toSafeKrwNumber(totalBig);
  const m1 = toSafeKrwNumber(m1Big);
  const m2 = toSafeKrwNumber(m2Big);
  const m3 = toSafeKrwNumber(m3Big);
  if (m1 + m2 + m3 !== totalIncVatKrw) {
    throw new Error("마일스톤 합계 불변식 검증에 실패했습니다.");
  }

  return Object.freeze({
    ok: true,
    messageKo: `${input.cutCount}컷 기준 부가세 포함 ${totalIncVatKrw.toLocaleString("ko-KR")}원 견적을 산출했습니다.`,
    currency: "KRW",
    unitRatePerCutKrw,
    baseCutSubtotalKrw: toSafeKrwNumber(baseBig),
    rushSurchargeRatePct,
    rushSurchargeKrw: toSafeKrwNumber(rushBig),
    includedRevisionRounds,
    extraRevisionFeeKrw: toSafeKrwNumber(extraRevBig),
    rightsSurchargeKrw: toSafeKrwNumber(rightsBig),
    platformFeeKrw: toSafeKrwNumber(platformFeeBig),
    subtotalExclVatKrw: toSafeKrwNumber(subtotalBig),
    vatKrw: toSafeKrwNumber(vatBig),
    totalIncVatKrw,
    milestones: Object.freeze([
      Object.freeze({ stageLabelKo: "착수금 (작업 착수·자료 인수)", ratioPct: 30, amountKrw: m1 }),
      Object.freeze({ stageLabelKo: "중간 검수 (1차 러프·선화 확인)", ratioPct: 40, amountKrw: m2 }),
      Object.freeze({ stageLabelKo: "최종 납품 승인 (원본 파일 인계)", ratioPct: 30, amountKrw: m3 }),
    ]),
  });
}

/** 한손 펜 작업 키 입력을 한글 대사·효과음 매크로로 해석한다(수정키 조합은 무시). */
export function resolveOneHandMacroKeystroke(
  bankId: OneHandMacroBankId,
  keyCode: string,
  modifiers?: { readonly altKey?: boolean; readonly ctrlKey?: boolean; readonly metaKey?: boolean },
  customBindings?: readonly OneHandMacroBinding[],
): OneHandMacroBinding | null {
  if (modifiers?.altKey || modifiers?.ctrlKey || modifiers?.metaKey) return null;
  const pool = customBindings ?? ONE_HAND_KOREAN_MACRO_PROFILES[bankId];
  if (!Array.isArray(pool) || typeof keyCode !== "string") return null;
  const q = keyCode.trim().toLowerCase();
  return pool.find((item) => item.bankId === bankId && (item.keyCode.toLowerCase() === q || item.keyCap.toLowerCase() === q)) ?? null;
}

/** 지정 뱅크(`bankId`)와 `keyCode`가 모두 일치하는 한손 매크로 키만 비파괴로 재매핑한다. */
export function customizeOneHandMacroKey(
  bindings: readonly OneHandMacroBinding[],
  bankId: OneHandMacroBankId,
  keyCode: string,
  nextLabelKo: string,
  nextInsertText: string,
): readonly OneHandMacroBinding[] {
  if (bankId !== "dialogue-balloon" && bankId !== "sfx-onomatopoeia") {
    throw new Error("지원하지 않는 한손 매크로 뱅크입니다.");
  }
  const cleanKey = keyCode.trim();
  const cleanLabel = nextLabelKo.trim();
  if (!cleanKey || !cleanLabel || !nextInsertText) {
    throw new Error("매크로 키 코드, 라벨과 삽입 텍스트는 비워 둘 수 없습니다.");
  }
  return Object.freeze(
    bindings.map((b) =>
      b.bankId === bankId && b.keyCode === cleanKey
        ? Object.freeze({ ...b, labelKo: cleanLabel, insertText: nextInsertText })
        : b,
    ),
  );
}
