import { describe, expect, it, vi } from "vitest";
import { creativeVideoMaskFrameIsSelected, inspectCreativeVideoMaskSource, planCreativeVideoMask } from "./creative-video-mask-plan";
import type { CreativeReference } from "./creative-provider-schema";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_scope: string, ko: string) => ko }));
const source: CreativeReference = Object.freeze({ id: "source", name: "original.mp4", kind: "video", role: "source", dataUrl: "data:video/mp4;base64,AAAAAGZ0eXBpc29t", width: 1920, height: 1080, durationSec: 4.023456 });

describe("영상 마스크의 원본 크기·구간·작업 한도", () => {
  it("원본 끝과 24fps 사이의 구간 경계를 그대로 보존하고 선택 밖에 흰 프레임을 배치하지 않는다", () => {
    const range = { startSec: 0.113, endSec: 3.017 }; const plan = planCreativeVideoMask(source, range);
    expect(plan.timeline.durationUs).toBe(4023456);
    expect(plan.timeline.frames[0]).toMatchObject({ timestampUs: 0, keyFrame: true });
    const last = plan.timeline.frames.at(-1); if (!last) throw new Error("마지막 프레임이 필요해요.");
    expect(last.timestampUs + last.durationUs).toBe(4023456);
    for (const frame of plan.timeline.frames) {
      expect(frame.durationUs).toBeGreaterThan(0);
      if (creativeVideoMaskFrameIsSelected(plan, frame.timestampUs)) {
        expect(frame.timestampUs).toBeGreaterThanOrEqual(113000);
        expect(frame.timestampUs + frame.durationUs).toBeLessThanOrEqual(3017000);
      } else expect(frame.timestampUs < 113000 || frame.timestampUs >= 3017000).toBe(true);
    }
    expect(plan.timeline.frames.find((frame) => frame.timestampUs === 113000)?.keyFrame).toBe(true);
    expect(plan.timeline.frames.find((frame) => frame.timestampUs === 3017000)?.keyFrame).toBe(true);
    expect(plan.timeline.frames.reduce((total, frame) => total + frame.durationUs, 0)).toBe(4023456);
    expect(source).toMatchObject({ width: 1920, height: 1080, durationSec: 4.023456 });
  });
  it("20초 전체 선택과 0.001초 짧은 선택도 원본 길이를 늘리지 않는다", () => {
    const full = planCreativeVideoMask({ ...source, durationSec: 20 }, { startSec: 0, endSec: 20 });
    expect(full.timeline.frames).toHaveLength(480);
    expect(full.timeline.frames.every((frame) => creativeVideoMaskFrameIsSelected(full, frame.timestampUs))).toBe(true);
    const tiny = planCreativeVideoMask(source, { startSec: 0.001, endSec: 0.002 });
    expect(tiny.timeline.frames.filter((frame) => creativeVideoMaskFrameIsSelected(tiny, frame.timestampUs)).map((frame) => frame.durationUs)).toEqual([1000]);
  });
  it("마이크로초보다 세밀한 구간은 안쪽으로 맞추고 모든 클러스터를 키프레임으로 탐색한다", () => {
    const range = { startSec: 0.0300004, endSec: 0.0700006 };
    const plan = planCreativeVideoMask(source, range);
    expect(plan.startUs).toBe(30001); expect(plan.endUs).toBe(70000);
    const selected = plan.timeline.frames.filter((frame) => creativeVideoMaskFrameIsSelected(plan, frame.timestampUs));
    for (const frame of selected) {
      expect(frame.timestampUs / 1_000_000).toBeGreaterThanOrEqual(range.startSec);
      expect((frame.timestampUs + frame.durationUs) / 1_000_000).toBeLessThanOrEqual(range.endSec);
    }
    expect(plan.timeline.frames.every((frame) => frame.keyFrame)).toBe(true);
  });
  it.each([{ durationSec: 20.0001 }, { durationSec: NaN }, { durationSec: 0 }, { width: 3840, height: 2160 }, { width: 4097, height: 100 }, { width: 0 }, { kind: "image" as const }])("지원 범위 밖 원본 %j를 축소하거나 자르지 않는다", (change) => {
    expect(() => inspectCreativeVideoMaskSource({ ...source, ...change })).toThrow();
  });
  it.each([{ startSec: -1, endSec: 1 }, { startSec: 2, endSec: 1 }, { startSec: 0, endSec: 5 }, { startSec: 1, endSec: 1 }, { startSec: 1, endSec: 1.0001 }, { startSec: NaN, endSec: 1 }])("잘못된 구간 %j를 거절한다", (range) => {
    expect(() => planCreativeVideoMask(source, range)).toThrow("구간");
  });
  it("원본·출력 사본과 디코딩 버퍼를 합친 메모리 한도를 넘기지 않는다", () => {
    const large = { ...source, dataUrl: "data:video/mp4;base64," + "AAAA".repeat(12 * 1024 * 1024) };
    expect(() => inspectCreativeVideoMaskSource(large)).toThrow("256MiB");
  });
});
