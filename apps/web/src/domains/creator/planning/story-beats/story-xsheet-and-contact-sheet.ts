/**
 * 24fps 애니메이션 타임시트(Exposure Sheet / X-Sheet · 한글 중성 자모 분해 기반 6종 입모양 립싱크 큐) 및
 * 인쇄·공유용 2열 멀티컷 스토리보드 콘택트 시트(Contact Sheet) PNG 래스터라이저.
 */
import {
  PLOTR_LIGHTING_MOOD_PRESETS,
  inferCutLightingMood,
} from "./story-beat-visual-cut-renderer";
import { buildSyntheticCutRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { parseOklchToSrgbBytes } from "./story-local-conti-rasterizer";
import {
  MOVIE_CAMERA_MOTION_LABELS,
  MOVIE_SFX_PRESET_LABELS,
  effectiveClipDurationSec,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";
import { encodeLargeRgbaToPngDataUrl } from "./story-vertical-webtoon-strip-compositor";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export const XSHEET_FPS = 24;

/** 표준 애니메이션 6종 입모양(A/E/I/O/U 개구 + M 폐구). */
export type AnimationMouthCue = "A" | "E" | "I" | "O" | "U" | "M";

export interface LipSyncFrameCue {
  readonly frame: number;
  readonly syllable: string;
  readonly mouth: AnimationMouthCue;
}

export interface ExposureSheetCutRow {
  readonly clipId: string;
  readonly cutNumber: number;
  readonly labelKo: string;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly durationFrames: number;
  readonly durationSec: number;
  readonly cameraMotionKo: string;
  readonly sfxLabelKo: string;
  readonly sfxTriggerFrame: number | null;
  readonly dialogueKo: string;
  readonly lipSyncCues: readonly LipSyncFrameCue[];
}

export interface AnimationExposureSheet24Fps {
  readonly schemaVersion: 1;
  readonly title: string;
  readonly fps: 24;
  readonly totalFrames: number;
  readonly totalDurationSec: number;
  readonly rows: readonly ExposureSheetCutRow[];
}

// 한글 유니코드 중성(0..20): ㅏ ㅐ ㅑ ㅒ ㅓ ㅔ ㅕ ㅖ ㅗ ㅘ ㅙ ㅚ ㅛ ㅜ ㅝ ㅞ ㅟ ㅠ ㅡ ㅢ ㅣ
const HANGUL_JUNGSEONG_TO_MOUTH: readonly AnimationMouthCue[] = Object.freeze([
  "A", // 0 ㅏ
  "E", // 1 ㅐ
  "A", // 2 ㅑ
  "E", // 3 ㅒ
  "E", // 4 ㅓ
  "E", // 5 ㅔ
  "E", // 6 ㅕ
  "E", // 7 ㅖ
  "O", // 8 ㅗ
  "A", // 9 ㅘ
  "E", // 10 ㅙ
  "O", // 11 ㅚ
  "O", // 12 ㅛ
  "U", // 13 ㅜ
  "E", // 14 ㅝ
  "E", // 15 ㅞ
  "I", // 16 ㅟ
  "U", // 17 ㅠ
  "U", // 18 ㅡ
  "I", // 19 ㅢ
  "I", // 20 ㅣ
]);

// 한글 종성 중 양순음 폐구(ㅁ=16, ㅂ=17, ㅄ=18, ㅍ=26) 여부
function hasLabialClosureCoda(jongseongIndex: number): boolean {
  return (
    jongseongIndex === 16 ||
    jongseongIndex === 17 ||
    jongseongIndex === 18 ||
    jongseongIndex === 26
  );
}

function classifyCharacterMouthCue(ch: string): {
  readonly mouth: AnimationMouthCue;
  readonly labialClose: boolean;
} {
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const offset = code - 0xac00;
    const jung = Math.floor((offset % 588) / 28);
    const jong = offset % 28;
    return {
      mouth: HANGUL_JUNGSEONG_TO_MOUTH[jung] ?? "A",
      labialClose: hasLabialClosureCoda(jong),
    };
  }
  const lower = ch.toLowerCase();
  if (lower === "a") return { mouth: "A", labialClose: false };
  if (lower === "e") return { mouth: "E", labialClose: false };
  if (lower === "i" || lower === "y") return { mouth: "I", labialClose: false };
  if (lower === "o") return { mouth: "O", labialClose: false };
  if (lower === "u" || lower === "w") return { mouth: "U", labialClose: false };
  if (lower === "m" || lower === "b" || lower === "p") return { mouth: "M", labialClose: true };
  if (/\s|[,.!?…—~]/u.test(ch)) return { mouth: "M", labialClose: false };
  return { mouth: "E", labialClose: false };
}

/**
 * 한국어·영문 대사 문자열을 24fps 프레임 구간(`[startFrame..endFrame]`)에 맞춰
 * 음절 단위 6종 입모양(`A/E/I/O/U/M`) 키프레임 트랙으로 분해한다.
 */
export function decomposeHangulTextToLipSyncTrack(
  dialogueText: string,
  startFrame: number,
  endFrame: number,
): readonly LipSyncFrameCue[] {
  const clean = dialogueText.trim();
  const availFrames = Math.max(1, endFrame - startFrame + 1);
  if (!clean || availFrames < 4) return [];

  const leadPad = Math.min(4, Math.floor(availFrames * 0.1));
  const tailPad = Math.min(4, Math.floor(availFrames * 0.12));
  const speakStart = startFrame + leadPad;
  const speakEnd = Math.max(speakStart + 1, endFrame - tailPad);
  const speakSpan = Math.max(1, speakEnd - speakStart);

  const chars = Array.from(clean).slice(0, 64);
  const step = Math.max(2, Math.floor(speakSpan / Math.max(1, chars.length)));
  const cues: LipSyncFrameCue[] = [];

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i]!;
    const frame = speakStart + i * step;
    if (frame > speakEnd) break;
    const { mouth, labialClose } = classifyCharacterMouthCue(ch);
    const prev = cues[cues.length - 1];
    if (!prev || prev.mouth !== mouth || prev.frame !== frame) {
      cues.push({ frame, syllable: ch, mouth });
    }
    if (labialClose && step >= 3 && frame + step - 1 <= speakEnd) {
      cues.push({ frame: frame + step - 1, syllable: "·", mouth: "M" });
    }
  }

  const lastCue = cues[cues.length - 1];
  if (lastCue && lastCue.mouth !== "M" && endFrame > lastCue.frame) {
    cues.push({ frame: Math.min(endFrame, lastCue.frame + Math.max(2, step)), syllable: "—", mouth: "M" });
  }
  return cues;
}

/**
 * 무비 타임라인 클립들을 1프레임 = 1/24초 정밀도의 표준 애니메이션 타임시트(X-Sheet)로 컴파일한다.
 */
export function buildAnimationExposureSheet24Fps(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
): AnimationExposureSheet24Fps {
  let cursorFrame = 1;
  const rows: ExposureSheetCutRow[] = timeline.clips.map((clip, idx) => {
    const durSec = effectiveClipDurationSec(clip);
    const durFrames = Math.max(6, Math.round(durSec * XSHEET_FPS));
    const startFrame = cursorFrame;
    const endFrame = cursorFrame + durFrames - 1;
    cursorFrame = endFrame + 1;

    const lipSyncCues = clip.cutSubtitleKo.trim()
      ? decomposeHangulTextToLipSyncTrack(clip.cutSubtitleKo, startFrame, endFrame)
      : [];
    const sfxTriggerFrame =
      clip.sfxPresetId !== "none" ? Math.min(endFrame, startFrame + 3) : null;

    return {
      clipId: clip.id,
      cutNumber: idx + 1,
      labelKo: clip.labelKo,
      startFrame,
      endFrame,
      durationFrames: durFrames,
      durationSec: durSec,
      cameraMotionKo: MOVIE_CAMERA_MOTION_LABELS[clip.cameraMotion],
      sfxLabelKo: MOVIE_SFX_PRESET_LABELS[clip.sfxPresetId],
      sfxTriggerFrame,
      dialogueKo: clip.cutSubtitleKo,
      lipSyncCues,
    };
  });

  const totalFrames = Math.max(0, cursorFrame - 1);
  return {
    schemaVersion: 1,
    title: projectTitle.trim() || "스토리 타임시트",
    fps: 24,
    totalFrames,
    totalDurationSec: Number((totalFrames / XSHEET_FPS).toFixed(2)),
    rows,
  };
}

/**
 * 작화·촬영·성우 더빙 현장에서 바로 읽을 수 있는 텍스트 타임시트(X-Sheet) 표로 포맷한다.
 */
export function formatExposureSheetTableText(sheet: AnimationExposureSheet24Fps): string {
  const lines: string[] = [
    `[24fps 애니메이션 타임시트 (X-Sheet)] ${sheet.title}`,
    `총 프레임: ${sheet.totalFrames}F (${sheet.totalDurationSec}초 @ 24fps)`,
    "",
  ];

  for (const row of sheet.rows) {
    const mouthSummary =
      row.lipSyncCues.length > 0
        ? row.lipSyncCues
            .slice(0, 12)
            .map((c) => `${c.frame}F:${c.mouth}(${c.syllable})`)
            .join(" ")
        : "립싱크 없음(M)";
    const sfxTag = row.sfxTriggerFrame ? `${row.sfxLabelKo}@${row.sfxTriggerFrame}F` : "무음";
    lines.push(
      `#${String(row.cutNumber).padStart(2, "0")} [${String(row.startFrame).padStart(4, "0")}F..${String(row.endFrame).padStart(4, "0")}F | ${row.durationFrames}F] ${row.labelKo}`,
      `   카메라: ${row.cameraMotionKo} | 음향: ${sfxTag}`,
      `   대사: ${row.dialogueKo || "(지문 전용)"}`,
      `   입모양: ${mouthSummary}`,
      "",
    );
  }
  return lines.join("\n").trimEnd();
}

function fillRectRgba(
  rgba: Uint8Array,
  canvasW: number,
  canvasH: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
): void {
  const sx = Math.max(0, Math.round(x0));
  const sy = Math.max(0, Math.round(y0));
  const ex = Math.min(canvasW, Math.round(x0 + w));
  const ey = Math.min(canvasH, Math.round(y0 + h));
  for (let y = sy; y < ey; y += 1) {
    for (let x = sx; x < ex; x += 1) {
      const p = (y * canvasW + x) * 4;
      rgba[p] = r;
      rgba[p + 1] = g;
      rgba[p + 2] = b;
      rgba[p + 3] = 255;
    }
  }
}

export interface RenderedContactSheetPng {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly columns: number;
  readonly rows: number;
  readonly cutCount: number;
  readonly dataUrl: string;
}

/**
 * 전체 컷을 2열 격자 카드(원화 썸네일 + 조명 컬러칩 + 텐션 게이지 바 + 대사 유무 인디케이터)로 배치한
 * 인쇄·검수용 스토리보드 콘택트 시트(Contact Sheet) PNG를 온디바이스에서 동기 렌더링한다.
 */
export function renderStoryboardContactSheetPng(
  doc: PlotrDocumentState,
  options?: { readonly columns?: 2 | 3 },
): RenderedContactSheetPng {
  const cols = options?.columns ?? 2;
  const cuts: readonly PlotrCutCard[] = doc.cuts.slice(0, 24);
  if (cuts.length === 0) {
    const empty = new Uint8Array(64 * 48 * 4).fill(245);
    return {
      widthPx: 64,
      heightPx: 48,
      columns: cols,
      rows: 0,
      cutCount: 0,
      dataUrl: encodeLargeRgbaToPngDataUrl(64, 48, empty),
    };
  }

  const rows = Math.ceil(cuts.length / cols);
  const pad = 14;
  const gap = 12;
  const cellW = 196;
  const thumbH = 116;
  const metaH = 26;
  const cellH = thumbH + metaH;
  const headerH = 22;

  const widthPx = pad * 2 + cols * cellW + (cols - 1) * gap;
  const heightPx = pad * 2 + headerH + rows * cellH + (rows - 1) * gap;
  const rgba = new Uint8Array(widthPx * heightPx * 4);

  // 시트 바탕(차분한 다크 슬레이트 스튜디오 보드)
  fillRectRgba(rgba, widthPx, heightPx, 0, 0, widthPx, heightPx, 24, 28, 38);
  // 상단 스펙트럼 헤더 액센트 바
  fillRectRgba(rgba, widthPx, heightPx, pad, pad, widthPx - pad * 2, 6, 86, 134, 245);

  cuts.forEach((cut, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cx = pad + col * (cellW + gap);
    const cy = pad + headerH + row * (cellH + gap);

    // 셀 카드 프레임
    fillRectRgba(rgba, widthPx, heightPx, cx, cy, cellW, cellH, 38, 44, 58);

    const src: KernelRgbaBuffer =
      decodePngDataUrlToRgba(cut.generatedImage?.dataUrl) ??
      decodePngDataUrlToRgba(cut.contiSketchDataUrl) ??
      buildSyntheticCutRgbaBuffer(doc, cut, { lineartOnly: false });

    const innerX = cx + 3;
    const innerY = cy + 3;
    const innerW = cellW - 6;
    const innerH = thumbH - 4;
    for (let py = 0; py < innerH; py += 1) {
      const sy = Math.min(src.height - 1, Math.floor((py / innerH) * src.height));
      for (let px = 0; px < innerW; px += 1) {
        const sx = Math.min(src.width - 1, Math.floor((px / innerW) * src.width));
        const sp = (sy * src.width + sx) * 4;
        const dp = ((innerY + py) * widthPx + (innerX + px)) * 4;
        rgba[dp] = src.pixels[sp] ?? 220;
        rgba[dp + 1] = src.pixels[sp + 1] ?? 224;
        rgba[dp + 2] = src.pixels[sp + 2] ?? 232;
        rgba[dp + 3] = 255;
      }
    }

    // 하단 메타 바: 조명 컬러칩 + 텐션 게이지 + 대사 표시 점
    const moodId = inferCutLightingMood(cut, doc.helper.worldSettingNote, doc.helper.mood);
    const moodRgb = parseOklchToSrgbBytes(PLOTR_LIGHTING_MOOD_PRESETS[moodId].accentOklch);
    const barY = cy + thumbH + 5;
    fillRectRgba(rgba, widthPx, heightPx, cx + 6, barY, 12, 12, moodRgb.r, moodRgb.g, moodRgb.b);

    // 텐션 게이지 배경 & 채움
    const gaugeX = cx + 24;
    const gaugeW = cellW - 54;
    fillRectRgba(rgba, widthPx, heightPx, gaugeX, barY + 3, gaugeW, 6, 56, 64, 82);
    const fillW = Math.max(4, Math.round((Math.max(0, Math.min(100, cut.tensionScore)) / 100) * gaugeW));
    const highTension = cut.tensionScore >= 78;
    fillRectRgba(
      rgba,
      widthPx,
      heightPx,
      gaugeX,
      barY + 3,
      fillW,
      6,
      highTension ? 242 : 96,
      highTension ? 132 : 176,
      highTension ? 98 : 246,
    );

    if (cut.dialogues.length > 0) {
      fillRectRgba(rgba, widthPx, heightPx, cx + cellW - 20, barY + 2, 12, 8, 246, 248, 252);
    }
  });

  return {
    widthPx,
    heightPx,
    columns: cols,
    rows,
    cutCount: cuts.length,
    dataUrl: encodeLargeRgbaToPngDataUrl(widthPx, heightPx, rgba),
  };
}
