import { describe, expect, it } from "vitest";
import { generatedVideoCaptionAt, generatedVideoCaptionsVtt, validateGeneratedVideoCaptions } from "./generated-video-captions";

const first = { id: "caption-a", startSec: 0, endSec: 1, text: "첫 대사" };
const second = { id: "caption-b", startSec: 1, endSec: 3, text: "두 번째" };
describe("전체 출력 시간 자막", () => {
  it("구간 경계와 무관하게 시작 포함·끝 제외로 전환한다", () => {
    validateGeneratedVideoCaptions([second, first], 3);
    expect(generatedVideoCaptionAt([first, second], 0)).toBe("첫 대사");
    expect(generatedVideoCaptionAt([first, second], 0.999)).toBe("첫 대사");
    expect(generatedVideoCaptionAt([first, second], 1)).toBe("두 번째");
    expect(generatedVideoCaptionAt([first, second], 3)).toBe("");
  });
  it("영상 밖·중복·겹침·빈 자막을 조용히 잘라내지 않는다", () => {
    expect(() => validateGeneratedVideoCaptions([first, { ...second, startSec: 0.9 }], 3)).toThrow(/겹치지/);
    expect(() => validateGeneratedVideoCaptions([first, second], 2.9)).toThrow(/영상 안/);
    expect(() => validateGeneratedVideoCaptions([first, first], 3)).toThrow(/중복/);
    expect(() => validateGeneratedVideoCaptions([{ ...first, text: " " }], 3)).toThrow(/100자/);
    expect(() => validateGeneratedVideoCaptions([{ ...first, endSec: NaN }], 3)).toThrow(/영상 안/);
  });
  it("실제 입력 자막의 시각·특수문자를 VTT에 보존한다", () => {
    const vtt = generatedVideoCaptionsVtt([{ ...second, startSec: 1.125, text: "<대사> & 효과음" }]);
    expect(vtt).toContain("00:00:01.125 --> 00:00:03.000");
    expect(vtt).toContain("&lt;대사&gt; &amp; 효과음");
  });
});
