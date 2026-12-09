import { describe, expect, it } from "vitest";
import {
  canJoinGeneratedVideoClips, defaultGeneratedVideoEdit, generatedVideoDuration,
  generatedVideoOpacity, generatedVideoSourceTime, generatedVideoTransitionDuration, joinGeneratedVideoClips,
  moveGeneratedVideoClip, trimGeneratedVideoClip,
  splitGeneratedVideoClip, validateGeneratedVideoEdit, validateGeneratedVideoSequence,
  type EditableGeneratedClip, type GeneratedVideoEdit,
} from "./generated-video-edit";

function clip(edit: Partial<GeneratedVideoEdit> = {}): EditableGeneratedClip {
  return { id: "original", name: "원본.webm", blob: new Blob(["original"]), caption: "",
    source: { durationSec: 12, width: 320, height: 180, mimeType: "video/webm" },
    edit: { ...defaultGeneratedVideoEdit(12), ...edit } };
}

describe("실제 영상 구간 계산", () => {
  it("트림·속도·역재생을 원본 시각으로 매핑하고 종료 프레임 밖을 읽지 않는다", () => {
    const edit = clip({ startSec: 2, endSec: 8, speed: 2 }).edit;
    expect(generatedVideoDuration(edit)).toBe(3);
    expect(generatedVideoSourceTime(edit, 0)).toBe(2);
    expect(generatedVideoSourceTime(edit, 1)).toBe(4);
    expect(generatedVideoSourceTime(edit, 99)).toBeLessThan(8);
    expect(generatedVideoSourceTime({ ...edit, reverse: true }, 0)).toBeCloseTo(7.9999);
    expect(generatedVideoSourceTime({ ...edit, reverse: true }, 1)).toBeCloseTo(5.9999);
    expect(generatedVideoSourceTime({ ...edit, reverse: true }, 99)).toBe(2);
  });

  it.each([false, true])("분할 후 동일 원본 연속 구간만 합쳐 복원한다: 역재생=%s", (reverse) => {
    const source = clip({ startSec: 2, endSec: 10, speed: 2, reverse, fadeInSec: 0.3, fadeOutSec: 0.3 });
    const [first, second] = splitGeneratedVideoClip(source, 1.5, "second");
    expect(first.blob).toBe(source.blob); expect(second.blob).toBe(source.blob);
    expect(generatedVideoDuration(first.edit)).toBe(1.5);
    expect(generatedVideoDuration(second.edit)).toBe(2.5);
    expect(first.edit.fadeOutSec).toBe(0); expect(second.edit.fadeInSec).toBe(0);
    expect(canJoinGeneratedVideoClips(first, second)).toBe(true);
    expect(joinGeneratedVideoClips(first, second)).toEqual(source);
    expect(canJoinGeneratedVideoClips(second, first)).toBe(false);
    expect(canJoinGeneratedVideoClips(first, { ...second, blob: new Blob(["original"]) })).toBe(false);
    expect(canJoinGeneratedVideoClips(first, { ...second, caption: "다른 자막" })).toBe(false);
    expect(canJoinGeneratedVideoClips(first, { ...second, edit: { ...second.edit, speed: 1 } })).toBe(false);
  });

  it("한 프레임 미만의 원본/출력 구간과 범위 밖 분할을 거절한다", () => {
    expect(() => validateGeneratedVideoEdit(clip({ startSec: 2, endSec: 2.01 }).edit, 12)).toThrow("최소");
    expect(() => validateGeneratedVideoEdit(clip({ startSec: 2, endSec: 2.1, speed: 4 }).edit, 12)).toThrow("출력 구간");
    expect(() => splitGeneratedVideoClip(clip({ speed: 0.25 }), 0.1, "next")).toThrow("원본 프레임");
    expect(() => splitGeneratedVideoClip(clip(), 0, "next")).toThrow();
    expect(() => splitGeneratedVideoClip(clip(), 6, "original")).toThrow();
    expect(() => splitGeneratedVideoClip(clip(), Number.NaN, "next")).toThrow();
  });

  it("페이드는 출력 시간 기준으로 처음과 끝의 실제 불투명도를 계산한다", () => {
    const edit = clip({ startSec: 0, endSec: 4, speed: 2, fadeInSec: 0.4, fadeOutSec: 0.5 }).edit;
    expect(generatedVideoOpacity(edit, 0)).toBe(0);
    expect(generatedVideoOpacity(edit, 0.2)).toBe(0.5);
    expect(generatedVideoOpacity(edit, 1)).toBe(1);
    expect(generatedVideoOpacity(edit, 1.75)).toBe(0.5);
    expect(generatedVideoOpacity(edit, 2)).toBe(0);
  });

  it("소스 30초·8구간·4분 및 속도와 자막 한도를 검증한다", () => {
    const a = { ...clip({ endSec: 30, speed: 0.25 }), source: { ...clip().source, durationSec: 30 } };
    expect(validateGeneratedVideoSequence([a, { ...a, id: "second" }])).toBe(240);
    const extra = clip({ endSec: 1 });
    expect(() => validateGeneratedVideoSequence([a, { ...a, id: "second" }, { ...extra, id: "third" }])).toThrow("4분");
    expect(() => validateGeneratedVideoSequence([])).toThrow("1~8");
    expect(() => validateGeneratedVideoSequence(Array.from({ length: 9 }, (_, index) => ({ ...extra, id: String(index) })))).toThrow("1~8");
    expect(() => validateGeneratedVideoSequence([extra, extra])).toThrow("중복");
    expect(() => validateGeneratedVideoSequence([{ ...extra, caption: "가".repeat(101) }])).toThrow("100자");
    expect(() => validateGeneratedVideoEdit(clip().edit, 30.1)).toThrow("30초");
    for (const speed of [0, 0.24, 4.01, Number.NaN]) expect(() => validateGeneratedVideoEdit(clip({ speed }).edit, 12)).toThrow();
  });

  it("기존 컷 길이는 그대로이고 교차 전환만 전체 시간에서 한 번 뺀다", () => {
    const first = clip({ endSec: 4, transitionIn: "crossfade", transitionSec: 99 });
    const second = { ...clip({ endSec: 6, transitionIn: "crossfade", transitionSec: 1 }), id: "second" };
    expect(generatedVideoTransitionDuration(undefined, first.edit)).toBe(0);
    expect(validateGeneratedVideoSequence([first, second])).toBe(9);
    expect(validateGeneratedVideoSequence([first, { ...second, edit: { ...second.edit, transitionIn: "cut" } }])).toBe(10);
    expect(() => validateGeneratedVideoSequence([first, { ...second, edit: { ...second.edit, transitionSec: 2.01 } }])).toThrow("절반");
    expect(() => validateGeneratedVideoSequence([first, { ...second, edit: { ...second.edit, transitionSec: 0 } }])).toThrow("0초");
    for (const transitionSec of [-1, Infinity, Number.NaN, 121]) expect(() => validateGeneratedVideoEdit(clip({ transitionSec }).edit, 12)).toThrow("전환");
  });

  it("분할 경계에는 원래 구간의 들어오는 교차 전환을 복제하지 않는다", () => {
    const original = clip({ endSec: 8, transitionIn: "crossfade", transitionSec: 0.5 });
    const [first, second] = splitGeneratedVideoClip(original, 4, "second");
    expect(first.edit.transitionSec).toBe(0.5); expect(second.edit.transitionIn).toBe("cut");
    expect(validateGeneratedVideoSequence([first, second])).toBe(8);
    expect(joinGeneratedVideoClips(first, second)).toEqual(original);
    expect(canJoinGeneratedVideoClips(first, { ...second, edit: { ...second.edit, transitionIn: "crossfade", transitionSec: 0.5 } })).toBe(false);
  });

  it.each([false, true])("화면의 양쪽 트림 손잡이는 역재생에서도 같은 출력 방향을 따른다: %s", (reverse) => {
    const source = clip({ startSec: 2, endSec: 10, speed: 2, reverse });
    const start = trimGeneratedVideoClip([source], source.id, "start", 1)[0];
    const end = trimGeneratedVideoClip([source], source.id, "end", -1)[0];
    expect(start?.edit.startSec).toBe(reverse ? 2 : 4); expect(start?.edit.endSec).toBe(reverse ? 8 : 10);
    expect(end?.edit.startSec).toBe(reverse ? 4 : 2); expect(end?.edit.endSec).toBe(reverse ? 10 : 8);
    expect(start?.blob).toBe(source.blob); expect(end?.blob).toBe(source.blob);
    expect(source.edit).toEqual({ ...defaultGeneratedVideoEdit(12), startSec: 2, endSec: 10, speed: 2, reverse });
  });

  it("트림·재배치 후 줄어든 인접 구간에 전환과 페이드를 맞추며 원본을 유지한다", () => {
    const first = clip({ endSec: 4, fadeOutSec: 2 });
    const second = { ...clip({ endSec: 4, transitionIn: "crossfade", transitionSec: 2 }), id: "second" };
    const third = { ...clip({ endSec: 1 }), id: "third" };
    const trimmed = trimGeneratedVideoClip([first, second], first.id, "end", -3);
    expect(trimmed[0]?.edit.fadeOutSec).toBe(0.5); expect(trimmed[1]?.edit.transitionSec).toBe(0.5);
    expect(validateGeneratedVideoSequence(trimmed)).toBe(4.5);
    const moved = moveGeneratedVideoClip([first, second, third], third.id, 1);
    expect(moved.map((item) => item.id)).toEqual(["original", "third", "second"]);
    expect(moved[2]?.edit.transitionSec).toBe(0.5); expect(second.edit.transitionSec).toBe(2);
    expect(() => moveGeneratedVideoClip([first], "missing", 0)).toThrow();
    expect(() => moveGeneratedVideoClip([first], first.id, 2)).toThrow();
    expect(() => trimGeneratedVideoClip([first], first.id, "start", Number.NaN)).toThrow();
  });

  it.each([0.25, 1, 4])("끝까지 끈 손잡이는 원본과 출력에 최소 한 프레임을 남긴다: %s배", (speed) => {
    const source = clip({ endSec: 4, speed });
    for (const [edge, delta] of [["start", 999], ["end", -999]] as const) {
      const trimmed = trimGeneratedVideoClip([source], source.id, edge, delta);
      expect(validateGeneratedVideoSequence(trimmed)).toBeGreaterThanOrEqual(1 / 24);
      expect(trimmed[0]?.edit.startSec).toBeGreaterThanOrEqual(0);
      expect(trimmed[0]?.edit.endSec).toBeLessThanOrEqual(source.source.durationSec);
    }
  });
});
