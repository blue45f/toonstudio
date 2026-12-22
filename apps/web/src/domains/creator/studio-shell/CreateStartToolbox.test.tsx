// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { CreateStartToolbox } from "./CreateStartToolbox";

vi.mock("@/shared/components/site-experience/WorkflowIllustration", () => ({
  WorkflowIllustration: ({ kind }: { readonly kind: string }) => <span aria-hidden="true" data-artwork={kind} />,
}));
vi.mock("./CreateStartGrandAtelierSection", () => ({
  CreateStartGrandAtelierSection: () => <input aria-label="규격 메모" defaultValue="" />,
}));
vi.mock("../generative/CloudCreditHubDisclosure", () => ({
  CloudCreditHubDisclosure: () => <div data-testid="cloud-tools" />,
}));
vi.mock("../ai-quick-blueprint/AiQuickBlueprintComposer", () => ({
  AiQuickBlueprintComposer: ({ initialIdea }: { readonly initialIdea: string }) =>
    <section id="ai-composer"><textarea aria-label="콘티 입력" defaultValue={initialIdea} /></section>,
}));
vi.mock("../ai/StudioPersonalStyleQuickHub", () => ({
  StudioPersonalStyleQuickHub: () => <input aria-label="화풍 입력" defaultValue="" />,
}));

const initialProps: ComponentProps<typeof CreateStartToolbox> = {
  storyHref: "/create?intent=my-story",
  initialIdea: "",
  requestComposer: false,
  composerAnchorRequested: false,
  locale: "ko",
};
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}{location.hash}</output>;
}
function tree(props = initialProps) {
  return <MemoryRouter initialEntries={["/create"]}>
    <CreateStartToolbox {...props}><input aria-label="가이드 메모" defaultValue="" /></CreateStartToolbox>
    <LocationProbe />
  </MemoryRouter>;
}
function disclosure(id: string) {
  const element = screen.getByTestId(id);
  if (!(element instanceof HTMLDetailsElement)) throw new Error(`펼침 요소가 아닙니다: ${id}`);
  return element;
}
function toggle(id: string) {
  const element = disclosure(id);
  const summary = element.querySelector(":scope > summary");
  if (!summary) throw new Error(`펼침 제목이 없습니다: ${id}`);
  fireEvent.click(summary);
  fireEvent(element, new Event("toggle"));
  return element;
}
beforeEach(() => useI18n.setState({ lang: "ko" }));
afterEach(cleanup);

describe("CreateStartToolbox", () => {
  it("기본 화면에는 그림 단추 한 줄과 접힌 ⋯ 하나만 두고 바로가기·가이드·입력 도구를 열기 전까지 마운트하지 않는다", () => {
    render(tree());
    expect(disclosure("create-start-toolbox").open).toBe(false);
    const row = screen.getByRole("group", { name: "바로 시작" });
    expect(within(row).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["형식 고르기", "/studio/new"], ["템플릿", "/studio/templates"], ["가져오기", "/studio/import"],
    ]);
    // ⋯의 이름은 '다른 도구로 시작'이다. 접힌 동안 안쪽 바로가기는 그리지 않는다.
    expect(disclosure("create-start-toolbox").querySelector(":scope > summary")?.getAttribute("aria-label")).toBe("다른 도구로 시작");
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByTestId("create-atelier-disclosure")).toBeNull();
    expect(screen.queryByLabelText("가이드 메모")).toBeNull();
    expect(screen.queryByLabelText("콘티 입력")).toBeNull();
    expect(screen.queryByLabelText("화풍 입력")).toBeNull();
  });

  it.each([
    ["템플릿", "/studio/templates"],
    ["가져오기", "/studio/import"],
  ])("도구를 연 뒤 %s의 정본 목적지와 브라우저 기본 이동을 유지한다", (name, destination) => {
    render(tree());
    toggle("create-start-toolbox");
    const studios = screen.getByRole("navigation", { name: "작업실 바로 가기" });
    expect(within(studios).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/studio/easy-comic", "/studio/bg3d", "/studio/poser",
      "/studio/motion-webtoon", "/studio/storyworld", "/studio/manual",
    ]);
    expect(disclosure("create-atelier-disclosure").open).toBe(false);
    expect(screen.queryByLabelText("규격 메모")).toBeNull();
    const link = within(screen.getByRole("group", { name: "바로 시작" })).getByRole("link", { name });
    expect(link.getAttribute("href")).toBe(destination);
    // /create → /studio 경계는 정본 Link의 reloadDocument 경로다. 실제 도착은 브라우저 감사에서 검증한다.
    let nativeNavigationAllowed = false;
    document.addEventListener("click", (event) => {
      nativeNavigationAllowed = !event.defaultPrevented;
      event.preventDefault(); // JSDOM의 문서 이동만 막고 제품 Link/상위 가드의 결과를 관찰한다.
    }, { once: true });
    fireEvent.click(link, { button: 0 });
    expect(nativeNavigationAllowed).toBe(true);
  });

  it("안쪽 도구와 바깥 도구함을 접어도 같은 입력 요소와 작성 내용을 보존한다", async () => {
    render(tree());
    toggle("create-start-toolbox");
    toggle("create-atelier-disclosure");
    const size = screen.getByLabelText("규격 메모");
    fireEvent.change(size, { target: { value: "1080 × 1920" } });
    toggle("create-ai-blueprint-disclosure");
    const idea = await screen.findByLabelText("콘티 입력");
    fireEvent.change(idea, { target: { value: "달에서 만난 고양이" } });
    const guide = screen.getByLabelText("가이드 메모");
    fireEvent.change(guide, { target: { value: "컷 순서 기억하기" } });
    toggle("create-ai-blueprint-disclosure");
    toggle("create-atelier-disclosure");
    toggle("create-start-toolbox");
    expect(screen.getByLabelText("콘티 입력")).toBe(idea);
    expect(screen.getByLabelText("규격 메모")).toBe(size);
    expect(screen.getByLabelText("가이드 메모")).toBe(guide);
    toggle("create-start-toolbox");
    toggle("create-ai-blueprint-disclosure");
    toggle("create-atelier-disclosure");
    expect(screen.getByDisplayValue("달에서 만난 고양이")).toBe(idea);
    expect(screen.getByDisplayValue("1080 × 1920")).toBe(size);
    expect(screen.getByDisplayValue("컷 순서 기억하기")).toBe(guide);
  });

  it("명시적인 AI 해시 재진입은 두 펼침을 열되 같은 주소의 재렌더는 사용자 닫기를 존중한다", async () => {
    const requested = { ...initialProps, initialIdea: "전달된 생각", requestComposer: true, composerAnchorRequested: true };
    const view = render(tree(requested));
    const input = await screen.findByLabelText("콘티 입력");
    expect(screen.getByDisplayValue("전달된 생각")).toBe(input);
    fireEvent.change(input, { target: { value: "사용자가 고친 생각" } });
    toggle("create-ai-blueprint-disclosure");
    toggle("create-start-toolbox");
    view.rerender(tree({ ...requested }));
    expect(disclosure("create-start-toolbox").open).toBe(false);
    expect(disclosure("create-ai-blueprint-disclosure").open).toBe(false);
    view.rerender(tree({ ...requested, composerAnchorRequested: false }));
    view.rerender(tree(requested));
    expect(disclosure("create-start-toolbox").open).toBe(true);
    expect(disclosure("create-ai-blueprint-disclosure").open).toBe(true);
    expect(screen.getByDisplayValue("사용자가 고친 생각")).toBe(input);
  });
});
