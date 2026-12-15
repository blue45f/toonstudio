/**
 * Track-12: 독자 3종 기기 현실성 점검(OLED/야외/보급형 LCD)·모바일 스크롤 속도계
 * 및 인터랙티브 감독판 Rights BOM 커버리지 게이트.
 */

export type ReaderScreenProfileId = "oled-dark" | "sunlight-mobile" | "budget-lcd";
export type ReaderPacingVerdict = "no-data" | "too-dense" | "balanced" | "too-sparse";
export type RightsBomItemStatus = "cleared" | "unverified" | "blocked";

export interface OklchColor {
  readonly l: number;
  readonly c: number;
  readonly h: number;
}

export interface ReaderPanelContrastInput {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly foreground: OklchColor;
  readonly background: OklchColor;
  readonly hasTextOverlay: boolean;
  readonly heightPx: number;
  readonly syllableCount: number;
  readonly emotionalBeatWeight: number;
}

export interface ScreenContrastCheck {
  readonly screenProfile: ReaderScreenProfileId;
  readonly screenLabelKo: string;
  readonly wcagContrastRatio: number;
  readonly oklchLightnessDelta: number;
  readonly requiredMinRatio: number;
  readonly passes: boolean;
  readonly fixHintKo: string | null;
}

export interface PanelRealityReport {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly screens: readonly ScreenContrastCheck[];
  readonly allScreensPass: boolean;
  readonly readingSec: number;
  readonly estimatedScrollPxPerSec: number;
}

export interface ReaderRealityAndScrollReport {
  readonly panels: readonly PanelRealityReport[];
  readonly failingScreenChecksCount: number;
  readonly averageScrollPxPerSec: number;
  readonly totalEstimatedReadingSec: number;
  readonly emotionalBeatDensityPerMin: number;
  readonly pacingVerdict: ReaderPacingVerdict;
  readonly pacingSummaryKo: string;
}

export interface RightsBomAssetRecord {
  readonly assetId: string;
  readonly assetNameKo: string;
  readonly assetKind: "font" | "brush" | "3d-prop" | "tone-pack";
  readonly licenseStatus: RightsBomItemStatus;
}

export interface DirectorsCutLayerToggle {
  readonly layerId: string;
  readonly labelKo: string;
  readonly defaultVisible: boolean;
}

export interface DirectorsCutCommentaryPin {
  readonly pinId: string;
  readonly cutId: string;
  readonly xNorm: number;
  readonly yNorm: number;
  readonly noteKo: string;
}

export interface InteractiveDirectorsCutInput {
  readonly episodeId: string;
  readonly episodeTitleKo: string;
  readonly usedAssetIds: readonly string[];
  readonly layerToggles: readonly DirectorsCutLayerToggle[];
  readonly commentaryPins: readonly DirectorsCutCommentaryPin[];
  readonly rightsBomItems: readonly RightsBomAssetRecord[];
}

export interface InteractiveDirectorsCutPackage {
  readonly episodeId: string;
  readonly episodeTitleKo: string;
  readonly requiresRightsBomCheck: true;
  readonly exportAllowed: boolean;
  readonly clearedAssetCount: number;
  readonly totalAssetCount: number;
  readonly coveredUsedAssetCount: number;
  readonly totalUsedAssetCount: number;
  readonly blockingReasonsKo: readonly string[];
  readonly layerToggles: readonly DirectorsCutLayerToggle[];
  readonly commentaryPins: readonly DirectorsCutCommentaryPin[];
}

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/** OKLCH 색상을 선형 sRGB를 거쳐 WCAG 2.1 상대 휘도(0..1)로 변환한다. */
export function oklchToRelativeLuminance(color: OklchColor): number {
  const l = clampFinite(color.l, 0, 1, 0.5);
  const c = clampFinite(color.c, 0, 0.4, 0);
  const wrappedH = Number.isFinite(color.h) ? ((color.h % 360) + 360) % 360 : 0;
  const hRad = (wrappedH * Math.PI) / 180;
  const a = c * Math.cos(hRad);
  const b = c * Math.sin(hRad);

  const lPrime = l + 0.3963377774 * a + 0.2158037573 * b;
  const mPrime = l - 0.1055613458 * a - 0.0638541728 * b;
  const sPrime = l - 0.0894841775 * a - 1.291485548 * b;
  const lCube = lPrime ** 3;
  const mCube = mPrime ** 3;
  const sCube = sPrime ** 3;

  const rLin = clampFinite(4.0767416621 * lCube - 3.3077115913 * mCube + 0.2309699292 * sCube, 0, 1, 0);
  const gLin = clampFinite(-1.2684380046 * lCube + 2.6097574011 * mCube - 0.3413193965 * sCube, 0, 1, 0);
  const bLin = clampFinite(-0.0041960863 * lCube - 0.7034186147 * mCube + 1.707614701 * sCube, 0, 1, 0);
  return clampFinite(0.2126 * rLin + 0.7152 * gLin + 0.0722 * bLin, 0, 1, 0);
}

function applyReaderScreenLuminanceModel(baseLuminance: number, profile: ReaderScreenProfileId): number {
  if (profile === "oled-dark") return clampFinite(Math.pow(baseLuminance, 1.18) * 0.92 + 0.002, 0, 1, 0);
  if (profile === "sunlight-mobile") return clampFinite(baseLuminance * 0.76 + 0.15, 0, 1, 0.15);
  return clampFinite(0.045 + baseLuminance * 0.835, 0, 1, 0.045);
}

const SCREEN_PROFILE_META: readonly { readonly id: ReaderScreenProfileId; readonly labelKo: string; readonly hintKo: string }[] = [
  { id: "oled-dark", labelKo: "어두운 밤 OLED 폰", hintKo: "어두운 화면에서 선·인물이 묻힐 수 있어 암부 명도를 0.08 이상 올려 보세요." },
  { id: "sunlight-mobile", labelKo: "한낮 야외 스마트폰", hintKo: "야외 눈부심에서도 읽히도록 대사·실루엣 명암 차이를 더 벌려 보세요." },
  { id: "budget-lcd", labelKo: "보급형 LCD 태블릿", hintKo: "보급형 LCD 암부 들뜸을 고려해 배경과 전경 명도 차이를 확보해 보세요." },
];

export function evaluateReaderRealityAndScroll(
  panels: readonly ReaderPanelContrastInput[],
): ReaderRealityAndScrollReport {
  if (panels.length === 0) {
    return {
      panels: [],
      failingScreenChecksCount: 0,
      averageScrollPxPerSec: 0,
      totalEstimatedReadingSec: 0,
      emotionalBeatDensityPerMin: 0,
      pacingVerdict: "no-data",
      pacingSummaryKo: "점검할 컷 패널 데이터가 없습니다.",
    };
  }

  let failingScreenChecksCount = 0;
  let totalHeightPx = 0;
  let totalReadingSec = 0;
  let totalBeatWeight = 0;

  const panelReports: PanelRealityReport[] = panels.map((panel, idx) => {
    const fgL = clampFinite(panel.foreground.l, 0, 1, 0.5);
    const bgL = clampFinite(panel.background.l, 0, 1, 0.5);
    const fgBaseLum = oklchToRelativeLuminance(panel.foreground);
    const bgBaseLum = oklchToRelativeLuminance(panel.background);
    const oklchLightnessDelta = Math.round(Math.abs(fgL - bgL) * 1000) / 1000;
    const requiredMinRatio = panel.hasTextOverlay ? 4.5 : 3.0;

    const screens: ScreenContrastCheck[] = SCREEN_PROFILE_META.map((meta) => {
      const fgEff = applyReaderScreenLuminanceModel(fgBaseLum, meta.id);
      const bgEff = applyReaderScreenLuminanceModel(bgBaseLum, meta.id);
      const hi = Math.max(fgEff, bgEff);
      const lo = Math.min(fgEff, bgEff);
      const wcagContrastRatio = Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
      const passes = wcagContrastRatio >= requiredMinRatio && oklchLightnessDelta >= 0.22;
      if (!passes) failingScreenChecksCount += 1;
      return { screenProfile: meta.id, screenLabelKo: meta.labelKo, wcagContrastRatio, oklchLightnessDelta, requiredMinRatio, passes, fixHintKo: passes ? null : meta.hintKo };
    });

    const safeHeightPx = clampFinite(panel.heightPx, 200, 12_000, 1200);
    const safeSyllables = clampFinite(panel.syllableCount, 0, 500, 0);
    const safeBeat = clampFinite(panel.emotionalBeatWeight, 0.2, 5, 1);
    const readingSec = Math.round((0.9 + safeSyllables * 0.14 + safeBeat * 0.45) * 10) / 10;
    const estimatedScrollPxPerSec = Math.round((safeHeightPx / Math.max(0.5, readingSec)) * 10) / 10;

    totalHeightPx += safeHeightPx;
    totalReadingSec += readingSec;
    totalBeatWeight += safeBeat;
    const safeCutNumber = Number.isFinite(panel.cutNumber) ? Math.max(1, Math.floor(panel.cutNumber)) : idx + 1;
    return { cutId: panel.cutId, cutNumber: safeCutNumber, screens, allScreensPass: screens.every((s) => s.passes), readingSec, estimatedScrollPxPerSec };
  });

  const totalEstimatedReadingSec = Math.round(totalReadingSec * 10) / 10;
  const averageScrollPxPerSec = totalEstimatedReadingSec > 0 ? Math.round((totalHeightPx / totalEstimatedReadingSec) * 10) / 10 : 0;
  const emotionalBeatDensityPerMin = totalEstimatedReadingSec > 0 ? Math.round((totalBeatWeight / totalEstimatedReadingSec) * 600) / 10 : 0;

  let pacingVerdict: ReaderPacingVerdict = "balanced";
  let pacingSummaryKo = `평균 스크롤 속도 ${averageScrollPxPerSec} px/s, 분당 감정 비트 ${emotionalBeatDensityPerMin}회로 모바일 읽기 호흡이 안정적입니다.`;
  if (averageScrollPxPerSec < 220) {
    pacingVerdict = "too-dense";
    pacingSummaryKo = `평균 ${averageScrollPxPerSec} px/s로 대사·정보 밀도가 높습니다. 컷 사이 호흡 여백을 조금 늘려 보세요.`;
  } else if (averageScrollPxPerSec > 680) {
    pacingVerdict = "too-sparse";
    pacingSummaryKo = `평균 ${averageScrollPxPerSec} px/s로 스크롤이 빠르게 지나갑니다. 핵심 컷에 시선 멈춤 포인트를 넣어 보세요.`;
  }

  return { panels: panelReports, failingScreenChecksCount, averageScrollPxPerSec, totalEstimatedReadingSec, emotionalBeatDensityPerMin, pacingVerdict, pacingSummaryKo };
}

/**
 * 인터랙티브 감독판 패키지(P1-8: usedAssetIds 커버리지 검증, 빈 assetId 차단, 중복 레코드 미승인 차단).
 */
export function buildInteractiveDirectorsCutPackage(input: InteractiveDirectorsCutInput): InteractiveDirectorsCutPackage {
  const blockingReasonsKo: string[] = [];
  const usedIds = Array.isArray(input.usedAssetIds) ? input.usedAssetIds : [];

  if (usedIds.length === 0) {
    blockingReasonsKo.push("사용 에셋 목록(usedAssetIds)이 비어 있어 출고 권리를 확인할 수 없습니다.");
  }
  if (!Array.isArray(input.rightsBomItems) || input.rightsBomItems.length === 0) {
    blockingReasonsKo.push("Rights BOM 라이선스 목록이 비어 있어 감독판 내보내기를 차단했습니다.");
  }

  const bomById = new Map<string, RightsBomAssetRecord[]>();
  let clearedAssetCount = 0;

  for (const item of input.rightsBomItems) {
    const id = typeof item.assetId === "string" ? item.assetId.trim() : "";
    if (id.length === 0) {
      blockingReasonsKo.push("[무효] assetId가 비어 있거나 문자열이 아닌 Rights BOM 항목이 포함되어 있습니다.");
      continue;
    }
    const list = bomById.get(id);
    if (list === undefined) bomById.set(id, [item]);
    else list.push(item);

    if (item.licenseStatus === "cleared") clearedAssetCount += 1;
    else if (item.licenseStatus === "blocked") blockingReasonsKo.push(`[차단] ${item.assetNameKo} (${item.assetKind}) 라이선스가 출고 불가 상태입니다.`);
    else blockingReasonsKo.push(`[미확인] ${item.assetNameKo} (${item.assetKind}) 권리 검증이 완료되지 않았습니다.`);
  }

  const uniqueUsedIds: string[] = [];
  const seenUsed = new Set<string>();
  for (const rawId of usedIds) {
    const id = typeof rawId === "string" ? rawId.trim() : "";
    if (id.length === 0) {
      blockingReasonsKo.push("[무효] usedAssetIds에 비어 있거나 문자열이 아닌 에셋 ID가 포함되어 있습니다.");
      continue;
    }
    if (!seenUsed.has(id)) {
      seenUsed.add(id);
      uniqueUsedIds.push(id);
    }
  }

  let coveredUsedAssetCount = 0;
  for (const usedId of uniqueUsedIds) {
    const records = bomById.get(usedId);
    if (!records || records.length === 0) {
      blockingReasonsKo.push(`[누락] 사용 에셋(${usedId})의 Rights BOM 항목이 누락되어 출고를 차단했습니다.`);
      continue;
    }
    if (!records.every((rec) => rec.licenseStatus === "cleared")) {
      blockingReasonsKo.push(`[중복/미승인] 사용 에셋(${usedId})의 Rights BOM 기록 중 미확인 또는 차단 항목이 있습니다.`);
      continue;
    }
    coveredUsedAssetCount += 1;
  }

  return {
    episodeId: input.episodeId,
    episodeTitleKo: input.episodeTitleKo,
    requiresRightsBomCheck: true,
    exportAllowed: blockingReasonsKo.length === 0,
    clearedAssetCount,
    totalAssetCount: input.rightsBomItems.length,
    coveredUsedAssetCount,
    totalUsedAssetCount: uniqueUsedIds.length,
    blockingReasonsKo,
    layerToggles: [...input.layerToggles],
    commentaryPins: input.commentaryPins.map((pin) => ({
      ...pin,
      xNorm: clampFinite(pin.xNorm, 0, 1, 0.5),
      yNorm: clampFinite(pin.yNorm, 0, 1, 0.5),
    })),
  };
}
