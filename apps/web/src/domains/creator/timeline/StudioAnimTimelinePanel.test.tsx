import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import exposureSource from "../animation/StudioAnimClipExposure.tsx?raw";
import { StudioAnimTimelinePanel } from "./StudioAnimTimelinePanel";
import source from "./StudioAnimTimelinePanel.tsx?raw";

import type { StudioAnimKeyframe } from "./anim-tracks";

const onionSkin = {
  enabled: true,
  prevCount: 1,
  nextCount: 1,
  opacity: 0.35,
  tint: true,
} as const;

function renderTimeline(
  frameCount: number,
  options: { locked?: boolean; playhead?: number; playing?: boolean; track?: StudioAnimKeyframe[] } = {}
): string {
  const track = options.track ?? [];
  return renderToStaticMarkup(
    <StudioAnimTimelinePanel
      doc={{ fps: 12, frameCount, tracks: track.length > 0 ? { "locked-image": track } : {} }}
      rows={[{
        id: "locked-image",
        label: options.locked === false ? "이미지" : "잠긴 이미지",
        eligible: true,
        hidden: false,
        locked: options.locked ?? true,
      }]}
      playhead={options.playhead ?? 0}
      playing={options.playing ?? false}
      focusedTrackId="locked-image"
      onionSkin={onionSkin}
      onClose={vi.fn()}
      onDocChange={vi.fn()}
      onScrub={vi.fn()}
      onTogglePlay={vi.fn()}
      onFocusTrack={vi.fn()}
      onAddKeyframe={vi.fn()}
      onRemoveKeyframe={vi.fn()}
      onMoveKeyframe={vi.fn()}
      onRemoveTrack={vi.fn()}
      onOnionSkinChange={vi.fn()}
    />
  );
}

describe("StudioAnimTimelinePanel motion coach", () => {
  it("coaches playback, keyframe capture, and the complete onion-skin control group", () => {
    const html = renderTimeline(1);

    expect(html.match(/data-studio-tool-hint-target="true"/g)?.length ?? 0).toBe(7);
    expect(html).toContain('aria-label="타임라인 재생"');
    expect(html).toContain('aria-label="현재 위치에 키프레임 추가"');
    expect(html).toContain('aria-disabled="true"');
    expect(source).toContain('id: "timeline-playback"');
    expect(source).toContain('id: "timeline-keyframe-add"');
    expect(source).toContain('id: "timeline-onion-skin"');
    expect(source).toContain('preview: "timeline"');
    expect(source).toContain('previewVariant: "play"');
    expect(source).toContain('previewVariant: "pause"');
    expect(source).toContain('preview: "keyframe"');
    expect(source).toContain('preview: "onion-skin"');
    expect(source).not.toContain('title="현재 재생헤드 위치에 이 레이어의 키프레임을 캡처합니다."');
  });

  it("describes the next playback action when the timeline is already running", () => {
    const html = renderTimeline(2, { playing: true });

    expect(html).toContain("lucide-pause");
    expect(html).toContain(">정지</button>");
    expect(source).toContain('title: "타임라인 정지"');
    expect(source).toContain("공유 재생헤드를 현재 프레임에 멈추고");
  });

  it("keeps rich coach targets constant instead of wrapping every generated grid cell", () => {
    const oneFrame = renderTimeline(1);
    const fourFrames = renderTimeline(4);
    const countTargets = (html: string) => html.match(/data-studio-tool-hint-target="true"/g)?.length ?? 0;

    expect(countTargets(oneFrame)).toBe(7);
    expect(countTargets(fourFrames)).toBe(7);
  });

  it("names every ruler button and timeline cell in Korean for screen readers", () => {
    const html = renderTimeline(3, {
      locked: false,
      track: [{ frameIndex: 1, frame: { id: "f1", src: "data:x" } }],
    });

    // 눈금자: 내용이 비는 칸도 이름이 있어야 한다.
    expect(html).toContain('aria-label="프레임 1로 이동"');
    expect(html).toContain('aria-label="프레임 2로 이동"');
    expect(html).toContain('aria-label="프레임 3으로 이동"');
    // 셀: 행 라벨 + 프레임 번호 + 키프레임 여부로 이름을 지어야 한다.
    // 1프레임은 재생헤드 위치라 키프레임 추가 안내가 붙는다.
    expect(html).toContain('aria-label="이미지 프레임 1 — 여기에 키프레임 추가"');
    expect(html).toContain('aria-label="이미지 프레임 2 키프레임. 더블클릭이나 우클릭으로 지우고, 드래그로 옮겨요"');
    expect(html).toContain('aria-label="이미지 프레임 3"');
  });

  it("keeps exact disabled reasons next to their stable action identities", () => {
    expect(source).toContain("재생하려면 타임라인이 2프레임 이상이어야 해요.");
    expect(source).toContain("레이어 잠금을 풀면 키프레임을 추가할 수 있어요.");
    expect(source).toContain("이미지 레이어이면서 단일 셀 프레임 애니메이션을 사용하지 않는 레이어에서만 키프레임을 만들 수 있어요.");
    expect(source).toContain("unavailableReason={addKeyframeDisabledReason}");
  });

  it("allows replacing the current keyframe when the track is already at capacity", () => {
    const fullTrack: StudioAnimKeyframe[] = Array.from({ length: 60 }, (_, frameIndex) => ({
      frameIndex,
      frame: { id: `frame-${frameIndex}`, src: "data:image/png;base64,AA==" },
    }));
    const html = renderTimeline(60, { locked: false, playhead: 0, track: fullTrack });

    expect(html).toContain("현재 프레임(1) 키프레임 갱신");
    expect(html).not.toContain('data-studio-tool-hint-unavailable="true"');
    expect(source).toContain("!replacingKeyframe && !canAddKeyframe(doc, focusedRow.id)");
  });

  it("keeps wrapped onion-skin rows stretched to the inspector width", () => {
    expect(source.match(/className="w-full \[&>\*\]:w-full"/g)?.length ?? 0).toBe(4);
  });

  it("wires extended ease options and clip rename without StudioPage glue", () => {
    expect(source).toContain("setKeyframeEase");
    expect(source).toContain("renameTimelineClip");
    expect(source).toContain('data-testid="timeline-keyframe-ease"');
    expect(source).toContain('data-testid="timeline-clip-add"');
    expect(source).toContain('value: "ease-in"');
    expect(source).toContain('value: "ease-out"');

    const html = renderTimeline(4, {
      locked: false,
      playhead: 0,
      track: [{ frameIndex: 0, frame: { id: "f0", src: "data:x" }, ease: "ease-out" }],
    });
    expect(html).toContain('data-testid="timeline-keyframe-ease"');
    expect(html).toContain("가속 (ease-in)");
    expect(html).toContain("클립 추가");
  });

  it("derives a timesheet (노출표) surface with print/SVG/text export wiring", () => {
    expect(source).toContain("deriveStudioAnimTimesheet");
    expect(source).toContain('data-testid="timeline-timesheet"');
    expect(source).toContain('data-testid="timeline-timesheet-print"');
    expect(source).toContain('data-testid="timeline-timesheet-svg"');
    expect(source).toContain('data-testid="timeline-timesheet-text"');
    expect(source).toContain("renderStudioAnimTimesheetSvg");
    expect(source).toContain("renderStudioAnimTimesheetText");
    expect(source).toContain("renderStudioAnimTimesheetPrintHtml");
    expect(source).not.toContain("document.write");
    expect(source).toContain('new DOMParser().parseFromString(html, "text/html")');
    expect(source).toContain("targetDoc.replaceChild(targetDoc.importNode(parsed.documentElement, true), targetDoc.documentElement)");
    expect(source).toContain('downloadTimesheetFile("timesheet.html", html, "text/html;charset=utf-8")');

    // 키프레임 1장(프레임 1)이 6프레임 전체에 노출 → 시트에 "셀 1 · 1–6f · 6프레임" 행이 도출된다.
    const html = renderTimeline(6, {
      locked: false,
      track: [{ frameIndex: 0, frame: { id: "f0", src: "data:x" } }],
    });
    expect(html).toContain('data-testid="timeline-timesheet"');
    expect(html).toContain("타임시트(노출표)");
    expect(html).toContain("셀 1");
    expect(html).toContain("1–6f");
    expect(html).toContain("6프레임");
    expect(html).toContain("인쇄·PDF");
    expect(html).toContain("이미지(SVG) 저장");
  });

  it("타임라인은 실제 작업 영역 안에 놓고 트랙이 하나면 복사 창을 띄우지 않는다", () => {
    const html = renderTimeline(12);
    expect(html).toContain('data-studio-anim-timeline="true"');
    expect(html).toContain('class="absolute inset-x-2 top-2 z-40');
    expect(html).toContain("max-h-[calc(100%-1rem)]");
    expect(html).toContain("sm:inset-x-auto sm:right-3 sm:top-3");
    expect(html).toContain("sm:w-[min(46rem,calc(100%-1.5rem))]");
    expect(html).not.toContain('data-testid="timeline-track-copy"');
  });
});

describe("StudioAnimTimelinePanel clip exposure editing", () => {
  it("wires clip start/duration editing to the pure model ops (drag bar + numeric inputs)", () => {
    // 패널은 클립 행마다 노출 편집기를 꽂고, 편집기가 순수 모델 연산을 호출한다.
    // 패널 파일은 크기 래칫 기준선에, creator 루트는 파일 수 예산에 묶여 있어 편집기를 animation/ 의 별도 파일로 두었다.
    expect(source).toContain("<StudioAnimClipExposure");
    expect(exposureSource).toContain("moveTimelineClip");
    expect(exposureSource).toContain("setTimelineClipDuration");
    expect(exposureSource).toContain("setTimelineClipStart");
    expect(exposureSource).toContain("activeClipExposureFrameIndices");
    expect(exposureSource).toContain('data-testid={`timeline-clip-start-${clip.id}`}');
    expect(exposureSource).toContain('data-testid={`timeline-clip-duration-${clip.id}`}');
    expect(exposureSource).toContain('data-testid={`timeline-clip-bar-${clip.id}`}');
    expect(exposureSource).toContain('data-clip-bar-track="true"');
  });

  it("renders start/duration inputs and the exposure bar for an existing clip", () => {
    const html = renderToStaticMarkup(
      <StudioAnimTimelinePanel
        doc={{
          fps: 12,
          frameCount: 24,
          tracks: {},
          clips: [{ id: "clip-a", name: "도입", startFrame: 2, endFrame: 7 }],
          activeClipId: "clip-a",
        }}
        rows={[]}
        playhead={0}
        playing={false}
        focusedTrackId={null}
        onionSkin={onionSkin}
        onClose={vi.fn()}
        onDocChange={vi.fn()}
        onScrub={vi.fn()}
        onTogglePlay={vi.fn()}
        onFocusTrack={vi.fn()}
        onAddKeyframe={vi.fn()}
        onRemoveKeyframe={vi.fn()}
        onMoveKeyframe={vi.fn()}
        onRemoveTrack={vi.fn()}
        onOnionSkinChange={vi.fn()}
      />
    );
    expect(html).toContain('data-testid="timeline-clip-start-clip-a"');
    expect(html).toContain('data-testid="timeline-clip-duration-clip-a"');
    expect(html).toContain('data-testid="timeline-clip-bar-clip-a"');
    // 시작 3(1-based)·길이 6 — 활성 노출 안내도 6프레임으로 일치한다.
    expect(html).toContain("활성 노출 6프레임");
  });
});
