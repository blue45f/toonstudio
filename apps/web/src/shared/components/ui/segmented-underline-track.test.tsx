// @vitest-environment jsdom
import { useRef, useState } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useUnderlineTrack } from "./segmented-underline-track";

/** jsdom에는 배치가 없어 줄의 넘침 폭을 글자 수로 흉내 낸다(탭 한 글자 = 10px, 줄 폭 100px). */
function Track({ initial }: { readonly initial: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [label, setLabel] = useState(initial);
  useUnderlineTrack(ref, '[aria-selected="true"]', "a");
  return (
    <>
      <div
        ref={(node) => {
          ref.current = node;
          if (!node) return;
          Object.defineProperty(node, "clientWidth", { configurable: true, get: () => 100 });
          Object.defineProperty(node, "scrollWidth", { configurable: true, get: () => (node.textContent?.length ?? 0) * 10 });
        }}
        data-testid="track"
        role="tablist"
      >
        <button type="button" role="tab" aria-selected="true">{label}</button>
      </div>
      <button type="button" onClick={() => setLabel(`${label} 12345678901234567890`)}>grow</button>
    </>
  );
}

afterEach(cleanup);

describe("밑줄 탭 줄의 넘침 흐림", () => {
  it("줄 크기가 그대로여도 탭 글자(개수 배지 등)가 늘면 끝 흐림을 다시 잰다", async () => {
    render(<Track initial="전체" />);
    const track = screen.getByTestId("track");
    expect(track.dataset.fadeEnd).toBe("false");
    await act(async () => {
      screen.getByRole("button", { name: "grow" }).click();
    });
    // MutationObserver 콜백은 마이크로태스크로 온다.
    await act(async () => { await Promise.resolve(); });
    expect(track.dataset.fadeEnd).toBe("true");
    expect(track.dataset.fadeStart).toBe("false");
  });
});
