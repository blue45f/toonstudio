import { describe, expect, it, vi } from "vitest";

import {
  createStudioAnimaticFromPages,
  planStudioAnimaticPreview,
  sampleStudioAnimaticPreview,
  validateStudioAnimaticDocument,
  type StudioAnimaticDocument,
  type StudioAnimaticPageLike,
} from "../timeline/animatic-timeline";
import { drawStudioAnimaticFrame } from "./studio-animatic-renderer";
import { createStudioAnimaticWorkspace } from "./studio-animatic-workspace";
import { resolveStudioAnimaticError } from "../status-i18n/studio-producer-error-i18n";
import {
  applyStudioAnimaticSubtitleTiming,
  buildStudioAnimaticSubtitleFile,
  buildStudioAnimaticSubtitleTrack,
  exportStudioAnimaticSubtitlesToSrt,
  exportStudioAnimaticSubtitlesToVtt,
  formatGlobalSpanSubtitlesSrtAndVtt,
  formatStudioAnimaticSubtitleTimestamp,
  parseStudioAnimaticSubtitles,
  retimeStudioAnimaticSubtitleCue,
  shiftStudioAnimaticSubtitleTrack,
} from "./studio-animatic-subtitles";

const PAGES: StudioAnimaticPageLike[] = [
  {
    id: "page-1",
    name: "오프닝",
    canvasH: 1_200,
    elements: [
      { id: "frame-top", type: "frame", x: 20, y: 20, width: 680, height: 500 },
      { id: "sfx-top", type: "text", x: 100, y: 120, width: 180, height: 80, text: "쾅!", name: "효과음" },
      { id: "frame-bottom", type: "frame", x: 20, y: 600, width: 680, height: 500 },
      { id: "bubble-bottom", type: "bubble", x: 100, y: 700, width: 200, height: 100, text: "두 번째 대사", speaker: "유나" },
    ],
  },
  {
    id: "page-2",
    name: "엔딩",
    canvasH: 900,
    elements: [{ id: "bubble-page", type: "bubble", text: "마지막 대사", speaker: "민수" }],
  },
];

function createDocument(): StudioAnimaticDocument {
  const created = createStudioAnimaticFromPages(PAGES, { workScope: "episode-01" });
  if (!created.ok) throw new Error(resolveStudioAnimaticError(created.error));
  return created.document;
}

describe("animatic subtitle track build", () => {
  it("converts episode dialogue cues to absolute-time subtitle cues inside their cuts", () => {
    const track = buildStudioAnimaticSubtitleTrack(createDocument());
    expect(track.ok).toBe(true);
    if (!track.ok) return;
    // 효과음은 기본 제외, 대사 2개만. 컷 시작 2400·5200 + cue offset 1400.
    expect(track.cues).toHaveLength(2);
    expect(track.cues[0]).toMatchObject({
      text: "두 번째 대사",
      speaker: "유나",
      startMs: 3_800,
      endMs: 5_000,
      segmentIndex: 1,
    });
    expect(track.cues[1]).toMatchObject({ text: "마지막 대사", speaker: "민수", startMs: 6_600, endMs: 7_800 });
    for (const cue of track.cues) expect(cue.endMs).toBeGreaterThan(cue.startMs);
  });

  it("includes sfx cues only when requested", () => {
    const track = buildStudioAnimaticSubtitleTrack(createDocument(), { includeSfx: true });
    expect(track.ok).toBe(true);
    if (!track.ok) return;
    expect(track.cues.map((cue) => cue.kind)).toEqual(["sfx", "dialogue", "dialogue"]);
    expect(track.cues[0]).toMatchObject({ text: "쾅!", startMs: 1_200 });
  });

  it("returns an empty track for an episode without dialogue", () => {
    const created = createStudioAnimaticFromPages([{ id: "p1", name: "무대사" }], { workScope: "ep-02" });
    if (!created.ok) throw new Error(resolveStudioAnimaticError(created.error));
    const track = buildStudioAnimaticSubtitleTrack(created.document);
    expect(track.ok).toBe(true);
    if (!track.ok) return;
    expect(track.cues).toEqual([]);
    expect(exportStudioAnimaticSubtitlesToSrt(track.cues)).toBe("");
    expect(exportStudioAnimaticSubtitlesToVtt(track.cues)).toBe("WEBVTT\n");
  });
});

describe("animatic subtitle export formats", () => {
  it("formats timestamps with comma for SRT and dot for WebVTT", () => {
    expect(formatStudioAnimaticSubtitleTimestamp(3_800, "srt")).toBe("00:00:03,800");
    expect(formatStudioAnimaticSubtitleTimestamp(3_800, "vtt")).toBe("00:00:03.800");
    expect(formatStudioAnimaticSubtitleTimestamp(3_661_007, "srt")).toBe("01:01:01,007");
  });

  it("exports numbered SRT blocks with speaker prefixes", () => {
    const file = buildStudioAnimaticSubtitleFile(createDocument(), "srt");
    expect(file.ok).toBe(true);
    if (!file.ok) return;
    expect(file.content).toBe(
      "1\n00:00:03,800 --> 00:00:05,000\n유나: 두 번째 대사\n\n2\n00:00:06,600 --> 00:00:07,800\n민수: 마지막 대사\n"
    );
    expect(file.bytes).toBe(new TextEncoder().encode(file.content).byteLength);
  });

  it("exports WebVTT with a header and voice spans", () => {
    const file = buildStudioAnimaticSubtitleFile(createDocument(), "vtt");
    expect(file.ok).toBe(true);
    if (!file.ok) return;
    expect(file.content).toBe(
      "WEBVTT\n\n1\n00:00:03.800 --> 00:00:05.000\n<v 유나>두 번째 대사</v>\n\n2\n00:00:06.600 --> 00:00:07.800\n<v 민수>마지막 대사</v>\n"
    );
  });
});

describe("animatic subtitle timing edits", () => {
  it("reflects retimed cues in the exported file", () => {
    const track = buildStudioAnimaticSubtitleTrack(createDocument());
    if (!track.ok) throw new Error("track");
    const target = track.cues[0]!;
    const edited = retimeStudioAnimaticSubtitleCue(track.cues, target.id, { startMs: 3_000, endMs: 4_500 });
    const file = buildStudioAnimaticSubtitleFile(createDocument(), "srt");
    expect(file.ok).toBe(true);
    const srt = exportStudioAnimaticSubtitlesToSrt(edited);
    expect(srt).toContain("00:00:03,000 --> 00:00:04,500");
    expect(srt).not.toContain("00:00:03,800 --> 00:00:05,000");
  });

  it("clamps overlaps and minimum duration when retiming into the next cue", () => {
    const track = buildStudioAnimaticSubtitleTrack(createDocument());
    if (!track.ok) throw new Error("track");
    const edited = retimeStudioAnimaticSubtitleCue(track.cues, track.cues[0]!.id, { endMs: 99_000 });
    expect(edited[0]!.endMs).toBeLessThanOrEqual(edited[1]!.startMs);
    const shrunk = retimeStudioAnimaticSubtitleCue(track.cues, track.cues[0]!.id, { endMs: 3_801 });
    expect(shrunk[0]!.endMs - shrunk[0]!.startMs).toBeGreaterThanOrEqual(400);
  });

  it("저장한 자막을 미리보기와 영상에서 끝 시각 직전까지 그린다", () => {
    const workspace = createStudioAnimaticWorkspace(PAGES, "subtitles");
    const track = buildStudioAnimaticSubtitleTrack(workspace.timeline);
    if (!track.ok) throw new Error("대사 트랙 없음");
    const cue = { ...track.cues[0]!, startMs: 3_000, endMs: 4_500 };
    const edited = applyStudioAnimaticSubtitleTiming(workspace.timeline, [cue]);
    const restored = validateStudioAnimaticDocument(JSON.parse(JSON.stringify(edited)));
    if (!restored.ok) throw new Error("편집한 타임라인 복원 실패");
    const timeline = restored.document;
    const planned = planStudioAnimaticPreview(timeline);
    if (!planned.ok) throw new Error("재생 계획 없음");
    const fillText = vi.fn();
    const context = { fillText, save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), fillRect: vi.fn() } as unknown as CanvasRenderingContext2D;
    for (const [timeMs, visible] of [[2_999, false], [3_000, true], [4_100, true], [4_499, true], [4_500, false]] as const) {
      fillText.mockClear();
      const sample = sampleStudioAnimaticPreview(timeline, planned.plan, timeMs, false);
      if (!sample) throw new Error("프레임 없음");
      drawStudioAnimaticFrame(context, 720, 1280, { ...workspace, timeline }, sample, new Map());
      expect(fillText.mock.calls.some(([text]) => text === "유나: 두 번째 대사")).toBe(visible);
    }
  });

  it("shifts the whole track and writes start times back into document cues", () => {
    const document = createDocument();
    const track = buildStudioAnimaticSubtitleTrack(document);
    if (!track.ok) throw new Error("track");
    const shifted = shiftStudioAnimaticSubtitleTrack(track.cues, 200);
    expect(shifted[0]!.startMs).toBe(4_000);
    const applied = applyStudioAnimaticSubtitleTiming(document, shifted);
    const segment = applied.segments[1]!;
    expect(segment.cues[0]!.offsetMs).toBe(1_600);
    expect(segment.cues[0]!.subtitleDurationMs).toBe(1_200);
    expect(segment.cues[0]!.text).toBe("두 번째 대사");
  });
});

describe("animatic subtitle import round-trip", () => {
  it("parses its own SRT export back to the same timings, text and speakers", () => {
    const file = buildStudioAnimaticSubtitleFile(createDocument(), "srt");
    if (!file.ok) throw new Error("file");
    const parsed = parseStudioAnimaticSubtitles(file.content);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.format).toBe("srt");
    expect(parsed.cues).toEqual([
      { startMs: 3_800, endMs: 5_000, text: "두 번째 대사", speaker: "유나" },
      { startMs: 6_600, endMs: 7_800, text: "마지막 대사", speaker: "민수" },
    ]);
  });

  it("parses its own WebVTT export including voice speakers", () => {
    const file = buildStudioAnimaticSubtitleFile(createDocument(), "vtt");
    if (!file.ok) throw new Error("file");
    const parsed = parseStudioAnimaticSubtitles(file.content);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.format).toBe("vtt");
    expect(parsed.cues[0]).toEqual({ startMs: 3_800, endMs: 5_000, text: "두 번째 대사", speaker: "유나" });
  });

  it("rejects content without readable cues", () => {
    const parsed = parseStudioAnimaticSubtitles("자막이 아닌 메모\n그냥 텍스트");
    expect(parsed.ok).toBe(false);
  });
});

describe("global cross-segment subtitle spanning", () => {
  const LONG_SPAN_PAGES: StudioAnimaticPageLike[] = [
    {
      id: "span-p1",
      name: "도입",
      canvasH: 1_200,
      elements: [
        {
          id: "frame-1",
          type: "frame",
          x: 20,
          y: 20,
          width: 680,
          height: 500,
        },
        {
          id: "bubble-long",
          type: "bubble",
          x: 60,
          y: 80,
          width: 400,
          height: 120,
          speaker: "해설",
          text: "이 대사는 첫 컷의 길이를 훌쩍 넘어 다음 무대사 컷까지 자연스럽게 이어지는 긴 내레이션입니다.",
        },
        {
          id: "frame-2",
          type: "frame",
          x: 20,
          y: 600,
          width: 680,
          height: 500,
        },
      ],
    },
    {
      id: "span-p2",
      name: "마무리",
      canvasH: 900,
      elements: [{ id: "bubble-end", type: "bubble", text: "짧은 응답", speaker: "수진" }],
    },
  ];

  function createLongSpanDocument(): StudioAnimaticDocument {
    const created = createStudioAnimaticFromPages(LONG_SPAN_PAGES, { workScope: "episode-span" });
    if (!created.ok) throw new Error(resolveStudioAnimaticError(created.error));
    return created.document;
  }

  it("clamps long cues to the segment end by default and spans cuts when allowCrossSegmentGlobalSpan is true", () => {
    const doc = createLongSpanDocument();
    const planned = planStudioAnimaticPreview(doc);
    if (!planned.ok) throw new Error("plan");
    const firstSegEnd = planned.plan.segments[0]!.endMs;

    const clamped = buildStudioAnimaticSubtitleTrack(doc);
    expect(clamped.ok).toBe(true);
    if (!clamped.ok) return;
    expect(clamped.cues[0]!.endMs).toBeLessThanOrEqual(firstSegEnd);

    const spanned = buildStudioAnimaticSubtitleTrack(doc, { allowCrossSegmentGlobalSpan: true });
    expect(spanned.ok).toBe(true);
    if (!spanned.ok) return;
    expect(spanned.cues[0]!.endMs).toBeGreaterThan(firstSegEnd);
    expect(spanned.cues[0]!.endMs).toBeLessThanOrEqual(spanned.cues[1]!.startMs);
    expect(spanned.cues[0]!.endMs).toBeLessThanOrEqual(planned.plan.totalDurationMs);
  });

  it("exports global-span SRT and WebVTT with crossCutSpanCount and preserves timings on round-trip", () => {
    const doc = createLongSpanDocument();
    const bundle = formatGlobalSpanSubtitlesSrtAndVtt(doc);
    expect(bundle.ok).toBe(true);
    if (!bundle.ok) return;

    expect(bundle.crossCutSpanCount).toBe(1);
    expect(bundle.cues).toHaveLength(2);
    expect(bundle.vtt.startsWith("WEBVTT\n\n")).toBe(true);

    const parsedSrt = parseStudioAnimaticSubtitles(bundle.srt, "srt");
    const parsedVtt = parseStudioAnimaticSubtitles(bundle.vtt, "vtt");
    expect(parsedSrt.ok).toBe(true);
    expect(parsedVtt.ok).toBe(true);
    if (!parsedSrt.ok || !parsedVtt.ok) return;

    expect(parsedSrt.cues[0]).toEqual({
      startMs: bundle.cues[0]!.startMs,
      endMs: bundle.cues[0]!.endMs,
      text: bundle.cues[0]!.text,
      speaker: "해설",
    });
    expect(parsedVtt.cues).toEqual(parsedSrt.cues);
  });
});
