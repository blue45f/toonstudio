/**
 * Track-12: 웹소설→웹툰 라이브 바인더(엄격한 대사 파싱·lineHash LCS 드리프트·대용량 안전 상한).
 */

import { deterministicFnv1aHex } from "./whisper-coach-and-macro-evolution";

export type NovelBlockKind = "scene-break" | "dialogue" | "narration";
export type BalloonDraftStyle = "normal" | "shout" | "thought";
export type NovelSyncDriftStatus = "in-sync" | "modified" | "added" | "removed";

export interface NovelCutBinding {
  readonly blockIndex: number;
  readonly cutId: string;
  readonly cutNumber: number;
  readonly blockKind: NovelBlockKind;
  readonly speakerKo: string | null;
  readonly text: string;
  readonly balloonStyle: BalloonDraftStyle | null;
  readonly lineHash: string;
}

export interface NovelSyncDriftItem {
  readonly cutId: string;
  readonly blockIndex: number;
  readonly status: NovelSyncDriftStatus;
  readonly previousTextPreview: string | null;
  readonly currentTextPreview: string | null;
  readonly noteKo: string;
}

export interface NovelCutShiftItem {
  readonly previousCutId: string;
  readonly currentCutId: string;
  readonly blockIndex: number;
  readonly lineHash: string;
  readonly noteKo: string;
}

export interface NovelToToonBindResult {
  readonly totalBlocks: number;
  readonly cutCount: number;
  readonly dialogueCount: number;
  readonly narrationCount: number;
  readonly sceneBreakCount: number;
  readonly wasTruncated: boolean;
  readonly bindings: readonly NovelCutBinding[];
  readonly driftItems: readonly NovelSyncDriftItem[];
  readonly cutShiftItems: readonly NovelCutShiftItem[];
  readonly hasSyncDrift: boolean;
}

export const MAX_NOVEL_INPUT_CHARS = 200_000;
export const MAX_NOVEL_BLOCKS = 4_000;
const MAX_LCS_CELLS = 160_000;

/** UTF-16 서로게이트 페어를 깨지 않고 문자열을 안전하게 잘라낸다. */
export function safeTruncateCodeUnits(raw: unknown, maxCodeUnits: number): string {
  if (typeof raw !== "string") return "";
  if (raw.length <= maxCodeUnits) return raw;
  if (maxCodeUnits <= 0) return "";
  let end = maxCodeUnits;
  const lastCode = raw.charCodeAt(end - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    end -= 1;
  }
  return `${raw.slice(0, end)}…`;
}

function isSceneBreakLine(line: string): boolean {
  return line.startsWith("#") || line === "***" || line === "---" || line === "===" || line === "* * *";
}

/**
 * P1-4: 명시적 콜론(`:`/`：`) 화자 접두어(선택) 뒤 전체가 단일 따옴표 쌍으로 시작·종료되고
 * 내부에 같은 따옴표가 중첩되지 않을 때만 대사로 판정한다. 그 외는 원문 손실 없이 내레이션으로 보존한다.
 */
function parseDialogueLine(line: string): {
  readonly speakerKo: string | null;
  readonly text: string;
  readonly balloonStyle: BalloonDraftStyle;
} | null {
  let speakerKo: string | null = null;
  let body = line;

  const colonIdx = Math.min(
    line.indexOf(":") >= 0 ? line.indexOf(":") : Number.POSITIVE_INFINITY,
    line.indexOf("：") >= 0 ? line.indexOf("：") : Number.POSITIVE_INFINITY,
  );
  if (Number.isFinite(colonIdx) && colonIdx > 0 && colonIdx <= 20) {
    const candidateSpeaker = line.slice(0, colonIdx).trim();
    const afterColon = line.slice(colonIdx + 1).trim();
    const firstAfter = afterColon[0];
    if (
      candidateSpeaker.length > 0 &&
      !candidateSpeaker.includes('"') &&
      !candidateSpeaker.includes("“") &&
      !candidateSpeaker.includes("'") &&
      (firstAfter === '"' || firstAfter === "“" || firstAfter === "「" || firstAfter === "'" || firstAfter === "‘")
    ) {
      speakerKo = candidateSpeaker;
      body = afterColon;
    }
  }

  const quotePairs: readonly [string, string, BalloonDraftStyle][] = [
    ['"', '"', "normal"],
    ["“", "”", "normal"],
    ["「", "」", "normal"],
    ["'", "'", "thought"],
    ["‘", "’", "thought"],
  ];

  for (const [open, close, defaultStyle] of quotePairs) {
    if (!body.startsWith(open) || !body.endsWith(close) || body.length < 3) continue;
    const inner = body.slice(open.length, body.length - close.length).trim();
    if (inner.length === 0) return null;
    if (inner.includes(open) || inner.includes(close)) return null;
    const balloonStyle: BalloonDraftStyle =
      defaultStyle === "thought" ? "thought" : inner.includes("!") || inner.includes("?!") ? "shout" : "normal";
    return { speakerKo, text: inner, balloonStyle };
  }
  return null;
}

interface SafePrevBlock {
  readonly cutId: string;
  readonly text: string;
  readonly lineHash: string;
}

function alignByLineHash(
  prevList: readonly SafePrevBlock[],
  currList: readonly NovelCutBinding[],
): readonly [number, number][] {
  const m = prevList.length;
  const n = currList.length;
  if (m === 0 || n === 0) return [];

  let prefix = 0;
  while (prefix < m && prefix < n && prevList[prefix].lineHash === currList[prefix].lineHash) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < m - prefix &&
    suffix < n - prefix &&
    prevList[m - 1 - suffix].lineHash === currList[n - 1 - suffix].lineHash
  ) {
    suffix += 1;
  }

  const pairs: [number, number][] = [];
  for (let i = 0; i < prefix; i += 1) pairs.push([i, i]);

  const midM = m - prefix - suffix;
  const midN = n - prefix - suffix;

  if (midM > 0 && midN > 0) {
    if (midM * midN <= MAX_LCS_CELLS) {
      const cols = midN + 1;
      const dp = new Int32Array((midM + 1) * cols);
      for (let i = midM - 1; i >= 0; i -= 1) {
        const pHash = prevList[prefix + i].lineHash;
        for (let j = midN - 1; j >= 0; j -= 1) {
          if (pHash === currList[prefix + j].lineHash) {
            dp[i * cols + j] = dp[(i + 1) * cols + (j + 1)] + 1;
          } else {
            const down = dp[(i + 1) * cols + j];
            const right = dp[i * cols + (j + 1)];
            dp[i * cols + j] = down >= right ? down : right;
          }
        }
      }
      let i = 0;
      let j = 0;
      while (i < midM && j < midN) {
        if (prevList[prefix + i].lineHash === currList[prefix + j].lineHash) {
          pairs.push([prefix + i, prefix + j]);
          i += 1;
          j += 1;
        } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
          i += 1;
        } else {
          j += 1;
        }
      }
    } else {
      // 초대형 중간 변경 시 O(N) 해시 단조 앵커 폴백
      const currIndexByHash = new Map<string, number[]>();
      for (let j = 0; j < midN; j += 1) {
        const h = currList[prefix + j].lineHash;
        const arr = currIndexByHash.get(h);
        if (arr === undefined) currIndexByHash.set(h, [j]);
        else arr.push(j);
      }
      let lastJ = -1;
      for (let i = 0; i < midM; i += 1) {
        const positions = currIndexByHash.get(prevList[prefix + i].lineHash);
        if (!positions) continue;
        const nextJ = positions.find((pos) => pos > lastJ);
        if (nextJ !== undefined) {
          pairs.push([prefix + i, prefix + nextJ]);
          lastJ = nextJ;
        }
      }
    }
  }

  for (let s = suffix - 1; s >= 0; s -= 1) {
    pairs.push([m - 1 - s, n - 1 - s]);
  }
  return pairs;
}

/**
 * 한국어 웹소설 원고를 컷·말풍선 초안으로 바인딩하고 이전 버전과의 동기화 드리프트를
 * P1-5(lineHash LCS 정렬 + 컷 번호 이동 분리) 및 P1-6(대용량 안전 상한·O(1) cutCount)으로 추적한다.
 */
export function parseAndBindNovelToToon(
  novelText: string,
  previousBindings?: readonly NovelCutBinding[],
): NovelToToonBindResult {
  const safeInput = typeof novelText === "string" ? novelText : "";
  let wasTruncated = safeInput.length > MAX_NOVEL_INPUT_CHARS;
  let boundedText = safeInput;
  if (wasTruncated) {
    let end = MAX_NOVEL_INPUT_CHARS;
    const lastCode = safeInput.charCodeAt(end - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) end -= 1;
    boundedText = safeInput.slice(0, end);
  }

  const rawLines = boundedText.split(/\r?\n/u);
  const bindings: NovelCutBinding[] = [];
  let currentCutNumber = 1;
  let beatsInCurrentCut = 0;
  let blockIndex = 0;
  let dialogueCount = 0;
  let narrationCount = 0;
  let sceneBreakCount = 0;

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    if (bindings.length >= MAX_NOVEL_BLOCKS) {
      wasTruncated = true;
      break;
    }

    if (isSceneBreakLine(line)) {
      if (bindings.length > 0 && beatsInCurrentCut > 0) {
        currentCutNumber += 1;
        beatsInCurrentCut = 0;
      }
      const cleaned = line.replace(/^#+\s*/u, "").trim() || "장면 전환";
      bindings.push({
        blockIndex,
        cutId: `cut-${String(currentCutNumber).padStart(3, "0")}`,
        cutNumber: currentCutNumber,
        blockKind: "scene-break",
        speakerKo: null,
        text: cleaned,
        balloonStyle: null,
        lineHash: deterministicFnv1aHex(`scene:${cleaned}`),
      });
      sceneBreakCount += 1;
      blockIndex += 1;
      continue;
    }

    if (beatsInCurrentCut >= 2) {
      currentCutNumber += 1;
      beatsInCurrentCut = 0;
    }
    const cutId = `cut-${String(currentCutNumber).padStart(3, "0")}`;
    const dlg = parseDialogueLine(line);
    if (dlg !== null) {
      bindings.push({
        blockIndex,
        cutId,
        cutNumber: currentCutNumber,
        blockKind: "dialogue",
        speakerKo: dlg.speakerKo,
        text: dlg.text,
        balloonStyle: dlg.balloonStyle,
        lineHash: deterministicFnv1aHex(`dlg:${dlg.speakerKo ?? ""}:${dlg.text}:${dlg.balloonStyle}`),
      });
      dialogueCount += 1;
    } else {
      bindings.push({
        blockIndex,
        cutId,
        cutNumber: currentCutNumber,
        blockKind: "narration",
        speakerKo: null,
        text: line,
        balloonStyle: null,
        lineHash: deterministicFnv1aHex(`nar:${line}`),
      });
      narrationCount += 1;
    }
    beatsInCurrentCut += 1;
    blockIndex += 1;
  }

  const driftItems: NovelSyncDriftItem[] = [];
  const cutShiftItems: NovelCutShiftItem[] = [];

  if (Array.isArray(previousBindings) && previousBindings.length > 0) {
    const safePrev: SafePrevBlock[] = previousBindings.slice(0, MAX_NOVEL_BLOCKS).map((item, idx) => ({
      cutId: typeof item?.cutId === "string" && item.cutId.length > 0 ? item.cutId : `cut-${String(idx + 1).padStart(3, "0")}`,
      text: typeof item?.text === "string" ? item.text : "",
      lineHash: typeof item?.lineHash === "string" ? item.lineHash : deterministicFnv1aHex(`raw:${typeof item?.text === "string" ? item.text : ""}`),
    }));

    const anchors = alignByLineHash(safePrev, bindings);
    const sentinels: readonly [number, number][] = [...anchors, [safePrev.length, bindings.length]];

    let prevCursor = 0;
    let currCursor = 0;

    for (const [anchorPrev, anchorCurr] of sentinels) {
      const removedCount = anchorPrev - prevCursor;
      const addedCount = anchorCurr - currCursor;
      const modifiedPairs = Math.min(removedCount, addedCount);

      for (let k = 0; k < modifiedPairs; k += 1) {
        const p = safePrev[prevCursor + k];
        const c = bindings[currCursor + k];
        driftItems.push({
          cutId: c.cutId,
          blockIndex: c.blockIndex,
          status: "modified",
          previousTextPreview: safeTruncateCodeUnits(p.text, 40),
          currentTextPreview: safeTruncateCodeUnits(c.text, 40),
          noteKo: `${c.cutId} 대사·지문이 바뀌어 말풍선 재동기화가 필요합니다.`,
        });
      }
      for (let k = modifiedPairs; k < addedCount; k += 1) {
        const c = bindings[currCursor + k];
        driftItems.push({
          cutId: c.cutId,
          blockIndex: c.blockIndex,
          status: "added",
          previousTextPreview: null,
          currentTextPreview: safeTruncateCodeUnits(c.text, 40),
          noteKo: `${c.cutId}에 새 원고 줄이 추가됐습니다.`,
        });
      }
      for (let k = modifiedPairs; k < removedCount; k += 1) {
        const p = safePrev[prevCursor + k];
        driftItems.push({
          cutId: p.cutId,
          blockIndex: prevCursor + k,
          status: "removed",
          previousTextPreview: safeTruncateCodeUnits(p.text, 40),
          currentTextPreview: null,
          noteKo: `${p.cutId}에 연결됐던 원고 줄이 삭제됐습니다.`,
        });
      }

      if (anchorPrev < safePrev.length && anchorCurr < bindings.length) {
        const p = safePrev[anchorPrev];
        const c = bindings[anchorCurr];
        if (p.cutId !== c.cutId) {
          cutShiftItems.push({
            previousCutId: p.cutId,
            currentCutId: c.cutId,
            blockIndex: c.blockIndex,
            lineHash: c.lineHash,
            noteKo: `본문은 그대로이지만 컷 배치가 ${p.cutId} → ${c.cutId}로 이동했습니다.`,
          });
        }
      }

      prevCursor = anchorPrev + 1;
      currCursor = anchorCurr + 1;
    }
  }

  // P1-6: 단조 증가하는 마지막 블록에서 O(1)로 cutCount 계산(스프레드 스택 오버플로 제거)
  const cutCount = bindings.length > 0 ? bindings[bindings.length - 1].cutNumber : 0;

  return {
    totalBlocks: bindings.length,
    cutCount,
    dialogueCount,
    narrationCount,
    sceneBreakCount,
    wasTruncated,
    bindings,
    driftItems,
    cutShiftItems,
    hasSyncDrift: driftItems.length > 0 || cutShiftItems.length > 0,
  };
}
