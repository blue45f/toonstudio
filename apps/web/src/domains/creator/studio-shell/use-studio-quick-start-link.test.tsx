// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readStudioProjectDocuments } from "../project/project-document-store";
import { readStudioProjectLibrary } from "../project/project-library-store";
import { STUDIO_EDITOR_ENTRY_MODALITY_KEY } from "../studio-router/routes/studio-editor-opening-state";
import { STUDIO_ENTRY_INK_COVER_MS } from "./studio-quick-start-entry-ink";
import { useStudioQuickStartLink } from "./use-studio-quick-start-link";

function Harness() {
  const quickStart = useStudioQuickStartLink("webtoon");
  const location = useLocation();
  return (
    <>
      <a href="/create" onClick={quickStart.onClick} onFocus={quickStart.warm}>바로 그리기</a>
      <output aria-label="state">{quickStart.state}</output>
      <output aria-label="location">{location.pathname}{location.search}</output>
    </>
  );
}

const mount = () => render(<MemoryRouter initialEntries={["/"]}><Harness /></MemoryRouter>);
const link = () => screen.getByRole("link", { name: "바로 그리기" });
const projects = () => readStudioProjectLibrary(window.localStorage).projects;
/** 늦게 받는 생성 코드와 그 뒤의 화면 갱신이 끝날 때까지 기다린다. */
const settle = async () => {
  await act(async () => {
    await vi.dynamicImportSettled();
  });
};

const entryInk = () => document.querySelector("[data-studio-entry-ink]");

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.querySelectorAll("[data-studio-entry-ink]").forEach((node) => node.remove());
  window.localStorage.clear();
});

describe("useStudioQuickStartLink", () => {
  it("포커스로 코드를 미리 받아도 작품은 만들지 않는다", async () => {
    mount();
    link().focus();
    await settle();
    expect(projects()).toHaveLength(0);
    expect(screen.getByLabelText("location").textContent).toBe("/");
  });

  it("한 번 누르면 새 웹툰 원고를 만들고 그 캔버스로 간다(연타는 하나로 친다)", async () => {
    mount();
    fireEvent.click(link());
    fireEvent.click(link());
    await settle();
    expect(projects()).toHaveLength(1);
    expect(projects()[0]).toMatchObject({ kind: "webtoon", templateId: "webtoon-vertical" });
    const document = readStudioProjectDocuments(window.localStorage, projects()[0]!.id).documents[0]!;
    expect(screen.getByLabelText("location").textContent)
      .toBe(`/studio/p/${projects()[0]!.id}/d/${document.id}?workspace=comic&uiMode=basic&startTool=draw`);
  });

  it("새 탭으로 여는 클릭은 가로채지 않는다", async () => {
    mount();
    const proceeded = fireEvent.click(link(), { metaKey: true });
    await settle();
    expect(proceeded).toBe(true);
    expect(projects()).toHaveLength(0);
    expect(screen.getByLabelText("state").textContent).toBe("idle");
  });

  it("이 브라우저에 저장하지 못하면 이동하지 않고 막힘 상태를 알린다. 다시 누르면 된다", async () => {
    mount();
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked test storage", "QuotaExceededError");
    });
    fireEvent.click(link());
    await settle();
    expect(screen.getByLabelText("state").textContent).toBe("blocked");
    expect(screen.getByLabelText("location").textContent).toBe("/");
    write.mockRestore();
    fireEvent.click(link());
    await settle();
    expect(projects()).toHaveLength(1);
    expect(screen.getByLabelText("location").textContent).toContain("/studio/p/");
  });

  it("편집기가 덮개를 걷는 방식을 고를 수 있게 진입 방식(포인터·키보드)을 남긴다", async () => {
    const view = mount();
    fireEvent.click(link(), { detail: 1, clientX: 40, clientY: 40 });
    expect(window.sessionStorage.getItem(STUDIO_EDITOR_ENTRY_MODALITY_KEY)).toBe("pointer");
    await settle();
    view.unmount();
    window.sessionStorage.clear();
    mount();
    // 링크에서 Enter를 누르면 브라우저는 detail 0인 클릭을 보낸다.
    fireEvent.click(link(), { detail: 0 });
    expect(window.sessionStorage.getItem(STUDIO_EDITOR_ENTRY_MODALITY_KEY)).toBe("keyboard");
    await settle();
    expect(screen.getByLabelText("location").textContent).toContain("/studio/p/");
  });

  it("세션 저장소를 쓸 수 없어도 그대로 넘어간다", async () => {
    const blocked = { getItem: () => null, removeItem: () => undefined, setItem: () => { throw new DOMException("blocked", "SecurityError"); } };
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(blocked as unknown as Storage);
    mount();
    fireEvent.click(link(), { detail: 0 });
    await settle();
    expect(screen.getByLabelText("location").textContent).toContain("/studio/p/");
  });

  it("키보드로 누르면 번짐 없이 바로 넘어간다", async () => {
    mount();
    fireEvent.click(link(), { detail: 0 });
    expect(entryInk()).toBeNull();
    await settle();
    expect(screen.getByLabelText("location").textContent).toContain("/studio/p/");
  });

  it("손가락·마우스로 누르면 누른 자리에서 잉크가 번지고, 덮기를 기다리지 않고 이동을 함께 시작한다", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
    mount();
    fireEvent.click(link(), { detail: 1, clientX: 120, clientY: 300 });
    const ink = entryInk();
    expect(ink).not.toBeNull();
    expect(ink?.getAttribute("aria-hidden")).toBe("true");
    // 번짐은 누른 자리를 중심으로 한 원(clip-path)으로 넓어진다.
    const blot = ink?.querySelector<HTMLElement>("[data-studio-entry-ink-blot]");
    expect(blot?.style.getPropertyValue("--studio-entry-ink-x")).toBe("120px");
    expect(blot?.style.getPropertyValue("--studio-entry-ink-y")).toBe("300px");
    expect(STUDIO_ENTRY_INK_COVER_MS).toBe(240);
    await settle();
    // 잉크가 아직 번지는 중인데 작품은 만들어졌고 이동도 이미 시작됐다 — 잉크가 기다림을 더하지 않는다.
    expect(projects()).toHaveLength(1);
    expect(entryInk()).not.toBeNull();
    expect(screen.getByLabelText("location").textContent).toContain("/studio/p/");
  });

  it("이동이 끝내 일어나지 않으면 10초 뒤 링크를 돌려놓아 다시 누를 수 있다(작품은 하나 그대로)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
    mount();
    // 키보드로 눌렀고, 문서 이동이 취소된 것처럼 이 화면(링크)이 그대로 남아 있다.
    fireEvent.click(link(), { detail: 0 });
    await settle();
    expect(screen.getByLabelText("state").textContent).toBe("starting");
    fireEvent.click(link(), { detail: 0 });
    await settle();
    expect(projects()).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9_999);
    });
    expect(screen.getByLabelText("state").textContent).toBe("starting");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(screen.getByLabelText("state").textContent).toBe("idle");
    // 다시 누르면 같은 작품으로 다시 간다(영수증 재사용).
    const firstLocation = screen.getByLabelText("location").textContent;
    fireEvent.click(link(), { detail: 0 });
    await settle();
    expect(screen.getByLabelText("state").textContent).toBe("starting");
    expect(projects()).toHaveLength(1);
    expect(screen.getByLabelText("location").textContent).toBe(firstLocation);
  });

  it("손가락으로 눌렀는데 이동이 일어나지 않아도 잉크와 링크가 함께 돌아온다", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
    mount();
    fireEvent.click(link(), { detail: 1, clientX: 60, clientY: 500 });
    await settle();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(screen.getByLabelText("location").textContent).toContain("/studio/p/");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(entryInk()).toBeNull();
    expect(screen.getByLabelText("state").textContent).toBe("idle");
  });

  it("링크가 사라지면 돌려놓는 타이머도 함께 지운다", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
    const setTimer = vi.spyOn(window, "setTimeout");
    const clearTimer = vi.spyOn(window, "clearTimeout");
    const view = mount();
    fireEvent.click(link(), { detail: 0 });
    await settle();
    const giveUpCall = setTimer.mock.calls.findIndex(([, delay]) => delay === 10_000);
    expect(giveUpCall).toBeGreaterThan(-1);
    const giveUpId = setTimer.mock.results[giveUpCall]!.value as number;
    view.unmount();
    expect(clearTimer).toHaveBeenCalledWith(giveUpId);
  });

  it("링크가 화면에서 사라져도 번지던 잉크는 다 덮은 뒤에 걷는다", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
    const view = mount();
    fireEvent.click(link(), { detail: 1, clientX: 120, clientY: 300 });
    expect(entryInk()).not.toBeNull();
    view.unmount();
    // 번지다 툭 끊기지 않는다.
    expect(entryInk()).not.toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STUDIO_ENTRY_INK_COVER_MS);
    });
    expect(entryInk()).toBeNull();
  });

  it("저장하지 못하면 번지던 잉크를 바로 걷는다", async () => {
    mount();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked test storage", "QuotaExceededError");
    });
    fireEvent.click(link(), { detail: 1, clientX: 40, clientY: 40 });
    expect(entryInk()).not.toBeNull();
    await settle();
    expect(entryInk()).toBeNull();
    expect(screen.getByLabelText("state").textContent).toBe("blocked");
  });

  it("움직임을 줄여 달라고 한 방문자와 '차분하게'를 고른 방문자에게는 번짐이 없다", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("prefers-reduced-motion"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    mount();
    fireEvent.click(link(), { detail: 1, clientX: 10, clientY: 10 });
    expect(entryInk()).toBeNull();
    await settle();
    cleanup();
    vi.unstubAllGlobals();

    window.localStorage.setItem("toonstudio:site-experience:v1", "calm");
    mount();
    fireEvent.click(link(), { detail: 1, clientX: 10, clientY: 10 });
    expect(entryInk()).toBeNull();
    await settle();
  });
});
