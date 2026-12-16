// @vitest-environment jsdom

import { poserTestHost, type PoserTestPorts } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CharacterProjectError } from "../project/character-project-format";
import { fixtureDocument } from "../project/character-project.test-fixture";

import { CHARACTER_PROJECT_FILE_I18N_EN, CHARACTER_PROJECT_FILE_I18N_KO } from "./character-project-file-i18n";
import { CharacterShaperProjectFileActions, CharacterShaperProjectFileStatus } from "./CharacterSculptProjectFileActions";
import {
  forgetCharacterProjectFileSessionForTests,
  useCharacterProjectFile,
  withCharacterProjectFileLock,
  type UseCharacterProjectFileInput,
} from "./use-character-project-file";

import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";
import type { CharacterProjectOpenPlan } from "../project/character-project-decode";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

const lazy = vi.hoisted(() => ({
  build: vi.fn(),
  open: vi.fn(),
  restore: vi.fn(),
}));

vi.mock("../project/character-project-save", () => ({ buildCharacterProjectFile: lazy.build }));
vi.mock("../project/character-project-open", () => ({ openCharacterProjectFile: lazy.open }));
vi.mock("../project/character-project-restore", () => ({ restoreCharacterProject: lazy.restore }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function host(overrides: PoserTestPorts = {}): StudioVrmPoserHost {
  return poserTestHost({ activeModelId: "model-1", status: "ready", vrm: {}, ...overrides });
}

function controller(overrides: Partial<UseCharacterProjectFileInput["controller"]> = {}): UseCharacterProjectFileInput["controller"] {
  return {
    authoring: { hydrated: true, snapshot: { document: { documentId: "doc-1" } } } as unknown as UseCharacterProjectFileInput["controller"]["authoring"],
    binding: { previewEntryId: null, cancelPreview: vi.fn() } as unknown as UseCharacterProjectFileInput["controller"]["binding"],
    hostRuntime: { pending: false, error: null, retry: vi.fn(), unsupported: [] },
    presets: [],
    importPresets: vi.fn(async () => 0),
    ...overrides,
  };
}

function Harness(props: UseCharacterProjectFileInput & { readonly showBubble?: boolean }) {
  const control = useCharacterProjectFile(props);
  return (
    <div>
      <CharacterShaperProjectFileActions control={control} />
      <CharacterShaperProjectFileStatus control={control} showBubble={props.showBubble ?? false} />
      <output data-testid="project-lock">{control.busyReason ?? ""}</output>
    </div>
  );
}

function authoringFor(documentId: string): UseCharacterProjectFileInput["controller"]["authoring"] {
  return { hydrated: true, snapshot: { document: { documentId } } } as unknown as UseCharacterProjectFileInput["controller"]["authoring"];
}

function fakeHandle(name: string) {
  const write = vi.fn(async (_blob: Blob) => undefined);
  return { kind: "file" as const, name, write, createWritable: vi.fn(async () => ({ write, close: vi.fn(async () => undefined) })) };
}

const BUILT = Object.freeze({ bytes: new Uint8Array(10), manifest: {}, fileName: "polybot.toonchar.zip", notes: [] });

function plan(projectId = "project-ui-0001"): CharacterProjectOpenPlan {
  return {
    origin: "character-project",
    manifest: {
      kind: "toonstudio.character-project", schemaVersion: 1, projectId, displayName: "폴리봇",
      createdAt: "2026-12-01T00:00:00.000Z", savedAt: "2026-12-01T00:00:00.000Z",
      generator: { app: "toonstudio-web", surface: "character-shaper", build: null },
      model: {
        name: "폴리봇", mediaType: "model/vrm", sha256: "a".repeat(64), bytes: 2_000_000, storage: "embedded", referenceReason: null,
        source: { kind: "library" }, sourceModelId: "model-1", sourceDocumentId: "doc-1",
        license: { authority: "verified", receipt: null, unknownReason: null, badge: "재배포 제한", summary: "VRM 0.x 이용 조건", details: [], licenseUrl: null, bundledNotice: null, redistribution: { decision: "unknown", reasons: [] } },
      },
      entries: [
        { role: "model", path: "model/character.vrm", mediaType: "model/vrm", bytes: 2_000_000, sha256: "a".repeat(64) },
        { role: "surface-ink", path: "state/surface-ink.json", mediaType: "application/json", bytes: 10, sha256: "b".repeat(64) },
      ],
    },
    model: { kind: "embedded", bytes: new Uint8Array([1]), fileName: "character.vrm" },
    license: { authority: "verified", receipt: null, unknownReason: null, badge: "재배포 제한", summary: "VRM 0.x 이용 조건", details: [], licenseUrl: null, bundledNotice: null, redistribution: { decision: "unknown", reasons: [] } },
    licenseSource: "model",
    avatarForge: null, documentV3: null, surfaceInk: null, groom: null, surfacePaint: null, presets: null, thumbnail: null,
    issues: [{ code: "entry-hash-mismatch", role: "surface-ink", path: "state/surface-ink.json", message: "3D 펜선 파일(state/surface-ink.json)의 SHA-256이 설명 파일과 달라요.", detail: null }],
  };
}

const saveButton = () => screen.getByRole("button", { name: /프로젝트 파일로 저장/u });
const openButton = () => screen.getByRole("button", { name: /프로젝트 파일 열기/u });
const liveStatus = () => document.querySelector<HTMLElement>("[data-character-project-file-live='status']");
const liveAlert = () => document.querySelector<HTMLElement>("[data-character-project-file-live='alert']");
const lockReason = () => screen.getByTestId("project-lock").textContent ?? "";
const pickProject = (name = "polybot.toonchar.zip") =>
  fireEvent.change(screen.getByLabelText("열 캐릭터 프로젝트 파일 선택"), { target: { files: [new File(["zip"], name)] } });

beforeEach(() => {
  forgetCharacterProjectFileSessionForTests();
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:project"), revokeObjectURL: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  lazy.build.mockReset();
  lazy.open.mockReset();
  lazy.restore.mockReset();
  Reflect.deleteProperty(window, "showSaveFilePicker");
});

describe("CharacterShaperProjectFileActions", () => {
  it("labels both actions and explains why saving is unavailable", () => {
    render(<Harness h={host({ status: "loading", vrm: null })} controller={controller()} />);
    expect(saveButton()).toHaveProperty("disabled", true);
    expect(openButton()).toHaveProperty("disabled", false);
    expect(screen.getByText("모델을 불러온 뒤 저장할 수 있어요.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "프로젝트 파일" })).toBeTruthy();
  });

  it("disables both buttons while saving, then announces the result", async () => {
    const build = deferred<unknown>();
    lazy.build.mockReturnValue(build.promise);
    render(<Harness h={host()} controller={controller()} />);
    fireEvent.click(saveButton());
    await waitFor(() => expect(lazy.build).toHaveBeenCalledTimes(1));
    expect(saveButton()).toHaveProperty("disabled", true);
    expect(openButton()).toHaveProperty("disabled", true);
    expect(screen.getByRole("region", { name: "프로젝트 파일" }).getAttribute("aria-busy")).toBe("true");
    expect(liveStatus()?.textContent).toMatch(/중이에요/u);
    await act(async () => {
      build.resolve({ bytes: new Uint8Array(1_500_000), manifest: {}, fileName: "polybot.toonchar.zip", notes: [{ code: "license-personal", message: "본인 기기 사이에서 옮기는 용도로만 쓰세요." }] });
    });
    await waitFor(() => expect(liveStatus()?.textContent).toMatch(/프로젝트 파일을 내려받았어요 · polybot\.toonchar\.zip · 1\.50 MB/u));
    expect(liveStatus()?.textContent).toContain("본인 기기 사이에서 옮기는 용도로만 쓰세요.");
    expect(liveAlert()?.textContent).toBe("");
    expect(saveButton()).toHaveProperty("disabled", false);
  });

  it("announces a save failure with its reason in an alert", async () => {
    lazy.build.mockRejectedValue(new CharacterProjectError("save-failed", "프로젝트 파일 항목이 크기 한도를 넘었어요.", "model/a.vrm: 300000000 bytes"));
    render(<Harness h={host()} controller={controller()} />);
    fireEvent.click(saveButton());
    await waitFor(() => expect(liveAlert()?.textContent).toMatch(/프로젝트 파일을 저장하지 못했어요: 프로젝트 파일 항목이 크기 한도를 넘었어요\./u));
    expect(liveAlert()?.textContent).toContain("원인: model/a.vrm: 300000000 bytes");
    expect(within(screen.getByRole("region", { name: "프로젝트 파일" })).getByText(/저장하지 못했어요/u)).toBeTruthy();
  });

  it("saves in place through File System Access and reuses the handle for the next save", async () => {
    const write = vi.fn(async () => undefined);
    const handle = { kind: "file", name: "hero.toonchar.zip", createWritable: vi.fn(async () => ({ write, close: vi.fn(async () => undefined) })) };
    const picker = vi.fn(async () => handle);
    Object.assign(window, { showSaveFilePicker: picker });
    lazy.build.mockResolvedValue({ bytes: new Uint8Array(10), manifest: {}, fileName: "polybot.toonchar.zip", notes: [] });
    render(<Harness h={host()} controller={controller()} />);
    fireEvent.click(saveButton());
    await waitFor(() => expect(liveStatus()?.textContent).toMatch(/프로젝트 파일을 저장했어요 · hero\.toonchar\.zip/u));
    fireEvent.click(saveButton());
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    expect(picker).toHaveBeenCalledTimes(1);
    expect(lazy.build.mock.calls[1]?.[0]).toMatchObject({ projectId: lazy.build.mock.calls[0]?.[0].projectId });
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });

  it("validates first, shows a review with the issues, and opens only after confirmation", async () => {
    lazy.open.mockResolvedValue(plan());
    const report = deferred<unknown>();
    lazy.restore.mockReturnValue(report.promise);
    const onBeforeOpen = vi.fn();
    const workbench = controller();
    render(<Harness h={host()} controller={workbench} onBeforeOpen={onBeforeOpen} />);
    const input = screen.getByLabelText("열 캐릭터 프로젝트 파일 선택");
    fireEvent.change(input, { target: { files: [new File(["zip"], "polybot.toonchar.zip")] } });
    const review = await screen.findByRole("group", { name: "열 프로젝트" });
    // 「열기」 버튼이 잠긴 동안 사라진 초점을 검토 영역으로 옮긴다.
    await waitFor(() => expect(document.activeElement).toBe(review));
    expect(within(review).getByText("폴리봇")).toBeTruthy();
    expect(within(review).getByText(/SHA-256이 설명 파일과 달라요/u)).toBeTruthy();
    expect(within(review).getByText(/재배포 허락이 확인되지 않은 모델/u)).toBeTruthy();
    expect(within(review).getByText(/실행 취소 한 번으로/u)).toBeTruthy();
    expect(lazy.restore).not.toHaveBeenCalled();
    fireEvent.click(within(review).getByRole("button", { name: "이 프로젝트 열기" }));
    await waitFor(() => expect(lazy.restore).toHaveBeenCalledTimes(1));
    expect(onBeforeOpen).toHaveBeenCalledTimes(1);
    expect(workbench.binding.cancelPreview).toHaveBeenCalledTimes(1);
    expect(openButton()).toHaveProperty("disabled", true);
    // 복원 중에는 버튼이 잠겨 있으므로 초점은 이 영역에 머문다.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("region", { name: "프로젝트 파일" })));
    expect(liveStatus()?.textContent).toMatch(/모델을 설치하는 중이에요/u);
    await act(async () => {
      report.resolve({ modelId: "model-9", restored: ["model"], issues: [], notes: [], documentUndoable: true });
    });
    await waitFor(() => expect(liveStatus()?.textContent).toMatch(/프로젝트를 열었어요 · 폴리봇/u));
    expect(liveStatus()?.textContent).toContain("실행 취소 한 번으로 저작 문서 복원을 되돌릴 수 있어요.");
  });

  it("returns focus to the open button when the review is dismissed", async () => {
    lazy.open.mockResolvedValue(plan());
    render(<Harness h={host()} controller={controller()} />);
    fireEvent.change(screen.getByLabelText("열 캐릭터 프로젝트 파일 선택"), { target: { files: [new File(["zip"], "polybot.toonchar.zip")] } });
    const review = await screen.findByRole("group", { name: "열 프로젝트" });
    fireEvent.click(within(review).getByRole("button", { name: "열지 않기" }));
    await waitFor(() => expect(document.activeElement).toBe(openButton()));
    expect(screen.queryByRole("group", { name: "열 프로젝트" })).toBeNull();
    expect(lazy.restore).not.toHaveBeenCalled();
  });

  it("announces why a file cannot be opened", async () => {
    lazy.open.mockRejectedValue(new CharacterProjectError("schema-newer", "이 프로젝트 파일은 더 새 툰스튜디오(형식 v2)에서 만들었어요."));
    render(<Harness h={host()} controller={controller()} showBubble />);
    fireEvent.change(screen.getByLabelText("열 캐릭터 프로젝트 파일 선택"), { target: { files: [new File(["zip"], "future.toonchar.zip")] } });
    await waitFor(() => expect(liveAlert()?.textContent).toMatch(/프로젝트 파일을 열지 못했어요: 이 프로젝트 파일은 더 새 툰스튜디오\(형식 v2\)/u));
    expect(document.querySelector("[data-character-project-file-bubble]")?.textContent).toMatch(/열지 못했어요/u);
    expect(lazy.restore).not.toHaveBeenCalled();
  });

  it("blocks opening while a work cut paint session owns the model", () => {
    render(<Harness h={host({ cutPaintSession: {} as StudioVrmPoserHost["cutPaintSession"] })} controller={controller()} />);
    expect(openButton()).toHaveProperty("disabled", true);
  });
});

describe("project file save target", () => {
  it("asks for a new file when another character on the same model is saved", async () => {
    const hero = fakeHandle("hero.toonchar.zip");
    const villain = fakeHandle("villain.toonchar.zip");
    const picker = vi.fn().mockResolvedValueOnce(hero).mockResolvedValueOnce(villain);
    Object.assign(window, { showSaveFilePicker: picker });
    lazy.build.mockResolvedValue(BUILT);
    const view = render(<Harness h={host()} controller={controller({ authoring: authoringFor("character:hero") })} />);
    fireEvent.click(saveButton());
    await waitFor(() => expect(liveStatus()?.textContent).toMatch(/저장했어요 · hero\.toonchar\.zip/u));
    // 같은 모델의 다른 저장 캐릭터를 고르면 모델 ID는 그대로이고 저작 문서만 바뀐다.
    view.rerender(<Harness h={host()} controller={controller({ authoring: authoringFor("character:villain") })} />);
    fireEvent.click(saveButton());
    await waitFor(() => expect(liveStatus()?.textContent).toMatch(/저장했어요 · villain\.toonchar\.zip/u));
    expect(picker).toHaveBeenCalledTimes(2);
    expect(hero.write).toHaveBeenCalledTimes(1);
    expect(villain.write).toHaveBeenCalledTimes(1);
    expect(lazy.build.mock.calls[1]?.[0].projectId).not.toBe(lazy.build.mock.calls[0]?.[0].projectId);
    // 첫 캐릭터로 돌아가 저장하면 그 파일에 묻지 않고 다시 쓴다.
    view.rerender(<Harness h={host()} controller={controller({ authoring: authoringFor("character:hero") })} />);
    fireEvent.click(saveButton());
    await waitFor(() => expect(hero.write).toHaveBeenCalledTimes(2));
    expect(picker).toHaveBeenCalledTimes(2);
  });

  it("does not write into an earlier save's file after opening a copy of that project", async () => {
    const original = fakeHandle("hero.toonchar.zip");
    const copy = fakeHandle("hero-copy.toonchar.zip");
    const picker = vi.fn().mockResolvedValueOnce(original).mockResolvedValueOnce(copy);
    Object.assign(window, { showSaveFilePicker: picker });
    lazy.build.mockResolvedValue(BUILT);
    render(<Harness h={host()} controller={controller()} />);
    fireEvent.click(saveButton());
    await waitFor(() => expect(original.write).toHaveBeenCalledTimes(1));
    const projectId = String(lazy.build.mock.calls[0]?.[0].projectId);
    lazy.open.mockResolvedValue(plan(projectId));
    lazy.restore.mockResolvedValue({ modelId: "model-1", documentId: "doc-1", restored: ["model"], issues: [], notes: [], documentUndoable: false });
    pickProject("hero-copy.toonchar.zip");
    fireEvent.click(await screen.findByRole("button", { name: "이 프로젝트 열기" }));
    await waitFor(() => expect(liveStatus()?.textContent).toMatch(/프로젝트를 열었어요/u));
    fireEvent.click(saveButton());
    await waitFor(() => expect(copy.write).toHaveBeenCalledTimes(1));
    expect(picker).toHaveBeenCalledTimes(2);
    expect(picker.mock.calls[1]?.[0]).toMatchObject({ suggestedName: "hero-copy.toonchar.zip" });
    expect(original.write).toHaveBeenCalledTimes(1);
    expect(lazy.build.mock.calls[1]?.[0].projectId).toBe(projectId);
  });

  it("keeps a restored copy and the original character on separate files even though they share a project ID", async () => {
    // 선택 창은 미리 채운 이름으로 새 핸들을 돌려준다(사용자가 그대로 확인한 것처럼).
    const handles: ReturnType<typeof fakeHandle>[] = [];
    const picker = vi.fn(async (options: { suggestedName: string }) => {
      const handle = fakeHandle(options.suggestedName);
      handles.push(handle);
      return handle;
    });
    Object.assign(window, { showSaveFilePicker: picker });
    lazy.build.mockResolvedValue({ ...BUILT, fileName: "alice.toonchar.zip" });
    const writesTo = (name: string) => handles.filter((handle) => handle.name === name).reduce((sum, handle) => sum + handle.write.mock.calls.length, 0);
    const view = render(<Harness h={host({ libraryEntries: [{ id: "model-1", name: "alice" }] })} controller={controller({ authoring: authoringFor("character:alice") })} />);
    fireEvent.click(saveButton());
    await waitFor(() => expect(writesTo("alice.toonchar.zip")).toBe(1));
    // Alice 파일의 사본을 열면 선택이 풀려 모델 기본 문서로 복원된다(같은 projectId, 다른 캐릭터).
    lazy.open.mockResolvedValue(plan(String(lazy.build.mock.calls[0]?.[0].projectId)));
    lazy.restore.mockResolvedValue({ modelId: "model-1", documentId: "character-shaper:model-1", restored: ["model"], issues: [], notes: [], documentUndoable: false });
    pickProject("alice-copy.toonchar.zip");
    fireEvent.click(await screen.findByRole("button", { name: "이 프로젝트 열기" }));
    await waitFor(() => expect(liveStatus()?.textContent).toMatch(/프로젝트를 열었어요/u));
    // Alice로 돌아가 저장하면 Alice 파일에 쓴다.
    view.rerender(<Harness h={host({ libraryEntries: [{ id: "model-1", name: "alice" }] })} controller={controller({ authoring: authoringFor("character:alice") })} />);
    fireEvent.click(saveButton());
    await waitFor(() => expect(writesTo("alice.toonchar.zip")).toBe(2));
    // 복원한 사본(모델 기본 문서)을 저장하면 Alice 파일에 쓰지 않고 선택 창을 다시 띄운다.
    const pickerCallsBefore = picker.mock.calls.length;
    view.rerender(<Harness h={host({ libraryEntries: [{ id: "model-1", name: "alice" }] })} controller={controller({ authoring: authoringFor("character-shaper:model-1") })} />);
    fireEvent.click(saveButton());
    await waitFor(() => expect(writesTo("alice-copy.toonchar.zip")).toBe(1));
    expect(picker.mock.calls.length).toBe(pickerCallsBefore + 1);
    expect(writesTo("alice.toonchar.zip")).toBe(2);
  });
});

describe("project file tasks lock character switching", () => {
  it("exposes a lock reason while saving and while opening, and none while reviewing", async () => {
    const build = deferred<unknown>();
    lazy.build.mockReturnValue(build.promise);
    render(<Harness h={host()} controller={controller()} />);
    expect(lockReason()).toBe("");
    fireEvent.click(saveButton());
    await waitFor(() => expect(lockReason()).toMatch(/저장하는 중/u));
    await act(async () => { build.resolve(BUILT); });
    await waitFor(() => expect(lockReason()).toBe(""));
    lazy.open.mockResolvedValue(plan());
    const report = deferred<unknown>();
    lazy.restore.mockReturnValue(report.promise);
    pickProject();
    const review = await screen.findByRole("group", { name: "열 프로젝트" });
    expect(lockReason()).toBe("");
    fireEvent.click(within(review).getByRole("button", { name: "이 프로젝트 열기" }));
    await waitFor(() => expect(lockReason()).toMatch(/여는 중/u));
    await act(async () => { report.resolve({ modelId: "model-1", documentId: "doc-1", restored: ["model"], issues: [], notes: [], documentUndoable: false }); });
    await waitFor(() => expect(lockReason()).toBe(""));
  });

  it("takes the paint runtime, capture and model identity when save is pressed", async () => {
    const clickRuntime = { kind: "click-time-runtime" };
    const clickCapture = { kind: "click-time-capture" };
    const h = host({ texturePaintRuntimeRef: { current: clickRuntime }, captureRef: { current: clickCapture } });
    // 선택 창이 열려 있는 동안 런타임 ref가 바뀌어도 누른 순간의 값을 쓴다.
    Object.assign(window, { showSaveFilePicker: vi.fn(async () => {
      h.texturePaintRuntimeRef = poserTestHost({ texturePaintRuntimeRef: { current: { kind: "later-runtime" } } }).texturePaintRuntimeRef;
      return fakeHandle("hero.toonchar.zip");
    }) });
    const build = deferred<unknown>();
    lazy.build.mockReturnValue(build.promise);
    const view = render(<Harness h={h} controller={controller()} />);
    fireEvent.click(saveButton());
    await waitFor(() => expect(lazy.build).toHaveBeenCalledTimes(1));
    const input = lazy.build.mock.calls[0]?.[0] as { sources: unknown; isCurrent: () => boolean };
    expect(input.sources).toEqual({ paintRuntime: clickRuntime, capture: clickCapture });
    expect(input.isCurrent()).toBe(true);
    view.rerender(<Harness h={poserTestHost({ ...h, vrm: {} })} controller={controller()} />);
    expect(input.isCurrent()).toBe(false);
    await act(async () => { build.reject(new CharacterProjectError("target-changed", "저장하는 동안 캐릭터나 모델이 바뀌어 저장을 멈췄어요.")); });
  });
});

describe("project file save after choosing a file", () => {
  it("offers no plain cancel after a fresh picker choice and keeps that file for the next save when building fails", async () => {
    const handle = fakeHandle("hero.toonchar.zip");
    const picker = vi.fn(async () => handle);
    Object.assign(window, { showSaveFilePicker: picker });
    const build = deferred<unknown>();
    lazy.build.mockReturnValueOnce(build.promise);
    render(<Harness h={host()} controller={controller()} />);
    fireEvent.click(saveButton());
    await waitFor(() => expect(lazy.build).toHaveBeenCalledTimes(1));
    // Chromium은 「바꾸기」를 확인하는 즉시 고른 파일을 비운다. 여기서 「작업 취소」는 원본을 지켜 주지 못한다.
    expect(screen.queryByRole("button", { name: "작업 취소" })).toBeNull();
    await act(async () => { build.reject(new CharacterProjectError("save-failed", "프로젝트 파일 항목이 크기 한도를 넘었어요.")); });
    await waitFor(() => expect(liveAlert()?.textContent).toContain("고른 파일이 비어 있을 수 있어요"));
    expect(liveAlert()?.textContent).toContain("「프로젝트 파일로 저장」을 다시 누르면 같은 파일에 저장해요");
    lazy.build.mockResolvedValueOnce(BUILT);
    fireEvent.click(saveButton());
    await waitFor(() => expect(handle.write).toHaveBeenCalledTimes(1));
    expect(picker).toHaveBeenCalledTimes(1);
    expect(lazy.build.mock.calls[1]?.[0].projectId).toBe(lazy.build.mock.calls[0]?.[0].projectId);
  });

  it("lets a save to the remembered file be cancelled while building, but not while writing", async () => {
    const writing = deferred<undefined>();
    const handle = fakeHandle("hero.toonchar.zip");
    Object.assign(window, { showSaveFilePicker: vi.fn(async () => handle) });
    lazy.build.mockResolvedValueOnce(BUILT);
    render(<Harness h={host()} controller={controller()} />);
    fireEvent.click(saveButton());
    await waitFor(() => expect(liveStatus()?.textContent).toMatch(/저장했어요/u));
    const build = deferred<unknown>();
    lazy.build.mockReturnValueOnce(build.promise);
    fireEvent.click(saveButton());
    await waitFor(() => expect(lazy.build).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button", { name: "작업 취소" }));
    await act(async () => { build.reject(new CharacterProjectError("aborted", "프로젝트 파일 만들기를 취소했어요.")); });
    await waitFor(() => expect(liveStatus()?.textContent).toBe("저장을 취소했어요."));
    expect(handle.write).toHaveBeenCalledTimes(1);
    lazy.build.mockResolvedValueOnce(BUILT);
    handle.write.mockImplementationOnce(() => writing.promise);
    fireEvent.click(saveButton());
    await waitFor(() => expect(liveStatus()?.textContent).toMatch(/파일에 쓰는 중이에요/u));
    expect(screen.queryByRole("button", { name: "작업 취소" })).toBeNull();
    await act(async () => { writing.resolve(undefined); });
    await waitFor(() => expect(liveStatus()?.textContent).toMatch(/저장했어요/u));
  });
});

describe("project file open recovery and review", () => {
  it("puts the previous character selection back when the open fails", async () => {
    lazy.open.mockResolvedValue(plan());
    lazy.restore.mockRejectedValue(new CharacterProjectError("model-unresolved", "이 기기에서 같은 모델을 찾지 못해 열 수 없어요.", "폴리봇"));
    const undo = vi.fn();
    const onBeforeOpen = vi.fn(() => undo);
    render(<Harness h={host()} controller={controller()} onBeforeOpen={onBeforeOpen} />);
    pickProject();
    fireEvent.click(await screen.findByRole("button", { name: "이 프로젝트 열기" }));
    await waitFor(() => expect(liveAlert()?.textContent).toMatch(/열지 못했어요/u));
    expect(onBeforeOpen).toHaveBeenCalledTimes(1);
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("cancels the review and frees the decoded file when its sheet goes away", async () => {
    lazy.open.mockResolvedValue({ ...plan(), thumbnail: new Uint8Array([0x89, 0x50]) });
    function Sheet(props: UseCharacterProjectFileInput) {
      const control = useCharacterProjectFile(props);
      const [open, setOpen] = useState(true);
      return (
        <div>
          <button type="button" onClick={() => setOpen(false)}>시트 닫기</button>
          {open ? <CharacterShaperProjectFileActions control={control} /> : null}
          <CharacterShaperProjectFileStatus control={control} showBubble={!open} />
        </div>
      );
    }
    render(<Sheet h={host()} controller={controller()} />);
    pickProject();
    await screen.findByRole("group", { name: "열 프로젝트" });
    fireEvent.click(screen.getByRole("button", { name: "시트 닫기" }));
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:project"));
    expect(document.querySelector("[data-character-project-file-bubble]")).toBeNull();
    expect(liveStatus()?.textContent).toBe("");
  });

  it("labels terms that only the file states as unverified and keeps the personal-use warning", async () => {
    const claimed = { ...plan().license, badge: "이용 조건 확인", summary: "CC0 1.0 · 누구나 재배포 가능", redistribution: { decision: "allow" as const, reasons: [] } };
    lazy.open.mockResolvedValue({ ...plan(), license: claimed, licenseSource: "manifest" });
    render(<Harness h={host()} controller={controller()} />);
    pickProject();
    const review = await screen.findByRole("group", { name: "열 프로젝트" });
    expect(within(review).getByText(/파일에 적힌 정보\(확인 안 됨\)/u)).toBeTruthy();
    expect(within(review).getByText(/재배포 허락이 확인되지 않은 모델/u)).toBeTruthy();
  });

  it("lists 3D pen strokes from the authoring document and shows a damaged side file only as a note", async () => {
    const informational = { code: "entry-hash-mismatch" as const, role: "surface-ink" as const, path: "state/surface-ink.json",
      message: "3D 펜선 파일(state/surface-ink.json)의 SHA-256이 설명 파일과 달라요. 복원은 저작 문서에서 해요.", detail: null, informational: true };
    lazy.open.mockResolvedValue({ ...plan(), documentV3: fixtureDocument(), surfaceInk: null, issues: [informational] });
    lazy.restore.mockResolvedValue({ modelId: "model-1", documentId: "doc-1", restored: ["model", "character-document-v3", "surface-ink"], issues: [informational], notes: [], documentUndoable: true });
    render(<Harness h={host()} controller={controller()} />);
    pickProject();
    const review = await screen.findByRole("group", { name: "열 프로젝트" });
    const inkRow = within(review).getByText("3D 펜선").closest("li");
    expect(inkRow?.textContent).toContain("복원");
    expect(inkRow?.textContent).not.toContain("건너뜀");
    expect(within(review).queryByText("확인이 필요한 항목")).toBeNull();
    expect(within(review).getByText("참고")).toBeTruthy();
    fireEvent.click(within(review).getByRole("button", { name: "이 프로젝트 열기" }));
    await waitFor(() => expect(liveStatus()?.textContent).toMatch(/^프로젝트를 열었어요 · 폴리봇 /u));
    expect(liveStatus()?.textContent).not.toMatch(/확인할 항목/u);
  });
});

describe("project file busy lock for the shaper binding", () => {
  it("folds the lock into the shaper binding and blocks undo while a task runs", () => {
    const undo = vi.fn();
    const redo = vi.fn();
    const binding = { busyReason: null, history: { canUndo: true, canRedo: true, recentLabels: [], length: 2 }, undo, redo } as unknown as CharacterShaperBinding;
    expect(withCharacterProjectFileLock(binding, null)).toBe(binding);
    const locked = withCharacterProjectFileLock(binding, "프로젝트 파일을 여는 중이에요.");
    expect(locked).toMatchObject({ busyReason: "프로젝트 파일을 여는 중이에요.", modelSwitchLockReason: "프로젝트 파일을 여는 중이에요.", history: { canUndo: false, canRedo: false } });
    locked.undo();
    locked.redo();
    expect(undo).not.toHaveBeenCalled();
    expect(redo).not.toHaveBeenCalled();
  });
});

describe("character project file copy", () => {
  it("keeps ko and en keys identical", () => {
    expect(Object.keys(CHARACTER_PROJECT_FILE_I18N_EN).sort()).toEqual(Object.keys(CHARACTER_PROJECT_FILE_I18N_KO).sort());
  });

  it("writes Korean user copy in the 해요체 style", () => {
    const sentences = Object.values(CHARACTER_PROJECT_FILE_I18N_KO).filter((value) => /[.요]$/u.test(value));
    expect(sentences.length).toBeGreaterThan(10);
    for (const value of Object.values(CHARACTER_PROJECT_FILE_I18N_KO)) expect(value).not.toMatch(/(습니다|합니다|됩니다)/u);
  });
});
