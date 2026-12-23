// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioGenerativePage } from "@/domains/creator/generative/StudioGenerativePage";
import { resolveStudioRoute } from "@/domains/creator/studio-router/studio-route-manifest";
import { shouldPreserveStudioRouteLifecycle, studioRouteStageKey } from "@/domains/creator/project/workspace-route";

import { RouteScrollRestoration } from "../RouteScrollRestoration";
import { RouteStage } from "./route-stage";

const requests = vi.hoisted(() => ({ status: vi.fn(), create: vi.fn() }));

vi.mock("@/domains/creator/generative/media-inference-client", () => ({
  inferenceStatus: requests.status,
  createInferenceJob: requests.create,
  getInferenceJob: vi.fn(),
  listInferenceJobs: vi.fn(),
  cancelInferenceJob: vi.fn(),
  inferenceArtifact: vi.fn(),
  isInferenceTerminal: (state: string) => ["succeeded", "failed", "cancelled"].includes(state),
}));

// 실제 탭·입력·라우터를 유지하고 GPU·캔버스 작업실만 가볍게 대체한다.
vi.mock("@/domains/creator/generative/StudioLayeredStageWorkbench", () => ({
  StudioLayeredStageWorkbench: () => <section aria-label="레이어 작업실"><p>레이어 원고</p></section>,
}));
vi.mock("@/domains/creator/generative/creative-workspace/StudioCreativeWorkspace", () => ({
  StudioCreativeWorkspace: () => <section aria-label="창작 작업실"><p>창작 원고</p></section>,
}));
vi.mock("@/domains/creator/generative/GlbCapture", () => ({ GlbCapture: () => null }));

function GenerativeRoute() {
  const { pathname, search } = useLocation();
  return <>
    <RouteScrollRestoration />
    <output aria-label="현재 생성 화면 주소">{pathname}{search}</output>
    <main id="main-content" tabIndex={-1}>
      <RouteStage pathname={pathname} search={search} accessibleTitle="생성 실험실">
        <StudioGenerativePage />
      </RouteStage>
    </main>
  </>;
}

beforeEach(() => {
  vi.clearAllMocks();
  requests.status.mockResolvedValue({ configured: false, capabilities: [] });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("생성 화면의 상위 라우터 수명 경계", () => {
  it.each(["/studio/generate", "/studio/generate/"])("%s의 만들기 방식 전환이 입력·인스턴스·초점을 유지한다", async (pathname) => {
    const context = "mode=image-to-video&aspect=portrait&id=work-a";
    render(<MemoryRouter initialEntries={[`${pathname}?${context}&view=media`]}><GenerativeRoute /></MemoryRouter>);
    await waitFor(() => expect(requests.status).toHaveBeenCalledOnce());
    const stage = document.querySelector("[data-route-stage-key]");
    const address = () => screen.getByLabelText("현재 생성 화면 주소").textContent;
    const wayTag = () => screen.getByRole("button", { name: /, 만들기 방식$/u });
    const choose = async (name: string, move: "Home" | "End" | null) => {
      wayTag().focus();
      fireEvent.keyDown(wayTag(), { key: "Enter" });
      if (move) fireEvent.keyDown(screen.getByRole("menu"), { key: move });
      const item = screen.getByRole("menuitemcheckbox", { name });
      if (move) await waitFor(() => expect(document.activeElement).toBe(item));
      fireEvent.click(item);
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(wayTag()));
    };
    const prompt = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "연출·표현 설명" });
    const panel = () => prompt.closest("[role=region][id$=-media-panel]");
    fireEvent.change(prompt, { target: { value: "QA 보존할 연출 설명" } });
    expect(wayTag().textContent).toBe("이미지로 만들기");
    vi.mocked(window.scrollTo).mockClear();

    await choose("레이어 작화", "Home");
    expect(address()).toBe(`${pathname}?${context}&view=layers`);
    expect(wayTag().textContent).toBe("레이어 작화");
    expect(document.querySelector("[data-route-stage-key]")).toBe(stage);
    expect(prompt.isConnected).toBe(true);
    expect(panel()?.hasAttribute("hidden")).toBe(true);

    await choose("창작 작업실", "End");
    expect(address()).toBe(`${pathname}?${context}&view=creative`);
    expect(wayTag().textContent).toBe("창작 작업실");
    expect(document.querySelector("[data-route-stage-key]")).toBe(stage);
    expect(prompt.isConnected).toBe(true);
    expect(panel()?.hasAttribute("hidden")).toBe(true);
    expect(prompt.value).toBe("QA 보존할 연출 설명");
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(screen.getByText("창작 원고").closest("[role=region][id$=-creative-panel]")?.hasAttribute("hidden")).toBe(false);

    await choose("이미지로 만들기", null);
    expect(address()).toBe(`${pathname}?${context}&view=media`);
    expect(wayTag().textContent).toBe("이미지로 만들기");
    expect(panel()?.hasAttribute("hidden")).toBe(false);
    expect(document.querySelector("[data-route-stage-key]")).toBe(stage);
    expect(screen.getByRole("textbox", { name: "연출·표현 설명" })).toBe(prompt);
    expect(prompt.value).toBe("QA 보존할 연출 설명");
    expect(window.scrollTo).not.toHaveBeenCalled();
    expect(requests.status).toHaveBeenCalledOnce();
    expect(requests.create).not.toHaveBeenCalled();
  });

  it("제작 도구 주소를 갱신하고 앞선 도구로 돌아오면 같은 작업실의 초안을 다시 표시한다", async () => {
    const route = "/studio/generate?view=tools&tool=image-create&id=work-a";
    render(<MemoryRouter initialEntries={[route]}><GenerativeRoute /></MemoryRouter>);
    const prompt = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "만들고 싶은 장면" });
    const stage = document.querySelector("[data-route-stage-key]");
    const workbench = screen.getByTestId("creative-media-workbench");
    fireEvent.change(prompt, { target: { value: "같은 작품의 초안" } });

    fireEvent.click(screen.getByRole("button", { name: /^영상 만들기/u }));
    expect(screen.getByLabelText("현재 생성 화면 주소").textContent).toBe(route.replace("image-create", "video-create"));
    expect(screen.getByTestId("creative-media-workbench")).toBe(workbench);
    expect(document.querySelector("[data-route-stage-key]")).toBe(stage);

    fireEvent.click(screen.getByRole("button", { name: /^이미지 만들기/u }));
    expect(screen.getByLabelText("현재 생성 화면 주소").textContent).toBe(route);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "만들고 싶은 장면" }).value).toBe("같은 작품의 초안");
  });

  it.each(["/studio/generate", "/studio/generate/"])("%s는 view와 tool을 제외하고 작품·생성 조건의 수명 경계를 보존한다", (pathname) => {
    const location = { pathname, search: "?view=media&mode=image-to-video&aspect=portrait&id=work-a&draftId=draft-a" };
    const otherTab = { pathname, search: "?view=tools&tool=visual-prompt&mode=image-to-video&aspect=portrait&id=work-a&draftId=draft-a" };
    const expectedKey = `${pathname}?mode=image-to-video&aspect=portrait&id=work-a&draftId=draft-a`;
    expect(resolveStudioRoute(location).lifecycleKey).toBe(expectedKey);
    expect(studioRouteStageKey(location)).toBe(expectedKey);
    expect(resolveStudioRoute(otherTab).lifecycleKey).toBe(expectedKey);
    expect(shouldPreserveStudioRouteLifecycle(location, otherTab)).toBe(true);
    const otherTool = { ...otherTab, search: otherTab.search.replace("visual-prompt", "image-create") };
    expect(resolveStudioRoute(otherTool).lifecycleKey).toBe(expectedKey);
    expect(shouldPreserveStudioRouteLifecycle(otherTab, otherTool)).toBe(true);
    for (const search of ["", "?view=layers", "?view=images", "?view=tools", "?view=media", "?view=creative"]) {
      expect(resolveStudioRoute({ pathname, search }).lifecycleKey).toBe(pathname);
      expect(studioRouteStageKey({ pathname, search })).toBe(pathname);
      expect(shouldPreserveStudioRouteLifecycle({ pathname }, { pathname, search })).toBe(true);
    }
    for (const [name, value] of [["mode", "image-to-3d"], ["aspect", "landscape"], ["id", "work-b"], ["draftId", "draft-b"]] as const) {
      const params = new URLSearchParams(location.search);
      params.set(name, value);
      const changed = { pathname, search: params };
      expect(resolveStudioRoute(changed).lifecycleKey).not.toBe(expectedKey);
      expect(studioRouteStageKey(changed)).not.toBe(expectedKey);
      expect(shouldPreserveStudioRouteLifecycle(location, changed)).toBe(false);
    }
  });

  it.each(["/studio/generate-extra", "/studio/generate/child", "/studio/unknown"])("비대상 %s의 view 변경은 기존대로 구분한다", (pathname) => {
    const previous = { pathname, search: "?view=media" };
    const next = { pathname, search: "?view=layers" };
    expect(resolveStudioRoute(previous).lifecycleKey).not.toBe(resolveStudioRoute(next).lifecycleKey);
    expect(studioRouteStageKey(previous)).not.toBe(studioRouteStageKey(next));
    expect(shouldPreserveStudioRouteLifecycle(previous, next)).toBe(false);
  });
});
