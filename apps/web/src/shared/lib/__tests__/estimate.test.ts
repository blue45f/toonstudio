import { describe, it, expect } from "vitest";

import { ratingIsEstimated, statsAreEstimated } from "../estimate";

import { makeTitle } from "./fixtures";

describe("statsAreEstimated", () => {
  it("웹소설은 추정", () => {
    expect(statsAreEstimated(makeTitle({ type: "webnovel" }))).toBe(true);
  });

  it("네이버 웹툰(naver-webtoon 가용성)은 실수집", () => {
    const t = makeTitle({ type: "webtoon", availability: [{ platformId: "naver-webtoon", pricing: "free" }] });
    expect(statsAreEstimated(t)).toBe(false);
  });

  it("네이버웹툰이 아닌 웹툰(카카오웹툰)은 추정", () => {
    const t = makeTitle({ type: "webtoon", availability: [{ platformId: "kakao-webtoon", pricing: "wait-free" }] });
    expect(statsAreEstimated(t)).toBe(true);
  });

  it("네이버웹툰 가용성이 하나라도 있으면 실수집", () => {
    const t = makeTitle({
      type: "webtoon",
      availability: [
        { platformId: "kakao-webtoon", pricing: "free" },
        { platformId: "naver-webtoon", pricing: "free" },
      ],
    });
    expect(statsAreEstimated(t)).toBe(false);
  });

  it("statsEstimated 플래그가 켜진 작품은 네이버 웹툰이어도 추정으로 본다(0 노출 방지 보정)", () => {
    // 랭킹 산식은 이 판별로 신뢰계수 감점·모멘텀 감쇠·베이즈 사전값 가중(25%)을 일관 적용한다.
    const t = makeTitle({
      type: "webtoon",
      statsEstimated: true,
      availability: [{ platformId: "naver-webtoon", pricing: "free" }],
    });
    expect(statsAreEstimated(t)).toBe(true);
  });
});

describe("ratingIsEstimated", () => {
  it("조회수 보정(statsEstimated)이 켜진 네이버 웹툰도 수집 단계 실별점 출처(ratingEstimated=false)가 있으면 실별점으로 본다", () => {
    const naverWithScore = makeTitle({
      type: "webtoon",
      statsEstimated: true,
      ratingEstimated: false,
      stats: { ratingAvg: 4.9 },
      availability: [{ platformId: "naver-webtoon", pricing: "free" }],
    });
    expect(statsAreEstimated(naverWithScore)).toBe(true);
    expect(ratingIsEstimated(naverWithScore)).toBe(false);
  });

  it("normalizeStats로 4.2가 채워진 작품(ratingEstimated=true)과 출처 플래그가 없는 statsEstimated 작품·카카오·웹소설은 별점도 추정으로 본다", () => {
    expect(
      ratingIsEstimated(
        makeTitle({
          type: "webtoon",
          statsEstimated: true,
          ratingEstimated: true,
          stats: { ratingAvg: 4.2 },
          availability: [{ platformId: "naver-webtoon", pricing: "free" }],
        }),
      ),
    ).toBe(true);
    expect(
      ratingIsEstimated(
        makeTitle({
          type: "webtoon",
          statsEstimated: true,
          stats: { ratingAvg: 4.2 },
          availability: [{ platformId: "naver-webtoon", pricing: "free" }],
        }),
      ),
    ).toBe(true);
    expect(ratingIsEstimated(makeTitle({ type: "webnovel", ratingEstimated: false }))).toBe(true);
    expect(
      ratingIsEstimated(
        makeTitle({ type: "webtoon", ratingEstimated: false, availability: [{ platformId: "kakao-webtoon", pricing: "wait-free" }] }),
      ),
    ).toBe(true);
  });

  it("실제 조회와 별점이 모두 수집된 네이버 웹툰은 출처 플래그가 없어도 실별점으로 본다", () => {
    expect(
      ratingIsEstimated(
        makeTitle({
          type: "webtoon",
          stats: { ratingAvg: 4.8 },
          availability: [{ platformId: "naver-webtoon", pricing: "free" }],
        }),
      ),
    ).toBe(false);
  });
});
