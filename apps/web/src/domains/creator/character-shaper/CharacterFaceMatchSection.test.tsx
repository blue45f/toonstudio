// @vitest-environment jsdom
/**
 * 얼굴 파츠 추천(G05) 화면 상태 — 분석 중, 얼굴 없음 → 수동 6점(키보드로 옮기기), 결과(후보 3개 · 1위 미리 선택 ·
 * 근거 · 신뢰도), 적용(커밋 한 번). 검출기는 모의로 바꾸고 합성 표식점만 쓴다.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { faceMatchKeypointsFromLandmarks } from "./character-face-match-descriptors";
import { AVERAGE_PHOTO_FACE, syntheticLandmarks } from "./character-face-match-test-fixtures";
import { CharacterFaceMatchSection } from "./CharacterFaceMatchSection";

import type { FaceMatchDetection } from "./character-face-match-landmarker";
import type { CharacterShaperBinding } from "./character-shaper-ui-contract";

const detector = vi.hoisted(() => ({
  next: null as null | Promise<unknown>,
  calls: 0,
}));

vi.mock("./character-face-match-landmarker", () => ({
  detectCharacterFaceMatchKeypoints: () => {
    detector.calls += 1;
    return detector.next;
  },
  readCharacterFaceMatchImageSize: async () => ({ width: 400, height: 500 }),
}));

function binding(overrides: Partial<CharacterShaperBinding> = {}) {
  const commitEntries = vi.fn((entries: readonly { id: string }[]) => ({ ok: true, applied: entries.map((entry) => entry.id), skipped: [], reason: null }));
  const value = {
    busyReason: null,
    compareActive: false,
    evaluate: () => ({ status: "available", reason: null, missing: [] }),
    commitEntries,
    ...overrides,
  } as unknown as CharacterShaperBinding;
  return { value, commitEntries };
}

const FILE = new File([new Uint8Array([1, 2, 3])], "face.png", { type: "image/png" });

function found(): FaceMatchDetection {
  const landmarks = syntheticLandmarks({ ...AVERAGE_PHOTO_FACE, eyeTiltDeg: 12 }, { scale: 120, rotationDeg: 5, x: 500, y: 380, width: 1000, height: 1000 });
  return { status: "found", keypoints: faceMatchKeypointsFromLandmarks(landmarks, 1000, 1000)!, width: 1000, height: 1000 };
}

beforeEach(() => {
  detector.next = null;
  detector.calls = 0;
});
afterEach(cleanup);

describe("CharacterFaceMatchSection", () => {
  it("분석 중 → 결과(범주마다 후보 3개, 1위 미리 선택) → 고른 파츠를 커밋 한 번으로 적용한다", async () => {
    let resolve: (value: FaceMatchDetection) => void = () => undefined;
    detector.next = new Promise<FaceMatchDetection>((done) => { resolve = done; });
    const { value, commitEntries } = binding();
    const view = render(<CharacterFaceMatchSection file={FILE} binding={value} />);
    expect(screen.getByRole("region", { name: "얼굴 파츠 추천" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "이 이미지로 얼굴 파츠 추천받기" }));
    expect(view.container.querySelector("[data-character-face-match='detecting']")).not.toBeNull();
    expect(screen.getByRole("status").textContent).toBe("얼굴을 찾는 중이에요.");
    await act(async () => { resolve(found()); });

    const groups = view.container.querySelectorAll("[data-character-face-match-category]");
    expect(groups).toHaveLength(4);
    for (const group of groups) {
      expect(group.querySelectorAll("[data-character-face-match-candidate]")).toHaveLength(3);
      const checked = within(group as HTMLElement).getAllByRole("radio").filter((radio) => (radio as HTMLInputElement).checked);
      expect(checked).toHaveLength(1);
      expect((checked[0] as HTMLInputElement).getAttribute("aria-label")).toMatch(/^1위 /u);
    }
    const eyes = view.container.querySelector("[data-character-face-match-category='eyes']") as HTMLElement;
    expect(eyes.textContent).toContain("눈꼬리 +8°");
    expect(eyes.textContent).toContain("신뢰도 높음");
    expect(screen.getByRole("status").textContent).toContain("후보를 3개씩 골랐어요");

    // 입은 그대로 두기로 바꾸면 3개만 적용한다.
    const mouth = view.container.querySelector("[data-character-face-match-category='mouth']") as HTMLElement;
    fireEvent.click(within(mouth).getByLabelText("입은(는) 그대로 두기"));
    const apply = screen.getByRole("button", { name: "고른 파츠 한 번에 적용 (3)" });
    fireEvent.click(apply);
    expect(commitEntries).toHaveBeenCalledTimes(1);
    const [entries, label] = commitEntries.mock.calls[0] as unknown as [readonly { slot: string }[], string];
    expect(entries.map((entry) => entry.slot)).toEqual(["face-shape", "eyes", "nose"]);
    expect(label).toMatch(/^얼굴 파츠 추천: 얼굴형 /u);
    expect(screen.getByRole("status").textContent).toContain("3개 파츠를 한 번에 적용했어요");
  });

  it("얼굴을 못 찾으면 수동 6점으로 넘어가고, 키보드로 점을 옮겨 분석한다", async () => {
    detector.next = Promise.resolve({ status: "no-face", width: 400, height: 500 } satisfies FaceMatchDetection);
    const { value, commitEntries } = binding();
    const view = render(<CharacterFaceMatchSection file={FILE} binding={value} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "이 이미지로 얼굴 파츠 추천받기" })); });
    expect(view.container.querySelector("[data-character-face-match='manual']")).not.toBeNull();
    expect(screen.getByRole("status").textContent).toContain("점 6개를 직접 찍어");
    // 그림은 웹툰 그림 기준이 기본이다.
    expect((screen.getByRole("radio", { name: "웹툰 그림" }) as HTMLInputElement).checked).toBe(true);
    const nose = view.container.querySelector("[data-character-face-match-point='noseTip']") as HTMLButtonElement;
    expect(nose.getAttribute("aria-label")).toBe("코끝 — 가로 50%, 세로 55%");
    fireEvent.keyDown(nose, { key: "ArrowDown", shiftKey: true });
    expect(nose.getAttribute("aria-label")).toBe("코끝 — 가로 50%, 세로 60%");
    expect(view.container.querySelector("[aria-live='polite']")?.textContent).toBe("코끝 — 가로 50%, 세로 60%");

    fireEvent.click(screen.getByRole("button", { name: "이 점으로 분석하기" }));
    const eyes = view.container.querySelector("[data-character-face-match-category='eyes']") as HTMLElement;
    expect(eyes.textContent).toContain("신뢰도가 낮아 미리 고르지 않았어요");
    expect((within(eyes).getByLabelText("눈은(는) 그대로 두기") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "고른 파츠 한 번에 적용 (3)" }));
    expect(commitEntries).toHaveBeenCalledTimes(1);
  });

  it("분석기를 준비하지 못해도 수동 6점으로 계속할 수 있다", async () => {
    detector.next = Promise.resolve({ status: "engine-failed", message: "network" } satisfies FaceMatchDetection);
    const view = render(<CharacterFaceMatchSection file={FILE} binding={binding().value} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "이 이미지로 얼굴 파츠 추천받기" })); });
    expect(view.container.querySelector("[data-character-face-match='manual']")).not.toBeNull();
    expect(view.container.textContent).toContain("얼굴 분석기를 준비하지 못했어요");
    expect(view.container.querySelectorAll("[data-character-face-match-point]")).toHaveLength(6);
  });

  it("편집기가 바쁘면 적용 버튼을 잠근다", async () => {
    detector.next = Promise.resolve(found());
    render(<CharacterFaceMatchSection file={FILE} binding={binding({ busyReason: "캡처 중이에요." }).value} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "이 이미지로 얼굴 파츠 추천받기" })); });
    expect((screen.getByRole("button", { name: /고른 파츠 한 번에 적용/u }) as HTMLButtonElement).disabled).toBe(true);
  });
});
