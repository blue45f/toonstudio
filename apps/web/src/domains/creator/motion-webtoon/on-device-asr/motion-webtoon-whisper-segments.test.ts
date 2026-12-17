import { describe, expect, it } from "vitest";

import { mapMotionWebtoonWhisperChunks } from "./motion-webtoon-whisper-segments";

import type { MotionWebtoonWhisperChunk } from "./motion-webtoon-whisper-worker-protocol";

const chunk = (start: number | null, end: number | null, text: string): MotionWebtoonWhisperChunk => ({ start, end, text });

describe("Whisper 구간 → 회차 전사 구간", () => {
  it("비어 있는 시작은 앞 구간의 끝, 끝은 다음 구간의 시작이나 오디오 길이로 채운다", () => {
    const { segments, filteredCount } = mapMotionWebtoonWhisperChunks([
      chunk(null, 2, " 첫 대사."),
      chunk(null, null, "둘째 대사."),
      chunk(5, 6.5, "셋째 대사."),
      chunk(8, null, "마지막 대사."),
    ], 10);
    expect(filteredCount).toBe(0);
    expect(segments).toEqual([
      { index: 0, startSeconds: 0, endSeconds: 2, text: "첫 대사." },
      { index: 1, startSeconds: 2, endSeconds: 5, text: "둘째 대사." },
      { index: 2, startSeconds: 5, endSeconds: 6.5, text: "셋째 대사." },
      { index: 3, startSeconds: 8, endSeconds: 10, text: "마지막 대사." },
    ]);
  });

  it("다음 구간의 시작이 앞서면 오디오 길이를 쓰고, 시각은 오디오 길이 안으로 자르며 끝이 시작보다 앞서지 않는다", () => {
    const { segments } = mapMotionWebtoonWhisperChunks([
      chunk(3, null, "앞선 다음 시작"),
      chunk(1, 1.5, "되돌아간 구간"),
      chunk(9, 12, "길이를 넘는 끝"),
      chunk(14, 15, "길이 밖 시작"),
      chunk(4, 2, "거꾸로 된 끝"),
    ], 10);
    expect(segments.map((segment) => [segment.startSeconds, segment.endSeconds, segment.text])).toEqual([
      [1, 1.5, "되돌아간 구간"],
      [3, 10, "앞선 다음 시작"],
      [4, 4, "거꾸로 된 끝"],
      [9, 10, "길이를 넘는 끝"],
      [10, 10, "길이 밖 시작"],
    ]);
    // 시작 순으로 정렬하고 번호를 다시 매긴다.
    expect(segments.map((segment) => segment.index)).toEqual([0, 1, 2, 3, 4]);
  });

  it("텍스트의 앞뒤 공백을 지우고 연속 공백을 하나로 줄이며, 글자·숫자가 없는 구간은 거른다", () => {
    const { segments, filteredCount } = mapMotionWebtoonWhisperChunks([
      chunk(0, 1, "  안녕하세요,\n  반가워요.  "),
      chunk(1, 2, "…"),
      chunk(2, 3, "♪"),
      chunk(3, 4, "   "),
      chunk(4, 5, "3, 2, 1!"),
    ], 6);
    expect(segments.map((segment) => segment.text)).toEqual(["안녕하세요, 반가워요.", "3, 2, 1!"]);
    expect(filteredCount).toBe(3);
  });

  it("같은 토큰이 되풀이되거나(8개 이상, 고유 비율 0.3 미만) 짧은 단위가 5번 넘게 이어지는 구간은 거른다", () => {
    const { segments, filteredCount } = mapMotionWebtoonWhisperChunks([
      chunk(0, 1, "네 네 네 네 네 네 네 네"),
      chunk(1, 2, "하하하하하하하하하하하하하하하하하하하하"),
      chunk(2, 3, "자막 제공 자막 제공 자막 제공 자막 제공 자막 제공"),
      chunk(3, 4, "아아아아아"),
      chunk(4, 5, "오늘은 날씨가 정말 좋아서 공원에 산책을 나가 보려고 해요"),
      chunk(5, 6, "네 네 네 좋아요"),
    ], 6);
    expect(segments.map((segment) => segment.text)).toEqual([
      "아아아아아",
      "오늘은 날씨가 정말 좋아서 공원에 산책을 나가 보려고 해요",
      "네 네 네 좋아요",
    ]);
    expect(filteredCount).toBe(3);
  });

  it("같은 문장이 3번 이상 이어지면 첫 번째만 남기고, 2번 이어지는 것은 그대로 둔다", () => {
    const { segments, filteredCount } = mapMotionWebtoonWhisperChunks([
      chunk(0, 1, "감사합니다."),
      chunk(1, 2, "감사합니다."),
      chunk(2, 3, "감사합니다."),
      chunk(3, 4, "감사합니다."),
      chunk(4, 5, "정말요?"),
      chunk(5, 6, "정말요?"),
      chunk(6, 7, "감사합니다."),
    ], 8);
    expect(segments.map((segment) => [segment.startSeconds, segment.text])).toEqual([
      [0, "감사합니다."],
      [4, "정말요?"],
      [5, "정말요?"],
      [6, "감사합니다."],
    ]);
    expect(filteredCount).toBe(3);
  });

  it("정상 한국어 대사는 그대로 두고, 정규화에서 버려진 구간도 거른 수에 센다", () => {
    const { segments, filteredCount } = mapMotionWebtoonWhisperChunks([
      chunk(0, 2.4, " 오늘 회의는 여기까지 할게요."),
      chunk(2.4, 4.8, " 다음 주에 다시 봬요."),
      chunk(Number.NaN, 6, "시각이 깨진 구간"),
    ], 6);
    expect(segments.map((segment) => segment.text)).toEqual(["오늘 회의는 여기까지 할게요.", "다음 주에 다시 봬요."]);
    expect(filteredCount).toBe(1);
  });

  it("빈 출력이나 길이가 잘못된 오디오도 예외 없이 처리한다", () => {
    expect(mapMotionWebtoonWhisperChunks([], 10)).toEqual({ segments: [], filteredCount: 0 });
    const { segments } = mapMotionWebtoonWhisperChunks([chunk(1, 2, "길이 모름")], Number.NaN);
    expect(segments).toEqual([{ index: 0, startSeconds: 0, endSeconds: 0, text: "길이 모름" }]);
  });
});
