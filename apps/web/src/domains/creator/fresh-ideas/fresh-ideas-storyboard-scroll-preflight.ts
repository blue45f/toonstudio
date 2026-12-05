/**
 * Fresh Ideas Mode A — 375px 모바일 세로 스크롤 리듬 · 광학 줄바꿈 · S-커브 시선 유도선 프리플라이트 엔진.
 *
 * 순수 TypeScript 도메인 모듈 (React/DOM/네트워크 무의존).
 * 3컷·4컷 콘티 초안 패킷의 각 컷에 대해:
 * 1) 한국어 어절 유지(`keep-all`) 기반 균형 줄바꿈, 마지막 줄 고아 어절 방지, 시간차 호흡(`//`) 이중 로브 분리,
 * 2) 카메라 샷 전환별 세로 스크롤 여백(`px`) 및 모바일 `375×812` 체류 시간(`초`) 산출,
 * 3) `375px` S-커브 시선 유도선(`eyeFlowSvgPathD`) 좌표·사카드 각도(`deg`)·시선 점수(`0..100`) 및 말풍선 안전영역(`<= 28%`) 검증을 수행한다.
 */

import type {
  FreshIdeasThreeCutStoryboardPacket,
  StoryboardCameraShotCode,
  StoryboardSeedCutV3,
} from "./fresh-ideas-storyboard-seed-packet";
import type {
  GenreLockModeId,
  WebtoonCutArchetypeId,
} from "../bg3d/studio-bg3d-shot-continuity-linked-ink";
import {
  buildEyeFlowSmoothSvgPath,
  splitPacedDialogueBeats,
} from "../lettering/studio-bubble-double-lobe-flow";

export function recommendBg3dArchetypeFromPacket(
  packet: FreshIdeasThreeCutStoryboardPacket,
  lockMode: GenreLockModeId,
): WebtoonCutArchetypeId {
  const shots = packet.cuts.map((cut) => cut.cameraShotCode);
  if (shots.includes("ECU") || shots.includes("CU")) {
    return lockMode === "rofan-salon-lock" ? "rofan-salon-closeup" : "emotion-closeup";
  }
  if (shots.includes("LOW") || shots.includes("EWS")) {
    return "action-impact";
  }
  return "dialogue-medium";
}

export type MobileBalloonSlot = "left" | "center" | "right";

export interface CutScrollPreflightItem {
  readonly cutNumber: 1 | 2 | 3 | 4;
  readonly beatRoleKo: string;
  readonly cameraShotCode: StoryboardCameraShotCode;
  readonly opticalLinesKo: readonly string[];
  readonly isDoubleLobe: boolean;
  readonly upperLobeLinesKo?: readonly string[];
  readonly lowerLobeLinesKo?: readonly string[];
  readonly balloonSlot: MobileBalloonSlot;
  readonly eyeAnchorX: number;
  readonly eyeAnchorY: number;
  readonly saccadeAngleDeg: number | null;
  readonly lineCount: number;
  readonly maxLineChars: number;
  readonly orphanFree: boolean;
  readonly bubbleAreaRatioPct: number;
  readonly safeZonePassed: boolean;
  readonly gutterAfterPx: number;
  readonly gutterReasonKo: string;
  readonly dwellSeconds: number;
}

export interface StoryboardEyeFlowWaypoint375 {
  readonly step: number;
  readonly cutNumber: number;
  readonly x: number;
  readonly y: number;
  readonly labelKo: string;
}

export interface StoryboardScrollPreflightReport {
  readonly packetId: string;
  readonly viewportWidthPx: 375;
  readonly totalTrackHeightPx: number;
  readonly totalGutterPx: number;
  readonly totalDwellSeconds: number;
  readonly allSafeZonePassed: boolean;
  readonly allOrphanFree: boolean;
  readonly doubleLobeCutCount: number;
  readonly eyeFlowScore: number;
  readonly eyeFlowPassed: boolean;
  readonly eyeFlowWaypoints: readonly StoryboardEyeFlowWaypoint375[];
  readonly eyeFlowSvgPathD: string;
  readonly items: readonly CutScrollPreflightItem[];
  readonly summaryBadgeKo: string;
  readonly shootingSheetMarkdownKo: string;
}

function countNonSpace(text: string): number {
  return text.replace(/\s+/gu, "").length;
}

/**
 * 한국어 어절 단위로 줄 길이를 균형 있게 분할하며 마지막 줄이 지나치게 짧은 고아 어절(3자 이하)이 되지 않도록 재조정한다.
 */
export function wrapKoreanBalloonLinesOptical(
  dialogueKo: string,
  targetCharsPerLine = 15,
): readonly string[] {
  const normalized = dialogueKo.replace(/\s+/gu, " ").trim();
  if (!normalized) return Object.freeze([]);
  if (countNonSpace(normalized) <= targetCharsPerLine) {
    return Object.freeze([normalized]);
  }

  const words = normalized.split(" ").filter(Boolean);
  if (words.length <= 1) {
    return Object.freeze([normalized]);
  }

  const lines: string[] = [];
  let currentWords: string[] = [];
  let currentChars = 0;

  for (const word of words) {
    const wordChars = countNonSpace(word);
    if (currentWords.length > 0 && currentChars + wordChars > targetCharsPerLine) {
      lines.push(currentWords.join(" "));
      currentWords = [word];
      currentChars = wordChars;
    } else {
      currentWords.push(word);
      currentChars += wordChars;
    }
  }
  if (currentWords.length > 0) {
    lines.push(currentWords.join(" "));
  }

  if (lines.length >= 2) {
    const lastIdx = lines.length - 1;
    const prevIdx = lastIdx - 1;
    const lastLine = lines[lastIdx]!;
    const prevWords = lines[prevIdx]!.split(" ");
    if (countNonSpace(lastLine) <= 3 && prevWords.length >= 2) {
      const movedWord = prevWords.pop()!;
      lines[prevIdx] = prevWords.join(" ");
      lines[lastIdx] = `${movedWord} ${lastLine}`;
    }
  }

  return Object.freeze(lines);
}

function resolveGutterAfterCut(
  current: StoryboardSeedCutV3,
  next: StoryboardSeedCutV3 | undefined,
): { readonly px: number; readonly reasonKo: string } {
  if (!next) {
    return { px: 240, reasonKo: "회차 말미·다음 국면 전환 클리프행어 여운 여백" };
  }
  if (next.cameraShotCode === "ECU" || next.cameraShotCode === "CU") {
    return { px: 96, reasonKo: `${current.cameraShotCode}→${next.cameraShotCode} 시선 밀착 긴장 압축` };
  }
  if (current.cameraShotCode === "ECU" || current.cameraShotCode === "CU") {
    return { px: 208, reasonKo: `${current.cameraShotCode}→${next.cameraShotCode} 감정 정지 후 호흡 확장` };
  }
  if (next.cameraShotCode === "EWS" || next.cameraShotCode === "WS") {
    return { px: 176, reasonKo: `${current.cameraShotCode}→${next.cameraShotCode} 공간 전환 환기 여백` };
  }
  return { px: 136, reasonKo: `${current.cameraShotCode}→${next.cameraShotCode} 표준 세로 스크롤 리듬` };
}

function resolveMobileBalloonSlot(cut: StoryboardSeedCutV3, index: number): MobileBalloonSlot {
  if (cut.cameraShotCode === "ECU") return "center";
  if (cut.dialogueKind === "narration") return index % 2 === 0 ? "left" : "center";
  return index % 2 === 0 ? "left" : "right";
}

function slotCenterX375(slot: MobileBalloonSlot): number {
  if (slot === "left") return 114;
  if (slot === "right") return 261;
  return 188;
}

function estimateBubbleAreaRatioPct(lineCount: number, maxLineChars: number): number {
  if (lineCount === 0) return 0;
  const widthRatio = Math.min(0.76, Math.max(0.28, (maxLineChars * 15 + 28) / 375));
  const heightRatio = Math.min(0.42, (lineCount * 24 + 22) / 520);
  return Math.round(widthRatio * heightRatio * 1000) / 10;
}

export function evaluateStoryboardScrollPreflight(
  packet: FreshIdeasThreeCutStoryboardPacket,
  transformText: (raw: string) => string = (raw) => raw,
): StoryboardScrollPreflightReport {
  const CUT_CARD_HEIGHT = 188;
  let cursorY = 16;
  const waypoints: StoryboardEyeFlowWaypoint375[] = [];
  let doubleLobeCutCount = 0;
  let whipViolations = 0;

  const items: CutScrollPreflightItem[] = packet.cuts.map((cut, index) => {
    const maskedDialogue = transformText(cut.dialogueDraftKo);
    const paced = splitPacedDialogueBeats(maskedDialogue);
    const upperLobeLinesKo = paced.isTwoBeat ? wrapKoreanBalloonLinesOptical(paced.upperBeat, 15) : undefined;
    const lowerLobeLinesKo = paced.isTwoBeat ? wrapKoreanBalloonLinesOptical(paced.lowerBeat, 15) : undefined;
    const opticalLinesKo = paced.isTwoBeat
      ? Object.freeze([...(upperLobeLinesKo ?? []), ...(lowerLobeLinesKo ?? [])])
      : wrapKoreanBalloonLinesOptical(maskedDialogue, 15);

    if (paced.isTwoBeat) doubleLobeCutCount += 1;

    const lineCount = opticalLinesKo.length;
    const maxLineChars = opticalLinesKo.reduce((acc, line) => Math.max(acc, countNonSpace(line)), 0);
    const lastLineChars = lineCount > 0 ? countNonSpace(opticalLinesKo[lineCount - 1]!) : 0;
    const orphanFree = lineCount <= 1 || lastLineChars >= 4;
    const bubbleAreaRatioPct = estimateBubbleAreaRatioPct(lineCount, maxLineChars);
    const safeZonePassed = bubbleAreaRatioPct <= 28 && cut.dialogueCharacterCount <= 45;
    const nextCut = packet.cuts[index + 1];
    const gutter = resolveGutterAfterCut(cut, nextCut);
    const dwellSeconds =
      Math.round((1.4 + countNonSpace(maskedDialogue) / 9.5 + gutter.px / 320 + (paced.isTwoBeat ? 0.35 : 0)) * 10) / 10;

    const balloonSlot = resolveMobileBalloonSlot(cut, index);
    const anchorX = slotCenterX375(balloonSlot);
    const anchorY = Math.round(cursorY + 96);

    const prevWp = waypoints[waypoints.length - 1];
    const saccadeAngleDeg = prevWp
      ? Math.round((Math.atan2(Math.abs(anchorX - prevWp.x), Math.max(1, anchorY - prevWp.y)) * 1800) / Math.PI) / 10
      : null;
    if (saccadeAngleDeg !== null && saccadeAngleDeg > 68) whipViolations += 1;

    if (paced.isTwoBeat) {
      waypoints.push(
        {
          step: waypoints.length + 1,
          cutNumber: cut.cutNumber,
          x: Math.max(76, anchorX - 16),
          y: anchorY - 22,
          labelKo: `컷 ${cut.cutNumber} 상단 로브`,
        },
        {
          step: waypoints.length + 2,
          cutNumber: cut.cutNumber,
          x: Math.min(299, anchorX + 16),
          y: anchorY + 24,
          labelKo: `컷 ${cut.cutNumber} 하단 로브`,
        },
      );
    } else {
      waypoints.push({
        step: waypoints.length + 1,
        cutNumber: cut.cutNumber,
        x: anchorX,
        y: anchorY,
        labelKo: `컷 ${cut.cutNumber} 말풍선`,
      });
    }

    const gutterBandHeight = Math.min(72, Math.max(36, Math.round(gutter.px * 0.32)));
    cursorY += CUT_CARD_HEIGHT + gutterBandHeight;

    return Object.freeze({
      cutNumber: cut.cutNumber,
      beatRoleKo: cut.beatRoleKo,
      cameraShotCode: cut.cameraShotCode,
      opticalLinesKo,
      isDoubleLobe: paced.isTwoBeat,
      upperLobeLinesKo,
      lowerLobeLinesKo,
      balloonSlot,
      eyeAnchorX: anchorX,
      eyeAnchorY: anchorY,
      saccadeAngleDeg,
      lineCount,
      maxLineChars,
      orphanFree,
      bubbleAreaRatioPct,
      safeZonePassed,
      gutterAfterPx: gutter.px,
      gutterReasonKo: gutter.reasonKo,
      dwellSeconds,
    });
  });

  const totalGutterPx = items.reduce((sum, item) => sum + item.gutterAfterPx, 0);
  const totalDwellSeconds = Math.round(items.reduce((sum, item) => sum + item.dwellSeconds, 0) * 10) / 10;
  const allSafeZonePassed = items.every((item) => item.safeZonePassed);
  const allOrphanFree = items.every((item) => item.orphanFree);
  const eyeFlowScore = Math.max(60, 100 - whipViolations * 15);
  const eyeFlowPassed = whipViolations === 0;
  const eyeFlowSvgPathD = buildEyeFlowSmoothSvgPath(waypoints);

  const summaryBadgeKo = `375px 스크롤 약 ${totalDwellSeconds}초 · 총 여백 ${totalGutterPx}px · 시선 유도 ${eyeFlowScore}점 · 안전영역 ${
    allSafeZonePassed ? "통과" : "점검"
  }`;

  const sheetLines = [
    `# [375px 모바일 콘티 연출표] ${transformText(packet.sourceTitleKo)} (${packet.lensIndexTag} · ${packet.v3LensAngleKo})`,
    `- 패킷 ID: ${packet.packetId} · ${packet.cutCountOption}컷 · 총 체류 약 ${totalDwellSeconds}초 · 누적 여백 ${totalGutterPx}px`,
    `- S-커브 시선 유도: ${eyeFlowScore}점 (${eyeFlowPassed ? "통과" : "횡점프 점검"}) · 이중 로브 컷 ${doubleLobeCutCount}개`,
    `- 말풍선 안전영역(<=28%): ${allSafeZonePassed ? "전 컷 통과" : "일부 컷 조정 권장"} · 고아 어절 방지: ${allOrphanFree ? "통과" : "점검"}`,
    "",
    ...items.flatMap((item, idx) => {
      const sourceCut = packet.cuts[idx]!;
      return [
        `## 컷 ${item.cutNumber} · ${item.beatRoleKo} [${item.cameraShotCode}]`,
        `- 구도/액션: ${sourceCut.compositionKo} / ${sourceCut.actionDirectionKo}`,
        `- 조명/3D 가이드: ${sourceCut.lightingHintKo} · ${sourceCut.bg3dGuidanceKo}`,
        `- 말풍선 광학 줄바꿈 (${item.lineCount}줄 · 면적 ${item.bubbleAreaRatioPct}%${item.isDoubleLobe ? " · 시간차 이중 로브" : ""}):`,
        ...item.opticalLinesKo.map((line, lineIdx) => `  ${lineIdx + 1}) ${line}`),
        `- 하단 스크롤 여백: ${item.gutterAfterPx}px (${item.gutterReasonKo}) · 예상 체류 ${item.dwellSeconds}초`,
        "",
      ];
    }),
  ];

  return Object.freeze({
    packetId: packet.packetId,
    viewportWidthPx: 375,
    totalTrackHeightPx: Math.max(240, cursorY),
    totalGutterPx,
    totalDwellSeconds,
    allSafeZonePassed,
    allOrphanFree,
    doubleLobeCutCount,
    eyeFlowScore,
    eyeFlowPassed,
    eyeFlowWaypoints: Object.freeze(waypoints),
    eyeFlowSvgPathD,
    items: Object.freeze(items),
    summaryBadgeKo,
    shootingSheetMarkdownKo: sheetLines.join("\n").trim(),
  });
}
