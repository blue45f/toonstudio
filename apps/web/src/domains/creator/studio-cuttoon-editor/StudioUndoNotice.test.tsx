// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { Profiler } from "react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { writeStudioQuickStartReceipt } from "../studio-shell/studio-mode-project-create-session";
import { StudioEditorLandingNotice } from "./StudioEditorLandingNotice";
import { StudioUndoNotice } from "./StudioUndoNotice";
import {
  STUDIO_UNDO_NOTICE_VISIBLE_MS,
  classifyStudioHistoryChange,
  findStudioQuickStartLanding,
} from "./studio-editor-notice-model";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  useI18n.setState({ lang: "ko" });
  window.sessionStorage.clear();
  document.body.innerHTML = "";
});

describe("classifyStudioHistoryChange", () => {
  it("막 그린 획이 history에 들어가기 전 ⌘Z: 같은 반영 안의 '추가 + 되돌리기'도 되돌리기다", () => {
    // 실측(dev 5183): 획 뒤 0.5~1.5초 안에 ⌘Z를 누르면 깊이 0/길이 1/추가 0 → 0/2/1 이 한 번에 반영된다.
    expect(classifyStudioHistoryChange({ depth: 0, count: 1, appends: 0, evicted: 0 }, { depth: 0, count: 2, appends: 1, evicted: 0 })).toBe("undo");
    // 용량 예산으로 앞이 밀려난 추가는 되돌리기로 오인하지 않는다.
    expect(classifyStudioHistoryChange({ depth: 9, count: 10, appends: 20, evicted: 3 }, { depth: 9, count: 10, appends: 21, evicted: 4 })).toBeNull();
    // 되돌린 뒤 새로 그려 다시 하기 꼬리를 잘라 낸 새 작업(깊이가 새 끝)은 알리지 않는다.
    expect(classifyStudioHistoryChange({ depth: 2, count: 6, appends: 9, evicted: 0 }, { depth: 3, count: 4, appends: 10, evicted: 0 })).toBeNull();
    expect(classifyStudioHistoryChange({ depth: 1, count: 3, appends: 2, evicted: 0 }, { depth: 2, count: 3, appends: 3, evicted: 0 })).toBeNull();
    // 길이가 어느 셈(꼬리 그대로·꼬리 자름)과도 맞지 않으면(문서 교체 등) 알리지 않는다.
    expect(classifyStudioHistoryChange({ depth: 1, count: 3, appends: 2, evicted: 0 }, { depth: 0, count: 7, appends: 3, evicted: 0 })).toBeNull();
  });

  it("되돌린 뒤 새로 그리고 곧바로 ⌘Z: 꼬리를 자른 '추가 + 되돌리기'도 되돌리기다", () => {
    // 실측(dev 5183, 검증 재현): 획 둘 → ⌘Z → 새 획 → 200ms 뒤 ⌘Z 가 1/3/2/0 → 1/3/3/0 으로 한 번에 반영된다.
    expect(classifyStudioHistoryChange({ depth: 1, count: 3, appends: 2, evicted: 0 }, { depth: 1, count: 3, appends: 3, evicted: 0 })).toBe("undo");
    // 꼬리가 둘이어도 같다(0/4/3 → 새 획+⌘Z → 0/2/4).
    expect(classifyStudioHistoryChange({ depth: 0, count: 4, appends: 3, evicted: 0 }, { depth: 0, count: 2, appends: 4, evicted: 0 })).toBe("undo");
  });

  const at = (depth: number, count = 5, appends = 9, evicted = 0) => ({ depth, count, appends, evicted });

  it("깊이만 줄면 되돌리기, 늘면 다시 하기", () => {
    expect(classifyStudioHistoryChange(at(3), at(2))).toBe("undo");
    expect(classifyStudioHistoryChange(at(2), at(3))).toBe("redo");
  });

  it("새 작업(추가 횟수·길이 변화)과 깊이 그대로는 알리지 않는다", () => {
    // 되돌린 뒤 새로 그리면 길이는 그대로여도 누적 추가 횟수가 바뀐다.
    expect(classifyStudioHistoryChange(at(3, 5, 9), at(4, 5, 10))).toBeNull();
    expect(classifyStudioHistoryChange(at(4, 5, 9), at(5, 6, 10))).toBeNull();
    // 문서 교체처럼 길이만 바뀌면 알리지 않는다.
    expect(classifyStudioHistoryChange(at(4, 5), at(3, 6))).toBeNull();
    expect(classifyStudioHistoryChange(at(3), at(3))).toBeNull();
    expect(classifyStudioHistoryChange(null, at(3))).toBeNull();
  });
});

function mountUnderEditorRoot(ui: ReactElement) {
  const root = document.createElement("div");
  root.id = "studio-app-shell";
  root.setAttribute("data-studio-history-undo-depth", "3");
  root.setAttribute("data-studio-history-entry-count", "5");
  root.setAttribute("data-studio-history-total-appends", "9");
  document.body.append(root);
  const result = render(ui, { container: root.appendChild(document.createElement("div")) });
  return { root, ...result };
}

async function flushObserver() {
  await act(async () => { await Promise.resolve(); });
}

describe("StudioUndoNotice", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); });

  it("미리 렌더한 빈 status에 깊이가 실제로 줄 때만 글자를 쓰고 900ms 뒤 지운다", async () => {
    const { root, container } = mountUnderEditorRoot(<StudioUndoNotice />);
    const region = container.querySelector("[role='status']");
    const text = container.querySelector("[data-studio-undo-notice]");
    expect(region).toBeTruthy();
    expect(text?.textContent).toBe("");

    root.setAttribute("data-studio-history-undo-depth", "2");
    await flushObserver();
    expect(text?.textContent).toBe("되돌렸어요");

    vi.advanceTimersByTime(STUDIO_UNDO_NOTICE_VISIBLE_MS - 1);
    expect(text?.textContent).toBe("되돌렸어요");
    vi.advanceTimersByTime(1);
    expect(text?.textContent).toBe("");

    root.setAttribute("data-studio-history-undo-depth", "3");
    await flushObserver();
    expect(text?.textContent).toBe("다시 했어요");
  });

  it("저장 중 막힌 ⌘Z처럼 깊이가 그대로면 뜨지 않는다", async () => {
    const { root, container } = mountUnderEditorRoot(<StudioUndoNotice />);
    // 다른 history 속성만 바뀌거나 같은 값을 다시 써도(깊이 변화 없음) 알리지 않는다.
    root.setAttribute("data-studio-history-undo-depth", "3");
    root.setAttribute("data-studio-history-last-measured-retained-bytes", "1024");
    await flushObserver();
    expect(container.querySelector("[data-studio-undo-notice]")?.textContent).toBe("");
  });

  it("새 획(추가)은 깊이가 늘어도 '다시 했어요'로 오인하지 않는다", async () => {
    const { root, container } = mountUnderEditorRoot(<StudioUndoNotice />);
    root.setAttribute("data-studio-history-undo-depth", "4");
    root.setAttribute("data-studio-history-total-appends", "10");
    await flushObserver();
    expect(container.querySelector("[data-studio-undo-notice]")?.textContent).toBe("");
  });

  it("연타는 하나로 합치고 사라지는 시각만 뒤로 민다 · 컴포넌트는 다시 그리지 않는다", async () => {
    let renders = 0;
    const { root, container } = mountUnderEditorRoot(
      <Profiler id="undo-notice" onRender={() => { renders += 1; }}><StudioUndoNotice /></Profiler>,
    );
    const rendersAfterMount = renders;
    const text = container.querySelector("[data-studio-undo-notice]");
    root.setAttribute("data-studio-history-undo-depth", "2");
    await flushObserver();
    vi.advanceTimersByTime(600);
    root.setAttribute("data-studio-history-undo-depth", "1");
    await flushObserver();
    vi.advanceTimersByTime(600);
    expect(text?.textContent).toBe("되돌렸어요");
    expect(container.querySelectorAll("[data-studio-undo-notice]")).toHaveLength(1);
    vi.advanceTimersByTime(300);
    expect(text?.textContent).toBe("");
    expect(renders).toBe(rendersAfterMount);
  });

  it("영어 화면에서는 영어로만 알린다", async () => {
    useI18n.setState({ lang: "en" });
    const { root, container } = mountUnderEditorRoot(<StudioUndoNotice />);
    root.setAttribute("data-studio-history-undo-depth", "2");
    await flushObserver();
    expect(container.querySelector("[data-studio-undo-notice]")?.textContent).toBe("Undone");
  });
});

describe("원탭 착지 안내", () => {
  const path = "/studio/p/proj-1/d/doc-1";

  it("이 탭의 원탭 영수증과 같은 원고면 찾고, 한 번 안내한 원고는 다시 찾지 않는다", () => {
    writeStudioQuickStartReceipt("browser:abc:/", "webtoon", { projectId: "proj-1", documentId: "doc-1" });
    expect(findStudioQuickStartLanding(path, window.sessionStorage)).toEqual({ kind: "webtoon", documentId: "doc-1" });
    expect(findStudioQuickStartLanding("/studio/p/proj-1/d/doc-2", window.sessionStorage)).toBeNull();
    window.sessionStorage.setItem("toonstudio:studio-quick-start-landed:doc-1", "1");
    expect(findStudioQuickStartLanding(path, window.sessionStorage)).toBeNull();
  });

  it("초점을 원고 제목으로 옮기고 '새 웹툰을 열었어요'를 읽어 준다", async () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    window.history.replaceState(null, "", path);
    writeStudioQuickStartReceipt("browser:abc:/", "webtoon", { projectId: "proj-1", documentId: "doc-1" });
    const { container } = render(<StudioEditorLandingNotice />);
    const status = container.querySelector("[data-studio-landing-notice]");
    expect(status?.getAttribute("role")).toBe("status");
    expect(status?.textContent).toBe("");

    // 제목이 아직 없으면 기다린다.
    vi.advanceTimersByTime(50);
    expect(status?.textContent).toBe("");
    const title = document.createElement("button");
    title.setAttribute("data-studio-document-popover-trigger", "true");
    title.getClientRects = () => [{}] as unknown as DOMRectList;
    document.body.append(title);
    vi.advanceTimersByTime(50);

    expect(document.activeElement).toBe(title);
    expect(status?.textContent).toBe("새 웹툰을 열었어요");
    expect(window.sessionStorage.getItem("toonstudio:studio-quick-start-landed:doc-1")).toBe("1");
  });

  it("낭독용으로 옮긴 초점은 조용히 두고, 키를 누르거나 초점이 떠나면 평소 초점 표시로 돌아간다", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    window.history.replaceState(null, "", path);
    writeStudioQuickStartReceipt("browser:abc:/", "webtoon", { projectId: "proj-1", documentId: "doc-1" });
    const title = document.createElement("button");
    title.setAttribute("data-studio-document-popover-trigger", "true");
    title.getClientRects = () => [{}] as unknown as DOMRectList;
    document.body.append(title);
    const first = render(<StudioEditorLandingNotice />);
    vi.advanceTimersByTime(50);
    expect(document.activeElement).toBe(title);
    expect(title.getAttribute("data-studio-landing-focus")).toBe("quiet");

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
    expect(title.hasAttribute("data-studio-landing-focus")).toBe(false);
    expect(document.activeElement).toBe(title);
    first.unmount();

    // 초점이 떠나도 걷힌다.
    title.blur();
    window.sessionStorage.removeItem("toonstudio:studio-quick-start-landed:doc-1");
    const second = render(<StudioEditorLandingNotice />);
    vi.advanceTimersByTime(50);
    expect(title.getAttribute("data-studio-landing-focus")).toBe("quiet");
    title.blur();
    expect(title.hasAttribute("data-studio-landing-focus")).toBe(false);

    // 안내가 사라질 때도 남기지 않는다.
    window.sessionStorage.removeItem("toonstudio:studio-quick-start-landed:doc-1");
    second.unmount();
    const third = render(<StudioEditorLandingNotice />);
    vi.advanceTimersByTime(50);
    expect(title.getAttribute("data-studio-landing-focus")).toBe("quiet");
    third.unmount();
    expect(title.hasAttribute("data-studio-landing-focus")).toBe(false);
  });

  it("원탭으로 연 원고가 아니면 초점을 옮기지 않는다", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    window.history.replaceState(null, "", "/studio/p/other/d/other");
    const title = document.createElement("button");
    title.setAttribute("data-studio-document-popover-trigger", "true");
    title.getClientRects = () => [{}] as unknown as DOMRectList;
    document.body.append(title);
    const { container } = render(<StudioEditorLandingNotice />);
    vi.advanceTimersByTime(100);
    expect(document.activeElement).not.toBe(title);
    expect(container.querySelector("[data-studio-landing-notice]")?.textContent).toBe("");
  });
});
