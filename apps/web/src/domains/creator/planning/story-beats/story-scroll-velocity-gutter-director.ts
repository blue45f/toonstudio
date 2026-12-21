/**
 * 세로 스크롤 웹툰 모바일 엄지 관성 스크롤 운동학(Inertial Thumb-Flick & Cognitive Braking ODE) 시뮬레이터 ·
 * 375×812 뷰포트 하단 클라이맥스 조기 노출(Spoiler Peek) 차단 여백 조율기 및 스크롤 호흡 청사진(`.svg`) 출고 엔진.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export const MOBILE_OLED_VIEWPORT_W = 375;
export const MOBILE_OLED_VIEWPORT_H = 812;
const BASE_CUT_RENDER_H = 520;

export interface CutScrollKinematicsSample {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly cutLabel: string;
  readonly topYPx: number;
  readonly panelHeightPx: number;
  readonly gutterAfterPx: number;
  readonly recommendedGutterPx: number;
  readonly entryVelocityPxPerSec: number;
  readonly dwellDurationSec: number;
  readonly hasSpoilerPeekRisk: boolean;
}

export interface WebtoonScrollKinematicsReport {
  readonly samples: readonly CutScrollKinematicsSample[];
  readonly totalStripHeightPx: number;
  readonly totalScrollDurationSec: number;
  readonly meanVelocityPxPerSec: number;
  readonly spoilerPeekViolationCount: number;
  readonly rushedTransitionCount: number;
  readonly pacingHarmonyScore: number;
  readonly summaryKo: string;
}

function escapeXml(raw: string): string {
  return raw.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/"/gu, "&quot;");
}

function countCutDialogueChars(cut: PlotrCutCard): number {
  let chars = 0;
  for (const d of cut.dialogues) chars += d.text.trim().length;
  return chars;
}

function computeActualGutterAfterCut(cut: PlotrCutCard, next?: PlotrCutCard): number {
  const weight = Math.max(0.55, Math.min(2.8, cut.panelHeightWeight ?? 1));
  const isContinuousScrollCombo =
    cut.panelType === "scroll-action" && next?.panelType === "scroll-action";
  const base = isContinuousScrollCombo ? 110 : 210;
  return Math.round(base * (0.55 + weight * 0.72));
}

function computeTargetDramaticGutterPx(
  curr: PlotrCutCard,
  next: PlotrCutCard | undefined,
  currPanelH: number,
): number {
  if (!next) return 240;
  const tensionJump = next.tensionScore - curr.tensionScore;
  const locationChanged =
    curr.locationName.trim() !== "" &&
    next.locationName.trim() !== "" &&
    curr.locationName.trim() !== next.locationName.trim();
  const flashbackBoundary = Boolean(curr.isFlashback) !== Boolean(next.isFlashback);

  // 고텐션 반전·클라이맥스 컷(>= 82점, 급상승 >= 15점) 직전: 812px 뷰포트 하단 조기 스포일러 차단 여백 확보
  if (next.tensionScore >= 82 && tensionJump >= 15) {
    return Math.max(380, Math.round(MOBILE_OLED_VIEWPORT_H - currPanelH * 0.56));
  }
  if (flashbackBoundary || locationChanged) {
    return 340;
  }
  if (curr.panelType === "scroll-action" && next.panelType === "scroll-action") {
    return 96;
  }
  return Math.round(160 + Math.max(0, next.tensionScore - 50) * 2.2);
}

/**
 * 375×812 모바일 화면에서 엄지 플릭 관성 감쇠(`μ = 1.85/s`)와 대사·텐션 인지 제동을 적분하여
 * 컷별 진입 스크롤 속도, 체류 시간, 하단 클라이맥스 조기 노출(Spoiler Peek) 위험을 선할당 `Float64Array`로 시뮬레이션한다.
 */
export function simulateWebtoonThumbScrollKinematics(
  doc: PlotrDocumentState,
): WebtoonScrollKinematicsReport {
  const cuts = doc.cuts;
  const n = cuts.length;
  if (n === 0) {
    return Object.freeze({
      samples: Object.freeze([]),
      totalStripHeightPx: 0,
      totalScrollDurationSec: 0,
      meanVelocityPxPerSec: 0,
      spoilerPeekViolationCount: 0,
      rushedTransitionCount: 0,
      pacingHarmonyScore: 100,
      summaryKo: "컷을 구성하면 모바일 엄지 스크롤 속도와 클라이맥스 스포일러 여백을 계산해요.",
    });
  }

  const topYBuf = new Float64Array(n);
  const heightBuf = new Float64Array(n);
  const gutterBuf = new Float64Array(n);
  const recGutterBuf = new Float64Array(n);
  const velBuf = new Float64Array(n);
  const dwellBuf = new Float64Array(n);
  const spoilerFlag = new Uint8Array(n);

  let cursorY = 48;
  let velocity = 980; // 초기 엄지 플릭 스크롤 속도 (px/s)
  let totalDwellSec = 0;
  let spoilerPeekViolationCount = 0;
  let rushedTransitionCount = 0;

  for (let i = 0; i < n; i += 1) {
    const cut = cuts[i]!;
    const next = cuts[i + 1];
    const weight = Math.max(0.6, Math.min(2.8, cut.panelHeightWeight ?? 1));
    const panelH = Math.round(BASE_CUT_RENDER_H * (0.72 + weight * 0.28));
    const actualGutter = computeActualGutterAfterCut(cut, next);
    const targetGutter = computeTargetDramaticGutterPx(cut, next, panelH);

    topYBuf[i] = cursorY;
    heightBuf[i] = panelH;
    gutterBuf[i] = actualGutter;
    recGutterBuf[i] = targetGutter;

    const dlgChars = countCutDialogueChars(cut);
    const isCloseupStop = cut.framingPreset === "closeup" || cut.panelType === "eye-closeup";
    // 대사량과 클로즈업 몰입도에 비례하는 인지 브레이킹 감속 계수
    const brakingFactor = Math.max(
      0.26,
      1 - Math.min(0.62, dlgChars * 0.011 + (isCloseupStop ? 0.18 : 0) + cut.tensionScore * 0.002),
    );
    const entryVel = Math.max(210, Math.min(1650, velocity * brakingFactor));
    velBuf[i] = entryVel;

    const readPauseSec = dlgChars * 0.055 + (isCloseupStop ? 0.42 : 0.15);
    const traverseSec = (panelH + actualGutter) / entryVel + readPauseSec;
    dwellBuf[i] = traverseSec;
    totalDwellSec += traverseSec;

    // 다음 컷이 고텐션 반전/클라이맥스인데 현재 컷 중앙을 읽는 시점(viewportTop = topY - 80)에 다음 컷 상단이 812px 화면 안에 들어오면 조기 스포일러
    if (next && next.tensionScore >= 82 && next.tensionScore - cut.tensionScore >= 15) {
      const readerViewportBottom = cursorY - 60 + MOBILE_OLED_VIEWPORT_H;
      const nextCutTop = cursorY + panelH + actualGutter;
      if (nextCutTop < readerViewportBottom - 24) {
        spoilerFlag[i] = 1;
        spoilerPeekViolationCount += 1;
      }
    }

    if (next && actualGutter + 75 < targetGutter) {
      rushedTransitionCount += 1;
    }

    // 여백 구간 동안 다음 엄지 플릭 가속 회복 (긴 여백일수록 서스펜스 감속 유지)
    const flickRecovery = actualGutter < 150 ? 1240 : actualGutter > 360 ? 680 : 940;
    velocity = entryVel * 0.38 + flickRecovery * 0.62;
    cursorY += panelH + actualGutter;
  }

  const samples: CutScrollKinematicsSample[] = [];
  for (let i = 0; i < n; i += 1) {
    const cut = cuts[i]!;
    samples.push(
      Object.freeze({
        cutId: cut.id,
        cutNumber: i + 1,
        cutLabel: cut.sceneTitle,
        topYPx: Math.round(topYBuf[i] ?? 0),
        panelHeightPx: Math.round(heightBuf[i] ?? BASE_CUT_RENDER_H),
        gutterAfterPx: Math.round(gutterBuf[i] ?? 180),
        recommendedGutterPx: Math.round(recGutterBuf[i] ?? 180),
        entryVelocityPxPerSec: Math.round(velBuf[i] ?? 800),
        dwellDurationSec: Number((dwellBuf[i] ?? 1).toFixed(2)),
        hasSpoilerPeekRisk: (spoilerFlag[i] ?? 0) === 1,
      }),
    );
  }

  const totalStripHeightPx = Math.round(cursorY);
  const totalScrollDurationSec = Number(totalDwellSec.toFixed(1));
  const meanVelocityPxPerSec =
    totalDwellSec > 0 ? Math.round(totalStripHeightPx / totalDwellSec) : 0;
  const pacingHarmonyScore = Math.max(
    18,
    100 - spoilerPeekViolationCount * 18 - rushedTransitionCount * 10,
  );

  const summaryKo =
    spoilerPeekViolationCount === 0 && rushedTransitionCount === 0
      ? `총 세로 ${totalStripHeightPx.toLocaleString()}px · 정독 스크롤 ${totalScrollDurationSec}초 · 클라이맥스 조기 노출 0건 (${pacingHarmonyScore}점)`
      : `하단 스포일러 노출 ${spoilerPeekViolationCount}곳 · 급박 여백 ${rushedTransitionCount}곳 감지 (총 ${totalScrollDurationSec}초)`;

  return Object.freeze({
    samples: Object.freeze(samples),
    totalStripHeightPx,
    totalScrollDurationSec,
    meanVelocityPxPerSec,
    spoilerPeekViolationCount,
    rushedTransitionCount,
    pacingHarmonyScore,
    summaryKo,
  });
}

/**
 * 클라이맥스 직전 뷰포트 스포일러 침범과 장소·회상 전환 급발진을 해소하도록
 * 컷별 세로 여백 가중치(`panelHeightWeight`)와 재생 호흡(`durationSec`)을 원클릭 조율한다.
 */
export function calibrateEpisodeVerticalScrollPacing(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly beforeReport: WebtoonScrollKinematicsReport;
  readonly afterReport: WebtoonScrollKinematicsReport;
  readonly calibratedCutCount: number;
} {
  const beforeReport = simulateWebtoonThumbScrollKinematics(doc);
  if (beforeReport.spoilerPeekViolationCount === 0 && beforeReport.rushedTransitionCount === 0) {
    return Object.freeze({
      nextDocument: doc,
      beforeReport,
      afterReport: beforeReport,
      calibratedCutCount: 0,
    });
  }

  let calibratedCutCount = 0;
  const nextCuts: readonly PlotrCutCard[] = Object.freeze(
    doc.cuts.map((cut, idx) => {
      const sample = beforeReport.samples[idx];
      if (!sample) return cut;
      if (!sample.hasSpoilerPeekRisk && sample.gutterAfterPx + 75 >= sample.recommendedGutterPx) {
        return cut;
      }

      const next = doc.cuts[idx + 1];
      const isContinuousScrollCombo =
        cut.panelType === "scroll-action" && next?.panelType === "scroll-action";
      const base = isContinuousScrollCombo ? 110 : 210;
      const neededWeight = ((sample.recommendedGutterPx + 42) / base - 0.55) / 0.72;
      const clampedWeight = Number(Math.max(0.75, Math.min(2.75, neededWeight)).toFixed(2));
      if (Math.abs(clampedWeight - (cut.panelHeightWeight ?? 1)) < 0.03) return cut;

      calibratedCutCount += 1;
      return Object.freeze({
        ...cut,
        panelHeightWeight: clampedWeight,
        durationSec: Number(Math.max(cut.durationSec ?? 3.5, sample.dwellDurationSec).toFixed(1)),
      });
    }),
  );

  const nextDocument: PlotrDocumentState =
    calibratedCutCount > 0 ? Object.freeze({ ...doc, cuts: nextCuts }) : doc;
  const afterReport = simulateWebtoonThumbScrollKinematics(nextDocument);

  return Object.freeze({
    nextDocument,
    beforeReport,
    afterReport,
    calibratedCutCount,
  });
}

/**
 * 375×812 모바일 화면 프레임 대비 세로 원고 스트립 배치와 스크롤 속도 곡선을 시각화한 청사진(`.svg`)을 출고한다.
 */
export function exportVerticalScrollPacingStripSvg(
  title: string,
  report: WebtoonScrollKinematicsReport,
): string {
  const width = 680;
  const height = 340;
  const n = Math.max(1, report.samples.length);
  const plotX = 58;
  const plotY = 78;
  const plotW = 586;
  const plotH = 210;
  const colW = Number((plotW / n).toFixed(2));

  const barsAndCurve: string[] = [];
  const velPoints: string[] = [];

  report.samples.forEach((s, idx) => {
    const cx = Number((plotX + idx * colW + colW * 0.5).toFixed(1));
    const gutterBarH = Math.min(plotH - 18, Math.round((s.gutterAfterPx / 620) * plotH));
    const by = plotY + plotH - gutterBarH;
    const fill = s.hasSpoilerPeekRisk ? "oklch(0.66 0.2 32)" : "oklch(0.62 0.14 235)";
    barsAndCurve.push(
      `<rect x="${(cx - Math.min(18, colW * 0.34)).toFixed(1)}" y="${by}" width="${Math.max(6, Math.min(36, colW * 0.68)).toFixed(1)}" height="${gutterBarH}" rx="4" fill="${fill}" fill-opacity="0.72" />`,
      `<text x="${cx}" y="${plotY + plotH + 18}" text-anchor="middle" font-family="monospace" font-size="10.5" fill="oklch(0.76 0.03 250)">#${s.cutNumber}</text>`,
    );
    const vy = Number((plotY + plotH - Math.min(1, s.entryVelocityPxPerSec / 1500) * (plotH - 16)).toFixed(1));
    velPoints.push(`${cx},${vy}`);
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-scroll-kinematics-svg">`,
    `  <rect width="${width}" height="${height}" rx="16" fill="oklch(0.16 0.015 255)" />`,
    `  <text x="24" y="30" font-family="Pretendard, sans-serif" font-size="15" font-weight="700" fill="oklch(0.97 0.01 250)">${escapeXml(title.trim() || "웹툰 회차")} — 375×812 모바일 세로 스크롤 여백 &amp; 관성 속도 설계도</text>`,
    `  <text x="24" y="50" font-family="Pretendard, sans-serif" font-size="11.5" fill="oklch(0.75 0.03 250)">${escapeXml(report.summaryKo)}</text>`,
    `  <rect x="${plotX}" y="${plotY}" width="${plotW}" height="${plotH}" rx="8" fill="oklch(0.2 0.015 255)" stroke="oklch(0.3 0.02 255)" />`,
    `  ${barsAndCurve.join("\n  ")}`,
    velPoints.length >= 2
      ? `  <polyline points="${velPoints.join(" ")}" fill="none" stroke="oklch(0.82 0.16 85)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />`
      : "",
    `</svg>`,
  ]
    .filter(Boolean)
    .join("\n");
}
