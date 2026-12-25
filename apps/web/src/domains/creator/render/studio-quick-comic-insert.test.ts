import { describe, expect, it } from "vitest";

import { CANVAS_W } from "../studio-assets";
import { assembleComipoPage } from "../workspace/quick-comic-assembly";
import {
  collectStudioDecorRefs,
  frameDecorHasNoPairwiseOverlap,
} from "../workspace/quick-comic-incremental";
import {
  mutateComipoSnapshot,
  postInsertFramesComposable,
  type StudioCanvasSnapshot,
} from "../workspace/quick-comic-insert";
import { STUDIO_PROJECT_MAX_CANVAS_HEIGHT } from "../project/project-file";
import {
  frameElFromPanel,
  runStudioPageAddDialogueBubbles,
  runStudioPageAddSceneTemplate,
  studioCanvasSnapshotFromElements,
  studioSpawnCenter,
  type StudioElementLike,
  type StudioPageInsertState,
} from "../workspace/quick-comic-shipped";
import { materializePanelLayout, PANEL_LAYOUTS } from "../canvas/panel-layouts";
import { SCENE_TEMPLATES } from "../workspace/scene-templates";

import type { StudioDecorElement } from "../workspace/quick-comic-incremental";

type TestElement = StudioElementLike & Record<string, unknown>;

const STUDIO_CANVAS_H = 2000;

let idSeq = 0;
function nextId() {
  idSeq += 1;
  return `el-${idSeq}`;
}

function assemblyToElements(layoutId: string): TestElement[] {
  const assembled = assembleComipoPage({ layoutId })!;
  const elements: TestElement[] = [];
  for (const seed of assembled.seeds) {
    const id = nextId();
    if (seed.type === "frame") {
      elements.push({
        id,
        type: "frame",
        x: seed.x,
        y: seed.y,
        width: seed.width,
        height: seed.height,
      });
    } else if (seed.type === "bubble") {
      elements.push({
        id,
        type: "bubble",
        variant: seed.variant,
        text: seed.text,
        x: seed.x,
        y: seed.y,
        width: seed.width,
        height: seed.height,
        fill: seed.fill,
        textFill: seed.textFill,
        rotation: seed.rotation,
      });
    }
  }
  return elements;
}

/** StudioPage.studioInsertState() 와 동일한 입력 조립. */
function studioPageState(
  elements: TestElement[],
  opts?: {
    canvasH?: number;
    selectedId?: string | null;
    viewCenter?: { x: number; y: number } | null;
  }
): StudioPageInsertState {
  const selectedEl =
    opts?.selectedId != null
      ? elements.find((e) => e.id === opts.selectedId && e.type === "frame")
      : null;
  return {
    elements,
    canvasH: opts?.canvasH ?? STUDIO_CANVAS_H,
    canvasW: CANVAS_W,
    viewCenter: opts?.viewCenter,
    selected:
      selectedEl &&
      selectedEl.x != null &&
      selectedEl.y != null &&
      selectedEl.width != null &&
      selectedEl.height != null
        ? {
            type: "frame",
            x: selectedEl.x,
            y: selectedEl.y,
            width: selectedEl.width,
            height: selectedEl.height,
          }
        : null,
  };
}

function assemblyToSnapshot(layoutId: string): StudioCanvasSnapshot {
  return studioCanvasSnapshotFromElements(assemblyToElements(layoutId));
}

describe("runStudioPageAddSceneTemplate / runStudioPageAddDialogueBubbles", () => {
  const talkLayout = PANEL_LAYOUTS.find((l) => l.id === "layout_talk_2_bubbles")!;
  const top = talkLayout.frames[0]!;

  it("addSceneTemplate: spawnCenter + pickTarget + commit removes layout placeholder", () => {
    const elements = assemblyToElements(talkLayout.id);
    const layoutBubble = elements.find(
      (e) => e.type === "bubble" && e.text === "대사를 입력"
    )!;
    const state = studioPageState(elements, { canvasH: talkLayout.canvasH });

    expect(studioSpawnCenter(state)).toEqual([CANVAS_W / 2, talkLayout.canvasH / 2]);

    const result = runStudioPageAddSceneTemplate(state, "confession", nextId);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const snapshot = studioCanvasSnapshotFromElements(result.elements);
    expect(snapshot.decor.some((d) => d.id === layoutBubble.id)).toBe(false);
    expect(postInsertFramesComposable(snapshot.frames, snapshot.decor)).toBe(true);

    const topSeeds = collectStudioDecorRefs(top, snapshot.decor).map((r) => r.seed);
    expect(frameDecorHasNoPairwiseOverlap(top, topSeeds)).toBe(true);
  });

  it("addSceneTemplate: selected frame drives spawnCenter like StudioPage", () => {
    const elements = assemblyToElements(talkLayout.id);
    const frameEl = elements.find((e) => e.type === "frame")!;
    const state = studioPageState(elements, { selectedId: frameEl.id });

    const [cx, cy] = studioSpawnCenter(state);
    expect(cx).toBe(frameEl.x! + frameEl.width! / 2);
    expect(cy).toBe(frameEl.y! + frameEl.height! / 2);

    const result = runStudioPageAddSceneTemplate(state, "confession", nextId);
    expect(result.ok).toBe(true);
  });

  it("addSceneTemplate: current visible center wins over the long document center", () => {
    const state = studioPageState([], {
      canvasH: 6000,
      viewCenter: { x: 360, y: 4200 },
    });

    expect(studioSpawnCenter(state)).toEqual([360, 4200]);
    const result = runStudioPageAddSceneTemplate(state, "confession", nextId);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const frame = result.elements.find((element) => element.type === "frame");
    expect(frame?.y).toBe(3970);
  });

  it("addSceneTemplate: clamps a new scene inside the bottom of a long document", () => {
    const state = studioPageState([], {
      canvasH: 6_000,
      viewCenter: { x: 360, y: 5_980 },
    });

    const result = runStudioPageAddSceneTemplate(state, "confession", nextId);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const frame = result.elements.find((element) => element.type === "frame");
    expect(frame?.y).toBe(5_516);
    expect((frame?.y ?? 0) + (frame?.height ?? 0)).toBeLessThanOrEqual(5_976);
  });

  it("addSceneTemplate: creates near the current empty work area instead of jumping to the first frame", () => {
    const elements: TestElement[] = [
      { id: "top-frame", type: "frame", x: 24, y: 24, width: 672, height: 480 },
    ];
    const state = studioPageState(elements, {
      canvasH: 6_000,
      viewCenter: { x: 360, y: 4_200 },
    });

    const result = runStudioPageAddSceneTemplate(state, "confession", nextId);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const frames = result.elements.filter((element) => element.type === "frame");
    expect(frames).toHaveLength(2);
    expect(frames.some((frame) => frame.y === 3_970)).toBe(true);
  });

  it("addDialogueBubbles: scene then dialogue quickstart stays composable", () => {
    let elements = assemblyToElements(talkLayout.id);
    const scene = runStudioPageAddSceneTemplate(
      studioPageState(elements, { canvasH: talkLayout.canvasH }),
      "confession",
      nextId
    );
    expect(scene.ok).toBe(true);
    if (!scene.ok) return;
    elements = scene.elements as TestElement[];

    const dialogue = runStudioPageAddDialogueBubbles(
      studioPageState(elements, { canvasH: talkLayout.canvasH }),
      "민수: 스튜디오에 오신 걸 환영해요!\n지영: 3D 캐릭터를 써 보세요.",
      nextId
    );
    expect(dialogue.ok).toBe(true);
    if (!dialogue.ok) return;

    const snapshot = studioCanvasSnapshotFromElements(dialogue.elements);
    expect(postInsertFramesComposable(snapshot.frames, snapshot.decor)).toBe(true);
  });

  it("addSceneTemplate: overcrowded selected frame returns ok:false without mutating input", () => {
    const elements: TestElement[] = [
      { id: "f1", type: "frame", x: top.x, y: top.y, width: top.width, height: top.height },
      {
        id: "big-1",
        type: "bubble",
        variant: "speech",
        text: "긴 대사 A",
        x: top.x + 40,
        y: top.y + 40,
        width: 280,
        height: 480,
        fill: "#fff",
        textFill: "#000",
        rotation: 0,
      },
    ];
    const before = structuredClone(elements);
    const result = runStudioPageAddSceneTemplate(
      studioPageState(elements, { selectedId: "f1" }),
      "confession",
      nextId
    );
    expect(result.ok).toBe(false);
    expect(elements).toEqual(before);
  });

  it("addSceneTemplate off-frame: spawnCenter origin blocks pre-existing decor overlap", () => {
    const originY = Math.max(20, Math.round(STUDIO_CANVAS_H / 2 - 240));
    const virtualFrame = { x: 24, y: originY, width: CANVAS_W - 48, height: 480 };
    const elements: TestElement[] = [
      {
        id: "blocker",
        type: "bubble",
        variant: "speech",
        text: "이미 차지",
        x: virtualFrame.x + 40,
        y: virtualFrame.y + 40,
        width: 400,
        height: 400,
        fill: "#fff",
        textFill: "#000",
        rotation: 0,
      },
    ];
    const result = runStudioPageAddSceneTemplate(
      studioPageState(elements, { canvasH: STUDIO_CANVAS_H }),
      "action-impact",
      nextId
    );
    expect(result.ok).toBe(false);
  });

  it("addSceneTemplate off-frame confession: commits frame + decor via spawnCenter", () => {
    const state = studioPageState([], { canvasH: STUDIO_CANVAS_H });
    const result = runStudioPageAddSceneTemplate(state, "confession", nextId);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.elements.some((e) => e.type === "frame")).toBe(true);
    const snapshot = studioCanvasSnapshotFromElements(result.elements);
    expect(postInsertFramesComposable(snapshot.frames, snapshot.decor)).toBe(true);
  });

  it("addDialogueBubbles off-frame: empty canvas commits virtual dialogue frame", () => {
    const result = runStudioPageAddDialogueBubbles(
      studioPageState([], { canvasH: STUDIO_CANVAS_H }),
      "민수: 안녕\n지영: 반가워",
      nextId
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const snapshot = studioCanvasSnapshotFromElements(result.elements);
    expect(snapshot.frames).toHaveLength(1);
    expect(snapshot.decor.length).toBeGreaterThan(0);
    expect(postInsertFramesComposable(snapshot.frames, snapshot.decor)).toBe(true);
  });

  it("addDialogueBubbles: empty script returns ok:false", () => {
    const elements = assemblyToElements(talkLayout.id);
    expect(
      runStudioPageAddDialogueBubbles(studioPageState(elements), "   ", nextId).ok
    ).toBe(false);
  });

  it("두 번째 컷에만 대사를 넣고 기존 컷·말풍선·그림의 겹침 순서를 보존한다", () => {
    const elements: TestElement[] = [
      { id: "frame1", type: "frame", x: 24, y: 32, width: 600, height: 600 },
      { id: "existing", type: "bubble", variant: "speech", text: "먼저 온 대사",
        x: 100, y: 100, width: 160, height: 70, fill: "#fff", textFill: "#000", rotation: 0 },
      { id: "paint", type: "draw" },
      { id: "frame2", type: "frame", x: 24, y: 720, width: 600, height: 800 },
    ];
    const result = runStudioPageAddDialogueBubbles(studioPageState(elements), "하나: 안녕\n둘: 반가워", nextId, "frame2");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.elements.slice(0, elements.length)).toEqual(elements);
    const added = result.snapshot.decor.filter(element => element.id !== "existing");
    expect(added.map(element => element.type === "bubble" && element.text)).toEqual(["안녕", "반가워"]);
    for (const bubble of added) {
      if (bubble.type !== "bubble") throw new Error("선택한 컷에는 말풍선만 추가되어야 합니다.");
      expect(bubble.y).toBeGreaterThanOrEqual(720);
      expect(bubble.y + bubble.height).toBeLessThanOrEqual(1520);
    }
  });

  it.each([{ locked: true }, { hidden: true }, { width: 0 }, { x: NaN }, { type: "image" }])(
    "지정한 컷에 배치할 수 없으면 다른 컷에 대사를 넣지 않는다 (%o)", override => {
      const first = { id: "first", type: "frame", x: 24, y: 32, width: 600, height: 600 };
      const state = studioPageState([first, { ...first, id: "target", y: 720, ...override }]);
      expect(runStudioPageAddDialogueBubbles(state, "손님: 안녕하세요", nextId, "target")).toEqual({ ok: false });
      expect(runStudioPageAddDialogueBubbles(state, "손님: 안녕하세요", nextId, "removed")).toEqual({ ok: false });
    },
  );
});

describe("mutateComipoSnapshot low-level contract", () => {
  const talkLayout = PANEL_LAYOUTS.find((l) => l.id === "layout_talk_2_bubbles")!;

  it("postInsertFramesComposable rejects decor without frames to check", () => {
    const decor: StudioDecorElement[] = [
      {
        id: "solo",
        type: "bubble",
        variant: "speech",
        text: "고아 decor",
        x: 100,
        y: 100,
        width: 120,
        height: 80,
        fill: "#fff",
        textFill: "#000",
        rotation: 0,
      },
    ];
    expect(postInsertFramesComposable([], decor)).toBe(false);
  });

  it("materializePanelLayout seeds remain valid assembly inputs", () => {
    const snapshot = assemblyToSnapshot(talkLayout.id);
    const { seeds } = materializePanelLayout(talkLayout);
    expect(seeds.length).toBeGreaterThan(0);
    expect(snapshot.frames.length).toBeGreaterThan(0);
  });

  it("frameElFromPanel preserves template frame styling (bgColor, stroke, strokeWidth, dashStyle)", () => {
    const styled = frameElFromPanel(
      {
        x: 30,
        y: 24,
        width: 660,
        height: 440,
        bgColor: "#f3efe7",
        stroke: "#b9ad97",
        strokeWidth: 2,
        dashStyle: "dashed",
      },
      "frame-styled",
    );
    expect(styled).toEqual({
      id: "frame-styled",
      type: "frame",
      x: 30,
      y: 24,
      width: 660,
      height: 440,
      bgColor: "#f3efe7",
      stroke: "#b9ad97",
      strokeWidth: 2,
      dashStyle: "dashed",
    });
  });

  it("canonical 6 scene templates preserve every frame, styling, canvasH expansion, and readable bubbles", () => {
    const canonical: ReadonlyArray<{ id: string; minFrames: number; minCanvasH: number }> = [
      { id: "webtoon-vertical-standard-4cut", minFrames: 4, minCanvasH: 1168 },
      { id: "rofan-climax-splash-cut", minFrames: 2, minCanvasH: 1080 },
      { id: "confession", minFrames: 1, minCanvasH: 1080 },
      { id: "action-impact", minFrames: 1, minCanvasH: 1080 },
      { id: "daily-talk", minFrames: 2, minCanvasH: 1080 },
      { id: "school-exam-silence", minFrames: 2, minCanvasH: 1080 },
    ];
    for (const item of canonical) {
      const result = runStudioPageAddSceneTemplate(
        studioPageState([], { canvasH: 1080 }),
        item.id,
        nextId,
      );
      expect(result.ok, item.id).toBe(true);
      if (!result.ok) continue;
      const frames = result.elements.filter((el) => el.type === "frame");
      const bubbles = result.elements.filter((el) => el.type === "bubble");
      expect(frames.length, item.id).toBe(item.minFrames);
      expect(result.canvasH, item.id).toBeGreaterThanOrEqual(item.minCanvasH);
      for (const bubble of bubbles) {
        expect(bubble.width ?? 0, `${item.id} bubble width`).toBeGreaterThanOrEqual(120);
        expect(bubble.height ?? 0, `${item.id} bubble height`).toBeGreaterThanOrEqual(50);
      }
      expect(postInsertFramesComposable(result.snapshot.frames, result.snapshot.decor), item.id).toBe(true);
    }

    // flashback preserves dashed stroke style
    const flashback = runStudioPageAddSceneTemplate(studioPageState([], { canvasH: 1080 }), "flashback", nextId);
    expect(flashback.ok).toBe(true);
    if (flashback.ok) {
      const frame = flashback.elements.find((el) => el.type === "frame") as Record<string, unknown>;
      expect(frame.bgColor).toBe("#f3efe7");
      expect(frame.stroke).toBe("#b9ad97");
      expect(frame.strokeWidth).toBe(2);
      expect(frame.dashStyle).toBe("dashed");
    }
  });

  it("sweeps all 55 non-illustrated scene templates with ok:true, full frame preservation, and readable bubbles", () => {
    const nonIllustrated = SCENE_TEMPLATES.filter((template) => !template.id.startsWith("illustrated-"));
    expect(nonIllustrated).toHaveLength(55);

    for (const template of nonIllustrated) {
      const raw = template.build(0, 0);
      const rawFrames = raw.filter((seed) => seed.type === "frame");
      const rawBubbles = raw.filter((seed) => seed.type === "bubble");

      const emptyCanvasResult = runStudioPageAddSceneTemplate(
        studioPageState([], { canvasH: 1080 }),
        template.id,
        nextId,
      );
      expect(emptyCanvasResult.ok, `${template.id} on empty canvas`).toBe(true);
      if (!emptyCanvasResult.ok) continue;

      const frames = emptyCanvasResult.elements.filter((el) => el.type === "frame");
      const bubbles = emptyCanvasResult.elements.filter((el) => el.type === "bubble");
      expect(frames.length, `${template.id} frame count`).toBe(Math.max(1, rawFrames.length));
      expect(bubbles.length, `${template.id} bubble count`).toBe(rawBubbles.length);
      for (const bubble of bubbles) {
        expect(bubble.width ?? 0, `${template.id} readable width`).toBeGreaterThanOrEqual(120);
        expect(bubble.height ?? 0, `${template.id} readable height`).toBeGreaterThanOrEqual(50);
      }
      for (let i = 0; i < rawFrames.length; i++) {
        const rawFrame = rawFrames[i]!;
        const committedFrame = frames[i] as Record<string, unknown>;
        if (rawFrame.bgColor !== undefined) expect(committedFrame.bgColor, `${template.id}[${i}].bgColor`).toBe(rawFrame.bgColor);
        if (rawFrame.stroke !== undefined) expect(committedFrame.stroke, `${template.id}[${i}].stroke`).toBe(rawFrame.stroke);
        if (rawFrame.strokeWidth !== undefined) expect(committedFrame.strokeWidth, `${template.id}[${i}].strokeWidth`).toBe(rawFrame.strokeWidth);
        if (rawFrame.dashStyle !== undefined) expect(committedFrame.dashStyle, `${template.id}[${i}].dashStyle`).toBe(rawFrame.dashStyle);
      }
      expect(
        postInsertFramesComposable(emptyCanvasResult.snapshot.frames, emptyCanvasResult.snapshot.decor),
        `${template.id} composable`,
      ).toBe(true);

      // Populated canvas with an existing frame at top must also succeed cleanly.
      const populatedResult = runStudioPageAddSceneTemplate(
        studioPageState([{ id: "existing-top", type: "frame", x: 30, y: 24, width: 660, height: 480 }], { canvasH: 1080 }),
        template.id,
        nextId,
      );
      expect(populatedResult.ok, `${template.id} on populated canvas`).toBe(true);
    }
  });

  it("offsets single-frame template below existing frames when createFrameAtOrigin overlaps frame 1", () => {
    const existingFrame = { x: 30, y: 24, width: 660, height: 480 };
    const result = mutateComipoSnapshot(
      { frames: [existingFrame], decor: [] },
      { kind: "scene", templateId: "confession", originY: 120, createFrameAtOrigin: true },
      nextId,
      CANVAS_W,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.frames).toHaveLength(2);
    const addedFrame = result.snapshot.frames[1]!;
    expect(addedFrame.y).toBeGreaterThanOrEqual(existingFrame.y + existingFrame.height + 40);
    expect(postInsertFramesComposable(result.snapshot.frames, result.snapshot.decor)).toBe(true);
  });

  it("clamps generated frame X and width inside narrow canvases (< CANVAS_W)", () => {
    const narrowWidth = 420;
    for (const templateId of ["confession", "daily-talk", "webtoon-vertical-standard-4cut"] as const) {
      const result = runStudioPageAddSceneTemplate(
        {
          elements: [],
          canvasH: 1200,
          canvasW: narrowWidth,
          selected: null,
        },
        templateId,
        nextId,
      );
      expect(result.ok, `${templateId} narrow canvas`).toBe(true);
      if (!result.ok) continue;
      const frames = result.elements.filter((el) => el.type === "frame");
      expect(frames.length, `${templateId} frame count`).toBeGreaterThan(0);
      for (const frame of frames) {
        expect(frame.x ?? -1, `${templateId} x >= 0`).toBeGreaterThanOrEqual(0);
        expect(frame.width ?? 0, `${templateId} width >= 1`).toBeGreaterThanOrEqual(1);
        expect((frame.x ?? 0) + (frame.width ?? 0), `${templateId} x + w <= narrowWidth`).toBeLessThanOrEqual(narrowWidth);
      }
      expect(postInsertFramesComposable(result.snapshot.frames, result.snapshot.decor), `${templateId} composable`).toBe(true);
    }
  });

  it("enforces STUDIO_PROJECT_MAX_CANVAS_HEIGHT cap on polygon frame dialogue insertion", () => {
    const polygonFrame: TestElement = {
      id: "poly-bottom",
      type: "frame",
      x: 24,
      y: STUDIO_PROJECT_MAX_CANVAS_HEIGHT - 10,
      width: 600,
      height: 400,
      points: [0, 0, 600, 0, 600, 400, 0, 400],
    };
    const result = runStudioPageAddDialogueBubbles(
      studioPageState([polygonFrame], { canvasH: STUDIO_PROJECT_MAX_CANVAS_HEIGHT }),
      "하나: 안녕",
      nextId,
      "poly-bottom",
    );
    expect(result).toEqual({ ok: false });
  });
});
