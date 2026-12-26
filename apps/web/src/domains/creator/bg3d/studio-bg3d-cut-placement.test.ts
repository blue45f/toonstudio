import { afterEach, describe, expect, it } from "vitest";

import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, type StudioBg3dSceneDocument } from "../contracts/studio-bg3d-scene-document";
import { containingPanel } from "../workspace/element-geometry";
import { createLayerGroup, type LayerGroup } from "../layer/layers";
import { describeStudioBg3dInsertion, placeStudioBg3dImage, planStudioBg3dInsertion, type StudioBg3dInsertion } from "./studio-bg3d-cut-placement";
import { planStudioBg3dLtLayers, type StudioBg3dLtLayerRole } from "./studio-bg3d-lt-layer-plan";
import { studioBg3dTargetCut } from "./studio-bg3d-target-cut";

import type { El, FrameEl, ImageEl } from "../studio-element-model";

import { useI18n } from "@/shared/lib/i18n";

const PAGE = { id: "new", src: "data:image/png;base64,Q09NQg==", canvasWidth: 720, canvasHeight: 12_000 };
const cut = (over: Partial<FrameEl> & { groupId?: string } = {}): FrameEl => ({ id: "cut", type: "frame", x: 60, y: 8000, width: 600, height: 400, bgColor: "#fff", stroke: "#111", strokeWidth: 4, ...over });
const ink = (id: string, points: number[], over: object = {}): El => ({ id, type: "draw", points, stroke: "#111", strokeWidth: 10, ...over }) as El;
const words: El = { id: "words", type: "text", text: "안녕", x: 100, y: 8050, fontSize: 24, fill: "#111", fontStyle: "normal", rotation: 0 } as El;
const visible = () => ({ anchor: { x: 360, y: 8200 }, bounds: { x: 0, y: 7800, width: 720, height: 900 }, inset: 40 });

const plan = (elements: readonly El[], groups: readonly LayerGroup[] = [], selected: El | null = elements.find(({ id }) => id === "cut") ?? null) =>
  planStudioBg3dInsertion(selected, elements, groups, visible);
const place = (source: { width: number; height: number }, insertion: StudioBg3dInsertion | undefined, elements: readonly El[]) => placeStudioBg3dImage(PAGE, source, insertion, elements);
const edges = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }) => ({ left: x, top: y, right: x + width, bottom: y + height });

afterEach(() => { useI18n.setState({ lang: "ko" }); });

describe("고른 컷에 넣는 3D 배경의 자리", () => {
  it("세로 컷을 가득 채우면서 실제 LT 계획이 사용하는 정수 폭 기준으로 비율을 지킨다", () => {
    const elements = [cut({ width: 300, height: 900 })];
    for (const source of [{ width: 540, height: 960 }, { width: 270, height: 1080 }, { width: 317, height: 1031 }]) {
      const image = place(source, plan(elements), elements);
      expect(image.width).toBeGreaterThanOrEqual(300);
      expect(image.height).toBeGreaterThanOrEqual(900);
      expect(image.x + image.width / 2).toBe(210);
      expect(image.y + image.height / 2).toBe(8450);
      expect(Math.abs(image.height - (image.width * source.height) / source.width)).toBeLessThan(1);
    }
  });

  it.each([548, 549])("맞춤 촬영의 정수 픽셀 높이 %i를 원고 높이로 다시 올림하지 않는다", height => {
    const frame = cut({ width: 672, height: 360 });
    const source = { width: 1024, height, bg3dScene: { output: { exportAspectRatio: 672 / 360 } } };
    const image = place(source, plan([frame]), [frame]);
    expect(image).toMatchObject({ x: frame.x, y: frame.y, width: 672, height: 360 });
    const other = place({ ...source, height: 610 }, plan([frame]), [frame]);
    expect(other.height).toBeGreaterThan(360);
    expect(Math.abs(other.height - (other.width * 610) / 1024)).toBeLessThan(1);
  });

  it("컷의 비율로 찍은 그림은 컷에 꼭 맞고, 컷이 저절로 자르므로 묶지 않는다", () => {
    const elements = [cut()];
    const image = place({ width: 960, height: 640 }, plan(elements), elements);
    expect(image).toMatchObject({ x: 60, y: 8000, width: 600, height: 400 });
    expect(image).not.toHaveProperty("frameClipId");
    expect(containingPanel(image as El, [...elements, image as El])?.id).toBe("cut");
  });

  it("비율이 달라도 컷을 빈틈없이 덮고 가운데를 맞춘다", () => {
    const elements = [cut()];
    for (const source of [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1001, height: 777 }]) {
      const image = place(source, plan(elements), elements);
      const { left, top, right, bottom } = edges(image);
      expect([left <= 60, top <= 8000, right >= 660, bottom >= 8400], JSON.stringify(source)).toEqual([true, true, true, true]);
      expect([left + right, top + bottom]).toEqual([720, 16_400]);
      // 레이어를 만드는 쪽은 그림의 비율과 1px 넘게 다른 자리를 받지 않는다.
      expect(Math.abs(image.height - (image.width * source.height) / source.width)).toBeLessThanOrEqual(1);
    }
  });

  it("컷이 저절로 자르지 않을 만큼 크거나 그 안에 작은 컷이 있으면 고른 컷에 묶는다", () => {
    const alone = [cut()];
    expect(place({ width: 640, height: 2560 }, plan(alone), alone)).toMatchObject({ frameClipId: "cut" });
    const nested = [cut(), cut({ id: "inset", x: 110, y: 8025, width: 500, height: 350 })];
    const image = place({ width: 960, height: 640 }, plan(nested), nested);
    expect(image).toMatchObject({ frameClipId: "cut" });
    expect(containingPanel(image as El, [...nested, image as El])?.id).toBe("cut");
  });

  it("사선 컷은 비스듬한 변까지 감싸는 네모를 덮는다", () => {
    const slanted = cut({ points: [0, 0, 600, -80, 600, 400, 0, 460] });
    expect(studioBg3dTargetCut(slanted)).toEqual({ x: 60, y: 7920, width: 600, height: 540 });
    const image = place({ width: 1000, height: 900 }, plan([slanted]), [slanted]);
    expect(edges(image)).toEqual({ left: 60, top: 7920, right: 660, bottom: 8460 });
  });

  it("컷을 고르지 않았으면 긴 페이지의 한가운데가 아니라 지금 보이는 곳에 놓는다", () => {
    const elements = [cut(), words];
    const image = place({ width: 1280, height: 720 }, plan(elements, [], words), elements);
    const { top, bottom } = edges(image);
    expect([top >= 7800, bottom <= 8700]).toEqual([true, true]);
    expect(place({ width: 1280, height: 720 }, undefined, elements).y).toBe(5831);
    // 세로로 긴 그림도 폭을 반올림한 만큼 높이가 어긋나지 않는다.
    const tall = place({ width: 259, height: 1036 }, plan(elements, [], null), elements);
    expect(Math.abs(tall.height - tall.width * 4)).toBeLessThanOrEqual(1);
  });

  it("모양이 온전하지 않은 컷은 고르지 않은 것으로 본다", () => {
    expect(studioBg3dTargetCut(cut({ width: 0 }))).toBeUndefined();
    expect(studioBg3dTargetCut(cut({ points: [0, 0, 10] }))).toBeUndefined();
    expect(studioBg3dTargetCut(words)).toBeUndefined();
    expect(plan([cut({ height: Number.NaN })])).toEqual({ placement: visible() });
  });
});

describe("고른 컷에 넣는 3D 배경의 차례", () => {
  it("컷 바로 위, 컷 안에 이미 있는 그림과 말풍선의 뒤에 넣는다", () => {
    expect(plan([ink("under", [0, 0, 10, 10]), cut(), ink("face", [100, 8100, 200, 8200]), words]).at).toBe(2);
    expect(plan([cut()]).at).toBe(1);
  });

  it("컷과 한 폴더에 든 그림이 이어지면 폴더를 가르지 않게 맨 앞에 넣는다", () => {
    const groups = [createLayerGroup("scene", "1컷")];
    expect(plan([cut({ groupId: "scene" }), ink("face", [100, 8100, 200, 8200], { groupId: "scene" })], groups)).not.toHaveProperty("at");
    expect(plan([cut({ groupId: "scene" }), words], groups).at).toBe(1);
  });

  it("바로 위의 것이 아래에 클리핑되어 있으면 그 기준을 바꾸지 않게 맨 앞에 넣는다", () => {
    expect(plan([cut(), ink("shade", [100, 8100, 200, 8200], { clipBelow: true })])).not.toHaveProperty("at");
  });

  it("전에 지운 자리에 구멍이 나지 않게, 아래까지 지우는 획이 컷에 걸치면 맨 앞에 넣는다", () => {
    const rubbed = (over: object = {}, points = [100, 8100, 300, 8100]) => ink("rubbed", points, { mode: "eraser", ...over });
    expect(plan([cut(), rubbed()])).not.toHaveProperty("at");
    expect(plan([cut(), words, rubbed()])).not.toHaveProperty("at");
    // 다른 컷을 지운 획이나, 자기 레이어만 지우는 획은 이 배경을 지우지 않는다.
    expect(plan([cut(), rubbed({}, [100, 300, 300, 300])]).at).toBe(1);
    const own = { ...createLayerGroup("layer", "선화"), compositePath: [{ id: "erase:layer" }] };
    expect(plan([cut(), rubbed({ groupId: "layer" })], [own]).at).toBe(1);
  });

  it("어디에 놓였는지 알리고, 컷을 고르지 않았으면 알리지 않는다", () => {
    const elements = [cut(), words];
    const behind = plan(elements);
    expect(describeStudioBg3dInsertion(behind)).toContain("그림과 말풍선은 그 앞에");
    expect(describeStudioBg3dInsertion(behind, false)).toContain("맨 앞에 넣었어요");
    expect(describeStudioBg3dInsertion(plan(elements, [], words))).toBeNull();
    expect(describeStudioBg3dInsertion(undefined)).toBeNull();
    useI18n.setState({ lang: "en" });
    expect(describeStudioBg3dInsertion(behind)).toContain("behind its art and balloons");
  });
});

describe("3D 배경의 작화 레이어를 다시 만들 때의 컷 연결", () => {
  const source = { width: 1080, height: 1920 };
  const frames = [cut()];
  const placed = place(source, plan(frames), frames);
  const template = place(source, undefined, frames);
  const group = createLayerGroup("group", "3D 배경");
  const color: ImageEl = {
    ...placed, id: "color", groupId: group.id, bg3dLtBundleId: "scene",
    bg3dLtRole: "color", bg3dLtRenderMode: "separated", bg3dScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  };
  const update = (members: readonly ImageEl[], roles: StudioBg3dLtLayerRole[], newElementTemplate: ImageEl = template) =>
    planStudioBg3dLtLayers<El, StudioBg3dSceneDocument>({
      elements: [...frames, ...members], groups: [group], targetElementId: color.id,
      allocations: { elementIds: { tone: "tone", "main-line": "line" } },
      render: {
        kind: "separated", ...source, bg3dScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
        layers: roles.map(role => ({ role, pngDataUrl: PAGE.src, ...source })),
      },
      newElementTemplate,
    });

  it("세로 배경의 컬러를 톤과 주선으로 바꿔도 새 레이어 둘 다 처음 고른 가로 컷에 남는다", () => {
    expect(color.frameClipId).toBe("cut");
    expect(containingPanel({ ...color, frameClipId: undefined }, frames)).toBeNull();
    const result = update([color], ["tone", "main-line"]);
    if (!result.ok) throw new Error(result.code);
    expect(result.createdElementIds).toEqual(["tone", "line"]);
    expect(result.removedElementIds).toEqual(["color"]);
    const images = result.nextElements.filter(el => el.type === "image");
    expect(images.map(image => containingPanel(image, result.nextElements)?.id)).toEqual(["cut", "cut"]);
    expect(images[1]?.bg3dScene).toBe(DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT);
  });

  it("같은 비율로 다시 찍으면 올림한 컷 높이와 손으로 옮긴 위치를 지킨다", () => {
    const moved = { ...color, x: 37, y: 481.5, width: 601, height: Math.ceil(601 * source.height / source.width) };
    expect(moved.height).toBe(1069);
    const result = update([moved], ["color", "main-line"]);
    if (!result.ok) throw new Error(result.code);
    for (const image of result.nextElements.slice(1)) {
      expect(image).toMatchObject({ x: moved.x, y: moved.y, width: moved.width, height: moved.height, frameClipId: "cut" });
    }
    const changed = update([{ ...moved, height: 700 }], ["color"]);
    if (!changed.ok) throw new Error(changed.code);
    expect(changed.nextElements[1]).toMatchObject({ x: moved.x, y: moved.y, width: moved.width, height: 1068 });
  });

  it("새 주선은 컷 연결과 자르기 해제만 물려받고 채색 레이어의 이름·불투명도·숨김은 유지한다", () => {
    const style = { name: "밤 채색", opacity: 0.35, hidden: true };
    const original = Object.freeze({ ...color, ...style, noClip: true });
    const result = update([original], ["color", "main-line"]);
    if (!result.ok) throw new Error(result.code);
    expect(result.nextElements[1]).toMatchObject({ ...style, id: "color", frameClipId: "cut", noClip: true });
    const line = result.nextElements[2];
    expect(line).toMatchObject({ id: "line", frameClipId: "cut", noClip: true });
    expect(line?.name).not.toBe(style.name);
    expect(line).not.toHaveProperty("opacity");
    expect(line).not.toHaveProperty("hidden");
  });

  it("자동 자르기를 쓰는 묶음에는 새 그림에 남아 있던 다른 컷이나 자르기 해제 설정을 가져오지 않는다", () => {
    const other = Object.freeze({ ...template, frameClipId: "other", noClip: true });
    const result = update([{ ...color, frameClipId: undefined }], ["color", "tone"], other);
    if (!result.ok) throw new Error(result.code);
    const tone = result.nextElements[2];
    expect(tone).toMatchObject({ id: "tone" });
    expect(tone).not.toHaveProperty("frameClipId");
    expect(tone).not.toHaveProperty("noClip");
  });

  it("자르기를 켠 레이어와 기본 설정이 섞여도 같은 컷에 주선을 추가한다", () => {
    const tone: ImageEl = { ...color, id: "tone", bg3dLtRole: "tone" };
    const result = update([{ ...color, bg3dScene: undefined, noClip: false }, tone], ["color", "tone", "main-line"]);
    if (!result.ok) throw new Error(result.code);
    expect(result.nextElements[3]).toMatchObject({ id: "line", frameClipId: "cut", noClip: false });
    expect(result.nextElements[2]).not.toHaveProperty("noClip");
  });

  it.each([{ frameClipId: "other" }, { frameClipId: undefined }, { noClip: true }])(
    "연결이나 자르기가 다른 묶음은 레이어 추가만 막고 기존 설정은 그대로 갱신한다 (%o)",
    (clip) => {
      const tone: ImageEl = { ...color, id: "tone", bg3dLtRole: "tone", ...clip };
      const members = [{ ...color, bg3dScene: undefined }, tone];
      expect(update(members, ["color", "tone", "main-line"])).toEqual({
        ok: false, code: "inconsistent-bundle-geometry.placement",
      });
      const refreshed = update(members, ["color", "tone"]);
      if (!refreshed.ok) throw new Error(refreshed.code);
      expect(refreshed.nextElements[1]?.frameClipId).toBe("cut");
      expect(refreshed.nextElements[2]).toMatchObject(clip);
    },
  );
});
