// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { StrictMode, type ChangeEvent } from "react";
import { BrowserRouter, MemoryRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import type { LaunchParamsLike } from "@/shared/lib/pwa-file-launch-queue";

import { studioAutosaveKey } from "../studio-autosave";
import { STUDIO_IMPORT_FORMATS } from "../workspace/import-compatibility";
import { StudioImportHandoffHost } from "../studio-cuttoon-editor/StudioImportHandoffHost";
import { studioDocumentPersistenceWorkId } from "../project/document-persistence-scope";
import { consumeStudioImportHandoff, STUDIO_IMPORT_HANDOFF_QUERY_KEY, studioImportHandoffTargetForFormat } from "../workspace/import-handoff";
import { resolveStudioRoute } from "../studio-router/studio-route-manifest";
import { resolveStudioRouterCanonicalHref } from "../studio-router/studio-router-canonical-href";
import { createStudioProject, readStudioProjectLibrary } from "../project/project-library-store";
import { registerStudioUpdateSafetySource } from "../studio-update-safety";
import { parseStudioWorkspaceRoute } from "../project/workspace-route";
import { StudioImportIntake } from "./StudioImportIntake";
import { StudioPwaFileOpenNotice } from "./StudioPwaFileOpenNotice";

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  getAuthUserId: () => null,
  useSession: () => ({ data: null, ready: true }),
}));

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function StudioCanvasLocationProbe() {
  const location = useLocation();
  return <output aria-label="편집기 주소">{`${location.pathname}${location.search}`}</output>;
}

it("원본 .clip은 편집 가능한 요소로 바꿔 가져오되 손실 확인과 원본 별도 보관을 먼저 안내한다", async () => {
  const view = render(
    <MemoryRouter initialEntries={["/studio/import"]}>
      <Routes>
        <Route path="/studio/import" element={<StudioImportIntake locale="ko" />} />
        <Route path="/studio/canvas" element={<StudioCanvasLocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
  const input = view.getByLabelText("파일 선택");
  const clip = new File(["original"], "episode.CLIP", { type: "image/png" });
  fireEvent.change(input, { target: { files: [clip] } });

  // #3090부터 .clip은 막지 않고 편집 가능한 Studio 요소로 바꾼다. 가져오기 전에 손실을 확인하게 하고,
  // 원본 .clip 파일은 프로젝트에 남지 않는다고 먼저 알린다.
  expect(view.queryByText("가져오기 차단")).toBeNull();
  expect(view.getByText("변환 내용 확인 필요")).toBeTruthy();
  expect(view.getByText(/원본 \.clip 파일은 프로젝트에 보관되지 않으니 따로 보관하세요/u)).toBeTruthy();
  expect(view.getByRole("button", { name: "편집기에서 가져오기" }).hasAttribute("disabled")).toBe(false);

  fireEvent.change(input, { target: { files: [new File(["copy"], "episode.psd")] } });
  expect(view.queryByText(/원본 \.clip 파일은 프로젝트에 보관되지 않으니/u)).toBeNull();
  expect(view.getByRole("button", { name: "편집기에서 가져오기" }).hasAttribute("disabled")).toBe(false);

  // 안내만 하고 막다른 길이 되지 않도록, 실제로 편집기의 교환 문서 가져오기로 파일을 한 번 넘긴다.
  fireEvent.change(input, { target: { files: [clip] } });
  fireEvent.click(view.getByRole("button", { name: "편집기에서 가져오기" }));
  const editorHref = await view.findByLabelText("편집기 주소");
  const token = new URL(editorHref.textContent ?? "", "https://toonstudio.test").searchParams.get(STUDIO_IMPORT_HANDOFF_QUERY_KEY);
  expect(token).toBeTruthy();
  const handoff = consumeStudioImportHandoff(token ?? "");
  expect(handoff?.target).toBe("interchange");
  expect(handoff?.file).toBe(clip);
});

describe("편집기로 넘길 길이 없는 형식은 막다른 길 대신 차단과 다음 할 일을 보여 준다", () => {
  const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15";

  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(window.navigator, "maxTouchPoints");
    useI18n.getState().setLang("ko");
  });

  function chooseOnPhone(fileName: string) {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(IPHONE_UA);
    Object.defineProperty(window.navigator, "maxTouchPoints", { configurable: true, get: () => 5 });
    const view = render(
      <MemoryRouter initialEntries={["/studio/import"]}>
        <StudioImportIntake locale="ko" />
      </MemoryRouter>,
    );
    const input = view.container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["original"], fileName)] } });
    return { view, input };
  }

  it("모바일(accept 비움)에서 .psb를 고르면 차단과 PSD 사본 안내가 보이고 단추가 꺼진다", () => {
    const { view, input } = chooseOnPhone("episode-12.psb");
    expect(input.hasAttribute("accept")).toBe(false);
    expect(view.getByText("가져오기 차단")).toBeTruthy();
    expect(view.queryByText("변환 내용 확인 필요")).toBeNull();
    expect(view.getByText(/PSD로 저장한 사본을 가져오세요/u)).toBeTruthy();
    expect(view.getByRole("button", { name: "편집기에서 가져오기" }).hasAttribute("disabled")).toBe(true);
  });

  it.each(["clip.mp4", "loop.webm"])("%s는 \"바로 가져올 수 있음\"으로 보이지 않고 영상 차단 이유가 보인다", (fileName) => {
    const { view } = chooseOnPhone(fileName);
    expect(view.queryByText("바로 가져올 수 있음")).toBeNull();
    expect(view.getByText("가져오기 차단")).toBeTruthy();
    expect(view.getByText(/영상 파일은 여기서 가져오지 않아요/u)).toBeTruthy();
    expect(view.getByRole("button", { name: "편집기에서 가져오기" }).hasAttribute("disabled")).toBe(true);
  });

  it.each(["voice.wav", "bgm.mp3"])("%s는 차단하고, 실제로 MP3·WAV를 받는 아래 오디오 화면으로 이어 준다", (fileName) => {
    const { view } = chooseOnPhone(fileName);
    expect(view.queryByText("바로 가져올 수 있음")).toBeNull();
    expect(view.getByText("가져오기 차단")).toBeTruthy();
    expect(view.getByText(/소리 파일은 이 화면에서 가져오지 않아요/u)).toBeTruthy();
    expect(view.getByText(/MP3·WAV 파일은 아래 ‘오디오’에서 추가해요/u)).toBeTruthy();
    expect(view.getByRole("button", { name: "편집기에서 가져오기" }).hasAttribute("disabled")).toBe(true);
  });

  it.each([
    ["book.pdf", /쪽마다 PNG 이미지로 내보낸 뒤/u],
    ["novel.epub", /책에서 필요한 그림을 PNG 이미지로 저장한 뒤/u],
    ["deck.pptx", /슬라이드마다 PNG 이미지로 내보낸 뒤/u],
  ] as const)("%s는 형식에 맞는 말로 PNG 이미지를 만들어 가져오라고 안내한다", (fileName, guidance) => {
    const { view } = chooseOnPhone(fileName);
    expect(view.getByText("가져오기 차단")).toBeTruthy();
    expect(view.getByText(guidance)).toBeTruthy();
  });

  it("차단일 때 꺼진 단추는 채우지 않아, 채운 강조는 '파일 선택' 하나뿐이다", () => {
    const { view } = chooseOnPhone("episode.psb");
    const blocked = view.getByRole("button", { name: "편집기에서 가져오기" });
    expect(blocked.hasAttribute("disabled")).toBe(true);
    expect(blocked.classList.contains("bg-accent")).toBe(false);
    expect(view.getByLabelText("파일 선택").closest("label")?.classList.contains("bg-accent")).toBe(true);
  });

  it("영어 화면의 변환·손실 칸은 대문자로 시작한다", () => {
    useI18n.getState().setLang("en");
    for (const [fileName, reason] of [
      ["episode.psb", "This format is not imported on this screen"],
      ["clip.mp4", "Video files are not imported here"],
      ["bgm.mp3", "Sound files are not imported on this screen"],
    ] as const) {
      const { view } = chooseOnPhone(fileName);
      expect(view.getByText(reason, { exact: true })).toBeTruthy();
      cleanup();
    }
  });

  it.each(["set.glb", "set.gltf", "hero.vrm", "prop.obj"])("%s는 실제로 그 형식을 여는 정밀 3D 모델링으로 안내한다", (fileName) => {
    const { view } = chooseOnPhone(fileName);
    expect(view.getByText("가져오기 차단")).toBeTruthy();
    expect(view.getByText(/정밀 3D 모델링/u).textContent).toMatch(/3D 파일 가져오기/u);
  });

  it("편집기로 넘길 길이 없는 형식은 모두 차단으로 보이고 안내가 붙는다", () => {
    const deadEnds = STUDIO_IMPORT_FORMATS.filter((format) => (
      format !== "toonstudio" && format !== "unknown" && studioImportHandoffTargetForFormat(format) === null
    ));
    expect(deadEnds.length).toBeGreaterThan(0);
    for (const format of deadEnds) {
      const { view } = chooseOnPhone(`sample.${format}`);
      const summary = view.container.querySelector("article");
      expect(summary?.textContent, format).toContain("가져오기 차단");
      expect(summary?.textContent, format).not.toContain("알려진 손실 없음");
      if (!["mp4", "webm"].includes(format)) {
        expect(summary?.querySelector(".text-warning"), format).not.toBeNull();
      }
      expect(view.getByRole("button", { name: "편집기에서 가져오기" }).hasAttribute("disabled"), format).toBe(true);
      cleanup();
    }
  });

  it("영어 CLIP은 손실과 원본 별도 보관을 알리고 명시적으로 누른 뒤에만 변환기로 넘긴다", async () => {
    useI18n.getState().setLang("en");
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(IPHONE_UA);
    Object.defineProperty(window.navigator, "maxTouchPoints", { configurable: true, get: () => 5 });
    const view = render(
      <MemoryRouter initialEntries={["/studio/import"]}>
        <Routes>
          <Route path="/studio/import" element={<StudioImportIntake locale="en" />} />
          <Route path="/studio/canvas" element={<StudioCanvasLocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );
    const clip = new File(["original"], "episode.clip");
    fireEvent.change(view.getByLabelText("Choose file"), { target: { files: [clip] } });
    const summary = view.container.querySelector("article");
    expect(summary?.textContent).toContain("Review conversion");
    expect(summary?.textContent).not.toContain("Import blocked");
    expect(summary?.textContent).not.toMatch(/[ㄱ-ㆎ가-힣]/u);
    expect(summary?.textContent).toContain("Textured stroke editing · some blend modes · 3D/material/keyframe editing · original file retention");
    expect(view.getByText("Convert CLIP layers to editable Studio elements. Review what is lost before importing. Keep the original .clip file separately because it is not stored in the project.")).toBeTruthy();
    expect(view.queryByLabelText("편집기 주소")).toBeNull();
    const continueButton = view.getByRole("button", { name: "Import in editor" });
    expect(continueButton.hasAttribute("disabled")).toBe(false);

    fireEvent.click(continueButton);
    const editorHref = await view.findByLabelText("편집기 주소");
    const token = new URL(editorHref.textContent ?? "", "https://toonstudio.test").searchParams.get(STUDIO_IMPORT_HANDOFF_QUERY_KEY);
    expect(token).toBeTruthy();
    const handoff = consumeStudioImportHandoff(token ?? "");
    expect(handoff?.target).toBe("interchange");
    expect(handoff?.file).toBe(clip);
    expect(consumeStudioImportHandoff(token ?? "")).toBeNull();
  });

  it("영어 화면에서도 지원하지 않는 형식은 차단하고 안내에 한글이 남지 않는다", () => {
    useI18n.getState().setLang("en");
    for (const fileName of ["episode.psb", "book.pdf", "set.glb", "clip.mp4"]) {
      const { view } = chooseOnPhone(fileName);
      const summary = view.container.querySelector("article");
      expect(summary?.textContent, fileName).toContain("Import blocked");
      expect(summary?.textContent, fileName).not.toContain("Review conversion");
      expect(summary?.textContent, fileName).not.toMatch(/[ㄱ-ㆎ가-힣]/u);
      expect(view.getByRole("button", { name: "Import in editor" }).hasAttribute("disabled"), fileName).toBe(true);
      cleanup();
    }
  });

  it("데스크톱에서도 같은 형식을 고르면 같은 차단과 안내가 보인다", () => {
    const view = render(
      <MemoryRouter initialEntries={["/studio/import"]}>
        <StudioImportIntake locale="ko" />
      </MemoryRouter>,
    );
    const input = view.getByLabelText("파일 선택") as HTMLInputElement;
    expect(input.getAttribute("accept")).not.toMatch(/psb|mp4|glb/iu);
    fireEvent.change(input, { target: { files: [new File(["original"], "episode.psb")] } });
    expect(view.getByText("가져오기 차단")).toBeTruthy();
    expect(view.getByText(/PSD로 저장한 사본을 가져오세요/u)).toBeTruthy();
  });
});

describe("여러 쪽짜리 CLIP 작품", () => {
  const choose = (...names: readonly string[]) => {
    const files = names.map((name) => new File(["x"], name));
    const view = render(
      <MemoryRouter initialEntries={["/studio/import"]}>
        <Routes>
          <Route path="/studio/import" element={<StudioImportIntake locale="ko" />} />
          <Route path="/studio/canvas" element={<StudioCanvasLocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );
    const input = view.getByLabelText("파일 선택") as HTMLInputElement;
    expect(input.multiple).toBe(true);
    fireEvent.change(input, { target: { files } });
    return { view, files };
  };

  it("작품 파일과 페이지 파일을 함께 편집기로 넘긴다", async () => {
    const { view, files } = choose("page0002.clip", "page0001.clip", "책.cmc");
    expect(view.getByText("책.cmc")).toBeTruthy();
    expect(view.getByText("외 2개")).toBeTruthy();
    expect(view.container.querySelector("article")?.textContent).toContain("페이지 순서");
    fireEvent.click(view.getByRole("button", { name: "편집기에서 가져오기" }));
    const editorHref = await view.findByLabelText("편집기 주소");
    const token = new URL(editorHref.textContent ?? "", "https://toonstudio.test").searchParams.get(STUDIO_IMPORT_HANDOFF_QUERY_KEY);
    const handoff = consumeStudioImportHandoff(token ?? "");
    expect(handoff).toMatchObject({ target: "interchange", companions: [files[0], files[1]] });
    expect(handoff?.file).toBe(files[2]);
  });

  it("페이지 파일만 여럿 골라도 함께 넘긴다", () => {
    const { view } = choose("a.clip", "b.clip");
    expect(view.getByText("a.clip")).toBeTruthy();
    expect(view.getByText("외 1개")).toBeTruthy();
    expect(view.getByRole("button", { name: "편집기에서 가져오기" }).hasAttribute("disabled")).toBe(false);
  });

  it("작품 파일만 고르면 페이지 파일도 고르라고 안내한다", () => {
    const { view } = choose("책.cmc");
    expect(view.getByText("가져오기 차단")).toBeTruthy();
    expect(view.getByText("페이지 파일(.clip)을 고르지 않음")).toBeTruthy();
    expect(view.getByText("같은 폴더의 .clip 파일을 모두 .cmc와 함께 골라 주세요.")).toBeTruthy();
    expect(view.getByRole("button", { name: "편집기에서 가져오기" }).hasAttribute("disabled")).toBe(true);
  });

  it("다른 형식은 한 번에 하나만 받는다", () => {
    const { view } = choose("a.png", "b.png");
    expect(view.getByRole("alert").textContent).toContain("한 번에 파일 하나만 가져와요");
    expect(view.container.querySelector("article")).toBeNull();
    // 앞서 고른 파일이 남아 있으면 무엇을 가져오는지 헷갈린다.
    const input = view.getByLabelText("파일 선택");
    fireEvent.change(input, { target: { files: [new File(["x"], "앞선 그림.png")] } });
    expect(view.getByText("앞선 그림.png")).toBeTruthy();
    expect(view.queryByText(/^외 \d+개$/u)).toBeNull();
    fireEvent.change(input, { target: { files: [new File(["x"], "a.png"), new File(["x"], "b.png")] } });
    expect(view.container.querySelector("article")).toBeNull();
  });
});

describe("StudioImportIntake 파일 선택창 형식", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    // jsdom에는 maxTouchPoints가 없어 직접 정의했다면 지운다.
    Reflect.deleteProperty(window.navigator, "maxTouchPoints");
  });

  function renderIntakeInput() {
    const view = render(
      <MemoryRouter initialEntries={["/studio/import"]}>
        <StudioImportIntake locale="ko" />
      </MemoryRouter>,
    );
    return view.getByLabelText("파일 선택") as HTMLInputElement;
  }

  it("데스크톱 선택창은 실제로 가져오는 형식을 보여 준다", () => {
    const accept = renderIntakeInput().getAttribute("accept") ?? "";
    for (const format of [".toonstudio", ".toonproject.zip", ".json", ".psd", ".ora", ".cbz", ".clip", ".cmc", ".abr", "image/*"]) {
      expect(accept.split(",")).toContain(format);
    }
  });

  it.each([
    ["iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15", 5],
    ["iPadOS", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15", 5],
    ["Android", "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36", 5],
  ] as const)("%s 선택창은 미등록 확장자(.toonstudio)도 고를 수 있게 accept를 비운다", (_device, userAgent, touchPoints) => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(userAgent);
    Object.defineProperty(window.navigator, "maxTouchPoints", { configurable: true, get: () => touchPoints });
    expect(renderIntakeInput().hasAttribute("accept")).toBe(false);
  });

  it("\"파일 선택\"은 키보드로 초점을 받는 실제 파일 입력이다", () => {
    const input = renderIntakeInput();
    expect(input.type).toBe("file");
    expect(input.tabIndex).toBe(0);
    input.focus();
    expect(document.activeElement).toBe(input);
  });
});

describe("StudioImportIntake open failure recovery", () => {
  it("preserves existing saved projects, disables repeat restore on the failed file, and exposes recovery open paths", async () => {
    const existing = createStudioProject(window.localStorage, {
      title: "보존할 기존 웹툰",
      kind: "webtoon",
      templateId: "webtoon-vertical",
    });

    const view = render(
      <MemoryRouter initialEntries={["/studio/import"]}>
        <StudioImportIntake locale="ko" />
      </MemoryRouter>,
    );

    const input = view.container.querySelector('input[type="file"]') as HTMLInputElement;
    const corruptPackage = new File(["not-a-valid-zip"], "broken-future.toonstudio", {
      type: "application/vnd.toonstudio.project+zip",
    });
    fireEvent.change(input, { target: { files: [corruptPackage] } });

    const restoreButton = view.getByRole("button", { name: /프로젝트 복원/u }) as HTMLButtonElement;
    expect(restoreButton.disabled).toBe(false);
    fireEvent.click(restoreButton);

    const alert = await waitFor(() => view.getByRole("alert"));
    expect(alert.textContent).toContain("기존에 저장된 내 작업과 원고는 변경되지 않았어요");
    expect(restoreButton.disabled).toBe(true);
    expect(view.getByRole("button", { name: /다른 호환 파일 선택/u })).toBeTruthy();
    expect(view.getByRole("link", { name: /내 작업 열기/u }).getAttribute("href")).toBe("/studio");
    expect(view.getByRole("link", { name: /새 작품 시작/u }).getAttribute("href")).toBe("/studio/new");

    fireEvent.change(input, { target: { files: [] } });
    expect(view.getByRole("alert")).toBe(alert);
    expect(restoreButton.disabled).toBe(true);
    fireEvent.change(input, { target: { files: [new File(["original"], "scan.ora")] } });
    expect(view.queryByRole("alert")).toBeNull();
    expect((view.getByRole("button", { name: "편집기에서 가져오기" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(input, { target: { files: [new File(["original"], "scan.psd")] } });
    expect(view.getByText("레이어 · 그룹 · 마스크 · 호환되는 텍스트", { exact: true })).toBeTruthy();
    expect(view.getByText("지원하지 않는 스마트 필터 · 일부 혼합 모드", { exact: true })).toBeTruthy();
    expect(view.getByText("원본 파일은 가져오기 기록과 연결돼요.", { exact: true })).toBeTruthy();

    const afterProjects = readStudioProjectLibrary(window.localStorage).projects;
    expect(afterProjects).toHaveLength(1);
    expect(afterProjects[0]?.id).toBe(existing.id);
    expect(afterProjects[0]?.title).toBe("보존할 기존 웹툰");
  });
});

function FixtureDraftEditor({ onInterchange }: { onInterchange: (event: ChangeEvent<HTMLInputElement>) => void }) {
  const location = useLocation();
  const route = resolveStudioRoute(location);
  if (route.kind !== "editor") return null;
  const canonical = resolveStudioRouterCanonicalHref(route, location.search);
  if (canonical !== `${location.pathname}${location.search}`) return <Navigate to={canonical} replace />;
  return <StudioImportHandoffHost
    workspaceReady
    brushPackImporting={false}
    collaborationDocumentLocked={false}
    interchangeImportBusy={false}
    projectArchiveBusy={false}
    psdImportBusy={false}
    onImage={vi.fn()}
    onBrushPack={vi.fn()}
    onInterchange={onInterchange}
    onProjectJson={vi.fn()}
    onPsd={vi.fn()}
  />;
}

it("현재 원고가 안전할 때만 검토 화면으로 이동하고 파일을 확인 후 한 번 전달한다", async () => {
  let receive: (params: LaunchParamsLike) => void | Promise<void> = () => undefined;
  const setConsumer = vi.fn((consumer: typeof receive) => { receive = consumer; });
  const previousPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  window.history.replaceState(null, "", "/studio/canvas");
  vi.stubGlobal("launchQueue", { setConsumer });
  const file = new File(["original"], "from-device.ora");
  const getFile = vi.fn(async () => file);
  const readUnsupported = vi.fn(async () => new File([], "legacy.toon"));
  const openFile = vi.fn((event: ChangeEvent<HTMLInputElement>) => {
    const workspace = parseStudioWorkspaceRoute(window.location);
    if (!workspace.valid) throw new Error("Studio draft route was not valid.");
    const workId = studioDocumentPersistenceWorkId({ ...workspace, remixId: workspace.remixSourceWorkId });
    window.localStorage.setItem(studioAutosaveKey({ workId }), event.target.files?.[0]?.name ?? "");
  });
  const currentDraftKey = studioAutosaveKey({ userId: null, workId: null });
  window.localStorage.setItem(currentDraftKey, "existing clean canvas");
  let safe = false;
  let unregister: () => void = () => undefined;

  try {
    const view = render(
      <StrictMode>
        <BrowserRouter>
          <Routes>
            <Route path="/studio/canvas" element={<p>기존 원고</p>} />
            <Route path="/studio/import" element={<StudioImportIntake locale="ko" />} />
            <Route path="/studio/draft/:draftId" element={<FixtureDraftEditor onInterchange={openFile} />} />
          </Routes>
          <StudioPwaFileOpenNotice />
        </BrowserRouter>
      </StrictMode>,
    );
    expect(setConsumer).toHaveBeenCalledOnce();
    await act(async () => receive({ files: [
      { name: file.name, getFile },
      { name: "legacy.toon", getFile: readUnsupported },
    ] }));
    expect(getFile).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "파일 검토" }));
    expect(view.queryByText("운영체제에서 받은 파일", { selector: "h3" })).toBeNull();

    unregister = registerStudioUpdateSafetySource("intake-test", () => (
      safe ? { safe } : { safe, reason: "unsaved-work" }
    ));
    fireEvent.click(view.getByRole("button", { name: "파일 검토" }));
    expect(view.queryByText("운영체제에서 받은 파일", { selector: "h3" })).toBeNull();
    expect(getFile).not.toHaveBeenCalled();
    safe = true;
    fireEvent.click(view.getByRole("button", { name: "파일 검토" }));
    expect(view.getByText("운영체제에서 받은 파일", { selector: "h3" })).toBeTruthy();
    expect(view.getByText("legacy.toon")).toBeTruthy();
    const filePicker = view.getByLabelText("파일 선택").closest("label");
    expect(filePicker?.classList.contains("bg-accent")).toBe(true);
    expect(getFile).not.toHaveBeenCalled();
    expect(readUnsupported).not.toHaveBeenCalled();

    fireEvent.click(view.getByRole("button", { name: "파일 검토" }));
    const proceed = await view.findByRole("button", { name: "새 작업으로 열기" });
    expect(view.getByText("레이어 · 그룹 · 기본 혼합 모드", { exact: true })).toBeTruthy();
    expect(filePicker?.classList.contains("bg-accent")).toBe(false);
    expect(filePicker?.classList.contains("border-line-strong")).toBe(true);
    expect(proceed.classList.contains("bg-accent")).toBe(true);
    expect(document.activeElement?.tagName).toBe("ARTICLE");
    expect(getFile).toHaveBeenCalledOnce();
    fireEvent.click(view.getByRole("button", { name: "닫기" }));
    fireEvent.click(proceed);
    await waitFor(() => expect(openFile).toHaveBeenCalledOnce());
    expect(openFile.mock.calls[0]?.[0].target.files?.[0]).toBe(file);
    expect(window.location.pathname).toMatch(/^\/studio\/draft\//u);
    expect(window.localStorage.getItem(currentDraftKey)).toBe("existing clean canvas");
    expect(readUnsupported).not.toHaveBeenCalled();
  } finally {
    unregister();
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", previousPath);
  }
});

it("일반 페이지에 도착한 파일은 이름만 알리고 Studio에서 파일을 다시 선택하게 한다", async () => {
  vi.resetModules();
  const [{ StudioPwaFileOpenNotice: Notice }, { getStudioPwaInboxFiles }] = await Promise.all([
    import("./StudioPwaFileOpenNotice"),
    import("./studio-pwa-file-inbox"),
  ]);
  let receive: (params: LaunchParamsLike) => void | Promise<void> = () => undefined;
  const setConsumer = vi.fn((consumer: typeof receive) => { receive = consumer; });
  const previousPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  window.history.replaceState(null, "", "/library");
  vi.stubGlobal("launchQueue", { setConsumer });
  const getFile = vi.fn(async () => new File(["original"], "from-library.psd"));

  try {
    const view = render(<BrowserRouter><Notice /></BrowserRouter>);
    await act(async () => receive({ files: [{ name: "from-library.psd", getFile }] }));
    expect(view.getByRole("status").textContent).toContain("from-library.psd");
    expect(view.getByRole("link", { name: "Studio에서 파일 선택" }).getAttribute("href")).toBe("/studio/import");
    expect(view.queryByRole("button", { name: "파일 검토" })).toBeNull();
    const receipt = getStudioPwaInboxFiles()[0];
    expect(receipt?.kind).toBe("manual");
    expect(receipt).not.toHaveProperty("file");
    expect(window.location.pathname).toBe("/library");
    expect(getFile).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "닫기" }));
    expect(getStudioPwaInboxFiles()).toHaveLength(0);
  } finally {
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", previousPath);
  }
});

it("검토하거나 읽는 동안 파일 수신 기한이 지나면 이름과 열기 동작을 제거한다", async () => {
  vi.resetModules();
  const [{ StudioImportIntake: Intake }, { StudioPwaFileOpenNotice: Notice }] = await Promise.all([
    import("./StudioImportIntake"), import("./StudioPwaFileOpenNotice"),
  ]);
  vi.useFakeTimers();
  const reviewTtl = 5 * 60 * 1000;
  let receive: (params: LaunchParamsLike) => void | Promise<void> = () => undefined;
  vi.stubGlobal("launchQueue", { setConsumer: (consumer: typeof receive) => { receive = consumer; } });
  const previousPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  window.history.replaceState(null, "", "/studio/import");

  try {
    const view = render(<BrowserRouter><Intake locale="ko" /><Notice /></BrowserRouter>);
    const file = new File(["original"], "reviewed.ora");
    await act(async () => receive({ files: [{ name: file.name, getFile: async () => file }] }));
    fireEvent.click(view.getByRole("button", { name: "파일 검토" }));
    await act(async () => undefined);
    expect(view.getByText(file.name, { exact: true })).toBeTruthy();
    expect(view.getByRole("button", { name: "새 작업으로 열기" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(reviewTtl));
    expect(view.queryByText(file.name, { exact: true })).toBeNull();
    expect(view.queryByRole("button", { name: "새 작업으로 열기" })).toBeNull();
    expect(view.getByRole("alert").textContent).toContain("파일을 다시 선택해 주세요");
    expect(document.activeElement).toBe(view.getByLabelText("파일 선택"));

    const lateFile = new File(["original"], "late.ora");
    const late = Promise.withResolvers<File>();
    await act(async () => receive({ files: [{ name: lateFile.name, getFile: () => late.promise }] }));
    fireEvent.click(view.getByRole("button", { name: "파일 검토" }));
    expect(view.getByRole("button", { name: "읽는 중…" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(reviewTtl));
    expect(view.queryByRole("button", { name: "읽는 중…" })).toBeNull();
    expect(view.getByRole("alert").textContent).toContain("파일을 다시 선택해 주세요");
    await act(async () => late.resolve(lateFile));
    expect(view.queryByText(lateFile.name, { exact: true })).toBeNull();
    expect(view.queryByRole("button", { name: "새 작업으로 열기" })).toBeNull();
  } finally {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", previousPath);
  }
});

it("파일 검토에서 원래 원고 주소로 한 번만 돌아가고 계정이 바뀌면 복귀를 폐기한다", async () => {
  vi.resetModules();
  const [{ StudioImportIntake: Intake }, { StudioPwaFileOpenNotice: Notice }, safety, auth] = await Promise.all([
    import("./StudioImportIntake"),
    import("./StudioPwaFileOpenNotice"),
    import("../studio-update-safety"),
    import("@/domains/auth/public/session/auth-session-state"),
  ]);
  const previousPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const canvasPath = "/studio/canvas?panel=blue%2Bpaper#current-cut";
  window.history.replaceState(null, "", canvasPath);
  let receive: (params: LaunchParamsLike) => void | Promise<void> = () => undefined;
  vi.stubGlobal("launchQueue", { setConsumer: (consumer: typeof receive) => { receive = consumer; } });
  const unregister = safety.registerStudioUpdateSafetySource("return-receipt-test", () => ({ safe: true }));
  const path = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;

  try {
    vi.useFakeTimers();
    const view = render(
      <BrowserRouter>
        <Routes>
          <Route path="/studio/canvas" element={<h1>원래 원고</h1>} />
          <Route path="/studio/import" element={<Intake locale="ko" />} />
        </Routes>
        <Notice />
      </BrowserRouter>,
    );
    const deliver = async (name: string) => act(async () => receive({
      files: [{ name, getFile: async () => new File(["original"], name) }],
    }));
    const backToCanvas = () => view.queryByRole("button", { name: "원고로 돌아가기" });
    const openReceipt = () => fireEvent.click(view.getByRole("button", { name: "파일 검토" }));

    await deliver("return-fixture.ora");
    openReceipt();
    expect(path()).toBe("/studio/import");
    expect(window.history.state.usr).toEqual({ studioPwaReturn: expect.stringMatching(/^[\da-f-]{36}$/u) });
    const returnAction = backToCanvas();
    expect(returnAction).toBeTruthy();
    act(() => vi.advanceTimersByTime(5 * 60 * 1000));
    expect(view.queryByText("return-fixture.ora")).toBeNull();
    expect(backToCanvas()).toBe(returnAction);
    vi.useRealTimers();

    fireEvent.click(view.getByRole("button", { name: "원고로 돌아가기" }));
    await waitFor(() => expect(path()).toBe(canvasPath));
    window.history.forward();
    await waitFor(() => expect(path()).toBe("/studio/import"));
    expect(backToCanvas()).toBeNull();

    window.history.back();
    await waitFor(() => expect(path()).toBe(canvasPath));
    await deliver("new-epoch-fixture.ora");
    openReceipt();
    expect(backToCanvas()).toBeTruthy();
    act(() => {
      auth.emitSession({ user: { id: "different-return-account" }, token: null });
      auth.emitSession(null);
    });
    expect(backToCanvas()).toBeNull();
  } finally {
    unregister();
    cleanup();
    auth.emitSession(null);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", previousPath);
  }
});
