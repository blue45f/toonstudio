// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { StudioArtworkSelectionContext, type StudioArtworkSelection } from "../../cuttoon-editor/studio-artwork-selection";
import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { CHARACTER_SHAPER_EMPTY_SNAPSHOT } from "./character-binding-defaults";
import { EMPTY_CHARACTER_CAPABILITY_PROFILE } from "./character-sculpt-capability";
import { createEmptyCharacterRecipe } from "./character-sculpt-recipe";
import { CharacterShaperReferenceDrawer } from "./CharacterSculptReferenceDrawer";

import type { CharacterSlotEntry } from "./character-sculpt-contract";
import type { CharacterShaperBinding, CharacterShaperReferenceDrawerProps } from "./character-sculpt-ui-contract";
import type { StudioVrmPhotoPoseHandoff } from "../../vrm/StudioVrmPhotoPoseScanner";

type RenderArtwork = typeof import("../../cuttoon-editor/studio-artwork-prop-source").renderStudioArtworkProp;
type Photo = { handoff?: StudioVrmPhotoPoseHandoff | null; onApply: (payload: { sourceName: string }) => boolean };
const ports = vi.hoisted(() => ({ render: vi.fn<RenderArtwork>(), scanner: vi.fn<(props: Photo) => void>() }));

vi.mock("../../cuttoon-editor/studio-artwork-prop-source", () => ({ renderStudioArtworkProp: ports.render }));
vi.mock("../../vrm/StudioVrmAvatarReferenceRecommendationsPanel", () => ({
  StudioVrmAvatarReferenceRecommendationsPanel: () => <p>별도 프리셋 추천</p>,
}));
vi.mock("./CharacterFaceMatchSection", () => ({ CharacterFaceMatchSection: () => null }));
vi.mock("../../vrm/StudioVrmPhotoPoseScanner", () => ({
  StudioVrmPhotoPoseScanner: (props: Photo) => {
    ports.scanner(props);
    return <>
      <input type="file" aria-label="사진 포즈 파일" />
      <span>{props.handoff?.file.name ?? "사진 대기"}</span>
      <button type="button" onClick={() => props.onApply({ sourceName: props.handoff?.file.name ?? "pose.png" })}>사진 포즈 적용</button>
    </>;
  },
}));

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const { userId, authGeneration } = useApp.getState();
const bitmap = vi.fn(async (_file: File) => ({ width: 77, height: 96, close: vi.fn() }));
const context = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext");

function selected(patch: Partial<StudioArtworkSelection> = {}): StudioArtworkSelection {
  return {
    ownerId: userId, documentKey: "drawing", pageId: "sheet", locked: false,
    elements: [{ type: "image", id: "hero", src: png, x: 0, y: 0, width: 77, height: 96, rotation: 0 }],
    ids: ["hero"], groups: [], hidden: new Set(), pixelOwner: () => "hero",
    pixels: { subpaths: [{ mode: "add", points: [{ x: 0.25, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }], featherPx: 0, invert: false },
    captureValidity: () => () => true,
    rasterContext: () => { throw new Error("원고 전체를 읽으면 안 됩니다."); },
    ...patch,
  };
}

function makeBinding(): CharacterShaperBinding {
  return {
    catalog: { version: 1, slots: [], entries: [] },
    profile: { ...EMPTY_CHARACTER_CAPABILITY_PROFILE, status: "ready", modelId: "lead", irisTintable: true },
    snapshot: CHARACTER_SHAPER_EMPTY_SNAPSHOT,
    recipe: createEmptyCharacterRecipe(), baselineRecipe: createEmptyCharacterRecipe(),
    history: { canUndo: false, canRedo: false, recentLabels: [], length: 0 },
    busyReason: null, handSide: "both", compareActive: false,
    precisionEditor: { owner: {}, canContinue: true, start: () => null },
    evaluate: () => ({ status: "available", reason: null, missing: [] }),
    plan: vi.fn(), commit: vi.fn(), commitPreset: vi.fn(),
    commitEntries: vi.fn((entries: readonly CharacterSlotEntry[]) => ({
      ok: true, applied: entries.map(entry => entry.id), skipped: [], reason: null,
    })),
    clear: vi.fn(), remove: vi.fn(), setHandSide: vi.fn(), undo: vi.fn(), redo: vi.fn(), resetToBaseline: vi.fn(),
    setCompareActive: vi.fn(), commitFaceParams: vi.fn(), commitSemanticMorphs: vi.fn(), commitHairParams: vi.fn(),
    commitColor: vi.fn(), applyGradeRecommend: vi.fn(() => ({ ok: true, reason: null })),
    applyGradePoseFromImage: vi.fn(() => ({ ok: true, reason: null })),
  };
}

function drawer(selection: StudioArtworkSelection | null = selected()) {
  const binding = makeBinding();
  const onClose = vi.fn(), onModeChange = vi.fn(), pose = vi.fn(() => true);
  const h = poserTestHost({
    status: "ready", activeModelId: "lead", vrm: { scene: {} }, handlePhotoPoseApply: pose,
    avatarForgeReferenceInteractionBlocked: () => false,
    wardrobeState: { top: { itemId: "shirt" } },
  });
  const component = (source: StudioArtworkSelection | null, mode: CharacterShaperReferenceDrawerProps["mode"], actor: CharacterShaperBinding) => (
    <StudioArtworkSelectionContext.Provider value={source}>
      <CharacterShaperReferenceDrawer h={h} binding={actor} mode={mode} onClose={onClose} onModeChange={onModeChange} />
    </StudioArtworkSelectionContext.Provider>
  );
  const view = render(component(selection, "reference", binding));
  const update = (source = selection, mode: CharacterShaperReferenceDrawerProps["mode"] = "reference", actor = binding) =>
    view.rerender(component(source, mode, actor));
  return { binding, update, onClose, onModeChange, pose, unmount: view.unmount };
}

// 판독 결과만 합성한다. 팔레트와 설정화 조합은 실제 96px 분석기를 통과시킨다.
function figure() {
  const width = 77, height = 96;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  function paint(x: number, y: number, w: number, h: number, color: number[]) {
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) data.set(color, (row * width + col) * 4);
    }
  }
  paint(33, 8, 10, 12, [60, 50, 45]);
  paint(33, 20, 10, 40, [200, 110, 110]);
  paint(31, 60, 4, 20, [80, 100, 190]);
  paint(39, 60, 4, 20, [80, 100, 190]);
  return { width, height, data };
}

beforeEach(() => {
  vi.clearAllMocks();
  ports.render.mockResolvedValue({ ok: true, dataUrl: png });
  vi.stubGlobal("createImageBitmap", bitmap);
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    configurable: true, value: () => ({ drawImage: vi.fn(), getImageData: figure }),
  });
});

afterEach(() => {
  cleanup();
  if (context) Object.defineProperty(HTMLCanvasElement.prototype, "getContext", context);
  useApp.setState({ userId, authGeneration });
  vi.unstubAllGlobals();
});

function deferred<T>() {
  let resolve: (result: T) => void = () => { throw new Error("판독을 준비하지 않았습니다."); };
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
const openLabel = "원고에서 선택한 그림 사용";
const runLabel = "이 기기에서 색과 조합 추천";
const poseLabel = "이 사진에서 포즈도 읽기";
const button = (name: string) => screen.getByRole("button", { name, exact: true });
const consent = () => screen.getByRole("checkbox", { name: /직접 그렸거나/u });
const palette = () => screen.queryByRole("region", { name: "뽑아낸 팔레트" });

async function openArtwork() {
  fireEvent.click(button(openLabel));
  await screen.findByRole("img", { name: "참고할 원고 선택 영역" });
}
async function analyze() {
  await openArtwork();
  fireEvent.click(consent());
  fireEvent.click(button(runLabel));
}
async function ready() {
  await analyze();
  return screen.findByRole("button", { name: "조합 전체 적용" });
}

describe("참고 도구의 원고 선택", () => {
  it("원고가 없거나 다른 계정·잠긴 원고이면 기존 파일 입력만 남긴다", async () => {
    const { update } = drawer(null);
    for (const source of [null, selected({ ids: [] }), selected({ ownerId: "different" }), selected({ locked: true })]) {
      update(source);
      expect(screen.queryByRole("button", { name: openLabel })).toBeNull();
      expect(button("이미지 고르기")).toBeTruthy();
    }
    const file = new File(["drawing"], "drawing.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("참고 이미지 선택"), { target: { files: [file] } });
    await screen.findByRole("button", { name: "조합 전체 적용" });
    expect(bitmap).toHaveBeenCalledWith(file);
    expect(ports.render).not.toHaveBeenCalled();
  });

  it("선택한 영역만 확인하고 허락한 뒤 헤어·눈·상의, 조합, 사진 포즈에 같은 그림을 쓴다", async () => {
    const selection = selected();
    const { binding, onModeChange, update, pose } = drawer(selection);
    expect(ports.render).not.toHaveBeenCalled();
    await openArtwork();
    expect(ports.render.mock.calls[0][0]).toBe(selection);
    expect(ports.render.mock.calls[0][0].pixels).toBe(selection.pixels);
    expect(ports.render.mock.calls[0][2]()).toBe(true);
    expect(document.activeElement).toBe(consent());
    expect(button(runLabel)).toHaveProperty("disabled", true);
    fireEvent.click(button(runLabel));
    expect(bitmap).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: poseLabel })).toBeNull();
    fireEvent.click(consent());
    fireEvent.click(button(runLabel));
    const all = await screen.findByRole("button", { name: "조합 전체 적용" });
    expect(binding.commitColor).not.toHaveBeenCalled();
    expect(binding.commitEntries).not.toHaveBeenCalled();
    expect(bitmap).toHaveBeenCalledTimes(1);
    const file = bitmap.mock.calls[0][0];
    expect(file).toMatchObject({ type: "image/png", name: "원고 선택.png", size: atob(png.split(",")[1]).length });
    const colors = screen.getByRole("region", { name: "뽑아낸 팔레트" });
    for (const label of ["헤어 색으로", "눈동자 색으로", "상의 색으로"]) {
      fireEvent.click(within(colors).getByRole("button", { name: label }));
    }
    expect(vi.mocked(binding.commitColor).mock.calls.map(([key]) => key)).toEqual(["hairBase", "iris", "top"]);
    expect(new Set(vi.mocked(binding.commitColor).mock.calls.map(([, color]) => color)).size).toBe(1);
    fireEvent.click(all);
    expect(binding.commitEntries).toHaveBeenCalledTimes(1);
    fireEvent.click(button("참고 실루엣으로 프리셋 추천 적용"));
    expect(binding.applyGradeRecommend).toHaveBeenCalledTimes(1);
    fireEvent.click(button(poseLabel));
    expect(onModeChange).toHaveBeenCalledWith("photo");
    update(selection, "photo");
    const scan = ports.scanner.mock.calls.at(-1)?.[0];
    expect(scan?.handoff?.file).toBe(file);
    fireEvent.click(button("사진 포즈 적용"));
    expect(pose).toHaveBeenCalledTimes(1);
    expect(binding.applyGradePoseFromImage).toHaveBeenCalledTimes(1);
    expect(ports.render).toHaveBeenCalledTimes(1);
    expect(bitmap).toHaveBeenCalledTimes(1);
  });

  it.each(["rights", "locked", "budget", "unsupported", "empty", "render"] as const)(
    "렌더러가 %s로 거절하면 이전 입력을 버리고 새 권리 확인부터 다시 시작한다", async reason => {
      const { binding } = drawer();
      await ready();
      fireEvent.click(button("원고 그림 닫기"));
      expect(document.activeElement).toBe(button(openLabel));
      ports.render.mockResolvedValueOnce({ ok: false, reason });
      fireEvent.click(button(openLabel));
      await screen.findByRole("alert");
      expect(document.activeElement).toBe(button("원고 선택 다시 읽기"));
      expect(palette()).toBeNull();
      expect(screen.queryByRole("button", { name: poseLabel })).toBeNull();
      fireEvent.click(button("원고 선택 다시 읽기"));
      await screen.findByRole("img", { name: "참고할 원고 선택 영역" });
      expect(consent()).toHaveProperty("checked", false);
      expect(button(runLabel)).toHaveProperty("disabled", true);
      expect(binding.commitEntries).not.toHaveBeenCalled();
    },
  );

  it.each(["cancel", "file", "close", "unmount", "photo"] as const)(
    "준비 중 %s로 떠나면 늦은 합성 결과가 다음 입력을 덮지 않는다", async action => {
      const late = deferred<Awaited<ReturnType<RenderArtwork>>>();
      ports.render.mockReturnValueOnce(late.promise);
      const { onClose, unmount, update } = drawer();
      fireEvent.click(button(openLabel));
      await waitFor(() => expect(ports.render).toHaveBeenCalledTimes(1));
      const [, signal, valid] = ports.render.mock.calls[0];
      if (action === "cancel") fireEvent.click(button("준비 취소"));
      if (action === "file") {
        const file = new File(["new"], "replacement.png", { type: "image/png" });
        fireEvent.change(screen.getByLabelText("참고 이미지 선택"), { target: { files: [file] } });
        await screen.findByRole("button", { name: "조합 전체 적용" });
      }
      if (action === "close") {
        fireEvent.click(button("참고 도구 닫기"));
        expect(onClose).toHaveBeenCalledTimes(1);
      }
      if (action === "unmount") unmount();
      if (action === "photo") update(undefined, "photo");
      expect(signal.aborted).toBe(true);
      expect(valid()).toBe(false);
      await act(async () => { late.resolve({ ok: true, dataUrl: png }); await late.promise; });
      expect(screen.queryByRole("img", { name: "참고할 원고 선택 영역" })).toBeNull();
      if (action === "file") expect(screen.getByText("replacement.png")).toBeTruthy();
      else expect(bitmap).not.toHaveBeenCalled();
    },
  );

  it("확인 철회 뒤 끝난 디코딩은 비트맵만 해제하고 추천·포즈를 만들지 않는다", async () => {
    const late = deferred<Awaited<ReturnType<typeof bitmap>>>();
    bitmap.mockReturnValueOnce(late.promise);
    drawer();
    await analyze();
    fireEvent.click(consent());
    const close = vi.fn();
    await act(async () => { late.resolve({ width: 77, height: 96, close }); await late.promise; });
    expect(close).toHaveBeenCalledTimes(1);
    expect(palette()).toBeNull();
    expect(screen.queryByRole("button", { name: poseLabel })).toBeNull();
    expect(button(openLabel)).toBeTruthy();
  });

  it("사용을 허락한 같은 그림만 디코딩을 다시 시도하고 합성은 반복하지 않는다", async () => {
    bitmap.mockRejectedValueOnce(new Error("decode"));
    drawer();
    await analyze();
    fireEvent.click(await screen.findByRole("button", { name: "이 이미지 다시 읽기" }));
    await screen.findByRole("button", { name: "조합 전체 적용" });
    expect(bitmap).toHaveBeenCalledTimes(2);
    expect(bitmap.mock.calls[1][0]).toBe(bitmap.mock.calls[0][0]);
    expect(ports.render).toHaveBeenCalledTimes(1);
    expect(consent()).toHaveProperty("checked", true);
  });

  it.each(["ids", "pixels", "page", "document", "layers", "locked", "owner", "model", "account", "generation"] as const)(
    "%s 변경 시 같은 원고 그림이나 캐릭터로 보이더라도 이전 추천과 허락을 버린다", async change => {
      const source = selected();
      const { update, binding } = drawer(source);
      await ready();
      // 이름이 같은 그림과 편집 화면이 단순히 다시 그려진 경우는 계속 쓴다.
      update({ ...source, ids: [...source.ids] }, "reference", { ...binding });
      expect(palette()).not.toBeNull();
      if (change === "ids") update({ ...source, ids: ["other"] });
      if (change === "pixels") update({ ...source, pixels: null });
      if (change === "page") update({ ...source, pageId: "another" });
      if (change === "document") update({ ...source, documentKey: "another" });
      if (change === "layers") update({ ...source, elements: [...source.elements] });
      if (change === "locked") update({ ...source, locked: true });
      if (change === "owner") update(source, "reference", makeBinding());
      if (change === "model") update(source, "reference", { ...binding, profile: { ...binding.profile, modelId: "other" } });
      if (change === "account") act(() => { useApp.setState({ userId: "another" }); });
      if (change === "generation") act(() => { useApp.setState({ authGeneration: authGeneration + 1 }); });
      expect(ports.render.mock.calls[0][1].aborted).toBe(true);
      expect(screen.getByRole("alert").textContent).toContain("바뀌었어요");
      expect(screen.queryByRole("img", { name: "참고할 원고 선택 영역" })).toBeNull();
      expect(palette()).toBeNull();
      expect(screen.queryByRole("button", { name: poseLabel })).toBeNull();
      expect(screen.queryByRole("button", { name: "조합 전체 적용" })).toBeNull();
      expect(binding.commitEntries).not.toHaveBeenCalled();
    },
  );

  it.each(["헤어 색으로", "조합 전체 적용", "참고 실루엣으로 프리셋 추천 적용", poseLabel])(
    "원고가 렌더 사이에 바뀌어도 ‘%s’ 직전에 확인한다", async action => {
      let valid = true;
      const { binding, onModeChange } = drawer(selected({ captureValidity: () => () => valid }));
      await ready();
      const target = button(action);
      valid = false;
      fireEvent.click(target);
      expect(screen.getByRole("alert").textContent).toContain("바뀌었어요");
      expect(binding.commitColor).not.toHaveBeenCalled();
      expect(binding.commitEntries).not.toHaveBeenCalled();
      expect(binding.applyGradeRecommend).not.toHaveBeenCalled();
      expect(onModeChange).not.toHaveBeenCalled();
    },
  );

  it("원고 선택이 바뀌면 사진 도구에 건넨 파일과 지연된 포즈 쓰기를 함께 폐기한다", async () => {
    const source = selected();
    const { update, pose, binding } = drawer(source);
    await ready();
    fireEvent.click(button(poseLabel));
    update(source, "photo");
    const scan = ports.scanner.mock.calls.at(-1)?.[0];
    expect(scan?.handoff?.file).toBe(bitmap.mock.calls[0][0]);
    update({ ...source, pixels: null }, "photo");
    expect(screen.getByText("사진 대기")).toBeTruthy();
    expect(scan?.onApply({ sourceName: "원고 선택.png" })).toBe(false);
    expect(pose).not.toHaveBeenCalled();
    expect(binding.applyGradePoseFromImage).not.toHaveBeenCalled();
  });

  it("사진 탭에서 새 파일로 교체하면 같은 파일명이어도 원고의 입력을 덧씌우지 않는다", async () => {
    const { update, pose, binding } = drawer();
    await ready();
    fireEvent.click(button(poseLabel));
    update(undefined, "photo");
    fireEvent.change(screen.getByLabelText("사진 포즈 파일"), {
      target: { files: [new File(["other"], "원고 선택.png", { type: "image/png" })] },
    });
    fireEvent.click(button("사진 포즈 적용"));
    expect(pose).toHaveBeenCalledTimes(1);
    expect(binding.applyGradePoseFromImage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "참고 이미지 AI 추천" }));
    update(undefined, "reference");
    fireEvent.click(screen.getByRole("tab", { name: "사진 포즈" }));
    update(undefined, "photo");
    expect(screen.getByText("사진 대기")).toBeTruthy();
  });
});
