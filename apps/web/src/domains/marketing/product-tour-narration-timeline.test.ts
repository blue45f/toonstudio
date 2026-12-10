import { describe, expect, it } from "vitest";

import { PRODUCT_TOUR_RUNTIME_AUDIO } from "./product-tour-audio.generated";
import {
  PRODUCT_TOUR_NARRATION_MEDIA_CUE_ENDS,
  PRODUCT_TOUR_NARRATION_MEDIA_CUE_STARTS,
  PRODUCT_TOUR_NARRATION_MEDIA_DURATION,
  productTourNarrationCueAt,
  productTourNarrationMediaTime,
} from "./product-tour-narration-timeline";

const cues = PRODUCT_TOUR_RUNTIME_AUDIO.cues;

describe("productTourNarrationMediaTime", () => {
  it("페이지 타임라인 양끝을 미디어 파일 양끝에 맞춘다", () => {
    expect(productTourNarrationMediaTime(0)).toBe(0);
    expect(productTourNarrationMediaTime(PRODUCT_TOUR_RUNTIME_AUDIO.duration))
      .toBe(PRODUCT_TOUR_NARRATION_MEDIA_DURATION);
    expect(productTourNarrationMediaTime(-5)).toBe(0);
    expect(productTourNarrationMediaTime(9999)).toBe(PRODUCT_TOUR_NARRATION_MEDIA_DURATION);
    expect(productTourNarrationMediaTime(Number.NaN)).toBe(0);
  });

  it("미디어 큐 표가 매니페스트 큐 30개와 같은 길이다", () => {
    expect(PRODUCT_TOUR_NARRATION_MEDIA_CUE_STARTS).toHaveLength(cues.length);
    expect(PRODUCT_TOUR_NARRATION_MEDIA_CUE_ENDS).toHaveLength(cues.length);
    expect(cues).toHaveLength(30);
  });

  it("각 큐 시작·종료를 VTT에서 읽은 미디어 시각에 맞춘다", () => {
    for (let index = 0; index < cues.length; index += 1) {
      const cue = cues[index];
      const mediaStart = PRODUCT_TOUR_NARRATION_MEDIA_CUE_STARTS[index];
      const mediaEnd = PRODUCT_TOUR_NARRATION_MEDIA_CUE_ENDS[index];
      expect(productTourNarrationMediaTime(cue.start)).toBeCloseTo(mediaStart, 6);
      expect(productTourNarrationMediaTime(cue.start + cue.duration))
        .toBeCloseTo(mediaStart + cue.duration, 6);
      // 지도상의 큐 종료 시각이 원본 VTT 큐 구간 안에 들어간다.
      expect(mediaStart + cue.duration).toBeLessThanOrEqual(mediaEnd);
      expect(mediaStart).toBeGreaterThanOrEqual(0);
      expect(mediaEnd).toBeLessThanOrEqual(PRODUCT_TOUR_NARRATION_MEDIA_DURATION);
    }
  });

  it("큐 안에서는 자연 속도(기울기 1)로 미디어 시각이 흐른다", () => {
    for (let index = 0; index < cues.length; index += 1) {
      const cue = cues[index];
      const mediaStart = PRODUCT_TOUR_NARRATION_MEDIA_CUE_STARTS[index];
      const middle = cue.start + cue.duration / 2;
      expect(productTourNarrationMediaTime(middle)).toBeCloseTo(mediaStart + cue.duration / 2, 6);
    }
  });

  it("페이지 전 구간에서 단조 증가하고 미디어 길이를 넘지 않는다", () => {
    let previous = -1;
    for (let page = 0; page <= PRODUCT_TOUR_RUNTIME_AUDIO.duration; page += 0.25) {
      const media = productTourNarrationMediaTime(page);
      expect(media).toBeGreaterThanOrEqual(previous);
      expect(media).toBeGreaterThanOrEqual(0);
      expect(media).toBeLessThanOrEqual(PRODUCT_TOUR_NARRATION_MEDIA_DURATION);
      previous = media;
    }
  });

  it("마지막 큐 뒤 꼬리는 미디어 끝에서 멈춘다", () => {
    const last = cues[cues.length - 1];
    const tail = productTourNarrationMediaTime(last.start + last.duration + 2);
    expect(tail).toBeGreaterThan(PRODUCT_TOUR_NARRATION_MEDIA_CUE_STARTS[cues.length - 1] + last.duration);
    expect(tail).toBeLessThanOrEqual(PRODUCT_TOUR_NARRATION_MEDIA_DURATION);
  });
});

describe("productTourNarrationCueAt", () => {
  it("큐 구간 안에서는 해당 큐를, 구간 사이에서는 null을 돌려준다", () => {
    for (let index = 0; index < cues.length; index += 1) {
      const cue = cues[index];
      const found = productTourNarrationCueAt(cue.start + 0.01);
      expect(found?.index).toBe(index);
      expect(found?.pageStart).toBe(cue.start);
      expect(found?.pageEnd).toBeCloseTo(cue.start + cue.duration, 6);
      expect(found?.mediaStart).toBe(PRODUCT_TOUR_NARRATION_MEDIA_CUE_STARTS[index]);
      expect(found?.mediaEnd).toBe(PRODUCT_TOUR_NARRATION_MEDIA_CUE_ENDS[index]);
      // 큐 종료 직후(다음 큐 시작 전 무음 구간)는 null이다.
      if (index < cues.length - 1) {
        expect(productTourNarrationCueAt(cue.start + cue.duration + 0.01)).toBeNull();
      }
    }
    expect(productTourNarrationCueAt(0)).toBeNull();
    expect(productTourNarrationCueAt(PRODUCT_TOUR_RUNTIME_AUDIO.duration)).toBeNull();
    expect(productTourNarrationCueAt(Number.NaN)).toBeNull();
  });
});
