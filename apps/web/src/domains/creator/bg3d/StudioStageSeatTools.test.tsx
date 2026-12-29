// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Box3, BoxGeometry, Group, Mesh, Vector3 } from "three";
import { afterEach, expect, it, vi } from "vitest";

import { WORKSHOP_STOOL } from "../contracts/studio-bg3d-attributed-props";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { createHost } from "./studio-bg3d-assistant-test-host";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { dialogueActor } from "./studio-stage-dialogue.test-fixture";
import * as contact from "./studio-stage-floor-contact";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";
import { findStageCatalogProp } from "./studio-stage-prop-search";
import { findStageContactSkin } from "./studio-stage-seat-support";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { WORKSHOP_SEAT } from "./studio-stage-workshop";
import { StudioStageSeatTools, type AddStageFurniture } from "./StudioStageSeatTools";
import { useStageDialoguePair } from "./useStageDialoguePair";
import { useI18n } from "@/shared/lib/i18n";

afterEach(() => { cleanup(); vi.restoreAllMocks(); useI18n.getState().setLang("ko"); });

function Controls({ h, onAdd, busy = false }: { h: ReturnType<typeof createHost>; onAdd: AddStageFurniture; busy?: boolean }) {
  return <StudioStageSeatTools h={h} pair={useStageDialoguePair(h)} busy={busy} onAdd={onAdd} />;
}

async function seatedScene(name: "dojin" | "seoyun" = "dojin") {
  const { root, model, contentHash } = await dialogueActor(webtoonStageModel(name, "mobile"), 0, "chair-seated");
  const body = new Group().add(root);
  body.position.set(...model.position);
  body.rotation.set(...model.rotation);
  body.scale.set(...model.scale);
  createStudioBg3dThreePoseController(root).applyFromRestPose(model.pose);
  const models: StudioStageModel[] = [model];
  const objects = new Map([[model.id, body]]);
  const sources = new Map<string, { hash: string }>([[model.modelId, { hash: contentHash }]]);
  const h = createHost({
    cutDocumentKey: "page", customModels: models, getCustomModels: () => models,
    primitiveObjectsRef: { current: objects }, attachmentByStorageModelIdRef: { current: sources },
    genericModelClassifications: new Map([[model.modelId, "character"]]), importMarketplaceModelFiles: vi.fn(async () => true),
  });
  return { h, body, root, model, models, objects, sources };
}

it("한 명의 현재 포즈에 맞춰 두 의자를 각각 놓고, 다운로드 중 상체나 원본이 바뀌면 중단한다", async () => {
  const { h, root, model, sources } = await seatedScene();
  const add = vi.fn<AddStageFurniture>(), measure = vi.spyOn(contact, "stageBodySeat");
  const { rerender, unmount } = render(<Controls h={h} onAdd={add} />);
  fireEvent.click(screen.getByText("앉은 인물에 가구 맞추기"));
  const standard = screen.getByRole("button", { name: "표준 의자 맞추기" });
  const wooden = screen.getByRole("button", { name: "원목 의자 맞추기" });
  expect(standard.querySelector("svg path")).toBeTruthy();
  expect(wooden.querySelector("img")?.getAttribute("src")).toBe(findStageCatalogProp("refined-v8-chair")?.thumbnailUrl);
  expect(standard.classList.contains("min-h-11")).toBe(true);
  expect(measure).not.toHaveBeenCalled();
  fireEvent.click(standard);
  fireEvent.click(wooden);
  expect(add.mock.calls.map(([, specs]) => specs.map(spec => spec.entry.id))).toEqual([["original-3d-chair"], ["refined-v8-chair"]]);
  const [, [spec], current] = add.mock.calls[1];
  expect(spec.surfaceHeightMeters).toBeGreaterThan(0.8);
  expect(spec.positionOffset).toHaveLength(3);
  rerender(<Controls h={h} onAdd={add} busy />);
  expect(wooden.hasAttribute("disabled")).toBe(true);
  expect(current()).toBe(true);
  const skin = findStageContactSkin(root);
  const head = skin?.body.skeleton.bones.find(bone => /Head$/u.test(bone.name));
  if (!head) throw new Error("머리 관절을 찾을 수 없습니다.");
  const start = head.quaternion.clone();
  head.rotateY(0.15);
  expect(current()).toBe(false);
  head.quaternion.copy(start);
  expect(current()).toBe(true);
  sources.set(model.modelId, { hash: "sha256:" + "d".repeat(64) });
  expect(current()).toBe(false);
  unmount();
  expect(current()).toBe(false);
});

it("의자를 기다리다 선택을 바꾸거나 다른 미리보기를 열고 취소하면 처음 요청을 버린다", async () => {
  const { h, model } = await seatedScene();
  const add = vi.fn<AddStageFurniture>();
  const selectedIds = new Set([model.id]);
  const selectedIdsRef = { current: new Set(selectedIds) };
  const placementTokenSequenceRef = { current: 0 };
  const host = { ...h, selectedIds, selectedIdsRef, placementTokenSequenceRef };
  const { rerender } = render(<Controls h={host} onAdd={add} />);
  fireEvent.click(screen.getByText("앉은 인물에 가구 맞추기"));
  const button = screen.getByRole("button", { name: "표준 의자 맞추기" });
  fireEvent.click(button);
  const current = add.mock.calls[0][2];
  expect(current()).toBe(true);
  selectedIdsRef.current.clear();
  expect(current()).toBe(false);
  fireEvent.click(button);
  expect(add).toHaveBeenCalledOnce();
  selectedIds.clear();
  rerender(<Controls h={host} onAdd={add} />);
  expect(current()).toBe(false);
  fireEvent.click(button);
  const latest = add.mock.calls[1][2];
  expect(latest()).toBe(true);
  placementTokenSequenceRef.current++;
  expect(latest()).toBe(false);
});

it("옷차림에 맞지 않는 등받이는 안내하고 같은 인물에게 맞는 의자는 놓을 수 있다", async () => {
  const { h } = await seatedScene("seoyun");
  useI18n.getState().setLang("en");
  const add = vi.fn<AddStageFurniture>();
  render(<Controls h={h} onAdd={add} />);
  fireEvent.click(screen.getByText("Furnish a seated scene"));
  fireEvent.click(screen.getByRole("button", { name: "Fit wooden chair" }));
  expect(add).not.toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toContain("outfit");
  fireEvent.click(screen.getByRole("button", { name: "Fit standard chair" }));
  expect(add).toHaveBeenCalledOnce();
  expect(screen.queryByRole("status")).toBeNull();
});

it("기존 스툴·찻상·등받이 의자까지 확인하고 같은 위치에 다시 놓지 않는다", async () => {
  const { h, models, objects, sources, body } = await seatedScene();
  const seat = contact.stageBodySeat(body), chair = findStageCatalogProp("original-3d-chair");
  if (!seat || !chair) throw new Error("의자 접점이 없습니다.");
  const add = vi.fn<AddStageFurniture>();
  render(<Controls h={h} onAdd={add} />);
  fireEvent.click(screen.getByText("앉은 인물에 가구 맞추기"));
  const button = screen.getByRole("button", { name: "표준 의자 맞추기" });
  fireEvent.click(button);
  const current = add.mock.calls[0][2];
  const height = seat.center[1] - seat.floorY;
  const other = new Group().add(new Mesh(new BoxGeometry(0.4, height, 0.4)));
  other.position.set(seat.center[0], seat.floorY + height / 2, seat.center[2]);
  objects.set("other", other);
  models.push({ id: "other", modelId: "seat", position: other.position.toArray() });
  for (const entry of [webtoonStageModel("linden-stool", "mobile"), webtoonStageModel("linden-tea", "mobile"), chair]) {
    sources.set("seat", { hash: "sha256:" + entry.sha256 });
    expect(current()).toBe(false);
    fireEvent.click(button);
    expect(screen.getByRole("status").textContent).toMatch(/이미 가구|기존 가구/u);
  }
  expect(add).toHaveBeenCalledOnce();
});

it("같은 높이의 방 이동도 감지하고 뒷다리가 단차에 놓이면 추가를 막는다", async () => {
  const { h, models, objects, body } = await seatedScene();
  const seat = contact.stageBodySeat(body);
  const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(item => item.fileName === "seoul_subway_platform.glb");
  if (!asset || !seat) throw new Error("발판을 찾을 수 없습니다.");
  const y = seat.floorY, base = new Mesh(new BoxGeometry(4, 0.16, 4));
  base.position.y = y - 0.08;
  const curb = new Mesh(new BoxGeometry(0.7, 0.12, 0.14));
  curb.position.set(1.5, y + 0.06, 1.5);
  const root = new Group().add(base, curb), room = new Group().add(root);
  room.updateMatrixWorld(true);
  rememberStageModelFootprint(room, new Box3(new Vector3(-2, y - 0.16, -2), new Vector3(2, y - 0.16 + asset.bounds[1], 2)), root);
  objects.set("room", room);
  const location = () => ({ id: "room", modelId: asset.id, position: room.position.toArray() });
  models.push(location());
  const add = vi.fn<AddStageFurniture>();
  render(<Controls h={h} onAdd={add} />);
  fireEvent.click(screen.getByText("앉은 인물에 가구 맞추기"));
  const button = screen.getByRole("button", { name: "표준 의자 맞추기" });
  fireEvent.click(button);
  const [, [spec], current] = add.mock.calls[0];
  if (!spec.positionOffset) throw new Error("의자 위치가 없습니다.");
  expect(current()).toBe(true);
  room.position.x += 0.1;
  models[1] = location();
  expect(current()).toBe(false);
  room.position.x = 0;
  models[1] = location();
  curb.rotation.y = seat.rotationY;
  curb.position.set(spec.positionOffset[0] - 0.15 * Math.sin(seat.rotationY), y + 0.06,
    spec.positionOffset[2] - 0.15 * Math.cos(seat.rotationY));
  expect(current()).toBe(false);
  fireEvent.click(button);
  expect(screen.getByRole("status").textContent).toContain("단차");
  expect(add).toHaveBeenCalledOnce();
});

it("네온 벤치에는 의자를 겹쳐 놓지 않고 다운로드 도중 원고·가구 변환이 바뀌면 취소한다", () => {
  const entry = findStageCatalogProp("original-3d-neom-bench-prop");
  if (!entry) throw new Error("네온 벤치가 없습니다.");
  const body = new Group(), bench = new Group().add(new Mesh(new BoxGeometry(1.9, 1, 0.4)));
  const actor = { id: "a", modelId: "webtoon-seoyun", position: [0, 0, 0] as const };
  const models = () => [actor, {
    id: "b", modelId: "stored", position: bench.position.toArray(), rotation: [0, bench.rotation.y, 0] as const,
  }];
  const h = createHost({
    cutDocumentKey: "page-1", customModels: models(), getCustomModels: models,
    primitiveObjectsRef: { current: new Map([["a", body], ["b", bench]]) },
    attachmentByStorageModelIdRef: { current: new Map([["stored", { hash: "sha256:" + entry.sha256 }]]) },
    genericModelClassifications: new Map([["webtoon-seoyun", "character"], ["stored", "prop"]]),
    importMarketplaceModelFiles: vi.fn(async () => true),
  });
  vi.spyOn(contact, "stageBodySeat").mockReturnValue({
    center: [0, 0.44, 0], floorY: 0, width: 0.32, depth: 0.32, rotationY: 0,
  });
  const add = vi.fn<AddStageFurniture>();
  const { rerender } = render(<Controls h={h} onAdd={add} />);
  fireEvent.click(screen.getByText("앉은 인물에 가구 맞추기"));
  const place = screen.getByRole("button", { name: "청자빛 의자 놓기" });
  fireEvent.click(place);
  expect(add).not.toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toContain("기존 가구");
  bench.position.x = 3;
  fireEvent.click(place);
  expect(add).toHaveBeenCalledTimes(1);
  const [, , isCurrent] = add.mock.calls[0];
  expect(isCurrent()).toBe(true);
  // 반 바퀴 회전하면 경계는 같지만 원고에 있던 가구의 방향은 바뀌었다.
  bench.rotation.y = Math.PI;
  expect(isCurrent()).toBe(false);
  bench.rotation.y = 0;
  bench.position.x = 0;
  expect(isCurrent()).toBe(false);
  bench.position.x = 3;
  expect(isCurrent()).toBe(true);
  rerender(<Controls h={{ ...h, cutDocumentKey: "page-2" }} onAdd={add} />);
  expect(isCurrent()).toBe(false);
});

it.each([1, 2])("%i명에게 놓을 의자를 구분하고 파일이 도착하기 전에 인물이 움직이면 취소한다", count => {
  const models = [
    { id: "a", modelId: "webtoon-seoyun", position: [-0.62, 0, 0] as const },
    { id: "b", modelId: "webtoon-dojin", position: [0.62, 0, 0] as const },
  ].slice(0, count);
  const current = new Map(models.map(model => {
    const body = new Group();
    body.position.fromArray(model.position);
    return [model.id, body] as const;
  }));
  const h = createHost({
    customModels: models, primitiveObjectsRef: { current },
    genericModelClassifications: new Map(models.map(model => [model.modelId, "character" as const])),
    importMarketplaceModelFiles: vi.fn(async () => true),
  });
  vi.spyOn(contact, "stageBodySeat").mockImplementation(body => ({
    center: [body.position.x, 0.44, 0], rotationY: body.position.x < 0 ? Math.PI / 2 : -Math.PI / 2,
    floorY: 0, width: 0.32, depth: 0.32,
  }));
  const add = vi.fn<AddStageFurniture>();
  const { unmount } = render(<Controls h={h} onAdd={add} />);
  fireEvent.click(screen.getByText("앉은 인물에 가구 맞추기"));
  expect(Boolean(screen.queryByRole("button", { name: "의자와 찻상" }))).toBe(count === 2);
  expect(Boolean(screen.queryByRole("button", { name: "표준 의자 맞추기" }))).toBe(count === 1);
  expect(Boolean(screen.queryByRole("button", { name: "원목 의자 맞추기" }))).toBe(count === 1);
  fireEvent.click(screen.getByRole("button", { name: "청자빛 의자 놓기" }));
  expect(add.mock.calls[0][1][0].entry.id).toBe("webtoon-linden-stool");
  const button = screen.getByRole("button", { name: "작업 의자 놓기" });
  expect(button.querySelector("img")?.getAttribute("src")).toBe(WORKSHOP_SEAT.asset.thumbnailUrl);
  fireEvent.click(screen.getByText("작업 의자 출처와 이용 조건"));
  expect(screen.getByText(WORKSHOP_STOOL.provenance.attribution)).toBeTruthy();
  expect(screen.getByRole("link", { name: "CC BY 4.0" }).getAttribute("href")).toBe(WORKSHOP_STOOL.provenance.licenseUrl);
  fireEvent.click(button);
  const [, specs, isCurrent] = add.mock.calls[1];
  expect(specs).toHaveLength(1);
  expect(specs[0].entry.id).toBe(WORKSHOP_STOOL.id);
  expect(specs[0].additionalPlacements ?? []).toHaveLength(count - 1);
  expect(isCurrent()).toBe(true);
  current.get("a")!.position.x += 0.2;
  expect(isCurrent()).toBe(false);
  fireEvent.click(button);
  expect(add).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("status").textContent).toContain("다시 시도");
  unmount();
  expect(isCurrent()).toBe(false);
});
