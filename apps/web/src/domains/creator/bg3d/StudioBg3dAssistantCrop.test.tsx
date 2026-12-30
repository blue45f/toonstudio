// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Bone, BoxGeometry, Group, Mesh, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { StudioBg3dSceneAssistantWorkspace, type StudioBg3dSceneAssistantHost } from "./StudioBg3dSceneAssistantWorkspace";
import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import { appendStageDialogueSequence } from "./studio-stage-dialogue-sequence";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { createDefaultStudioBg3dSceneDocument, type StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

vi.mock("./StudioBg3dEditorViewport", () => ({ StudioBg3dEditorViewport: () => null }));

function actor(id: string, name: string, x: number) {
  const root = new Group();
  root.position.x = x;
  const body = new Mesh(new BoxGeometry(0.48, 1.85, 0.4));
  body.position.y = 0.925;
  root.add(body);
  const bones = new Map<string, Bone>();
  const joint = (key: string, side: number, height: number) => {
    const node = new Bone();
    node.position.set(side, height, 0);
    const marker = new Mesh(new BoxGeometry(0.04, 0.04, 0.04));
    marker.position.copy(node.position);
    root.add(marker, node);
    bones.set(key, node);
    return node;
  };
  const head = joint("head", 0, 1.7);
  joint("rightHand", 0.4, 0.9);
  joint("leftHand", -0.68, 2);
  const tip = joint("leftIndexDistal", -0.83, 2.13);
  rememberStagePortraitRig(root, { getRawBoneNode: key => bones.get(key) ?? null });
  const model = {
    id, modelId: "actor", name, position: [x, 0, 0] as const,
    rotation: [0, 0, 0] as const, scale: [1, 1, 1] as const,
  };
  return { root, head, tip, bones, model };
}

const step = (name: string) => fireEvent.click(within(screen.getByRole("navigation", { name: "장면 제작 단계" }))
  .getByRole("button", { name }));
const aspect = () => screen.getByRole("combobox", { name: "삽입 비율" });
const crop = (value: string) => fireEvent.change(aspect(), { target: { value } });
const refit = () => screen.queryByRole("button", { name: "이 비율에 다시 맞추기" });
const apply = () => fireEvent.click(screen.getByRole("button", { name: "이 비율에 다시 맞추기" }));
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const checkFaces = () => click("얼굴 가림·잘림 확인");
const anchorButton = (name: string) => within(screen.getByRole("group", { name: "구도 속 인물 위치" })).getByRole("button", { name });

function setup(pair = false, targetCut?: StudioBg3dSceneAssistantHost["targetCut"]) {
  const base = createDefaultStudioBg3dSceneDocument();
  const camera = new PerspectiveCamera(50, 16 / 9);
  const lead = actor("lead", "민아", pair ? -1 : 0), partner = actor("partner", "정우", 1);
  const names = pair ? [lead, partner] : [lead];
  const models = names.map(entry => entry.model);
  const objects = new Map(names.map(entry => [entry.model.id, entry.root]));
  const ready = new Set(models.map(entry => entry.id));
  let ratio: number | null = targetCut ? targetCut.width / targetCut.height : null;
  let view: StudioBg3dCameraSettings = { ...base.camera, position: [0, 1, 6], target: [0, 1, 0] };
  const change = vi.fn((next: number | null) => { ratio = next; });
  const history = [view];
  let cursor = 0;
  const move = (next: StudioBg3dCameraSettings) => {
    if (!applyStudioBg3dViewToThreeCamera(camera, null, next)) return false;
    view = next;
    return true;
  };
  const restore = (index: number) => {
    if (history[index] && move(history[index])) cursor = index;
  };
  const commit = vi.fn<NonNullable<StudioBg3dSceneAssistantHost["updateCameraLens"]>>(update => {
    if (!move({ ...view, ...update({ ...view }) })) return false;
    history.splice(cursor + 1, history.length, view);
    cursor++;
    return true;
  });
  let shots: StudioBg3dSceneAssistantHost["savedShots"];
  const save = vi.fn<NonNullable<StudioBg3dSceneAssistantHost["saveDialogueSequence"]>>(sequence => {
    const result = appendStageDialogueSequence({
      ...base, camera: view, output: { ...base.output, exportAspectRatio: ratio ?? undefined },
    }, sequence);
    shots = result?.shots;
    return !!result;
  });
  const host: StudioBg3dSceneAssistantHost = {
    saveDialogueSequence: save, targetCut,
    captureCurrentFraming: vi.fn(),
    get savedShots() { return shots; },
    open: true,
    customModels: models,
    readyCloneIds: ready,
    selectedIds: new Set<string>(),
    genericModelClassifications: new Map([["actor", "character"]]),
    primitiveObjectsRef: { current: objects },
    viewportApiRef: { current: { readView: () => view, readFramingState: () => ({ view, viewportAspect: camera.aspect }) } },
    get canUndo() { return cursor > 0; },
    get canRedo() { return cursor + 1 < history.length; },
    doUndo: () => restore(cursor - 1),
    doRedo: () => restore(cursor + 1),
    get sceneBaseDocument() {
      return { ...base, camera: history[cursor], output: { ...base.output, exportAspectRatio: ratio } };
    },
    get ltExportAspectRatio() { return ratio; },
    updateLtExportAspectRatio: change,
    updateCameraLens: commit,
    applyCameraPreset: vi.fn(), zoomCameraBy: vi.fn(), setTransformMode: vi.fn(),
    addSceneTemplate: vi.fn(), addCustomModelToScene: vi.fn(), addPrimitive: vi.fn(),
    setLineArtPreview: vi.fn(), updateLtStyle: vi.fn(), groundSelectedEntity: vi.fn(), focusSelectedEntity: vi.fn(),
    duplicateSelected: vi.fn(), deleteSelected: vi.fn(), handleSaveToLibrary: vi.fn(), handleInsert: vi.fn(),
    setActivePanelTab: vi.fn(), setModelsPanelActivated: vi.fn(), setViewEditorSection: vi.fn(), setLtEditorSection: vi.fn(),
  };
  const workspace = () => <StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />;
  const { rerender } = render(workspace());
  step("3. 구도 잡기");
  const shoot = () => fireEvent.click(screen.getByRole("button", { name: pair ? "두 사람 함께 담기" : "민아 얼굴과 손 담기" }));
  const visible = (joint: Bone) => {
    const point = joint.getWorldPosition(new Vector3()).project(camera);
    return Math.abs(point.x) < Math.min(1, (ratio ?? camera.aspect) / camera.aspect)
      && Math.abs(point.y) < Math.min(1, camera.aspect / (ratio ?? camera.aspect)) && Math.abs(point.z) < 1;
  };
  const panelX = (joint: Bone) => joint.getWorldPosition(new Vector3()).project(camera).x
    / Math.min(1, (ratio ?? camera.aspect) / camera.aspect);
  return { host, save, change, commit, ready, models, objects, lead, partner, shoot, visible, panelX, move, view: () => view, refresh: () => rerender(workspace()) };
}

describe("인물 구도와 작화의 공용 삽입 비율", () => {
  it("컷을 고르고 열었으면 «고른 컷»으로 시작하고, 다른 비율을 골랐다가도 돌아온다", () => {
    const { change, refresh } = setup(false, { x: 60, y: 100, width: 600, height: 420 });
    const picked = () => { const box = aspect() as HTMLSelectElement; return box.options[box.selectedIndex]!.text; };
    const hint = () => document.getElementById(aspect().getAttribute("aria-describedby")!)!.textContent;
    expect(picked()).toBe("고른 컷");
    expect(hint()).toContain("고른 컷을 채워요");
    crop("1-1");
    refresh();
    expect(change).toHaveBeenLastCalledWith(1);
    expect(picked()).toBe("1:1");
    expect(hint()).toContain("넘치는 곳은 컷이 잘라요");
    crop("cut");
    refresh();
    expect(change).toHaveBeenLastCalledWith(600 / 420);
    expect(picked()).toBe("고른 컷");
  });

  it("컷을 고르지 않았으면 «고른 컷»을 보이지 않는다", () => {
    setup();
    expect(within(aspect()).queryByRole("option", { name: "고른 컷" })).toBeNull();
  });

  it.each(["4-5", "1-1", "9-16"])("%s에서 선택과 무관하게 모두 담되 요청 전에는 카메라를 유지한다", ratio => {
    const { commit, lead, partner, ready, refresh, visible } = setup(true);
    expect(screen.queryByRole("button", { name: "인물 전신 맞추기" })).toBeNull();
    crop(ratio);
    expect(commit).not.toHaveBeenCalled();
    const button = () => screen.getByRole("button", { name: "인물 전신 맞추기" });
    ready.delete(partner.model.id);
    refresh();
    expect(button()).toHaveProperty("disabled", true);
    ready.add(partner.model.id);
    refresh();
    fireEvent.click(button());
    expect(commit).toHaveBeenCalledOnce();
    for (const actor of [lead, partner]) {
      for (const joint of actor.bones.values()) expect(visible(joint)).toBe(true);
    }
    expect(screen.getByText("지금 보이는 인물을 전신으로 담았어요.")).toBeTruthy();
  });

  it("전신 맞춤은 기둥에 가려진 배역만 알리고 카메라를 돌리거나 배역을 옮기지 않는다", () => {
    const { lead, partner, objects, commit, view, host, refresh } = setup(true);
    const pillar = new Group().add(new Mesh(new BoxGeometry(0.7, 4, 0.08)));
    pillar.position.set(0.85, 1, 0.65);
    objects.set("pillar", pillar);
    const positions = [lead.root.position.clone(), partner.root.position.clone()];
    crop("4-5");
    const before = view();
    click("인물 전신 맞추기");
    expect(commit).toHaveBeenCalledOnce();
    const warning = screen.getByText(/얼굴이 가려져요/);
    expect(warning.textContent).toContain("정우");
    expect(warning.textContent).not.toContain("민아");
    expect(screen.queryByText("지금 보이는 인물을 전신으로 담았어요.")).toBeNull();
    expect(view().position[0]).toBeCloseTo(view().target[0]);
    expect(view().position[1]).toBeCloseTo(view().target[1]);
    expect([lead.root.position, partner.root.position]).toEqual(positions);
    expect(host.handleInsert).not.toHaveBeenCalled();
    checkFaces();
    expect(commit).toHaveBeenCalledOnce();
    click("장면 실행 취소");
    refresh();
    expect(view()).toEqual(before);
    expect(screen.queryByText(/얼굴이 가려져요/)).toBeNull();
  });

  it("구도가 고정된 화면에서 앞사람에 가려진 뒷사람을 찾고 숨긴 레이어는 빼고 다시 확인한다", () => {
    const { host, lead, partner, refresh, commit, view } = setup(true);
    Object.assign(host, { cameraFrameLocked: true });
    lead.root.position.z = 0.7;
    partner.root.position.x = lead.root.position.x;
    refresh();
    const before = view();
    checkFaces();
    expect(screen.getByText(/얼굴이 가려져요/).textContent).toContain("정우");
    Object.assign(host, { effectivelyVisibleLayerIds: new Set([partner.model.id]) });
    refresh();
    expect(screen.queryByText(/얼굴이 가려져요/)).toBeNull();
    checkFaces();
    expect(screen.getByText(/얼굴을 가리는 물체를 찾지 못했어요/)).toBeTruthy();
    expect(view()).toBe(before);
    expect(commit).not.toHaveBeenCalled();
    expect(host.canUndo).toBe(false);
  });

  it("점선 안에 들어온 얼굴도 실제 컷에 넣을 때 잘리는지 확인하고 고른 컷에 맞춘 뒤 다시 검사한다", () => {
    const { view, move, partner, visible, commit, refresh } = setup(true, { x: 0, y: 200, width: 600, height: 1000 });
    crop("16-9");
    expect(move({ ...view(), position: [-1, 1, 6], target: [-1, 1, 0], fovDegrees: 36 })).toBe(true);
    partner.root.updateMatrixWorld(true);
    expect(visible(partner.head)).toBe(true);
    step("4. 작화 적용");
    checkFaces();
    expect(screen.getByText(/고른 컷에 넣으면 얼굴이 잘릴 수 있어요/).textContent).toContain("정우");
    expect(commit).not.toHaveBeenCalled();
    crop("cut");
    refresh();
    expect(screen.queryByText(/고른 컷에 넣으면/)).toBeNull();
    checkFaces();
    expect(screen.getByText(/얼굴이 컷 밖으로 나가요/).textContent).toContain("정우");
    click("인물 전신 맞추기");
    expect(commit).toHaveBeenCalledOnce();
    expect(screen.getByText("지금 보이는 인물을 전신으로 담았어요.")).toBeTruthy();
    expect(screen.queryByText(/얼굴이 컷 밖으로 나가요/)).toBeNull();
  });

  it("한 명도 렌즈 이동을 반영해 확인하고 이전 시점이나 확인할 수 없는 얼굴을 성공으로 표시하지 않는다", () => {
    const { lead, move, view, commit, refresh } = setup();
    const original = view();
    expect(move({ ...original, lensShift: [0.55, 0] })).toBe(true);
    checkFaces();
    expect(screen.getByText(/얼굴이 컷 밖으로 나가요/).textContent).toContain("민아");
    expect(move(original)).toBe(true);
    refresh();
    expect(screen.queryByText(/얼굴이 컷 밖으로 나가요/)).toBeNull();
    expect(commit).not.toHaveBeenCalled();
    lead.bones.delete("head");
    crop("1-1");
    click("인물 전신 맞추기");
    expect(commit).toHaveBeenCalledOnce();
    expect(screen.getByText(/얼굴을 판별하기 어려워요/).textContent).toContain("민아");
    expect(screen.queryByText("지금 보이는 인물을 전신으로 담았어요.")).toBeNull();
  });

  it("직교 투영은 카메라 중심이 아니라 배역 앞의 평행 시선으로 가림을 확인한다", () => {
    const { host, objects, view, commit } = setup(true);
    const viewport = host.viewportApiRef?.current;
    if (!viewport) throw new Error("시점이 없습니다.");
    vi.spyOn(viewport, "readFramingState").mockReturnValue({
      view: { ...view(), projection: "orthographic", orthographicHeight: 4, zoom: 1 },
      viewportAspect: 1, orthographicFrustumAtZoomOne: { width: 4, height: 4 },
    });
    const post = new Group().add(new Mesh(new BoxGeometry(0.35, 3, 0.05)));
    post.position.set(1, 1, 4);
    objects.set("post", post);
    checkFaces();
    expect(screen.getByText(/얼굴이 가려져요/).textContent).toContain("정우");
    expect(commit).not.toHaveBeenCalled();
  });

  it("한 명을 가리는 장소는 전신 맞춤에서 돌리지 않고 기존 재배치 동작을 제안한다", () => {
    const { host, objects, view, commit } = setup();
    const move = vi.fn(async () => true);
    Object.assign(host, { readLocationAlignment: () => ({ key: "온실", move }) });
    const post = new Group().add(new Mesh(new BoxGeometry(0.6, 3, 0.05)));
    post.position.set(0, 1, 1);
    objects.set("post", post);
    crop("4-5");
    click("인물 전신 맞추기");
    expect(screen.getByRole("button", { name: "발밑에 장소 다시 맞추기" })).toBeTruthy();
    expect(view().position[0]).toBeCloseTo(view().target[0]);
    expect(move).not.toHaveBeenCalled();
    expect(commit).toHaveBeenCalledOnce();
  });

  it("대화축을 지키면서 세로 구도 세 컷을 한 번에 저장하고 현재 시점은 옮기지 않는다", () => {
    const { save, host, commit } = setup(true);
    crop("9-16");
    const before = host.sceneBaseDocument?.camera;
    const viewport = host.viewportApiRef?.current;
    if (!viewport?.readFramingState) throw new Error("시점이 없습니다.");
    const read = vi.spyOn(viewport, "readFramingState");
    fireEvent.click(screen.getByRole("button", { name: "대화 3컷 저장" }));
    expect(read).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
    const [{ labels, cameras }] = save.mock.calls[0];
    expect(labels).toEqual(["두 사람", "민아", "정우"]);
    expect(cameras.map(c => c.fovDegrees)).toEqual([40, 30, 30]);
    expect(cameras.every(c => c.position[2] > 0)).toBe(true);
    expect(cameras[1].target[0]).toBeLessThan(cameras[2].target[0]);
    expect(host.sceneBaseDocument?.camera).toEqual(before);
    expect(commit).not.toHaveBeenCalled();
    expect(screen.getByText(/각 인물의 구도를 저장/)).toBeTruthy();
  });

  it("얼굴이 가려지면 새 컷 번호만 안내하고 저장 명령과 현재 카메라에는 경고를 남기지 않는다", () => {
    const { save, commit, objects, refresh } = setup(true);
    const take = () => fireEvent.click(screen.getByRole("button", { name: "대화 3컷 저장" }));
    take();
    const wall = new Group();
    wall.add(new Mesh(new BoxGeometry(30, 8, 0.04)));
    wall.position.set(0, 1, 0.4);
    objects.set("wall", wall);
    refresh();
    take();
    expect(screen.getByText(/4·5·6번 컷에서 얼굴이 잘 보이는지/)).toBeTruthy();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][0]).toEqual(save.mock.calls[0][0]);
    expect(save.mock.calls[1][0]).not.toHaveProperty("visibility");
    expect(commit).not.toHaveBeenCalled();
  });

  it("가로로 저장한 구도를 세로 원고에서 다시 열고 같은 화자의 얼굴을 다시 담는다", () => {
    const { host, refresh, commit, visible, partner, lead } = setup(true);
    crop("16-9");
    fireEvent.click(screen.getByRole("button", { name: "대화 3컷 저장" }));
    refresh();
    expect(host.savedShots?.[2]?.output?.exportAspectRatio).toBe(16 / 9);
    crop("9-16");
    fireEvent.click(screen.getByRole("button", { name: "3. 정우 구도 불러오기" }));
    expect(aspect()).toHaveProperty("value", "9-16");
    expect(commit).toHaveBeenCalledTimes(1);
    apply();
    expect(commit).toHaveBeenCalledTimes(2);
    expect(visible(partner.head)).toBe(true);
    expect(visible(lead.head)).toBe(false);
    expect(refit()).toBeNull();
  });

  it("같은 자리에 상대역을 교체하면 저장된 구도만 불러오고 다른 인물로 다시 맞추지 않는다", () => {
    const { refresh, models, commit } = setup(true);
    crop("16-9");
    fireEvent.click(screen.getByRole("button", { name: "대화 3컷 저장" }));
    models[1].id = "replacement";
    refresh();
    crop("9-16");
    fireEvent.click(screen.getByRole("button", { name: "3. 정우 구도 불러오기" }));
    expect(screen.getByText(/저장한 두 인물을 찾을 수 없어/)).toBeTruthy();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(refit()).toBeNull();
  });

  it("동명이인의 좌우 이름은 이전 문서가 아니라 촬영 시 실제 화면 방향에서 정한다", () => {
    const { host, models, save, refresh } = setup(true);
    models[1].name = models[0].name;
    refresh();
    const target = host.viewportApiRef?.current;
    const frame = target?.readFramingState?.();
    if (!target || !frame) throw new Error("화면의 시점이 필요합니다.");
    const read = vi.spyOn(target, "readFramingState").mockReturnValue({
      ...frame, view: { ...frame.view, position: [0, 1, -6] },
    });
    fireEvent.click(screen.getByRole("button", { name: "대화 3컷 저장" }));
    expect(read).toHaveBeenCalledTimes(1);
    const [{ labels, cameras }] = save.mock.calls[0];
    expect(labels).toEqual(["두 사람", "오른쪽 인물", "왼쪽 인물"]);
    expect(cameras.every(item => item.position[2] < 0)).toBe(true);
  });

  it("한 명만 보일 때는 대화 세 컷을 숨긴다", () => {
    setup();
    expect(screen.queryByRole("button", { name: "대화 3컷 저장" })).toBeNull();
  });

  it("시선을 구분할 수 없는 배치라면 대화 컷 묶음을 일부만 저장하지 않는다", () => {
    const { lead, partner, save } = setup(true);
    partner.root.position.copy(lead.root.position);
    fireEvent.click(screen.getByRole("button", { name: "대화 3컷 저장" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText(/조금 떨어뜨려/)).toBeTruthy();
  });

  it("한 인물의 자리를 좌우로 조절해도 모델은 움직이지 않고 세로 컷에서도 양손을 함께 담는다", () => {
    const { shoot, commit, visible, lead, host, panelX } = setup();
    const choose = (name: string) => fireEvent.click(anchorButton(name));
    expect(screen.queryByRole("group", { name: "구도 속 인물 위치" })).toBeNull();
    const before = lead.root.matrixWorld.clone();
    shoot();
    expect(anchorButton("가운데").getAttribute("aria-pressed")).toBe("true");
    const middle = panelX(lead.head);
    choose("왼쪽");
    expect(panelX(lead.head)).toBeLessThan(middle - 0.2);
    expect(visible(lead.tip)).toBe(true);
    expect(anchorButton("왼쪽").getAttribute("aria-pressed")).toBe("true");
    choose("오른쪽");
    expect(panelX(lead.head)).toBeGreaterThan(middle + 0.2);
    expect(commit).toHaveBeenCalledTimes(3);
    expect(lead.root.matrixWorld.equals(before)).toBe(true);
    expect(lead.model.position).toEqual([0, 0, 0]);
    step("4. 작화 적용");
    crop("9-16");
    expect(commit).toHaveBeenCalledTimes(3);
    apply();
    expect(commit).toHaveBeenCalledTimes(4);
    expect(visible(lead.head)).toBe(true);
    expect(visible(lead.tip)).toBe(true);
    const right = panelX(lead.head);
    step("3. 구도 잡기");
    expect(anchorButton("오른쪽").getAttribute("aria-pressed")).toBe("true");
    choose("가운데");
    expect(visible(lead.tip)).toBe(true);
    expect(panelX(lead.head)).toBeLessThan(right - 0.12);
    expect(host.handleInsert).not.toHaveBeenCalled();
  });

  it.each(["인물 전신 맞추기", "민아 전신 담기"])("%s에서 한 사람의 여백을 유지하고 비율을 바꾼 뒤 요청할 때만 다시 맞춘다", name => {
    const { commit, lead, visible, panelX } = setup();
    crop("16-9");
    click(name);
    expect(anchorButton("가운데").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(anchorButton("왼쪽"));
    click("민아 얼굴 담기");
    click(name);
    expect(anchorButton("왼쪽").getAttribute("aria-pressed")).toBe("true");
    step("4. 작화 적용");
    crop("9-16");
    expect(commit).toHaveBeenCalledTimes(4);
    expect(screen.getByText("민아 · 전신")).toBeTruthy();
    apply();
    expect(commit).toHaveBeenCalledTimes(5);
    expect(visible(lead.tip)).toBe(true);
    expect(panelX(lead.head)).toBeLessThan(0);
  });

  it("얼굴 촬영을 취소한 직후 여백을 바꾸면 이전 전신 구도를 쓴다", () => {
    const { lead, visible, view } = setup();
    click("민아 전신 담기");
    fireEvent.click(anchorButton("왼쪽"));
    const full = view();
    click("민아 얼굴 담기");
    expect(view().target[1]).toBeGreaterThan(full.target[1]);
    click("장면 실행 취소");
    fireEvent.click(anchorButton("오른쪽"));
    expect(view().target[1]).toBeCloseTo(full.target[1]);
    expect(visible(lead.tip)).toBe(true);
    expect(anchorButton("오른쪽").getAttribute("aria-pressed")).toBe("true");
  });

  it("연속 실행 취소와 다시 실행으로 돌아온 카메라를 작화 단계의 다시 맞추기에도 반영한다", async () => {
    const { commit, lead, visible, refresh } = setup();
    click("민아 전신 담기");
    fireEvent.click(anchorButton("왼쪽"));
    fireEvent.click(anchorButton("오른쪽"));
    click("민아 얼굴 담기");
    click("장면 실행 취소");
    refresh();
    expect(anchorButton("오른쪽").getAttribute("aria-pressed")).toBe("true");
    // 두 번째 취소에서는 실행 취소·다시 실행 가능 여부가 그대로이고 카메라만 바뀐다.
    click("장면 실행 취소");
    await waitFor(() => expect(anchorButton("왼쪽").getAttribute("aria-pressed")).toBe("true"));
    click("장면 다시 실행");
    step("4. 작화 적용");
    crop("9-16");
    expect(screen.getByText("민아 · 전신")).toBeTruthy();
    expect(commit).toHaveBeenCalledTimes(4);
    apply();
    expect(visible(lead.tip)).toBe(true);
    step("3. 구도 잡기");
    expect(anchorButton("오른쪽").getAttribute("aria-pressed")).toBe("true");
  });

  it.each([false, true])("대화 구도를 취소한 뒤 실제 카메라에 맞춰 다시 담는다. 다시 실행 %s", redo => {
    const { shoot, lead, partner, commit, visible, refresh } = setup(true);
    shoot();
    click("정우 가슴 위로 담기");
    click("장면 실행 취소");
    refresh();
    if (redo) click("장면 다시 실행");
    step("4. 작화 적용");
    crop("9-16");
    expect(screen.getByText(redo ? "정우 · 가슴 위" : "민아 · 정우")).toBeTruthy();
    expect(commit).toHaveBeenCalledTimes(2);
    apply();
    expect(visible(partner.head)).toBe(true);
    expect(visible(lead.head)).toBe(!redo);
    expect(refit()).toBeNull();
  });

  it("세 명 중 상대역만 바꾼 뒤 이전 구도를 취소해도 다른 배우의 촬영 정보를 쓰지 않는다", () => {
    const { shoot, models, objects, ready, refresh } = setup(true);
    shoot();
    const third = actor("third", "다은", 2.5);
    models.push(third.model);
    objects.set(third.model.id, third.root);
    ready.add(third.model.id);
    refresh();
    const picker = screen.getByRole("combobox", { name: "두 번째 대화 인물" });
    const next = within(picker).getByRole("option", { name: "다은" }).getAttribute("value");
    fireEvent.change(picker, { target: { value: next } });
    click("다은 가슴 위로 담기");
    click("장면 실행 취소");
    crop("9-16");
    expect(refit()).toBeNull();
    expect(picker).toHaveProperty("value", next);
  });

  it.each([false, true])("수동으로 카메라를 돌리면 이전 촬영 정보로 덮어쓰지 않는다. 두 명 %s", pair => {
    const { shoot, move, view, commit, refresh } = setup(pair);
    shoot();
    crop("9-16");
    const manual = { ...view(), position: [3, 2, 4] as const };
    expect(move(manual)).toBe(true);
    apply();
    expect(commit).toHaveBeenCalledOnce();
    refresh();
    expect(refit()).toBeNull();
    expect(screen.queryByRole("group", { name: "구도 속 인물 위치" })).toBeNull();
    expect(view()).toEqual(manual);
  });

  it("선택한 배우가 달라지면 기존 인물의 여백을 적용하지 않는다", () => {
    const { shoot, models, partner, refresh } = setup();
    shoot();
    const placement = () => screen.queryByRole("group", { name: "구도 속 인물 위치" });
    expect(placement()).toBeTruthy();
    models[0] = partner.model;
    refresh();
    expect(placement()).toBeNull();
  });

  it("여백 지정을 거절하면 이전 위치를 유지하고 다시 선택할 수 있다", () => {
    const { shoot, commit, ready, refresh } = setup();
    const button = () => anchorButton("왼쪽");
    shoot();
    commit.mockReturnValueOnce(false);
    fireEvent.click(button());
    expect(button().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button());
    expect(button().getAttribute("aria-pressed")).toBe("true");
    ready.clear();
    refresh();
    expect(button()).toHaveProperty("disabled", true);
    expect(commit).toHaveBeenCalledTimes(3);
  });

  it("구도 단계에서 고른 세로 컷에 손끝까지 담고 작화 단계에서도 같은 비율을 쓴다", () => {
    const { change, commit, lead, shoot, visible } = setup();
    crop("9-16");
    expect(change).toHaveBeenCalledExactlyOnceWith(9 / 16);
    expect(commit).not.toHaveBeenCalled();
    shoot();
    expect(visible(lead.tip)).toBe(true);
    step("4. 작화 적용");
    expect(aspect()).toHaveProperty("value", "9-16");
    expect(refit()).toBeNull();
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])("비율 변경만으로는 카메라를 옮기지 않고 요청할 때 현재 자세를 다시 담는다. 두 명 %s", pair => {
    const { host, commit, shoot, visible, lead, partner } = setup(pair);
    shoot();
    step("4. 작화 적용");
    crop("9-16");
    expect(commit).toHaveBeenCalledTimes(1);
    expect(host.applyCameraPreset).not.toHaveBeenCalled();
    expect(host.focusSelectedEntity).not.toHaveBeenCalled();
    expect(visible(pair ? partner.head : lead.tip)).toBe(false);
    expect(screen.getByText(pair ? "민아 · 정우" : "민아 · 얼굴과 손")).toBeTruthy();
    lead.root.position.x -= 0.5;
    apply();
    expect(commit).toHaveBeenCalledTimes(2);
    expect(visible(lead.head)).toBe(true);
    expect(visible(pair ? partner.head : lead.tip)).toBe(true);
    expect(document.activeElement).toBe(aspect());
    expect(refit()).toBeNull();
    expect(host.handleInsert).not.toHaveBeenCalled();
    step("3. 구도 잡기");
    expect(aspect()).toHaveProperty("value", "9-16");
    crop("viewport");
    expect(refit()).toBeTruthy();
  });

  it("로딩이 끝나야 다시 맞출 수 있고 동작 중 인물이 바뀌면 다른 인물에 적용하지 않는다", () => {
    const { commit, ready, models, partner, shoot, refresh } = setup();
    shoot();
    step("4. 작화 적용");
    crop("1-1");
    ready.clear();
    refresh();
    expect(refit()).toHaveProperty("disabled", true);
    ready.add("lead");
    refresh();
    expect(refit()).toHaveProperty("disabled", false);
    models[0] = partner.model;
    apply();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/인물이 바뀌었어요/)).toBeTruthy();
  });

  it("비율 변경을 취소해도 촬영 이력이 늘지 않고 추천 구도를 고르면 이전 인물 구도를 다시 쓰지 않는다", async () => {
    const { commit, shoot } = setup();
    shoot();
    crop("9-16");
    crop("viewport");
    expect(refit()).toBeNull();
    expect(commit).toHaveBeenCalledTimes(1);
    const presets = within(screen.getByRole("region", { name: "추천 구도" })).getAllByRole("button");
    fireEvent.click(presets[0]);
    // 뷰포트가 구도를 확정한 뒤 비율을 바꾼다. 그 전의 새 조작은 촬영 요청을 취소한다.
    await waitFor(() => expect(commit).toHaveBeenCalledTimes(2));
    expect(presets[0].getAttribute("aria-pressed")).toBe("true");
    crop("9-16");
    expect(refit()).toBeNull();
  });

  it("카메라 적용이 거절되면 다시 시도할 수 있고 다른 구도를 고르면 이전 제안을 지운다", () => {
    const { commit, shoot } = setup();
    shoot();
    crop("9-16");
    commit.mockReturnValueOnce(false);
    apply();
    expect(screen.getByText(/카메라 작업이 끝나면/)).toBeTruthy();
    expect(refit()).toHaveProperty("disabled", false);
    fireEvent.click(screen.getByRole("button", { name: "민아 얼굴 담기" }));
    expect(screen.queryByText(/카메라 작업이 끝나면/)).toBeNull();
    expect(refit()).toBeNull();
  });
});
