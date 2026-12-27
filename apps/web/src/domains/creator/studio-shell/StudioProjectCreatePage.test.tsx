// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";

import { readStudioWebtoonOnboardingProfile } from "@/shared/lib/webtoon-production-onboarding";
import * as creation from "../project/project-creation";
import {
  loadFreshIdeasBridgeEnvelope,
  resetFreshIdeasBridgeEnvelope,
} from "../editorial-remix/pacing/spark-pace-motion-bridge";
import {
  clearPendingStudioScriptSeed,
  peekPendingStudioScriptSeed,
} from "../lettering/studio-pending-script-seed";
import { readStudioProjectDocuments } from "../project/project-document-store";
import { readStudioProjectLibrary } from "../project/project-library-store";
import { readStudioSaveProfiles } from "../save-first/studio-save-profile";
import { StudioNewIntegratedPage as StudioProjectCreatePage } from "./StudioProjectCreatePage";

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="location">{`${location.pathname}${location.search}`}</output>;
}

function renderCreate(initialEntry = "/studio/new") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <StudioProjectCreatePage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

function goStep(step: 1 | 2 | 3) {
  const button = document.querySelector<HTMLButtonElement>(`[data-studio-create-step-link="${step}"]`);
  if (!button) throw new Error("생성 단계 이동이 없습니다.");
  if (button.getAttribute("aria-current") !== "step") fireEvent.click(button);
}
function createControl(role: "button" | "textbox" | "combobox", options: { name: RegExp }) {
  goStep(role === "textbox" || (role === "combobox" && /시작 템플릿|Starting template/u.test(options.name.source))
    || (role === "button" && /확인하기/u.test(options.name.source)) ? 2 : 3);
  return screen.getByRole(role, options);
}
function startPointButton(container: HTMLElement, value: string): HTMLButtonElement {
  goStep(3);
  const button = container.querySelector<HTMLButtonElement>(`[data-studio-start-point="${value}"]`);
  if (!button) throw new Error("시작점 선택이 없습니다.");
  return button;
}

function formatButton(container: HTMLElement, format: string): HTMLButtonElement {
  goStep(1);
  const button = container.querySelector<HTMLButtonElement>(`[data-studio-create-format="${format}"]`);
  if (!button) throw new Error(`Missing project format button: ${format}`);
  return button;
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearPendingStudioScriptSeed();
  resetFreshIdeasBridgeEnvelope();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearPendingStudioScriptSeed();
  resetFreshIdeasBridgeEnvelope();
});

describe("StudioProjectCreatePage", () => {
  it("fills the working title from a studio-home idea and keeps it when the format changes", () => {
    const { container } = renderCreate(`/studio/new?title=${encodeURIComponent("  비 오는 날의   첫사랑 ")}`);
    const titleInput = createControl("textbox", { name: /프로젝트 이름|Project name/u }) as HTMLInputElement;

    expect(titleInput.value).toBe("비 오는 날의 첫사랑");
    fireEvent.click(formatButton(container, "illustration"));
    expect(titleInput.value).toBe("비 오는 날의 첫사랑");
    // 시작점을 따로 넘기지 않은 링크에는 '가져온 아이디어' 안내를 붙이지 않는다.
    expect(container.querySelector("[data-studio-imported-idea]")).toBeNull();
  });

  it("shows the imported idea at the top and preselects the idea start point", () => {
    const { container } = renderCreate("/studio/new?title=%EB%B9%84+%EC%98%A4%EB%8A%94+%EB%82%A0&start=idea");
    const chip = container.querySelector<HTMLElement>("[data-studio-imported-idea]");
    const titleInput = createControl("textbox", { name: /프로젝트 이름|Project name/u }) as HTMLInputElement;

    expect(chip?.textContent).toMatch(/가져온 아이디어|Imported idea/u);
    expect(chip?.textContent).toContain("비 오는 날");
    expect(container.querySelector('[data-studio-start-point="idea"]')?.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(createControl("button", { name: /확인하기|Review/u }));
    expect(document.activeElement).toBe(titleInput);
  });

  it("ignores unknown start points instead of guessing", () => {
    const { container } = renderCreate("/studio/new?start=unknown");

    expect(container.querySelector('[data-studio-start-point="idea"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector("[data-studio-imported-idea]")).toBeNull();
  });

  it("결과물 다섯 가지와 선택적으로 펼치는 프로젝트 미리보기를 제공한다", () => {
    const { container } = renderCreate();

    expect(container.querySelectorAll("[data-studio-create-format]")).toHaveLength(5);
    expect(formatButton(container, "vertical-webtoon").getAttribute("aria-pressed")).toBe("true");
    expect(formatButton(container, "cuttoon").textContent).toMatch(/컷툰|Card comic/u);
    expect(formatButton(container, "page-comic").textContent).toMatch(/페이지 만화|Page comic/u);
    expect(formatButton(container, "motion-toon").textContent).toMatch(/모션툰|Motion toon/u);
    expect(formatButton(container, "illustration").textContent).toMatch(/일러스트|Illustration/u);
    expect(container.querySelector('[data-studio-format-preview="vertical-webtoon"]')).not.toBeNull();
    expect(container.querySelector('[data-studio-mode-preview="webtoon"]')).not.toBeNull();
    expect(container.querySelector("[data-studio-auxiliary-workspaces]")?.hasAttribute("open")).toBe(false);
    const preview = container.querySelector<HTMLDetailsElement>("[data-studio-create-preview]");
    if (!preview) throw new Error("프로젝트 미리보기 구역이 없습니다.");
    expect(preview.open).toBe(false);
    preview.open = true;
    expect(preview.open).toBe(true);
    expect(screen.queryByRole("combobox", { name: /만들 작업 선택|Choose work type/u })).toBeNull();
  });

  it("creates a vertical webtoon definition and routes an idea start to project planning", async () => {
    renderCreate();

    fireEvent.change(createControl("textbox", { name: /프로젝트 이름|Project name/u }), {
      target: { value: "테스트 웹툰" },
    });
    fireEvent.click(createControl("button", {
      name: /세로 연재 웹툰 시작|Start Vertical serial webtoon/u,
    }));

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(
        /^\/studio\/p\/[^/]+\/story$/u,
      );
    });

    const project = readStudioProjectLibrary(window.localStorage).projects[0]!;
    expect(project).toMatchObject({
      title: "테스트 웹툰",
      kind: "webtoon",
      status: "active",
      templateId: "webtoon-vertical",
      definition: {
        format: "vertical-webtoon",
        purpose: "serial",
        startPoint: "idea",
        collaboration: "solo",
        primaryWorkspace: "webtoon",
      },
    });
    expect(project.definition?.enabledWorkspaces).toEqual(expect.arrayContaining([
      "storyboard",
      "webtoon",
      "image",
      "three-d",
      "design",
      "animation",
      "review",
    ]));

    const document = readStudioProjectDocuments(window.localStorage, project.id).documents[0]!;
    expect(document).toMatchObject({
      title: "EP01 원고",
      kind: "webtoon",
      defaultWorkspace: "comic",
      width: 1080,
      height: 8000,
      pageCount: 1,
    });
  });

  it("creates a card-comic project with an ordered multi-card initial document", async () => {
    const { container } = renderCreate();

    fireEvent.click(formatButton(container, "cuttoon"));
    fireEvent.click(startPointButton(container, "storyboard"));
    const template = createControl("combobox", { name: /시작 템플릿|Starting template/u }) as HTMLSelectElement;
    expect(Array.from(template.options, (option) => option.value)).toEqual([
      "cuttoon-square-4",
      "cuttoon-portrait-8",
      "cuttoon-story-10",
    ]);
    fireEvent.change(template, { target: { value: "cuttoon-portrait-8" } });
    fireEvent.change(createControl("textbox", { name: /프로젝트 이름|Project name/u }), {
      target: { value: "여덟 장 이야기" },
    });
    fireEvent.click(createControl("button", {
      name: /컷툰·SNS 만화 시작|Start Card comic & social series/u,
    }));

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(/format=cuttoon$/u);
    });

    const project = readStudioProjectLibrary(window.localStorage).projects[0]!;
    expect(project).toMatchObject({
      kind: "webtoon",
      templateId: "cuttoon-portrait-8",
      definition: {
        format: "cuttoon",
        primaryWorkspace: "webtoon",
      },
    });
    const document = readStudioProjectDocuments(window.localStorage, project.id).documents[0]!;
    expect(document).toMatchObject({
      title: "첫 게시물 카드",
      width: 1080,
      height: 1350,
      pageCount: 8,
    });
  });

  it("creates a page comic with publication dimensions and an initial page sequence", async () => {
    const { container } = renderCreate();

    fireEvent.click(formatButton(container, "page-comic"));
    fireEvent.click(startPointButton(container, "storyboard"));
    fireEvent.change(createControl("combobox", { name: /시작 템플릿|Starting template/u }), {
      target: { value: "page-comic-b5-24" },
    });
    fireEvent.click(createControl("button", {
      name: /페이지 만화 시작|Start Page comic/u,
    }));

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(/format=page-comic$/u);
    });

    const project = readStudioProjectLibrary(window.localStorage).projects[0]!;
    const document = readStudioProjectDocuments(window.localStorage, project.id).documents[0]!;
    expect(project).toMatchObject({
      kind: "webtoon",
      templateId: "page-comic-b5-24",
      definition: { format: "page-comic" },
    });
    expect(document).toMatchObject({
      title: "챕터 1 원고",
      width: 1760,
      height: 2508,
      pageCount: 24,
    });
  });

  it("creates a motion-toon timeline instead of a drawing document", async () => {
    const { container } = renderCreate();

    fireEvent.click(formatButton(container, "motion-toon"));
    fireEvent.click(startPointButton(container, "storyboard"));
    expect(container.querySelector('[data-studio-format-preview="motion-toon"]')).not.toBeNull();
    expect(container.querySelector('[data-studio-mode-preview="animation"]')).not.toBeNull();
    fireEvent.click(createControl("button", {
      name: /모션툰·세로 영상 시작|Start Motion toon & vertical video/u,
    }));

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(
        /^\/studio\/p\/[^/]+\/d\/[^?]+\?workspace=animation&uiMode=basic&startTool=select&format=motion-toon$/u,
      );
    });

    const project = readStudioProjectLibrary(window.localStorage).projects[0]!;
    const document = readStudioProjectDocuments(window.localStorage, project.id).documents[0]!;
    expect(project).toMatchObject({
      kind: "animation",
      templateId: "motion-toon-vertical",
      definition: { format: "motion-toon", primaryWorkspace: "animation" },
    });
    expect(document).toMatchObject({
      title: "에피소드 1 타임라인",
      kind: "animation",
      defaultWorkspace: "animation",
      width: 1080,
      height: 1920,
    });
  });

  it("creates the project definition first and routes to import when files are the starting material", async () => {
    const { container } = renderCreate();

    const files = startPointButton(container, "files");
    expect(files).not.toBeNull();
    fireEvent.click(files!);
    fireEvent.click(createControl("button", {
      name: /프로젝트 만들고 파일 가져오기|Create project and import files/u,
    }));

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(
        /^\/studio\/import\?projectId=[^&]+&format=vertical-webtoon$/u,
      );
    });
    expect(readStudioProjectLibrary(window.localStorage).projects[0]).toMatchObject({
      definition: { format: "vertical-webtoon", startPoint: "files" },
    });
  });

  it("keeps production onboarding and stores its result beside the project format", async () => {
    renderCreate(
      "/studio/new?kind=webtoon&onboarding=production&start=script&goal=pitch&team=small-team&cadence=weekly",
    );

    expect(screen.getByText(/회차 제작 계획까지 함께 준비|Prepare the episode production plan/u)).toBeTruthy();
    expect((createControl("combobox", {
      name: /현재 가지고 있는 자료|What you already have/u,
    }) as HTMLSelectElement).value).toBe("script");
    expect(screen.getByRole("heading", { name: /대본 잠금 트랙|Script lock track/u })).toBeTruthy();

    fireEvent.change(createControl("textbox", { name: /프로젝트 이름|Project name/u }), {
      target: { value: "연재 준비 프로젝트" },
    });
    fireEvent.click(createControl("button", {
      name: /프로젝트와 제작 계획 만들기|Create project and production plan/u,
    }));

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(
        /^\/studio\/p\/[^/]+\/story\?view=script$/u,
      );
    });

    const project = readStudioProjectLibrary(window.localStorage).projects[0]!;
    expect(project.definition).toMatchObject({
      format: "vertical-webtoon",
      startPoint: "script",
      purpose: "portfolio",
      collaboration: "team",
    });
    expect(readStudioWebtoonOnboardingProfile(window.localStorage, project.id)).toMatchObject({
      projectId: project.id,
      startingPoint: "script",
      goal: "pitch",
      teamModel: "small-team",
      cadence: "weekly",
      completedTaskIds: [],
      completedAt: null,
    });
  });

  it("starts with browser autosave and defers destination choice until explicit Save", async () => {
    renderCreate();

    expect(screen.getByText(/작업은 이 기기에 자동 저장돼요|Your work is autosaved on this device/u)).toBeTruthy();
    fireEvent.click(createControl("button", {
      name: /세로 연재 웹툰 시작|Start Vertical serial webtoon/u,
    }));

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(/^\/studio\/p\//u);
    });
    const project = readStudioProjectLibrary(window.localStorage).projects[0]!;
    const profile = readStudioSaveProfiles(window.localStorage).profiles[project.id]!;
    expect(profile.lastManualSaveAt).toBeNull();
    expect(profile.bindings).toHaveLength(1);
    expect(profile.bindings[0]).toMatchObject({ provider: "browser", syncState: "local-only" });
  });

  it("honors legacy illustration deep links while selecting the new outcome model", () => {
    const { container } = renderCreate(
      "/studio/new?kind=illustration&template=illustration-portrait",
    );

    expect(formatButton(container, "illustration").getAttribute("aria-pressed")).toBe("true");
    expect((createControl("combobox", {
      name: /시작 템플릿|Starting template/u,
    }) as HTMLSelectElement).value).toBe("illustration-portrait");
    expect(container.querySelector('[data-studio-format-preview="illustration"]')).not.toBeNull();
  });

  it("keeps specialist deep links as standalone auxiliary workspaces", async () => {
    const { container } = renderCreate(
      "/studio/new?kind=slides&template=slides-pitch",
    );

    expect(container.querySelector("[data-studio-auxiliary-workspaces]")?.hasAttribute("open")).toBe(true);
    expect(container.querySelector('[data-studio-auxiliary-kind="slides"]')?.getAttribute("aria-pressed")).toBe("true");
    expect((createControl("combobox", {
      name: /시작 템플릿|Starting template/u,
    }) as HTMLSelectElement).value).toBe("slides-pitch");
    expect(container.querySelector('[data-studio-mode-preview="slides"]')).not.toBeNull();

    fireEvent.change(createControl("textbox", { name: /프로젝트 이름|Project name/u }), {
      target: { value: "피치덱" },
    });
    fireEvent.click(createControl("button", {
      name: /발표 자료 시작|Start Presentation/u,
    }));

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(
        /^\/studio\/p\/[^/]+\/d\/[^?]+\?workspace=slides&uiMode=basic&startTool=select$/u,
      );
    });
    const project = readStudioProjectLibrary(window.localStorage).projects[0]!;
    const document = readStudioProjectDocuments(window.localStorage, project.id).documents[0]!;
    expect(project).toMatchObject({
      title: "피치덱",
      kind: "slides",
      templateId: "slides-pitch",
      definition: null,
    });
    expect(document).toMatchObject({
      kind: "slides",
      defaultWorkspace: "slides",
      width: 1920,
      height: 1080,
    });
  });

  it("routes a blank-canvas lane to the editor with the default canvas spec (S2-7)", async () => {
    const { container } = renderCreate("/studio/new?lane=blank");

    expect(container.querySelector("[data-studio-create-lane]")?.getAttribute("data-studio-create-lane")).toBe("blank");
    fireEvent.click(createControl("button", {
      name: /세로 연재 웹툰 시작|Start Vertical serial webtoon/u,
    }));

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(
        /^\/studio\/p\/[^/]+\/d\/[^?]+\?.*format=vertical-webtoon$/u,
      );
    });
    const project = readStudioProjectLibrary(window.localStorage).projects[0]!;
    const document = readStudioProjectDocuments(window.localStorage, project.id).documents[0]!;
    expect(document).toMatchObject({ width: 1080, height: 8000 });
  });

  it("routes an explicit storyboard lane to the editor, not the production-plan board (S2-7)", async () => {
    const { container } = renderCreate("/studio/new?lane=storyboard&start=storyboard");

    expect(container.querySelector('[data-studio-start-point="storyboard"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector("[data-studio-create-lane]")?.getAttribute("data-studio-create-lane")).toBe("storyboard");
    fireEvent.click(createControl("button", {
      name: /세로 연재 웹툰 시작|Start Vertical serial webtoon/u,
    }));

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(
        /^\/studio\/p\/[^/]+\/d\/[^?]+\?.*format=vertical-webtoon$/u,
      );
    });
  });

  it.each(["lane=blank", "template=webtoon-vertical-episode"])("처음 열 화면과 표시가 일치하고 대본에서 원고로 되돌릴 수 있다 (%s)", async (query) => {
    const { container } = renderCreate(`/studio/new?${query}`);
    const disclosure = container.querySelector<HTMLDetailsElement>("[data-studio-start-disclosure]");
    expect(disclosure?.open).toBe(false);
    const currentChoice = () => container.querySelector('[data-studio-start-point][aria-pressed="true"]')?.getAttribute("data-studio-start-point");
    expect(currentChoice()).toBe("editor");
    expect(disclosure?.querySelector("summary")?.textContent).toMatch(/편집기|editor/u);
    fireEvent.click(startPointButton(container, "script"));
    expect(currentChoice()).toBe("script");
    expect(container.querySelector("[data-studio-create-next-step]")?.textContent).toMatch(/대본|script/u);
    fireEvent.click(startPointButton(container, "files"));
    expect(currentChoice()).toBe("files");
    fireEvent.click(startPointButton(container, "editor"));
    expect(currentChoice()).toBe("editor");
    expect(container.querySelector("[data-studio-create-next-step]")?.textContent).toMatch(/편집기|editor/u);
    fireEvent.click(createControl("button", { name: /세로 연재 웹툰 시작|Start Vertical serial webtoon/u }));
    await waitFor(() => expect(screen.getByLabelText("location").textContent).toMatch(/^\/studio\/p\/[^/]+\/d\//u));
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(1);
  });

  it("infers the template lane from ?template= and routes to the editor (S2-7)", async () => {
    const { container } = renderCreate("/studio/new?template=webtoon-vertical-episode");

    expect(container.querySelector("[data-studio-create-lane]")?.getAttribute("data-studio-create-lane")).toBe("template");
    fireEvent.click(createControl("button", {
      name: /세로 연재 웹툰 시작|Start Vertical serial webtoon/u,
    }));

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(
        /^\/studio\/p\/[^/]+\/d\/[^?]+\?.*format=vertical-webtoon$/u,
      );
    });
  });

  it("applies the advertised 800x12800 standard preset from the /create preset link", async () => {
    const { container } = renderCreate("/studio/new?lane=blank&preset=webtoon-standard&width=800&height=12800&dpi=300");

    const templateSelect = createControl("combobox", { name: /시작 템플릿|Starting template/u }) as HTMLSelectElement;
    expect(templateSelect.value).toBe("webtoon-standard");
    const advancedDetails = container.querySelector<HTMLDetailsElement>("[data-studio-create-advanced]");
    if (!advancedDetails) throw new Error("고급 설정 구역이 없습니다.");
    advancedDetails.open = true;
    const widthEl = container.querySelector<HTMLInputElement>("#studio-mode-canvas-width")!;
    const heightEl = container.querySelector<HTMLInputElement>("#studio-mode-canvas-height")!;
    expect(widthEl.value).toBe("800");
    expect(heightEl.value).toBe("12800");

    fireEvent.click(createControl("button", {
      name: /세로 연재 웹툰 시작|Start Vertical serial webtoon/u,
    }));
    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(/^\/studio\/p\/[^/]+\/d\//u);
    });
    const library = readStudioProjectLibrary(window.localStorage);
    expect(library.projects).toHaveLength(1);
    const firstDoc = readStudioProjectDocuments(window.localStorage, library.projects[0]!.id).documents[0]!;
    expect(firstDoc).toMatchObject({ width: 800, height: 12800 });
  });

  it("does not let a story template id select a format template", () => {
    renderCreate("/studio/new?template=webtoon-vertical-episode");

    const templateSelect = createControl("combobox", { name: /시작 템플릿|Starting template/u }) as HTMLSelectElement;
    expect(templateSelect.value).toBe("webtoon-vertical");
  });

  it("passes the ?dpi= value through to the created document and shows it in the review summary", async () => {
    const { container } = renderCreate("/studio/new?lane=blank&preset=webtoon-standard&width=800&height=12800&dpi=350");
    goStep(3);
    const summary = container.querySelector("[data-studio-create-submit]");
    expect(summary?.textContent).toMatch(/800 × 12800 px · 350 DPI/u);
    fireEvent.click(createControl("button", {
      name: /세로 연재 웹툰 시작|Start Vertical serial webtoon/u,
    }));
    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(/^\/studio\/p\/[^/]+\/d\//u);
    });
    const library = readStudioProjectLibrary(window.localStorage);
    const firstDoc = readStudioProjectDocuments(window.localStorage, library.projects[0]!.id).documents[0]!;
    expect(firstDoc).toMatchObject({ width: 800, height: 12800, dpi: 350 });
  });

  it("defaults the review summary to 300 DPI when no ?dpi= is given", () => {
    const { container } = renderCreate("/studio/new?lane=blank&width=800&height=12800");
    goStep(3);
    const summary = container.querySelector("[data-studio-create-submit]");
    expect(summary?.textContent).toMatch(/800 × 12800 px · 300 DPI/u);
  });

  it("keeps an explicit idea lane landing on planning, and follows the start point when the user changes it (S2-7)", async () => {
    const { container } = renderCreate("/studio/new?lane=blank");

    fireEvent.click(startPointButton(container, "idea"));
    expect(container.querySelector("[data-studio-create-lane]")?.getAttribute("data-studio-create-lane")).toBe("idea");
    fireEvent.click(createControl("button", {
      name: /세로 연재 웹툰 시작|Start Vertical serial webtoon/u,
    }));

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(
        /^\/studio\/p\/[^/]+\/story$/u,
      );
    });
  });

  it("preserves initial user inputs on browser Back and reuses the created project on retry without duplicating dummy works", async () => {
    function LandedView() {
      const navigate = useNavigate();
      return (
        <div>
          <button type="button" onClick={() => navigate(-1)}>뒤로 돌아가기</button>
          <button type="button" onClick={() => navigate("/studio/new?lane=blank")}>새로 만들기 진입</button>
        </div>
      );
    }

    const { container } = render(
      <MemoryRouter initialEntries={["/studio/new?lane=blank&width=760&height=9600&collab=team"]}>
        <Routes>
          <Route path="/studio/new" element={<StudioProjectCreatePage />} />
          <Route path="*" element={<LandedView />} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>,
    );

    const titleInput = createControl("textbox", { name: /프로젝트 이름|Project name/u }) as HTMLInputElement;
    const advancedDetails = container.querySelector<HTMLDetailsElement>("[data-studio-create-advanced]");
    if (!advancedDetails) throw new Error("고급 설정 구역이 없습니다.");
    advancedDetails.open = true;
    const widthEl = container.querySelector<HTMLInputElement>("#studio-mode-canvas-width")!;
    const heightEl = container.querySelector<HTMLInputElement>("#studio-mode-canvas-height")!;
    expect(widthEl.value).toBe("760");
    expect(heightEl.value).toBe("9600");

    fireEvent.change(titleInput, { target: { value: "초기 입력 보존 테스트" } });
    fireEvent.change(widthEl, { target: { value: "920" } });
    fireEvent.change(heightEl, { target: { value: "11200" } });

    const submitBtn = createControl("button", {
      name: /세로 연재 웹툰 시작|Start Vertical serial webtoon/u,
    });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(/^\/studio\/p\//u);
    });

    const firstLibrary = readStudioProjectLibrary(window.localStorage);
    expect(firstLibrary.projects).toHaveLength(1);
    const firstProject = firstLibrary.projects[0]!;
    expect(firstProject.title).toBe("초기 입력 보존 테스트");
    expect(firstProject.definition?.collaboration).toBe("team");
    const firstDoc = readStudioProjectDocuments(window.localStorage, firstProject.id).documents[0]!;
    expect(firstDoc).toMatchObject({ width: 920, height: 11200 });

    // 브라우저 뒤로 가기 실행
    fireEvent.click(screen.getByRole("button", { name: "뒤로 돌아가기" }));
    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toContain("/studio/new");
    });

    const restoredTitle = createControl("textbox", { name: /프로젝트 이름|Project name/u }) as HTMLInputElement;
    expect(restoredTitle.value).toBe("초기 입력 보존 테스트");
    const restoredWidth = container.querySelector<HTMLInputElement>("#studio-mode-canvas-width")!;
    const restoredHeight = container.querySelector<HTMLInputElement>("#studio-mode-canvas-height")!;
    expect(restoredWidth.value).toBe("920");
    expect(restoredHeight.value).toBe("11200");

    // 뒤로 가기 후 재시도 시 중복 더미 작품을 만들지 않고 기존 작품을 재사용
    fireEvent.click(createControl("button", {
      name: /세로 연재 웹툰 시작|Start Vertical serial webtoon/u,
    }));
    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(/^\/studio\/p\//u);
    });
    const afterRetryLibrary = readStudioProjectLibrary(window.localStorage);
    expect(afterRetryLibrary.projects).toHaveLength(1);
    expect(afterRetryLibrary.projects[0]?.id).toBe(firstProject.id);
    expect(readStudioProjectDocuments(window.localStorage, firstProject.id).documents).toHaveLength(1);

    // 별도 새 진입(새 히스토리 엔트리)에서는 정상적으로 두 번째 새 작품을 생성
    fireEvent.click(screen.getByRole("button", { name: "새로 만들기 진입" }));
    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toBe("/studio/new?lane=blank");
    });
    fireEvent.click(createControl("button", {
      name: /세로 연재 웹툰 시작|Start Vertical serial webtoon/u,
    }));
    await waitFor(() => {
      expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(2);
    });
  });

  it("handles ?template=three-cut-remix&preset=...&genre=...&refSlug=... by showing a remix banner and staging PendingStudioScriptSeed + Spark handoff on create", async () => {
    const { container } = renderCreate(
      "/studio/new?template=three-cut-remix&preset=action-climax&genre=%EC%95%A1%EC%85%98&refSlug=shadow-blade-01",
    );

    const banner = screen.getByTestId("studio-create-three-cut-remix-banner");
    expect(banner.textContent).toContain("액션·클라이맥스 3컷 템플릿");
    expect(banner.textContent).toContain("shadow-blade-01");
    expect(banner.textContent).toContain("액션");
    expect(formatButton(container, "vertical-webtoon").getAttribute("aria-pressed")).toBe("true");

    const titleInput = createControl("textbox", { name: /프로젝트 이름|Project name/u }) as HTMLInputElement;
    expect(titleInput.value).toBe("액션 3컷 리믹스");

    fireEvent.click(createControl("button", {
      name: /세로 연재 웹툰 시작|Start Vertical serial webtoon/u,
    }));

    await waitFor(() => {
      const loc = screen.getByLabelText("location").textContent ?? "";
      expect(loc).toMatch(/^\/studio\/p\/[^/]+\/d\/[^?]+/u);
      expect(loc).toContain("format=vertical-webtoon");
      expect(loc).toContain("tool=fresh-ideas");
    });

    const stagedSeed = peekPendingStudioScriptSeed();
    expect(stagedSeed).not.toBeNull();
    expect(stagedSeed?.cutCount).toBe(3);
    expect(stagedSeed?.cutCountOption).toBe(3);
    expect(stagedSeed?.scriptText).toContain("[컷 1");
    expect(stagedSeed?.scriptText).toContain("[컷 3");

    const sparkHandoff = loadFreshIdeasBridgeEnvelope().sparkHandoff;
    expect(sparkHandoff).not.toBeNull();
    expect(sparkHandoff?.recommendedCoreLensId).toBe("contrarian-take");
    expect(sparkHandoff?.challengeTitle).toBe("액션 3컷 리믹스");
  });

  it("receives toonstudio.material-drop.v1 reference banner and launches directly into the editor on 1-click quick start", async () => {
    window.sessionStorage.setItem(
      "toonstudio.material-drop.v1",
      JSON.stringify({
        schema: "toonstudio.material-drop.v1",
        id: "mat-hanok-01",
        provider: "polyhaven",
        kind: "3d-bg",
        title: "조선 한옥 야경 세트",
        sourceUrl: "https://polyhaven.com/a/hanok",
        tags: ["한옥", "야경"],
      }),
    );

    renderCreate("/studio/new");

    const banner = screen.getByTestId("studio-create-material-drop-banner");
    expect(banner.textContent).toContain("조선 한옥 야경 세트");
    expect(banner.textContent).toContain("polyhaven");

    fireEvent.click(screen.getByTestId("material-drop-quick-start"));

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(/^\/studio\/p\/[^/]+\/d\/[^?]+/u);
    });

    const project = readStudioProjectLibrary(window.localStorage).projects[0]!;
    expect(project.description).toContain("조선 한옥 야경 세트");
    expect(project.description).toContain("polyhaven");
    expect(window.sessionStorage.getItem("toonstudio.material-drop.v1")).toBeNull();
    const stagedSeed = peekPendingStudioScriptSeed();
    expect(stagedSeed?.scriptText).toContain("조선 한옥 야경 세트");
  });

  it("shows a 1-click quick canvas launch bar for story-lab and three-cut-remix handoffs and binds staged script seed to the created document", async () => {
    window.sessionStorage.setItem(
      "toonstudio:pending-script-seed",
      JSON.stringify({
        publicTemplate: true,
        packetId: "story-lab-1",
        sourceLabelKo: "스토리 연구실 · 빗속의 약속",
        scriptText: "[컷 1 - 인물과 욕망]\n지우: 잃어버린 기억을 되찾고 싶다",
        cutCount: 3,
        dialogueCount: 3,
        stagedAtIso: "2026-12-13T00:00:00.000Z",
        locale: "ko",
        cutCountOption: 3,
      }),
    );

    renderCreate("/studio/new?lane=storyboard&handoff=story-lab&title=%EB%B9%97%EC%86%8D%EC%9D%98+%EC%95%BD%EC%86%8D");

    const quickBar = screen.getByTestId("studio-create-handoff-quickbar");
    expect(quickBar.getAttribute("data-handoff-kind")).toBe("story-lab");
    expect(quickBar.textContent).toContain("빗속의 약속");

    fireEvent.click(screen.getByTestId("studio-create-handoff-quick-open"));

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(/^\/studio\/p\/[^/]+\/d\/[^?]+/u);
    });

    const project = readStudioProjectLibrary(window.localStorage).projects[0]!;
    const doc = readStudioProjectDocuments(window.localStorage, project.id).documents[0]!;
    const boundSeed = peekPendingStudioScriptSeed();
    expect(boundSeed?.targetWorkId).toBe(doc.id);
    expect(boundSeed?.scriptText).toContain("지우: 잃어버린 기억을 되찾고 싶다");
  });

  it("exposes 3 primary canvas presets and a direct 새 작품 시작 CTA on step 2 with >=44px hit targets", async () => {
    renderCreate("/studio/new?lane=blank");
    goStep(2);

    const presetGroup = screen.getByTestId("studio-create-primary-canvas-presets");
    const presetButtons = Array.from(presetGroup.querySelectorAll<HTMLButtonElement>("button[data-studio-canvas-preset]"));
    expect(presetButtons).toHaveLength(3);
    for (const button of presetButtons) {
      expect(button.className).toContain("min-h-11");
    }

    const standardBtn = presetGroup.querySelector<HTMLButtonElement>('[data-studio-canvas-preset="webtoon-standard"]');
    if (!standardBtn) throw new Error("표준 세로 웹툰 프리셋 버튼이 없습니다.");
    fireEvent.click(standardBtn);
    expect(standardBtn.getAttribute("aria-pressed")).toBe("true");

    const directStart = screen.getByTestId("studio-create-direct-start");
    expect(directStart.className).toContain("min-h-11");
    expect(directStart.textContent).toContain("새 작품 시작");
    fireEvent.click(directStart);

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(/^\/studio\/p\/[^/]+\/d\//u);
    });
    const project = readStudioProjectLibrary(window.localStorage).projects[0]!;
    const doc = readStudioProjectDocuments(window.localStorage, project.id).documents[0]!;
    expect(doc).toMatchObject({ width: 800, height: 12800 });
  });

  it("shows Step-1 바로 그리기 storage failures inline in Step 1 and succeeds on retry without leaving step 1", async () => {
    vi.spyOn(creation, "createStudioProjectWithInitialDocument").mockImplementationOnce(() => {
      throw new Error("기기에 저장하지 못했어요");
    });

    const { container } = renderCreate("/studio/new?mode=custom");
    const step1 = container.querySelector<HTMLDivElement>('[data-studio-create-step-panel="1"]')!;
    expect(step1.hidden).toBe(false);

    fireEvent.click(within(step1).getByRole("button", { name: "바로 그리기" }));
    const alert = await within(step1).findByRole("alert");
    expect(alert.textContent).toBe("기기에 저장하지 못했어요");
    expect(step1.hidden).toBe(false);
    expect(screen.getByLabelText("location").textContent).toBe("/studio/new?mode=custom");
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(0);

    fireEvent.click(within(step1).getByRole("button", { name: "바로 그리기" }));
    await waitFor(() => expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(1));
    expect(within(step1).queryByRole("alert")).toBeNull();
    const loc = new URL(screen.getByLabelText("location").textContent!, "https://example.test");
    expect(loc.pathname).toMatch(/^\/studio\/p\/[^/]+\/d\/[^/]+$/u);
    expect(loc.searchParams.get("startTool")).toBe("draw");
    expect(loc.searchParams.get("format")).toBe("vertical-webtoon");
  });

  it("shows Step-2 creation failures and retry failures inline in Step 2 before succeeding", async () => {
    const spy = vi.spyOn(creation, "createStudioProjectWithInitialDocument")
      .mockImplementationOnce(() => {
        throw new Error("첫 번째 저장 실패");
      })
      .mockImplementationOnce(() => {
        throw new Error("재시도 저장 실패");
      });

    const { container } = renderCreate("/studio/new?mode=custom");
    goStep(2);
    const step2 = container.querySelector<HTMLDivElement>('[data-studio-create-step-panel="2"]')!;
    expect(step2.hidden).toBe(false);

    const directStart = within(step2).getByTestId("studio-create-direct-start");
    fireEvent.click(directStart);
    expect((await within(step2).findByRole("alert")).textContent).toBe("첫 번째 저장 실패");
    expect(step2.hidden).toBe(false);

    fireEvent.click(directStart);
    expect((await within(step2).findByRole("alert")).textContent).toBe("재시도 저장 실패");
    expect(spy).toHaveBeenCalledTimes(2);
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(0);

    fireEvent.click(directStart);
    await waitFor(() => expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(1));
    expect(screen.getByLabelText("location").textContent).toMatch(/^\/studio\/p\/[^/]+\/story$/u);
  });

  it.each([
    {
      entry: "/studio/new?mode=custom&lane=idea&start=files",
      expectedNext: /파일 가져오기|import files/u,
      expectedLocation: /^\/studio\/import\?projectId=[^&]+&format=vertical-webtoon$/u,
    },
    {
      entry: "/studio/new?mode=custom&lane=idea&start=idea",
      expectedNext: /이야기 기획|story planning/u,
      expectedLocation: /^\/studio\/p\/[^/]+\/story$/u,
    },
    {
      entry: "/studio/new?mode=custom&lane=idea&start=script",
      expectedNext: /대본 작성|script writing/u,
      expectedLocation: /^\/studio\/p\/[^/]+\/story\?view=script$/u,
    },
    {
      entry: "/studio/new?mode=custom&onboarding=production",
      expectedNext: /제작 계획에 맞춘 작업 화면|planned workspace/u,
      expectedLocation: /^\/studio\/p\/[^/]+\/story\?/u,
    },
    {
      entry: "/studio/new?mode=custom&kind=slides",
      expectedNext: /편집기|editor/u,
      expectedLocation: /^\/studio\/p\/[^/]+\/d\/[^?]+\?workspace=slides&uiMode=basic&startTool=select$/u,
    },
  ])("Step-1 quick launch preserves planned landing and label consistency for $entry", async ({ entry, expectedNext, expectedLocation }) => {
    const { container } = renderCreate(entry);
    goStep(1);
    const step1 = container.querySelector<HTMLDivElement>('[data-studio-create-step-panel="1"]')!;
    const bar = step1.querySelector<HTMLElement>('[data-studio-create-quick-launch-bar="1"]')!;
    expect(bar.textContent).toMatch(expectedNext);

    const quickLaunch = within(step1).getByRole("button", { name: /바로 시작|Start now/u });
    fireEvent.click(quickLaunch);

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(expectedLocation);
    });
    const created = readStudioProjectLibrary(window.localStorage).projects;
    expect(created).toHaveLength(1);
    if (entry.includes("onboarding=production")) {
      expect(readStudioWebtoonOnboardingProfile(window.localStorage, created[0]!.id)).not.toBeNull();
    }
    if (entry.includes("kind=slides")) {
      expect(screen.getByLabelText("location").textContent).not.toContain("format=");
    }
  });

  it("Step-1 quick launch honors a start choice changed interactively on Step 3", async () => {
    const { container } = renderCreate("/studio/new?mode=custom");
    fireEvent.click(startPointButton(container, "script"));
    goStep(1);
    const step1 = container.querySelector<HTMLDivElement>('[data-studio-create-step-panel="1"]')!;
    expect(step1.querySelector('[data-studio-create-quick-launch-bar="1"]')?.textContent).toMatch(/대본 작성|script writing/u);

    fireEvent.click(within(step1).getByRole("button", { name: /바로 시작|Start now/u }));
    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toMatch(/^\/studio\/p\/[^/]+\/story\?view=script$/u);
    });
  });
});
