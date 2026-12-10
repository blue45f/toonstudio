// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CreativeMediaWorkbench } from "./CreativeMediaWorkbench";
import type { CreativeJobSnapshot } from "./creative-job-manager";
import type { CreativeArtifact, CreativeRequest } from "./creative-provider-schema";

const fixture = vi.hoisted(() => ({
  key: "fixture-key-a",
  listeners: new Set<() => void>(),
  getArtifacts: vi.fn<(id: string) => Promise<CreativeArtifact[]>>(),
  start: vi.fn<(request: CreativeRequest) => Promise<string | null>>(),
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
  translateBilingualPair: (_id: string, ko: string) => ko,
}));
vi.mock("../../ai/studio-lora-fal", () => ({ loadStudioFalApiKey: () => fixture.key }));
vi.mock("../../ai/studio-lora-job-scope", () => ({
  studioLoraAccountScope: (key: string) => key,
  subscribeStudioLoraConnection: (listener: () => void) => {
    fixture.listeners.add(listener);
    return () => { fixture.listeners.delete(listener); };
  },
}));
vi.mock("./creative-job-manager", () => ({
  createCreativeJobManager: ({ ownerId, projectId }: { ownerId: string; projectId: string }) => {
    const initialScope = ownerId === "owner" && projectId === "manuscript-a" && fixture.key === "fixture-key-a";
    const snapshot: CreativeJobSnapshot = {
      ready: true, busy: false, error: "",
      jobs: initialScope ? [{
        id: "saved-caption", operation: "visual-prompt", state: "completed", prompt: "", artifactCount: 2,
        createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
      }] : [],
    };
    return {
      initialize: async () => undefined, dispose: () => undefined, subscribe: () => () => undefined,
      getSnapshot: () => snapshot, getArtifacts: fixture.getArtifacts, start: fixture.start,
    };
  },
}));

const selected = "종이 질감의 골목과 붉은 우산";
const other = "바다 위로 난 다리";
const original = "인물은 기존 원고와 같은 옷을 입는다.";
const textArtifact = (text: string, name: string): CreativeArtifact => ({
  kind: "text", name, blob: new Blob([text], { type: "text/plain" }),
});
const prompt = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "만들고 싶은 장면" });
const confirmCost = () => screen.getByRole<HTMLInputElement>("checkbox", { name: /내 Fal 계정의 유료 실행/ });
const create = () => screen.getByRole<HTMLButtonElement>("button", { name: "만들기" });
const openResults = () => fireEvent.click(screen.getByRole("button", { name: "저장된 결과 열기" }));
const addSelected = () => fireEvent.click(within(screen.getByText(selected).closest("li") ?? document.body)
  .getByRole("button", { name: "이미지 프롬프트에 추가" }));

function RouteState() {
  return <output data-testid="route-state">{useLocation().search}</output>;
}

function mount(initialTool = "image-create") {
  const renderScope = (ownerId: string, projectId: string) => <MemoryRouter initialEntries={[`/studio/generate?view=tools&tool=${initialTool}&id=manuscript-a`]}>
    <RouteState />
    <CreativeMediaWorkbench ownerId={ownerId} projectId={projectId} onVideo={vi.fn()} onLayer={vi.fn()} />
  </MemoryRouter>;
  const view = render(renderScope("owner", "manuscript-a"));
  return (ownerId: string, projectId: string) => view.rerender(renderScope(ownerId, projectId));
}

beforeEach(() => {
  fixture.key = "fixture-key-a";
  fixture.getArtifacts.mockReset().mockResolvedValue([textArtifact(other, "first.txt"), textArtifact(selected, "second.txt")]);
  fixture.start.mockReset().mockResolvedValue("new-job");
});
afterEach(cleanup);

describe("저장된 이미지 설명을 현재 제작 초안에 추가", () => {
  it("고른 설명만 이미지 초안에 덧붙이고 포커스를 옮기며 다른 도구의 글도 보존한다", async () => {
    mount();
    fireEvent.change(prompt(), { target: { value: original } });
    const workbench = screen.getByTestId("creative-media-workbench");
    const route = screen.getByTestId("route-state").textContent;
    fireEvent.click(screen.getByRole("button", { name: /^영상 만들기/u }));
    expect(screen.getByTestId("creative-media-workbench")).toBe(workbench);
    expect(screen.getByTestId("route-state").textContent).toBe(route?.replace("tool=image-create", "tool=video-create"));
    fireEvent.change(prompt(), { target: { value: "영상 초안" } });
    openResults();
    await screen.findByText(selected);
    expect(prompt().value).toBe("영상 초안");
    addSelected();
    expect(prompt().value).toBe(original + "\n\n" + selected);
    expect(document.activeElement).toBe(prompt());
    expect(screen.getByRole("button", { name: /^이미지 만들기/u, pressed: true })).toBeTruthy();
    expect(screen.getByTestId("route-state").textContent).toBe(route);
    expect(fixture.start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^영상 만들기/u }));
    expect(prompt().value).toBe("영상 초안");
  });

  it("설명 추출 도구로 직접 들어와도 같은 작업실에서 이미지 초안을 연다", async () => {
    mount("visual-prompt");
    expect(screen.getByRole("heading", { name: "이미지 설명 추출" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "만들고 싶은 장면" })).toBeNull();
    openResults();
    await screen.findByText(selected);
    addSelected();
    expect(prompt().value).toBe(selected);
    expect(document.activeElement).toBe(prompt());
    expect(screen.getByRole("heading", { name: "이미지 만들기" })).toBeTruthy();
    expect(screen.getByTestId("route-state").textContent).toBe("?view=tools&tool=image-create&id=manuscript-a");
  });

  it("이미지 초안에 설명을 더하면 기존 동의가 해제되고 새 동의 뒤에만 현재 요청을 보낸다", async () => {
    mount();
    fireEvent.change(prompt(), { target: { value: original } });
    fireEvent.click(confirmCost());
    expect(create().disabled).toBe(false);
    openResults();
    await screen.findByText(selected);
    addSelected();
    addSelected();
    expect(prompt().value).toBe(original + "\n\n" + selected);
    expect(confirmCost().checked).toBe(false);
    expect(create().disabled).toBe(true);
    const form = create().closest("form");
    if (!form) throw new Error("제작 양식을 찾지 못했어요.");
    fireEvent.submit(form);
    expect(fixture.start).not.toHaveBeenCalled();
    fireEvent.click(confirmCost());
    fireEvent.click(create());
    await waitFor(() => expect(fixture.start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      operation: "image-generate", prompt: original + "\n\n" + selected, references: [], costConfirmed: true,
    })));
  });

  it("글자 제한을 넘는 설명을 추가하면 현재 초안을 보존한다", async () => {
    mount();
    const full = "가".repeat(prompt().maxLength);
    fireEvent.change(prompt(), { target: { value: full } });
    openResults();
    await screen.findByText(selected);
    addSelected();
    expect(screen.getByRole("alert").textContent).toContain("2,000자");
    expect(prompt().value).toBe(full);
    expect(fixture.start).not.toHaveBeenCalled();
  });

  it.each(["작품", "계정", "연결"] as const)("%s을 바꾸면 이전 초안과 늦게 받은 설명이 전달되지 않는다", async (scope) => {
    let finish: (values: CreativeArtifact[]) => void = () => undefined;
    fixture.getArtifacts.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const changeScope = mount();
    fireEvent.change(prompt(), { target: { value: original } });
    openResults();
    expect(fixture.getArtifacts).toHaveBeenCalledWith("saved-caption");
    if (scope === "작품") changeScope("owner", "manuscript-b");
    else if (scope === "계정") changeScope("other-owner", "manuscript-a");
    else act(() => { fixture.key = "fixture-key-b"; fixture.listeners.forEach((listener) => listener()); });
    await act(async () => { finish([textArtifact(selected, "previous.txt")]); });
    expect(prompt().value).toBe("");
    expect(screen.queryByRole("button", { name: "이미지 프롬프트에 추가" })).toBeNull();
    expect(fixture.start).not.toHaveBeenCalled();
  });
});
