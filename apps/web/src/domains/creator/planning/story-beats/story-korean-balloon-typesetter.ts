/**
 * 한국어 웹툰 어절(`keep-all`) 기반 Knuth-Plass 동적 계획법(DP) 광학 줄바꿈(다이아몬드 실루엣·외톨이 어절 방지) 및
 * 인물 안면 가림 회피 · 다중 말풍선 AABB 충돌 0건 레이아웃 솔버.
 */
import type {
  PlotrCameraSide,
  PlotrCutDialogue,
} from "./story-beat-types";
import type { SpeechBalloonDrawSpec } from "./story-sdf-speech-balloon-raster";

export interface KoreanBalloonTypesetBlock {
  readonly lines: readonly string[];
  readonly maxLineChars: number;
  readonly totalChars: number;
  readonly hasWidow: boolean;
}

export interface SolvedBalloonPlacement extends SpeechBalloonDrawSpec {
  readonly dialogueId: string;
  readonly speaker: string;
  readonly lines: readonly string[];
  readonly boxLeft: number;
  readonly boxTop: number;
  readonly boxRight: number;
  readonly boxBottom: number;
  readonly faceOcclusionRatio: number;
}

export interface CutBalloonLayoutSolution {
  readonly placements: readonly SolvedBalloonPlacement[];
  readonly balloonOverlapAreaPx: number;
  readonly maxFaceOcclusionRatio: number;
}

function measureVisualChars(str: string): number {
  let len = 0;
  for (const ch of str) {
    if (/\s/u.test(ch)) len += 0.45;
    else if (/[.,!?'":;~…]/u.test(ch)) len += 0.55;
    else if (/[A-Za-z0-9]/u.test(ch)) len += 0.65;
    else len += 1;
  }
  return len;
}

/**
 * 한국어 대사를 어절 단위로 토큰화한 뒤 O(N^2) Knuth-Plass 동적 계획법으로
 * 줄 길이 편차 세제곱 합 + 마지막 줄 1~2글자 외톨이(Widow) 페널티를 최소화하는 말풍선 식자 줄바꿈을 산출한다.
 */
export function breakKoreanBalloonLinesKnuthPlass(
  rawText: string,
  options?: { readonly targetCharsPerLine?: number; readonly maxCharsPerLine?: number },
): KoreanBalloonTypesetBlock {
  const cleaned = rawText.replace(/\s+/gu, " ").trim();
  if (!cleaned) {
    return { lines: [], maxLineChars: 0, totalChars: 0, hasWidow: false };
  }

  const target = Math.max(6, options?.targetCharsPerLine ?? 12);
  const maxLine = Math.max(target + 2, options?.maxCharsPerLine ?? 16);

  // 띄어쓰기가 없는 긴 의성어/비명("으아아아아아아아...")은 균등 음절 분할
  const rawTokens = cleaned.split(" ").filter((t) => t.length > 0);
  const tokens: string[] = [];
  for (const tok of rawTokens) {
    if (tok.length > maxLine) {
      const chunkLen = Math.max(4, Math.ceil(tok.length / Math.ceil(tok.length / target)));
      for (let i = 0; i < tok.length; i += chunkLen) {
        tokens.push(tok.slice(i, i + chunkLen));
      }
    } else {
      tokens.push(tok);
    }
  }

  const n = tokens.length;
  if (n === 1) {
    const only = tokens[0]!;
    return {
      lines: [only],
      maxLineChars: Math.ceil(measureVisualChars(only)),
      totalChars: only.length,
      hasWidow: false,
    };
  }

  const dpCost = new Float64Array(n + 1).fill(1e15);
  const nextBreak = new Int32Array(n + 1).fill(n);
  dpCost[n] = 0;

  for (let i = n - 1; i >= 0; i -= 1) {
    let lineText = "";
    for (let j = i; j < n; j += 1) {
      lineText = j === i ? tokens[j]! : `${lineText} ${tokens[j]!}`;
      const visLen = measureVisualChars(lineText);
      if (visLen > maxLine && j > i) break;

      const isLastLine = j === n - 1;
      const isSingleLineAll = i === 0 && isLastLine;
      let linePenalty: number;

      if (isSingleLineAll && visLen <= target + 1.5) {
        linePenalty = 0;
      } else {
        const diff = Math.abs(target - visLen);
        linePenalty = diff * diff * diff;
        if (visLen > maxLine) {
          const over = visLen - maxLine;
          linePenalty += 5_000 + over * over * 800;
        }
        // 마지막 줄 1어절·2글자 이하 외톨이(Widow) 강력 억제
        const strippedLast = lineText.replace(/[.,!?~…"'\s]+/gu, "");
        if (isLastLine && !isSingleLineAll && (j === i && strippedLast.length <= 2)) {
          linePenalty += 2_400;
        }
      }

      const candidate = linePenalty + (dpCost[j + 1] ?? 0);
      if (candidate < (dpCost[i] ?? 1e15)) {
        dpCost[i] = candidate;
        nextBreak[i] = j + 1;
      }
    }
  }

  const lines: string[] = [];
  let cursor = 0;
  while (cursor < n) {
    const end = Math.max(cursor + 1, nextBreak[cursor] ?? n);
    lines.push(tokens.slice(cursor, end).join(" "));
    cursor = end;
  }

  let maxLineChars = 0;
  for (const ln of lines) {
    const c = Math.ceil(measureVisualChars(ln));
    if (c > maxLineChars) maxLineChars = c;
  }
  const lastStripped = (lines[lines.length - 1] ?? "").replace(/[.,!?~…"'\s]+/gu, "");
  const hasWidow = lines.length >= 2 && lastStripped.length <= 2 && !lines[lines.length - 1]!.includes(" ");

  return {
    lines,
    maxLineChars,
    totalChars: cleaned.replace(/\s+/gu, "").length,
    hasWidow,
  };
}

function rectIntersectionArea(
  ax0: number, ay0: number, ax1: number, ay1: number,
  bx0: number, by0: number, bx1: number, by1: number,
): number {
  const ix = Math.max(0, Math.min(ax1, bx1) - Math.max(ax0, bx0));
  const iy = Math.max(0, Math.min(ay1, by1) - Math.max(ay0, by0));
  return ix * iy;
}

/**
 * 패널 내부 인물 안면 보호 구역을 피하면서 다중 말풍선(최대 4개)을 읽기 순서(상→하, 화자 방향 교차)로
 * 상호 겹침 면적 0px가 되도록 배치한다.
 */
export function solveCutBalloonPlacements(options: {
  readonly panelLeftX: number;
  readonly panelTopY: number;
  readonly panelWidth: number;
  readonly panelHeight: number;
  readonly cameraSide: PlotrCameraSide;
  readonly dialogues: readonly PlotrCutDialogue[];
}): CutBalloonLayoutSolution {
  const { panelLeftX, panelTopY, panelWidth, panelHeight, cameraSide, dialogues } = options;
  const activeDialogues = dialogues.filter((d) => d.text.trim().length > 0).slice(0, 4);
  if (activeDialogues.length === 0 || panelWidth < 40 || panelHeight < 40) {
    return { placements: [], balloonOverlapAreaPx: 0, maxFaceOcclusionRatio: 0 };
  }

  // 인물 얼굴 초점 보호 박스 (cameraSide 기준 상중단 안면 영역)
  const faceCenterX =
    panelLeftX +
    panelWidth * (cameraSide === "left" ? 0.34 : cameraSide === "right" ? 0.66 : 0.5);
  const faceCenterY = panelTopY + panelHeight * 0.38;
  const faceHalfW = panelWidth * 0.16;
  const faceHalfH = panelHeight * 0.15;
  const fx0 = faceCenterX - faceHalfW;
  const fy0 = faceCenterY - faceHalfH;
  const fx1 = faceCenterX + faceHalfW;
  const fy1 = faceCenterY + faceHalfH;
  const faceArea = Math.max(1, (fx1 - fx0) * (fy1 - fy0));

  const margin = Math.max(4, Math.round(Math.min(panelWidth, panelHeight) * 0.035));
  const placements: SolvedBalloonPlacement[] = [];

  // 인물 안면을 피해 반대편 상단 -> 화자측 하단 -> 반대편 중단 -> 최하단 내레이션 슬롯 우선 배정
  const oppositeSide: PlotrCameraSide =
    cameraSide === "left" ? "right" : cameraSide === "right" ? "left" : "left";

  let nextMinTopY = panelTopY + margin;

  activeDialogues.forEach((dlg, idx) => {
    const typeset = breakKoreanBalloonLinesKnuthPlass(dlg.text, {
      targetCharsPerLine: 12,
      maxCharsPerLine: 15,
    });
    const lineCount = Math.max(1, typeset.lines.length);
    const halfW = Math.max(
      22,
      Math.min(
        Math.round(panelWidth * 0.4),
        Math.round(14 + typeset.maxLineChars * Math.max(2.1, panelWidth * 0.014)),
      ),
    );
    const halfH = Math.max(
      11,
      Math.min(
        Math.round(panelHeight * 0.16),
        Math.round(8 + lineCount * Math.max(4.5, panelHeight * 0.028)),
      ),
    );
    const tailPad = dlg.kind === "speech" ? Math.max(6, Math.round(halfH * 0.55)) : 2;

    const slotSide: PlotrCameraSide =
      dlg.kind === "narration"
        ? "center"
        : idx % 2 === 0
          ? oppositeSide
          : cameraSide === "center"
            ? "right"
            : cameraSide;

    const tailDir: PlotrCameraSide =
      dlg.kind === "narration"
        ? "center"
        : cameraSide === "center"
          ? slotSide === "left"
            ? "right"
            : "left"
          : cameraSide;

    const candidateXs =
      slotSide === "left"
        ? [panelLeftX + margin + halfW, panelLeftX + panelWidth - margin - halfW]
        : slotSide === "right"
          ? [panelLeftX + panelWidth - margin - halfW, panelLeftX + margin + halfW]
          : [panelLeftX + Math.round(panelWidth * 0.5), panelLeftX + margin + halfW];

    const slotBaseY =
      idx === 0
        ? panelTopY + margin + halfH
        : idx === activeDialogues.length - 1 && activeDialogues.length === 2
          ? Math.max(nextMinTopY + halfH, panelTopY + panelHeight - margin - tailPad - halfH)
          : nextMinTopY + halfH;

    let chosenCx = candidateXs[0]!;
    let chosenCy = Math.min(
      panelTopY + panelHeight - margin - tailPad - halfH,
      Math.max(panelTopY + margin + halfH, slotBaseY),
    );

    // 기존 배치된 말풍선 및 얼굴 보호 박스와 겹침 최소화 탐색
    let bestScore = Infinity;
    for (const cxRaw of candidateXs) {
      const cx = Math.max(
        panelLeftX + margin + halfW,
        Math.min(panelLeftX + panelWidth - margin - halfW, cxRaw),
      );
      for (let step = 0; step < 8; step += 1) {
        const cyCandidate = Math.min(
          panelTopY + panelHeight - margin - tailPad - halfH,
          Math.max(panelTopY + margin + halfH, slotBaseY + step * Math.round(halfH * 0.75)),
        );
        const bx0 = cx - halfW;
        const by0 = cyCandidate - halfH;
        const bx1 = cx + halfW;
        const by1 = cyCandidate + halfH + tailPad;

        let balloonOverlap = 0;
        for (const prev of placements) {
          balloonOverlap += rectIntersectionArea(
            bx0 - 2, by0 - 2, bx1 + 2, by1 + 2,
            prev.boxLeft, prev.boxTop, prev.boxRight, prev.boxBottom,
          );
        }
        const faceOverlap = rectIntersectionArea(bx0, by0, bx1, by1, fx0, fy0, fx1, fy1);
        const score = balloonOverlap * 1_000 + faceOverlap * 8 + Math.abs(cyCandidate - slotBaseY);
        if (score < bestScore) {
          bestScore = score;
          chosenCx = cx;
          chosenCy = cyCandidate;
          if (balloonOverlap === 0 && faceOverlap === 0) break;
        }
      }
    }

    const boxLeft = chosenCx - halfW;
    const boxTop = chosenCy - halfH;
    const boxRight = chosenCx + halfW;
    const boxBottom = chosenCy + halfH + tailPad;
    const faceOcc =
      rectIntersectionArea(boxLeft, boxTop, boxRight, boxBottom, fx0, fy0, fx1, fy1) / faceArea;

    placements.push({
      dialogueId: dlg.id,
      speaker: dlg.speaker,
      lines: typeset.lines,
      centerX: chosenCx,
      centerY: chosenCy,
      halfW,
      halfH,
      kind: dlg.kind,
      tailDirection: tailDir,
      charCount: typeset.totalChars,
      boxLeft,
      boxTop,
      boxRight,
      boxBottom,
      faceOcclusionRatio: Number(faceOcc.toFixed(3)),
    });

    nextMinTopY = Math.max(nextMinTopY, boxBottom + 4);
  });

  let totalOverlap = 0;
  let maxFaceOcc = 0;
  for (let i = 0; i < placements.length; i += 1) {
    const a = placements[i]!;
    if (a.faceOcclusionRatio > maxFaceOcc) maxFaceOcc = a.faceOcclusionRatio;
    for (let j = i + 1; j < placements.length; j += 1) {
      const b = placements[j]!;
      totalOverlap += rectIntersectionArea(
        a.boxLeft, a.boxTop, a.boxRight, a.boxBottom,
        b.boxLeft, b.boxTop, b.boxRight, b.boxBottom,
      );
    }
  }

  return {
    placements,
    balloonOverlapAreaPx: Math.round(totalOverlap),
    maxFaceOcclusionRatio: maxFaceOcc,
  };
}
