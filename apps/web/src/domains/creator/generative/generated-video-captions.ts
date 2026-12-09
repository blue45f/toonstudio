import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

const t = (ko: string, en: string) => translateBilingualPair("studio.generative.captions", ko, en);
export const GENERATED_VIDEO_CAPTION_LIMITS = Object.freeze({ maxCues: 32, maxCharacters: 100 });
export interface GeneratedVideoCaption {
  readonly id: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly text: string;
}

export function validateGeneratedVideoCaptions(cues: readonly GeneratedVideoCaption[], durationSec: number): void {
  if (!Number.isFinite(durationSec) || durationSec <= 0 || durationSec > 240 || cues.length > GENERATED_VIDEO_CAPTION_LIMITS.maxCues) throw new RangeError(t("전체 자막은 4분 이내 영상에 최대 32개까지 배치할 수 있어요.", "Place at most 32 timed captions in a video up to four minutes long."));
  const ids = new Set<string>(); let previousEnd = 0;
  for (const cue of [...cues].sort((a, b) => a.startSec - b.startSec)) {
    if (!cue.id.trim() || ids.has(cue.id)) throw new Error(t("자막 ID가 비어 있거나 중복됐어요.", "A caption ID is empty or duplicated."));
    ids.add(cue.id);
    if (!Number.isFinite(cue.startSec) || !Number.isFinite(cue.endSec) || cue.startSec < 0 || cue.endSec <= cue.startSec || cue.endSec > durationSec + 1e-9) throw new RangeError(t("자막 시작·끝은 영상 안에서 시작보다 끝이 늦어야 해요.", "Caption times must end after they start, within the video."));
    if (cue.startSec < previousEnd - 1e-9) throw new RangeError(t("전체 자막끼리는 시간이 겹치지 않게 배치해 주세요.", "Timed captions must not overlap one another."));
    if (!cue.text.trim() || [...cue.text].length > GENERATED_VIDEO_CAPTION_LIMITS.maxCharacters) throw new RangeError(t("자막은 빈 내용 없이 최대 100자까지 쓸 수 있어요.", "Each caption must contain between one and 100 characters."));
    previousEnd = cue.endSec;
  }
}

/** 시작 포함·끝 제외. 영상 구간의 분할·재배치와 독립된 전체 출력 시각이다. */
export function generatedVideoCaptionAt(cues: readonly GeneratedVideoCaption[], atSec: number): string {
  return cues.find((cue) => atSec >= cue.startSec && atSec < cue.endSec)?.text ?? "";
}

/** 입력한 실제 자막을 재생기의 접근성 트랙으로도 제공한다. */
export function generatedVideoCaptionsVtt(cues: readonly GeneratedVideoCaption[]): string {
  const time = (seconds: number) => {
    const ms = Math.round(seconds * 1000);
    return `${String(Math.floor(ms / 3_600_000)).padStart(2, "0")}:${String(Math.floor(ms / 60_000) % 60).padStart(2, "0")}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
  };
  return `WEBVTT\n\n${cues.map((cue, index) => `${index + 1}\n${time(cue.startSec)} --> ${time(cue.endSec)}\n${cue.text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replace(/\n\s*\n/gu, "\n")}\n`).join("\n")}`;
}

export function paintGeneratedVideoCaptions(context: CanvasRenderingContext2D, width: number, height: number, clipText: string, timedText: string): void {
  context.save();
  try {
    context.font = '20px "Noto Sans KR", system-ui, sans-serif'; context.textBaseline = "top";
    const wrap = (text: string): string[] => {
      if (!text) return [];
      const lines: string[] = []; let line = "";
      for (const character of text) {
        if (character === "\n" || (line && context.measureText(line + character).width > width - 80)) { lines.push(line); line = ""; }
        if (character !== "\n") line += character;
      }
      lines.push(line); return lines;
    };
    const top = wrap(timedText); const bottom = wrap(clipText);
    const topHeight = top.length ? top.length * 28 + 20 : 0;
    const bottomHeight = bottom.length ? bottom.length * 28 + 20 : 0;
    if (topHeight + bottomHeight > height - 60) throw new RangeError(t("자막의 줄 수가 영상 높이를 넘어요. 줄바꿈을 줄여 주세요.", "The captions exceed the video height. Use fewer line breaks."));
    const paint = (lines: readonly string[], y: number, boxHeight: number) => {
      if (!lines.length) return;
      context.fillStyle = "#000000"; context.fillRect(24, y, width - 48, boxHeight);
      context.fillStyle = "#ffffff";
      for (const [index, line] of lines.entries()) context.fillText(line, 40, y + 10 + index * 28);
    };
    paint(top, 20, topHeight); paint(bottom, height - bottomHeight - 20, bottomHeight);
  } finally { context.restore(); }
}
