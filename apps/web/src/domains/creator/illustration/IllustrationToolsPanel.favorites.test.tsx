// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createInitialWorkbenchState } from "../generative/layered-stage-canvas-engine";
import { IllustrationToolsPanel } from "./IllustrationToolsPanel";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));

type Props = ComponentProps<typeof IllustrationToolsPanel>;
const keyFor = (actor: string) => `toonstudio:illustration:favorites:${actor}`;
function properties(actorId = "favorites-a"): Props {
  return {
    actorId, documentIdentity: "favorites-proof", revision: 0,
    document: createInitialWorkbenchState(2, 2), region: { kind: "rect", x: 0, y: 0, width: 2, height: 2 },
    onApply: vi.fn(), onBusyChange: vi.fn(), locked: false,
    generationDisabledReason: "생성은 이 저장 경계 검사에서 사용하지 않아요.", referenceDisabledReason: null,
  };
}
const panel = (props: Props) => <MemoryRouter><IllustrationToolsPanel {...props} /></MemoryRouter>;
const favorite = () => screen.getByRole("button", { name: "현재 도구 즐겨찾기" });
const favoriteLabels = () => within(screen.getByLabelText("즐겨찾는 도구")).getAllByRole("button").map((button) => button.textContent);

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("작화 즐겨찾기의 UI 설정 저장 경계", () => {
  it("실제 버튼은 catalog ID만 정확한 키에 한 번 쓰고 재마운트에서 복원한다", () => {
    const props = properties();
    const original = createInitialWorkbenchState(2, 2);
    localStorage.setItem(keyFor("favorites-a"), JSON.stringify(["lineart", "unknown-tool", { manuscript: "원고가 아님" }, 7]));
    localStorage.setItem("unrelated-document", "원고 원본");
    const write = vi.spyOn(Storage.prototype, "setItem");
    const view = render(panel(props));
    expect(favoriteLabels()).toEqual(["선화 만들기"]);
    expect(write).not.toHaveBeenCalled();
    fireEvent.click(favorite());
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith(keyFor("favorites-a"), '["lineart","assistant"]');
    expect(localStorage.getItem("unrelated-document")).toBe("원고 원본");
    expect(props.document).toEqual(original);
    expect(props.onApply).not.toHaveBeenCalled();
    view.unmount();
    write.mockClear();
    render(panel(props));
    expect(favoriteLabels()).toEqual(["선화 만들기", "작화 도우미"]);
    expect(favorite().getAttribute("aria-pressed")).toBe("true");
    expect(write).not.toHaveBeenCalled();
  });

  it("계정을 바꾸면 현재 계정의 선택을 다시 읽고 다른 계정의 설정은 보존한다", () => {
    localStorage.setItem(keyFor("favorites-a"), '["assistant"]');
    localStorage.setItem(keyFor("favorites-b"), '["lineart"]');
    const props = properties();
    const view = render(panel(props));
    expect(favoriteLabels()).toEqual(["작화 도우미"]);
    view.rerender(panel({ ...props, actorId: "favorites-b" }));
    expect(favoriteLabels()).toEqual(["선화 만들기"]);
    expect(favorite().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(favorite());
    expect(localStorage.getItem(keyFor("favorites-a"))).toBe('["assistant"]');
    expect(localStorage.getItem(keyFor("favorites-b"))).toBe('["lineart","assistant"]');
    expect(props.onApply).not.toHaveBeenCalled();
  });

  it("quota 실패는 원문을 유지하고 이번 세션의 선택이라는 안내를 표시한다", () => {
    const props = properties();
    const key = keyFor("favorites-a");
    localStorage.setItem(key, '["lineart"]');
    const originalSet = Storage.prototype.setItem;
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, storedKey, value) {
      if (storedKey === key) throw new DOMException("공간 부족", "QuotaExceededError");
      return originalSet.call(this, storedKey, value);
    });
    const view = render(panel(props));
    fireEvent.click(favorite());
    expect(favoriteLabels()).toEqual(["선화 만들기", "작화 도우미"]);
    const notice = screen.getByText("즐겨찾기는 이번 작업 동안 유지돼요. 기기 저장 공간을 확인해 주세요.");
    expect(notice.isConnected).toBe(true);
    for (let element: HTMLElement | null = notice; element; element = element.parentElement) {
      const style = window.getComputedStyle(element);
      expect(element.hidden).toBe(false);
      expect(style.display).not.toBe("none");
      expect(["hidden", "collapse"]).not.toContain(style.visibility);
      expect(style.opacity).not.toBe("0");
    }
    expect(localStorage.getItem(key)).toBe('["lineart"]');
    expect(props.onApply).not.toHaveBeenCalled();
    view.unmount();
    write.mockRestore();
    render(panel(props));
    expect(favoriteLabels()).toEqual(["선화 만들기"]);
    expect(favorite().getAttribute("aria-pressed")).toBe("false");
  });
});
