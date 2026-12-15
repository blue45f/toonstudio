import { describe, expect, it } from "vitest";

import { createEmptyAnimationTimelineDoc } from "../timeline/anim-tracks";
import { copyTrackKeyframes } from "./studio-anim-track-copy";

describe("copyTrackKeyframes", () => {
  it("원본 트랙은 두고 다른 트랙에 키프레임을 복사한다", () => {
    const doc = createEmptyAnimationTimelineDoc(12, 12);
    doc.tracks.layerA = [
      { frameIndex: 0, frame: { id: "a0", src: "data:a0" } },
      { frameIndex: 4, frame: { id: "a4", src: "data:a4" } },
    ];
    doc.tracks.layerB = [{ frameIndex: 4, frame: { id: "b4", src: "data:b4" } }];
    let n = 0;
    const next = copyTrackKeyframes(doc, "layerA", "layerB", () => `copy-${n++}`);
    expect(doc.tracks.layerA?.[0]?.frame.id).toBe("a0");
    expect(next.tracks.layerB?.map((keyframe) => keyframe.frameIndex)).toEqual([0, 4]);
    expect(next.tracks.layerB?.[1]?.frame.src).toBe("data:a4");
    expect(next.tracks.layerB?.[1]?.frame.id).not.toBe("a4");
    expect(next.tracks.layerA).toBe(doc.tracks.layerA);
  });

  it("같은 트랙이나 빈 원본은 문서를 바꾸지 않는다", () => {
    const doc = createEmptyAnimationTimelineDoc(8, 12);
    expect(copyTrackKeyframes(doc, "missing", "other", () => "id")).toBe(doc);
    doc.tracks.only = [{ frameIndex: 0, frame: { id: "x", src: "data:x" } }];
    expect(copyTrackKeyframes(doc, "only", "only", () => "id")).toBe(doc);
  });
});
