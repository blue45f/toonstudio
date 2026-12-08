// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import type { MotionCut } from "./motion-webtoon-model";
import { MotionWebtoonCutAudioControls } from "./MotionWebtoonCutAudioControls";

function makeInitialCut(): MotionCut {
  return {
    id: "cut-scrub-ui",
    imageUrl: "data:image/png;base64,AAA",
    altKo: "컷 1",
    altEn: "Cut 1",
    direction: { cameraMove: "zoom-in", durationSeconds: 6, intensity: 0.5 },
    transitionIn: "flash",
    bgm: { sceneMood: "battle", crossfadeSeconds: 1, duckingDb: -6 },
    dialogues: [
      { id: "dlg-1", text: "전방 주의!", characterId: "char-1", startOffsetSeconds: 1.0 },
    ],
    sfxCues: [{ kind: "impact", atSeconds: 0.1 }],
  };
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("MotionWebtoonAudioEnvelopeScrubber", () => {
  it("포인터·키보드로 플레이헤드, 덕킹 깊이, 효과음·대사 핀을 조작하고 플레이헤드 효과음을 추가·삭제한다", () => {
    const cutTracker = { current: makeInitialCut() };

    function Harness({ onCutChange }: { readonly onCutChange: (next: MotionCut) => void }) {
      const [cut, setCut] = useState<MotionCut>(() => makeInitialCut());
      useEffect(() => {
        onCutChange(cut);
      }, [cut, onCutChange]);
      return (
        <MotionWebtoonCutAudioControls
          cut={cut}
          onChangeBgm={(bgm) => setCut((prev) => ({ ...prev, bgm }))}
          onChangeSfxCues={(sfxCues) => setCut((prev) => ({ ...prev, sfxCues }))}
          onChangeDialogues={(dialogues) => setCut((prev) => ({ ...prev, dialogues }))}
        />
      );
    }

    render(
      <Harness
        onCutChange={(next) => {
          cutTracker.current = next;
        }}
      />,
    );

    const stage = screen.getByTestId("mw-envelope-stage");
    Object.defineProperty(stage, "getBoundingClientRect", {
      value: () => ({
        left: 0,
        top: 0,
        width: 300,
        height: 100,
        right: 300,
        bottom: 100,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    });

    // 1. 스테이지 중간(150px / 300px = 50% -> 3.00s) 클릭으로 플레이헤드 이동 후 효과음 추가
    fireEvent.pointerDown(stage, { clientX: 150, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(stage, { clientX: 150, clientY: 50, pointerId: 1 });
    expect(screen.getByTestId("mw-envelope-playhead-readout").textContent).toContain("3.00s");

    fireEvent.click(screen.getByTestId("mw-envelope-add-sfx-at-playhead-btn"));
    expect(cutTracker.current.sfxCues).toHaveLength(2);
    expect(cutTracker.current.sfxCues?.[1]).toEqual({ kind: "impact", atSeconds: 3 });

    // 2. 덕킹 수직 핸들 드래그(75px / 100px = 75% -> -18dB) + 키보드 ArrowDown(-19dB)
    const duckHandle = screen.getByTestId("mw-envelope-ducking-handle");
    fireEvent.pointerDown(duckHandle, { clientX: 80, clientY: 75, pointerId: 2 });
    fireEvent.pointerUp(stage, { clientX: 80, clientY: 75, pointerId: 2 });
    expect(cutTracker.current.bgm.duckingDb).toBe(-18);

    fireEvent.keyDown(duckHandle, { key: "ArrowDown" });
    expect(cutTracker.current.bgm.duckingDb).toBe(-19);

    // 3. 대사 핀 드래그(200px / 300px = 66.67% -> 4.00s)
    const dlgPin = screen.getByTestId("mw-envelope-dialogue-pin-0");
    fireEvent.pointerDown(dlgPin, { clientX: 200, clientY: 80, pointerId: 3 });
    fireEvent.pointerUp(stage, { clientX: 200, clientY: 80, pointerId: 3 });
    expect(cutTracker.current.dialogues[0]?.startOffsetSeconds).toBe(4);

    // 4. 추가한 두 번째 효과음 칩 삭제
    fireEvent.click(screen.getByTestId("mw-envelope-remove-sfx-1"));
    expect(cutTracker.current.sfxCues).toHaveLength(1);
  });

  it("영문 모드에서 한글 문자열이 남지 않는다", () => {
    act(() => {
      useI18n.setState({ lang: "en" });
    });

    const { container } = render(
      <MotionWebtoonCutAudioControls
        cut={makeInitialCut()}
        onChangeBgm={() => {}}
        onChangeSfxCues={() => {}}
        onChangeDialogues={() => {}}
      />,
    );

    const ariaLabels = Array.from(container.querySelectorAll("[aria-label]"))
      .map((el) => el.getAttribute("aria-label") ?? "")
      .join(" ");
    expect(/[가-힣]/u.test(`${container.textContent ?? ""} ${ariaLabels}`)).toBe(false);
  });
});
