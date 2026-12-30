import { STUDIO_CANVAS_MAX_HEIGHT } from "@toonstudio/contracts/studio-authoring-geometry";
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createLayerGroup } from "../layer/layers";
import type { PageState } from "../project/page-state";
import type { StudioBackground3DInsertResult } from "../scene-3d/studio-3d-insert-contract";
import type { StudioBg3dCutCopy } from "../workspace/shared-3d-insert-contract";
import type { El } from "../studio-element-model";
import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import { stageFramingAspectRatio } from "./studio-bg3d-camera-composition";
import { studioBg3dFramingOutput } from "./studio-bg3d-shot-aspect-authoring";
import { createHost, geometryPort } from "./studio-bg3d-assistant-test-host";
import { listStudioBg3dCutTargets } from "./studio-bg3d-cut-targets";
import { planStudioBg3dCutCopy } from "./studio-bg3d-panel-copy";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";

vi.mock("./StudioBg3dEditorViewport", () => ({
  StudioBg3dEditorViewport: () => <div data-testid="mock-scene-viewport" />,
}));
afterEach(cleanup);

const png = "data:image/png;base64,Y29sb3I=";
const bundleId = "portrait";
const scene = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
const capture: StudioBackground3DInsertResult = {
  kind: "separated", width: 540, height: 960, bg3dScene: scene, perspectiveGuides: [],
  compositePngDataUrl: png, layers: [{ role: "color", pngDataUrl: png, width: 540, height: 960 }],
  sharedStageMutation: { kind: "background-only" },
};
const frame = (id: string, y: number, fields: Partial<Extract<El, {type: "frame"}>> = {}): El => ({
  id, type: "frame", x: 24, y, width: 672, height: 400, ...fields,
});
function makePage(): PageState {
  return { id: "page", bg: "#fff", bgGrad: null, canvasW: 720, canvasH: 1280,
    groups: [createLayerGroup("g", "장면")],
    elements: [
      frame("original", 24),
      { type: "image", id: "backdrop", src: png, rotation: 0, x: 24, y: 24, width: 672, height: 400,
        groupId: "g", bg3dLtRole: "main-line", bg3dLtBundleId: bundleId, bg3dLtRenderMode: "combined", bg3dScene: scene },
      frame("other", 448, { width: 300, height: 800 }),
    ],
  };
}

function preview(page: PageState, frameId: string | null, patch: Partial<StudioBackground3DInsertResult> = {}) {
  return planStudioBg3dCutCopy(page, "backdrop", { ...capture, cutCopy: { source: { page, bundleId }, frameId }, ...patch });
}

describe("장면 복사 대상", () => {
  it("현재 컷과 빈 컷을 구분하고 원래 장면·프레임·페이지 크기를 유지한다", async () => {
    const page = makePage();
    const original = structuredClone(page);
    expect(listStudioBg3dCutTargets({ page, bundleId })?.targets).toEqual([
      { frame: page.elements[2], number: 2, width: 300, height: 800 },
    ]);
    const plan = await preview(page, "other");
    expect(plan?.elements).toBe(page.elements);
    expect(plan?.groups).toBe(page.groups);
    expect(plan?.canvasH).toBe(page.canvasH);
    expect(plan?.insertion).toEqual({ cut: page.elements[2], at: 3, bindToCut: true });
    expect(plan?.render).not.toHaveProperty("cutCopy");
    expect(await preview(page, "original")).toBeNull();
    expect(await preview(page, "missing")).toBeNull();
    expect(await preview(page, "")).toBeNull();
    expect(page).toEqual(original);
  });

  it.each([
    ["잠긴 컷", frame("other", 448, { locked: true })],
    ["숨긴 컷", frame("other", 448, { hidden: true })],
    ["잠긴 폴더", frame("other", 448, { groupId: "frozen" })],
    ["원고를 벗어난 컷", frame("other", 1200)],
    ["크기가 없는 컷", frame("other", 448, { height: 0 })],
  ] as const)("%s에는 넣지 않는다", async (_, target) => {
    const page = makePage();
    page.groups?.push({ ...createLayerGroup("frozen", "잠금"), locked: true });
    page.elements[2] = target;
    expect(await preview(page, "other")).toBeNull();
    expect(listStudioBg3dCutTargets({ page, bundleId })?.targets).toHaveLength(0);
  });

  it.each([
    { x: 50, y: 550 }, { x: 40, y: 120, frameClipId: "other", hidden: true },
    { x: 0, y: 430, noClip: true, hidden: true },
  ])("현재 보이지 않는 그림과 컷 밖에 걸친 그림도 보존한다", async fields => {
    const page = makePage();
    page.elements.push({ id: "ink", type: "image", src: png, rotation: 0, width: 100, height: 180, ...fields });
    expect(await preview(page, "other")).toBeNull();
  });

  it("잠긴 원본·중복 식별자·혼합 폴더·묶음 교체 뒤에는 다른 컷에도 복사하지 않는다", async () => {
    for (const change of [{ locked: true }, { id: "original" }, { bg3dLtBundleId: "wrong" }, { src: "bg3d-lt-artifact:broken" }]) {
      const page = makePage();
      Object.assign(page.elements[1], change);
      expect(await preview(page, null)).toBeNull();
    }
    const page = makePage();
    page.elements.push(frame("mixed", 900, { groupId: "g" }));
    expect(await preview(page, null)).toBeNull();
  });

  it("연결 해제·인물 교체·분리된 이미지·다른 페이지는 원본 갱신으로 처리하지 않는다", async () => {
    const page = makePage();
    expect(await preview(page, null, { sharedStageMutation: { kind: "unlink" } })).toBeNull();
    expect(await preview(page, null, { sharedStageMutation: { kind: "relink" } })).toBeNull();
    expect(await preview(page, null, { materialization: { kind: "detached-editable-composite" } })).toBeNull();
    expect(await preview(page, null, { cutCopy: { source: { page: makePage(), bundleId }, frameId: null } })).toBeNull();
    expect(await preview(page, null, { linkedCharacterCapture: {
      kind: "full-fidelity-linked-vrm-capture", elementIds: ["other"], stagePlacements: [],
    } })).toBeNull();
  });
});

it("복사 검사기를 불러오지 못해도 선택한 컷을 잃거나 원본에 대신 적용하지 않는다", async () => {
  const source = { page: makePage(), bundleId };
  const copy = { source, frameId: "other" };
  const host = {
    ...createHost({ operation: "update", primitives: [{ id: "model" }] }),
    sceneBaseDocument: scene, cutTeamDocument: false, copySource: source, cutCopy: copy,
    setCutCopy: vi.fn(), insertCutCopy: vi.fn(),
  };
  vi.doMock("./studio-bg3d-cut-targets", () => { throw new Error("검사기 오프라인"); });
  try {
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    fireEvent.click(within(screen.getByRole("navigation", { name: "장면 제작 단계" }))
      .getByRole("button", { name: "4. 작화 적용" }));
    expect(await screen.findByText("장면을 넣을 컷 목록을 불러오지 못했어요.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "넣을 컷을 다시 선택" })).toHaveProperty("disabled", true);
    expect(host.setCutCopy).not.toHaveBeenCalled();
    expect(host.handleInsert).not.toHaveBeenCalled();
    expect(host.insertCutCopy).not.toHaveBeenCalled();
  } finally {
    vi.doUnmock("./studio-bg3d-cut-targets");
  }
  fireEvent.click(screen.getByRole("button", { name: "컷 다시 확인" }));
  const target = await screen.findByRole("combobox", { name: "장면을 넣을 곳" });
  expect(target).toHaveProperty("value", "frame:other");
  expect(host.insertCutCopy).not.toHaveBeenCalled();
});

async function workshop(originalRatio: number | null = 1, page = makePage()) {
  const output = studioBg3dFramingOutput(scene.output, originalRatio);
  if (!output) throw new Error("원본 장면의 삽입 비율 오류");
  const h = {
    ...createHost({ operation: "update", primitives: [{ id: "model" }] }),
    sceneBaseDocument: { ...scene, output },
    cutTeamDocument: false, copySource: { page, bundleId }, cutCopy: null as StudioBg3dCutCopy | null,
    setCutCopy: (choice: StudioBg3dCutCopy | null) => { h.cutCopy = choice; },
    get ltExportAspectRatio(): number | null { return stageFramingAspectRatio(this); },
    insertCutCopy: vi.fn(),
  };
  const view = () => <StudioBg3dSceneAssistantWorkspace h={h} onOpenProfessional={vi.fn()} />;
  const { rerender } = render(view());
  const finish = () => fireEvent.click(within(screen.getByRole("navigation", { name: "장면 제작 단계" }))
    .getByRole("button", { name: "4. 작화 적용" }));
  finish();
  await screen.findByRole("combobox", { name: "장면을 넣을 곳" });
  const picker = () => screen.getByRole("combobox", { name: "장면을 넣을 곳" });
  const choose = (value: string) => {
    fireEvent.change(picker(), { target: { value } });
    rerender(view());
  };
  return { h, page, choose, picker, refresh: () => rerender(view()) };
}

it("다른 컷의 비율로 구도를 잡으면 같은 비율에 다시 맞추라고 하지 않고 인물 위치를 유지한다", async () => {
  const { h, choose, refresh } = await workshop(16 / 9);
  let view = scene.camera;
  const updateCameraLens: typeof h.updateCameraLens = update => {
    view = { ...view, ...update({ ...view }) };
    return true;
  };
  Object.assign(h, {
    ...geometryPort("lead"), customModels: [{ id: "lead", modelId: "actor", name: "민아" }],
    genericModelClassifications: new Map([["actor", "character"]]), updateCameraLens,
    viewportApiRef: { current: { readFramingState: () => ({ view, viewportAspect: 300 / 800 }) } },
  });
  choose("frame:other");
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  click("고른 컷 비율로 미리 보기");
  refresh();
  click("3. 구도 잡기");
  click("민아 전신 담기");
  const left = () => within(screen.getByRole("group", { name: "구도 속 인물 위치" })).getByRole("button", { name: "왼쪽" });
  fireEvent.click(left());
  expect(screen.queryByRole("button", { name: "이 비율에 다시 맞추기" })).toBeNull();
  expect(h.sceneBaseDocument.output.exportAspectRatio).toBe(16 / 9);
  expect(h.ltExportAspectRatio).toBe(300 / 800);
  click("인물 전신 맞추기");
  expect(left().getAttribute("aria-pressed")).toBe("true");
});

it("기본값은 현재 컷이고 다른 컷을 고른 뒤에만 복사한다", async () => {
  const { h, page, picker, choose, refresh } = await workshop();
  expect(picker()).toHaveProperty("value", "current");
  fireEvent.click(screen.getByRole("button", { name: "현재 컷에 다시 적용" }));
  expect(h.handleInsert).toHaveBeenCalledTimes(1);
  choose("frame:other");
  expect(h.updateLtExportAspectRatio).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "고른 컷 비율로 미리 보기" }));
  refresh();
  expect(h.ltExportAspectRatio).toBe(300 / 800);
  expect(h.updateLtExportAspectRatio).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "2번째 컷에 추가" }));
  expect(h.insertCutCopy).toHaveBeenCalledWith({ source: { page, bundleId }, frameId: "other", previewAspectRatio: 300 / 800 });
  choose("next");
  expect(h.ltExportAspectRatio).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: "다음 컷에 추가" }));
  expect(h.insertCutCopy).toHaveBeenLastCalledWith({ source: { page, bundleId }, frameId: null });
  expect(h.handleInsert).toHaveBeenCalledTimes(1);
});

it("목적지를 잃어도 현재 컷을 명시적으로 다시 고르기 전에는 적용하지 않는다", async () => {
  const { h, picker, choose, refresh } = await workshop();
  choose("frame:other");
  h.copySource = { page: makePage(), bundleId };
  refresh();
  expect(picker()).toHaveProperty("value", "stale");
  const blocked = screen.getByRole("button", { name: "넣을 컷을 다시 선택" });
  expect(blocked).toHaveProperty("disabled", true);
  fireEvent.click(blocked);
  h.cutTeamDocument = true;
  refresh();
  expect(picker()).toHaveProperty("value", "stale");
  expect(h.insertCutCopy).not.toHaveBeenCalled();
  expect(h.handleInsert).not.toHaveBeenCalled();
  choose("current");
  expect(screen.queryByRole("combobox", { name: "장면을 넣을 곳" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "현재 컷에 다시 적용" }));
  expect(h.handleInsert).toHaveBeenCalledTimes(1);
});

it.each([null, 16 / 9])("빈 컷 미리보기와 화면 맞춤은 원본 비율 %s과 실행 취소 이력을 바꾸지 않는다", async initial => {
  const { h, choose, refresh } = await workshop(initial);
  const aspect = () => screen.getByRole("combobox", { name: "삽입 비율" });
  const original = h.sceneBaseDocument.output;
  choose("frame:other");
  fireEvent.change(aspect(), { target: { value: "cut" } });
  refresh();
  expect(aspect()).toHaveProperty("value", "cut");
  expect(studioBg3dFramingOutput(original, h.cutCopy?.previewAspectRatio)?.exportAspectRatio).toBe(300 / 800);
  choose("current");
  expect(h.ltExportAspectRatio).toBe(initial);
  expect(aspect()).toHaveProperty("value", initial === null ? "viewport" : "16-9");
  choose("frame:other");
  fireEvent.click(screen.getByRole("button", { name: "고른 컷 비율로 미리 보기" }));
  refresh();
  fireEvent.change(aspect(), { target: { value: "viewport" } });
  refresh();
  expect(h.ltExportAspectRatio).toBeNull();
  expect(studioBg3dFramingOutput(original, h.cutCopy?.previewAspectRatio)).not.toHaveProperty("exportAspectRatio");
  choose("current");
  fireEvent.click(screen.getByRole("button", { name: "현재 컷에 다시 적용" }));
  expect(h.handleInsert).toHaveBeenCalledOnce();
  expect(h.insertCutCopy).not.toHaveBeenCalled();
  expect(h.sceneBaseDocument.output).toBe(original);
  expect(h.ltExportAspectRatio).toBe(initial);
  expect(h.updateLtExportAspectRatio).not.toHaveBeenCalled();
});

it.each([
  { sharedCharacterCaptureElementIds: ["new-actor"] },
  { sharedStageMutationKind: "unlink", primitives: [], mayApplyEmptySharedStageMutation: true },
  { sharedStageMutationKind: "relink" },
  { sharedStageMutationKind: "connect" },
] as const)("인물 연결 변경 시 복제만 막고 원본에 자동으로 적용하지 않는다 %o", async change => {
  const { h, choose, picker, refresh } = await workshop();
  choose("frame:other");
  fireEvent.click(screen.getByRole("button", { name: "고른 컷 비율로 미리 보기" }));
  Object.assign(h, change);
  refresh();
  expect(screen.getByText(/원고 인물 연결이 바뀌었어요/u)).toBeTruthy();
  expect(picker()).toHaveProperty("value", "stale");
  expect(within(picker()).getByRole("option", { name: "다음 컷 만들기" })).toHaveProperty("disabled", true);
  const blocked = screen.getByRole("button", { name: "넣을 컷을 다시 선택" });
  expect(blocked).toHaveProperty("disabled", true);
  fireEvent.click(blocked);
  expect(h.handleInsert).not.toHaveBeenCalled();
  expect(h.insertCutCopy).not.toHaveBeenCalled();
  choose("current");
  expect(h.ltExportAspectRatio).toBe(1);
  expect(picker()).toHaveProperty("value", "current");
  expect(picker()).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "현재 컷에 다시 적용" }));
  expect(h.handleInsert).toHaveBeenCalledOnce();
  expect(h.insertCutCopy).not.toHaveBeenCalled();
});

it("클릭 직전 원고 인물이 바뀌면 재렌더를 기다리는 동안에도 촬영을 시작하지 않는다", async () => {
  const { h, choose } = await workshop();
  choose("next");
  const add = screen.getByRole("button", { name: "다음 컷에 추가" });
  h.sharedCharacterCaptureElementIds = ["late"];
  fireEvent.click(add);
  expect(h.insertCutCopy).not.toHaveBeenCalled();
  expect(h.handleInsert).not.toHaveBeenCalled();
});

it("새 컷으로 높이 한도를 넘을 때는 촬영하지 않고 같은 원고의 빈 컷은 계속 고를 수 있다", async () => {
  const limit = STUDIO_CANVAS_MAX_HEIGHT;
  const original = makePage();
  const page = { ...original, canvasH: limit, elements: [
    ...original.elements, frame("bottom", limit - 400),
  ] };
  const { h, choose, picker } = await workshop(1, page);
  choose("next");
  expect(picker()).toHaveProperty("value", "next");
  expect(screen.getByText(/원고 높이 한도/)).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "삽입 비율" })).toHaveProperty("disabled", false);
  const blocked = screen.getByRole("button", { name: "다음 컷에 추가" });
  expect(blocked).toHaveProperty("disabled", true);
  fireEvent.click(blocked);
  expect(h.insertCutCopy).not.toHaveBeenCalled();
  expect(h.handleInsert).not.toHaveBeenCalled();
  choose("frame:other");
  fireEvent.click(screen.getByRole("button", { name: "2번째 컷에 추가" }));
  expect(h.insertCutCopy).toHaveBeenCalledWith({ source: { page, bundleId }, frameId: "other" });
  expect(screen.queryByText(/원고 높이 한도/)).toBeNull();
});
