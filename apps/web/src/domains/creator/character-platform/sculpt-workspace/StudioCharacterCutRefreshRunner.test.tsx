// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createStudioVrmSceneDocument, type StudioVrmSceneDocument } from "../../vrm/studio-vrm-scene-document";
import { attachCharacterDrawing } from "../document/character-drawing-snapshot";
import { addCharacterGroomGroup } from "../groom/character-groom-edit";
import { fixtureDocument } from "../project/character-project.test-fixture";
import StudioCharacterCutRefreshRunner from "./StudioCharacterCutRefreshRunner";
import type { StudioCharacterShaperProps } from "./StudioCharacterSculpt";
import type { StudioCharacterCutRefreshScope } from "./studio-character-linked-cut-refresh";
import type { PageState } from "../../project/page-state";
import type { StudioCuttoonEditorViewSession } from "../../studio-cuttoon-editor/StudioCuttoonEditorViewSession";

const harness = vi.hoisted(() => ({
  revision: 4, capture: vi.fn<(props: StudioCharacterShaperProps) => void>(),
}));
vi.mock("./StudioCharacterSculpt", () => ({
  StudioCharacterShaper: (props: StudioCharacterShaperProps) => { harness.capture(props); return null; },
}));
vi.mock("../document/character-document-repository", () => ({
  getCharacterDocumentV3Repository: () => ({ load: async (documentId: string) => ({ documentId, revision: harness.revision }) }),
}));

const red = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABAAQMAAACQp+OdAAAAA1BMVEX/AAAZ4gk3AAAADklEQVR4AWMYBaOAAgAAAkAAAZJBeAIAAAAASUVORK5CYII=";
const green = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABAAQMAAACQp+OdAAAAA1BMVEUA/wA0XsCoAAAADklEQVR4AWMYBaOAAgAAAkAAAZJBeAIAAAAASUVORK5CYII=";
const baseScene = createStudioVrmSceneDocument({ source: "bundled", id: "base-model", name: "모델" });
const documentId = "character:library/hero-42";
function frame(index: number): StudioVrmSceneDocument {
  return { ...baseScene, characterDocumentId: documentId, pose: { ...baseScene.pose, yOffset: index / 10 },
    camera: { ...baseScene.camera, fovDegrees: 35 + index }, render: { ...baseScene.render, width: 64, height: 64 } };
}
function mount(count: number, sceneAt = frame, sourceAt: (index: number) => string = () => red, scope?: StudioCharacterCutRefreshScope) {
  const elements = Array.from({ length: count }, (_, index) => ({
    id: "cut-" + index, type: "image" as const, src: sourceAt(index), x: index * 10, y: 10, width: 60, height: 60, rotation: 0,
    vrmScene: sceneAt(index),
  }));
  const page: PageState = { id: "page-a", bg: "#ffffff", bgGrad: null, canvasH: 720, elements };
  const ticket = { accessGeneration: 1, documentGeneration: 2, authScopeKey: null, workId: null };
  const session = {
    masterEditMode: false, pageEditLocked: false, collaborationDocumentLocked: false,
    currentPageIdRef: { current: page.id }, pagesHiRef: { current: 0 }, pagesHistoryRef: { current: [[page]] },
    canApplyStudioMutation: vi.fn(() => true), commit: vi.fn<StudioCuttoonEditorViewSession["commit"]>(() => true),
  };
  const onClose = vi.fn();
  render(<StudioCharacterCutRefreshRunner request={{ documentId, page, ticket, scope }} session={session} onClose={onClose} />);
  return { session, page, elements, onClose };
}
async function currentJob(index: number, total: number, fov = 34 + index) {
  await screen.findByText(new RegExp(index + " / " + total));
  return waitFor(() => {
    const props = harness.capture.mock.lastCall?.[0];
    // Progress is visible before the lazy WebGL surface finishes mounting.
    if (!props?.initialScene || !props.linkedCutCapture || props.initialScene.camera.fovDegrees !== fov) {
      throw Error("해당 컷의 캡처를 마운트하지 못했습니다.");
    }
    return { props, scene: props.initialScene, guard: props.linkedCutCapture };
  });
}
async function complete(job: Awaited<ReturnType<typeof currentJob>>, pngDataUrl = green) {
  await act(async () => {
    const accepted = await job.props.onInsert({ pngDataUrl, width: 64, height: 64, scene: job.scene });
    expect(accepted).toBe(true);
    job.props.onClose();
  });
}

beforeEach(() => { harness.revision = 4; harness.capture.mockClear(); });
afterEach(cleanup);

it("각 컷의 포즈·카메라·PNG를 순서대로 전달하고 성공한 컷만 실행 취소 한 번으로 반영한다", async () => {
  const { session, elements } = mount(3);
  const first = await currentJob(1, 3);
  expect(first.guard.scope).toBe("appearance");
  expect(first.props.initialDataUrl).toBe(red);
  expect(first.scene).toEqual(elements[0]!.vrmScene);
  await complete(first);
  const second = await currentJob(2, 3);
  expect(second.scene).toEqual(elements[1]!.vrmScene);
  await act(async () => second.guard.onFailure("missing mesh"));
  const third = await currentJob(3, 3);
  expect(third.scene).toEqual(elements[2]!.vrmScene);
  expect(session.commit).not.toHaveBeenCalled();
  await complete(third);
  await screen.findByText(/cut-1 · missing mesh/);
  expect(session.commit).toHaveBeenCalledOnce();
  const [next, , pageId] = session.commit.mock.calls[0]!;
  expect(pageId).toBe("page-a");
  expect(next.map(layer => layer.type === "image" && layer.src)).toEqual([green, red, green]);
  expect(next[1]).toBe(elements[1]);
});

it("의상만 갱신할 때 머리가 바뀐 결과를 제외하고 올바른 옷을 입힌 컷만 재사용한다", async () => {
  const original = frame(0);
  const { session, elements } = mount(3, () => original, () => red, "outfit");
  const first = await currentJob(1, 3);
  expect(first.guard.scope).toBe("outfit");
  expect(screen.getByRole("dialog", { name: /의상·신발만 갱신|Update outfit and shoes/ })).toBeTruthy();
  const appearance = { ...original.appearance, wardrobe: { top: "jacket", shoes: "loafers" } };
  await act(async () => {
    await first.props.onInsert({ pngDataUrl: green, width: 64, height: 64,
      scene: { ...original, appearance: { ...appearance, customColors: { hair: "#552211" } } } });
    first.props.onClose();
  });
  const second = await currentJob(2, 3, 35);
  expect(second.guard.scope).toBe("outfit");
  await act(async () => {
    await second.props.onInsert({ pngDataUrl: green, width: 64, height: 64, scene: { ...original, appearance } });
    second.props.onClose();
  });
  await screen.findByText(/(갱신|Updated) 2 · (건너뜀|Skipped) 0 · (실패|Failed) 1/);
  expect(session.commit).toHaveBeenCalledOnce();
  expect(session.commit.mock.calls[0]?.[0]).toEqual(elements.map((layer, index) => index === 0 ? layer
    : { ...layer, src: green, vrmScene: { ...original, appearance } }));
});

it("머리만 갱신하면 잘못 바뀐 옷은 재사용하지 않고 검증된 반복 컷만 한 번에 반영한다", async () => {
  const original = frame(0);
  const { session, elements } = mount(3, () => original, () => red, "hair");
  const first = await currentJob(1, 3);
  expect(first.guard.scope).toBe("hair");
  expect(screen.getByRole("dialog", { name: /머리 모양·색만 갱신|Update hair style/ })).toBeTruthy();
  const appearance = { ...original.appearance, customColors: { hair: "#aa5533" } };
  await act(async () => {
    await first.props.onInsert({ pngDataUrl: green, width: 64, height: 64,
      scene: { ...original, appearance: { ...appearance, wardrobe: { top: "jacket" } } } });
    first.props.onClose();
  });
  const second = await currentJob(2, 3, 35);
  expect(second.guard.scope).toBe("hair");
  await act(async () => {
    await second.props.onInsert({ pngDataUrl: green, width: 64, height: 64, scene: { ...original, appearance } });
    second.props.onClose();
  });
  await screen.findByText(/(갱신|Updated) 2 · (건너뜀|Skipped) 0 · (실패|Failed) 1/);
  expect(session.commit).toHaveBeenCalledOnce();
  expect(session.commit.mock.calls[0]?.[0]).toEqual(elements.map((layer, index) => index === 0 ? layer
    : { ...layer, src: green, vrmScene: { ...original, appearance } }));
});

it("반복 구도 6컷을 세 번만 촬영하고 각 컷의 포즈·배치와 독립적인 외형을 한 번에 반영한다", async () => {
  const { session, elements } = mount(6, (i): StudioVrmSceneDocument => {
    const scene = frame(i % 2);
    return i === 2 ? { ...scene, pose: { ...scene.pose, fingerOverrides: { rightIndexProximal: [0, 0, 0.47] } } } : scene;
  });
  const front = green + "#front", angle = green + "#angle", hand = green + "#hand";
  await complete(await currentJob(1, 6), front);
  await complete(await currentJob(2, 6), angle);
  await complete(await currentJob(3, 6, 35), hand);
  await screen.findByText(/(갱신|Updated) 6 · (건너뜀|Skipped) 0 · (실패|Failed) 0/);
  expect(session.commit).toHaveBeenCalledOnce();
  const next = session.commit.mock.calls[0]?.[0];
  const images = [front, angle, hand, angle, front, angle];
  expect(next).toEqual(elements.map((element, i) => ({ ...element, src: images[i] })));
  const first = next?.[0], repeat = next?.[4];
  if (first?.type !== "image" || repeat?.type !== "image") throw Error("반복 컷 누락");
  expect(first.vrmScene?.appearance).not.toBe(repeat.vrmScene?.appearance);
  cleanup();
  const restart = mount(1);
  await complete(await currentJob(1, 1));
  expect(restart.session.commit).toHaveBeenCalledOnce();
});

it("포즈 정보가 다른 원본 PNG는 별도로 촬영하고 이후 같은 원본이 다시 나오면 해당 결과를 쓴다", async () => {
  const { session } = mount(3, () => frame(0), i => i === 1 ? red + "#pose" : red);
  await complete(await currentJob(1, 3), green + "#first");
  const second = await currentJob(2, 3, 35);
  expect(second.props.initialDataUrl).toBe(red + "#pose");
  await complete(second, green + "#second");
  expect(session.commit.mock.calls[0]?.[0].map(layer => layer.type === "image" && layer.src))
    .toEqual([green + "#first", green + "#second", green + "#first"]);
});

it("같은 원본 PNG여도 미세한 자세·구도·렌더 설정·모델·텍스처 차이를 구분한다", async () => {
  const scene = frame(0);
  const file = { source: "attachment", mime: "model/vrm", byteSize: 512, name: "모델" } as const;
  const texture = { bindingKey: "face", materialLocator: "gltf-material:0", textureSlot: "baseColor",
    mime: "image/png", byteSize: 80, width: 1, height: 1 } as const;
  const variants: StudioVrmSceneDocument[] = [
    scene,
    { ...scene, pose: { ...scene.pose, yOffset: 0.000001 } },
    { ...scene, camera: { ...scene.camera, fovDegrees: 35.000001 } },
    { ...scene, render: { ...scene.render, transparentBackground: !scene.render.transparentBackground } },
    { ...scene, render: { ...scene.render, backgroundColor: "#123456" } },
    { ...scene, render: { ...scene.render, width: 128 } },
    { ...scene, model: { source: "bundled", id: "other-model", name: "모델" } },
    { ...scene, model: { ...file, hash: "sha256:" + "a".repeat(64) } },
    { ...scene, model: { ...file, hash: "sha256:" + "b".repeat(64) } },
    { ...scene, surfacePaint: { version: 1, textures: [{ ...texture, hash: "sha256:" + "a".repeat(64) }] } },
    { ...scene, surfacePaint: { version: 1, textures: [{ ...texture, hash: "sha256:" + "b".repeat(64) }] } },
  ];
  const { session } = mount(variants.length, i => variants[i] ?? scene);
  for (const [index, variant] of variants.entries()) {
    const job = await currentJob(index + 1, variants.length, variant.camera.fovDegrees);
    expect(job.scene).toEqual(variant);
    await complete(job);
  }
  expect(session.commit.mock.calls[0]?.[0].map(layer => layer.type === "image" && layer.vrmScene)).toEqual(variants);
});

it("같은 PNG에 펜선·헤어·톤만 다르게 편집한 컷은 분리하고 완전히 같은 컷만 재사용한다", async () => {
  const author = fixtureDocument("base-model");
  const original = attachCharacterDrawing(frame(0), author, documentId, { originalHair: null, outline: null }, text => text);
  const drawing = original.characterDrawing;
  if (!drawing?.ink.length) throw Error("편집 가능한 펜선이 필요합니다.");
  const variants = [
    original,
    { ...original, characterDrawing: { ...drawing, ink: drawing.ink.map(layer => ({ ...layer, opacity: 0.29 })) } },
    { ...original, characterDrawing: { ...drawing, groom: addCharacterGroomGroup(author.groom, "왼쪽 옆머리") } },
    { ...original, characterDrawing: { ...drawing, tone: { outlineScale: 1.33 } } },
    original,
  ];
  const { session } = mount(variants.length, index => variants[index]!);
  for (const index of [0, 1, 2, 3]) {
    const job = await currentJob(index + 1, variants.length, 35);
    expect(job.scene).toEqual(variants[index]);
    await complete(job, green + "#" + index);
  }
  const result = session.commit.mock.calls[0]?.[0];
  expect(result?.map(layer => layer.type === "image" && layer.src)).toEqual([0, 1, 2, 3, 0].map(i => green + "#" + i));
  expect(result?.map(layer => layer.type === "image" && layer.vrmScene)).toEqual(variants);
});

it("실패한 촬영의 지연 응답을 버리고 같은 입력을 다시 찍은 뒤 성공 결과만 공유한다", async () => {
  const { session } = mount(3, () => frame(0));
  const first = await currentJob(1, 3);
  await act(async () => first.guard.onFailure("timeout"));
  const retry = await currentJob(2, 3, 35);
  expect(await first.props.onInsert({ pngDataUrl: green + "#late", width: 64, height: 64, scene: first.scene })).toBe(false);
  first.props.onClose();
  await complete(retry);
  await screen.findByText(/cut-0 · timeout/);
  expect(session.commit.mock.calls[0]?.[0].map(layer => layer.type === "image" && layer.src)).toEqual([red, green, green]);
});

it("완료 통지를 받아도 원본 구도나 실제 PNG 크기가 다른 결과는 재사용하지 않는다", async () => {
  const { session } = mount(4, () => frame(0));
  const first = await currentJob(1, 4);
  await act(async () => {
    await first.props.onInsert({ pngDataUrl: green, width: 64, height: 64, scene: frame(1) });
    first.props.onClose();
  });
  const second = await currentJob(2, 4, 35);
  await act(async () => {
    // 응답은 64×64를 보고했지만 PNG 헤더는 512×256이다.
    const pngDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAgAAAAEA";
    await second.props.onInsert({ pngDataUrl, width: 64, height: 64, scene: second.scene });
    second.props.onClose();
  });
  await complete(await currentJob(3, 4, 35));
  expect(session.commit.mock.calls[0]?.[0].map(layer => layer.type === "image" && layer.src)).toEqual([red, red, green, green]);
});

it("렌더 중 잠그거나 이동한 반복 컷은 최신 원고 상태로 유지한다", async () => {
  const { session, page, elements } = mount(4, () => frame(0));
  const job = await currentJob(1, 4);
  const latest = elements.map((layer, i) => i === 1 ? { ...layer, locked: true } : i === 2 ? { ...layer, x: 240 } : layer);
  session.pagesHistoryRef.current = [[{ ...page, elements: latest }]];
  await complete(job);
  expect(session.commit.mock.calls[0]?.[0]).toEqual(latest.map((layer, i) => i === 0 || i === 3 ? { ...layer, src: green } : layer));
});

it("렌더 중 캐릭터 revision이 바뀌면 반복 컷까지 모두 폐기한다", async () => {
  const { session } = mount(2, () => frame(0));
  const job = await currentJob(1, 2);
  harness.revision++;
  await complete(job);
  await screen.findByText(/캐릭터가 변경|The character changed/);
  expect(session.commit).not.toHaveBeenCalled();
});

it("첫 촬영을 승인한 뒤 편집 권한이 바뀌면 반복 컷을 포함한 갱신을 중단한다", async () => {
  const { session } = mount(2, () => frame(0));
  const job = await currentJob(1, 2);
  await act(async () => {
    expect(await job.props.onInsert({ pngDataUrl: green, width: 64, height: 64, scene: job.scene })).toBe(true);
    session.canApplyStudioMutation.mockReturnValue(false);
    job.props.onClose();
  });
  await screen.findByText(/편집 권한이 바뀌어|editing permission changed/);
  expect(session.commit).not.toHaveBeenCalled();
});

it("취소하면 앞서 재사용한 컷과 뒤늦게 도착하는 렌더 결과까지 폐기한다", async () => {
  const { session, onClose } = mount(3, i => frame(i === 2 ? 1 : 0));
  await complete(await currentJob(1, 3));
  const job = await currentJob(3, 3, 36);
  fireEvent.click(screen.getByRole("button", { name: /갱신 취소|Cancel refresh/ }));
  expect(onClose).toHaveBeenCalledOnce();
  expect(await job.props.onInsert({ pngDataUrl: green, width: 64, height: 64, scene: job.scene })).toBe(false);
  expect(session.commit).not.toHaveBeenCalled();
});
