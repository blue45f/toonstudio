/**
 * Fresh Ideas Mode A — 375px 모바일 세로 스크롤 리듬 & 한국어 광학 줄바꿈 프리플라이트 엔진.
 *
 * 순수 TypeScript 도메인 모듈 (React/DOM/네트워크 무의존).
 * 3컷·4컷 콘티 초안 패킷의 각 컷에 대해:
 * 1) 한국어 어절 유지(`keep-all`) 기반 균형 줄바꿈 및 마지막 줄 고아 어절 방지,
 * 2) 카메라 샷 전환별 세로 스크롤 여백(`px`) 및 모바일 `375×812` 체류 시간(`초`) 산출,
 * 3) 말풍선 화면 점유율(`<= 28%` 안전영역) 검사 및 촬영·연출 보드 마크다운 직렬화를 수행한다.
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

export interface CutScrollPreflightItem {
  readonly cutNumber: 1 | 2 | 3 | 4;
  readonly beatRoleKo: string;
  readonly cameraShotCode: StoryboardCameraShotCode;
  readonly opticalLinesKo: readonly string[];
  readonly lineCount: number;
  readonly maxLineChars: number;
  readonly orphanFree: boolean;
  readonly bubbleAreaRatioPct: number;
  readonly safeZonePassed: boolean;
  readonly gutterAfterPx: number;
  readonly gutterReasonKo: string;
  readonly dwellSeconds: number;
}

export interface StoryboardScrollPreflightReport {
  readonly packetId: string;
  readonly viewportWidthPx: 375;
  readonly totalGutterPx: number;
  readonly totalDwellSeconds: number;
  readonly allSafeZonePassed: boolean;
  readonly allOrphanFree: boolean;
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

  // 마지막 줄 고아 어절(공백 제외 3자 이하) 방지: 직전 줄 마지막 어절을 내려 균형 보정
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
  const items: CutScrollPreflightItem[] = packet.cuts.map((cut, index) => {
    const maskedDialogue = transformText(cut.dialogueDraftKo);
    const opticalLinesKo = wrapKoreanBalloonLinesOptical(maskedDialogue, 15);
    const lineCount = opticalLinesKo.length;
    const maxLineChars = opticalLinesKo.reduce((acc, line) => Math.max(acc, countNonSpace(line)), 0);
    const lastLineChars = lineCount > 0 ? countNonSpace(opticalLinesKo[lineCount - 1]!) : 0;
    const orphanFree = lineCount <= 1 || lastLineChars >= 4;
    const bubbleAreaRatioPct = estimateBubbleAreaRatioPct(lineCount, maxLineChars);
    const safeZonePassed = bubbleAreaRatioPct <= 28 && cut.dialogueCharacterCount <= 45;
    const nextCut = packet.cuts[index + 1];
    const gutter = resolveGutterAfterCut(cut, nextCut);
    const dwellSeconds =
      Math.round((1.4 + countNonSpace(maskedDialogue) / 9.5 + gutter.px / 320) * 10) / 10;

    return Object.freeze({
      cutNumber: cut.cutNumber,
      beatRoleKo: cut.beatRoleKo,
      cameraShotCode: cut.cameraShotCode,
      opticalLinesKo,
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

  const summaryBadgeKo = `375px 스크롤 약 ${totalDwellSeconds}초 · 총 여백 ${totalGutterPx}px · 안전영역 ${
    allSafeZonePassed ? "통과" : "점검"
  }`;

  const sheetLines = [
    `# [375px 모바일 콘티 연출표] ${transformText(packet.sourceTitleKo)} (${packet.lensIndexTag} · ${packet.v3LensAngleKo})`,
    `- 패킷 ID: ${packet.packetId} · ${packet.cutCountOption}컷 · 총 체류 약 ${totalDwellSeconds}초 · 누적 여백 ${totalGutterPx}px`,
    `- 말풍선 안전영역(<=28%): ${allSafeZonePassed ? "전 컷 통과" : "일부 컷 조정 권장"} · 고아 어절 방지: ${allOrphanFree ? "통과" : "점검"}`,
    "",
    ...items.flatMap((item, idx) => {
      const sourceCut = packet.cuts[idx]!;
      return [
        `## 컷 ${item.cutNumber} · ${item.beatRoleKo} [${item.cameraShotCode}]`,
        `- 구도/액션: ${sourceCut.compositionKo} / ${sourceCut.actionDirectionKo}`,
        `- 조명/3D 가이드: ${sourceCut.lightingHintKo} · ${sourceCut.bg3dGuidanceKo}`,
        `- 말풍선 광학 줄바꿈 (${item.lineCount}줄 · 면적 ${item.bubbleAreaRatioPct}%):`,
        ...item.opticalLinesKo.map((line, lineIdx) => `  ${lineIdx + 1}) ${line}`),
        `- 하단 스크롤 여백: ${item.gutterAfterPx}px (${item.gutterReasonKo}) · 예상 체류 ${item.dwellSeconds}초`,
        "",
      ];
    }),
  ];

  return Object.freeze({
    packetId: packet.packetId,
    viewportWidthPx: 375,
    totalGutterPx,
    totalDwellSeconds,
    allSafeZonePassed,
    allOrphanFree,
    items: Object.freeze(items),
    summaryBadgeKo,
    shootingSheetMarkdownKo: sheetLines.join("\n").trim(),
  });
}
