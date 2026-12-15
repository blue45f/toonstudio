import { afterEach, describe, expect, it } from "vitest";

import {
  CommandBus,
  createEmptyScene,
  polylineToPath,
  sceneDigest,
  solidPaint,
  type SceneNodeIR,
} from "@toonstudio/studio-project-model";

import {
  EMPTY_STUDIO_LAYER_SOLO_STATE,
  applyLayerSoloToggle,
  clearStudioLayerSolo,
  createRecentlyDeletedLedger,
  findEmptyLayerIds,
  planDeleteEmptyLayers,
  purgeRecentlyDeletedEntry,
  recordRecentlyDeletedEntry,
  restoreRecentlyDeletedEntry,
  type LayerMaintenanceItem,
} from "../layer/studio-layer-quick-maintenance";
import {
  EMPTY_LAYER_EFFECTS_STACK,
  addLayerEffect,
  applyReliefLighting,
  computeEffectsBBoxPadding,
  createDefaultLayerEffect,
  reorderLayerEffect,
  toggleLayerEffect,
  updateLayerEffect,
} from "../layer/studio-layer-effects-stack";
import { planStudioGpuFilterChain } from "../render/studio-gpu-filter-plan";
import {
  applyImageFilters,
  buildImageFilters,
  registerStudioKonvaFilters,
} from "../render/studio-konva-filters";
import {
  openStudioLocalDatabase,
  type StudioLocalDatabase,
  type StudioSqliteApiHandle,
} from "../workspace/local-database";
import { createSqliteJournalStore } from "../storage/sqlite-journal-store";
import {
  STUDIO_CRDT_LAYER_GROUP_PAYLOAD_VERSION,
  STUDIO_CRDT_PAGE_PAYLOAD_VERSION,
  STUDIO_CRDT_SCENE_ELEMENT_PAYLOAD_VERSION,
  STUDIO_CRDT_STROKE_PAYLOAD_VERSION,
  StudioCrdtDocument,
} from "./studio-crdt-document";
import { compactStudioCrdtSnapshot } from "./studio-crdt-document-helpers";
import type {
  StudioCrdtLayerGroupInput,
  StudioCrdtSceneElementInput,
  StudioCrdtStrokeInput,
} from "./studio-crdt-document-types";
import { SqliteStudioCrdtOutbox } from "./studio-crdt-outbox";
import {
  STUDIO_CRDT_PROTOCOL_VERSION,
  encodeStudioCrdtUpdate,
  parsePersistedStudioCrdtUpdateRequest,
  type StudioCrdtUpdateRequest,
} from "./studio-crdt-protocol";

function makeUuid(index: number): string {
  const hex = index.toString(16).padStart(12, "0");
  return `10000000-0000-4000-8000-${hex}`;
}

function makeStrokeInput(
  index: number,
  pageId: string,
  layerId: string,
): StudioCrdtStrokeInput {
  const x = (index % 40) * 18;
  const y = Math.floor(index / 40) * 22;
  return {
    id: `stroke-${index}`,
    pageId,
    layerId,
    payload: {
      version: STUDIO_CRDT_STROKE_PAYLOAD_VERSION,
      type: "draw",
      kind: "freehand",
      mode: "pen",
      points: [x, y, x + 6, y + 4, x + 12, y + 9],
      pressures: [0.35, 0.72, 0.5],
      stroke: index % 2 === 0 ? "#18181b" : "#3f3f46",
      strokeWidth: 3 + (index % 5),
    },
  };
}

function makeSceneElementInput(
  index: number,
  pageId: string,
  layerId: string,
): StudioCrdtSceneElementInput {
  return {
    id: `element-${index}`,
    pageId,
    layerId,
    payload: {
      version: STUDIO_CRDT_SCENE_ELEMENT_PAYLOAD_VERSION,
      type: index % 2 === 0 ? "bubble" : "text",
      props:
        index % 2 === 0
          ? {
              variant: "round",
              text: `대사-${index}`,
              x: (index % 10) * 90,
              y: Math.floor(index / 10) * 140,
              width: 220,
              height: 120,
              fill: "#ffffff",
              textFill: "#111111",
              rotation: 0,
            }
          : {
              text: `효과음-${index}`,
              x: (index % 10) * 85,
              y: Math.floor(index / 10) * 130,
              width: 180,
              fontSize: 24,
              fill: "#111111",
              rotation: 0,
            },
    },
  };
}

function makeLayerGroupInput(
  id: string,
  pageId: string,
  name: string,
): StudioCrdtLayerGroupInput {
  return {
    id,
    pageId,
    payload: {
      version: STUDIO_CRDT_LAYER_GROUP_PAYLOAD_VERSION,
      props: {
        name,
        hidden: false,
        locked: false,
      },
    },
  };
}

function makeProjectStrokeNode(id: string, index: number): SceneNodeIR {
  const x = (index % 30) * 12;
  const y = Math.floor(index / 30) * 15;
  return {
    id,
    kind: "stroke-path",
    path: polylineToPath([
      [x, y],
      [x + 8, y + 6],
      [x + 16, y + 3],
    ]),
    paint: solidPaint(0.1, 0.1, 0.12),
    strokeWidth: 4,
    cap: "round",
    join: "round",
    miterLimit: 4,
    opacity: 1,
    blend: "src-over",
  };
}

let sqlite3Promise: Promise<StudioSqliteApiHandle> | null = null;
async function loadMemorySqliteHandle(): Promise<StudioSqliteApiHandle> {
  if (!sqlite3Promise) {
    sqlite3Promise = import("@sqlite.org/sqlite-wasm").then(
      async (mod) => (await mod.default()) as unknown as StudioSqliteApiHandle,
    );
  }
  return sqlite3Promise;
}

const openedDatabases: StudioLocalDatabase[] = [];
const openedCrdtDocs: StudioCrdtDocument[] = [];

afterEach(async () => {
  while (openedCrdtDocs.length > 0) {
    openedCrdtDocs.pop()?.destroy();
  }
  while (openedDatabases.length > 0) {
    await openedDatabases.pop()?.close();
  }
});

describe("스튜디오 야간 장기 내구성(Endurance) 스위트", () => {
  it("200~500개 오브젝트 누적 드로잉(무리셋)·CRDT 스냅샷 컴팩션에서 오류·메모리 발산 없이 수렴한다", () => {
    const primary = new StudioCrdtDocument();
    const replica = new StudioCrdtDocument();
    openedCrdtDocs.push(primary, replica);

    const pageId = "page-endurance-1";
    const deltas: Uint8Array[] = [];
    const unsubscribe = primary.subscribe((update) => {
      deltas.push(update);
      replica.applyUpdate(update);
    });

    primary.addPage({
      id: pageId,
      payload: {
        version: STUDIO_CRDT_PAGE_PAYLOAD_VERSION,
        props: { bg: "#ffffff", bgGrad: null, canvasH: 4800 },
      },
    });

    const layerIds = ["sketch", "ink", "tone", "lettering", "fx"];
    for (const [idx, layerId] of layerIds.entries()) {
      primary.addLayerGroup(makeLayerGroupInput(layerId, pageId, `레이어-${idx + 1}`));
    }

    const heapSamples: number[] = [process.memoryUsage().heapUsed];
    const totalStrokes = 320;
    const totalSceneElements = 80;

    // 무리셋으로 320개 스트로크와 80개 씬 요소(총 400개 오브젝트)를 누적 드로잉한다.
    for (let i = 0; i < totalStrokes; i += 1) {
      const layerId = layerIds[i % 3]!;
      const initial = makeStrokeInput(i, pageId, layerId);
      const initialPressures = initial.payload.pressures ?? [0.35, 0.72, 0.5];
      if (i % 2 === 0) {
        primary.beginStroke({
          ...initial,
          payload: {
            ...initial.payload,
            points: initial.payload.points.slice(0, 2),
            pressures: initialPressures.slice(0, 1),
          },
        });
        primary.appendStrokeSamples(initial.id, {
          points: initial.payload.points.slice(2),
          pressures: initialPressures.slice(1),
        });
        primary.finalizeStroke(initial.id);
      } else {
        primary.addStroke(initial);
      }

      if ((i + 1) % 80 === 0) {
        heapSamples.push(process.memoryUsage().heapUsed);
      }
    }

    for (let j = 0; j < totalSceneElements; j += 1) {
      primary.addSceneElement(
        makeSceneElementInput(j, pageId, layerIds[3 + (j % 2)]!),
      );
    }
    unsubscribe();

    expect(primary.getStrokes({ pageId })).toHaveLength(totalStrokes);
    expect(primary.getSceneElements({ pageId })).toHaveLength(totalSceneElements);
    expect(replica.getStrokes({ pageId })).toHaveLength(totalStrokes);
    expect(replica.getSceneElements({ pageId })).toHaveLength(totalSceneElements);
    expect(primary.getLayerGroups({ pageId })).toHaveLength(layerIds.length);
    expect(
      primary.getStrokes({ pageId }).every((stroke) => stroke.status === "finalized"),
    ).toBe(true);

    // 누적 델타를 단일 스냅샷으로 컴팩션하고 새 문서에서 무결성 복원을 검증한다.
    const compacted = compactStudioCrdtSnapshot(deltas);
    expect(compacted.rawBytes).toBeGreaterThan(0);
    expect(compacted.compactedBytes).toBeGreaterThan(0);
    expect(compacted.compactedBytes).toBeLessThanOrEqual(compacted.rawBytes);

    const restored = new StudioCrdtDocument(compacted.compacted);
    openedCrdtDocs.push(restored);
    expect(restored.getStrokes({ pageId })).toHaveLength(totalStrokes);
    expect(restored.getSceneElements({ pageId })).toHaveLength(totalSceneElements);
    expect(restored.getLayerGroups({ pageId })).toHaveLength(layerIds.length);

    const peakGrowthMb =
      (Math.max(...heapSamples) - heapSamples[0]!) / (1024 * 1024);
    expect(peakGrowthMb).toBeLessThan(128);
  });

  it("레이어 생성·솔로 토글·빈 레이어 정리·휴지통 복구 및 CRDT 그룹 정합성을 검증한다", () => {
    const doc = new StudioCrdtDocument();
    openedCrdtDocs.push(doc);

    const pageId = "page-layer-maintenance";
    doc.addPage({
      id: pageId,
      payload: {
        version: STUDIO_CRDT_PAGE_PAYLOAD_VERSION,
        props: { bg: "#ffffff", bgGrad: null, canvasH: 1800 },
      },
    });

    const maintenanceItems: LayerMaintenanceItem[] = [];
    for (let i = 0; i < 16; i += 1) {
      const id = `layer-${i + 1}`;
      const populated = i % 3 !== 0;
      doc.addLayerGroup(makeLayerGroupInput(id, pageId, `레이어 ${i + 1}`));
      if (populated) {
        doc.addStroke(makeStrokeInput(i, pageId, id));
      }
      maintenanceItems.push({
        id,
        label: `레이어 ${i + 1}`,
        zIndex: i,
        hidden: i === 2,
        locked: false,
        isEmpty: !populated,
        strokeCount: populated ? 1 : 0,
        pixelCount: populated ? 480 : 0,
      });
    }

    // 1. 반복 솔로 전환 및 해제 시 기존 hidden 상태가 정확히 보존된다.
    let soloState = EMPTY_STUDIO_LAYER_SOLO_STATE;
    let hiddenIds = new Set<string>(["layer-3"]);

    for (const targetId of ["layer-2", "layer-5", "layer-2"]) {
      const toggled = applyLayerSoloToggle(
        soloState,
        targetId,
        maintenanceItems,
        hiddenIds,
      );
      soloState = toggled.state;
      hiddenIds = new Set(toggled.localHiddenIds);
    }
    expect(soloState.soloId).toBe("layer-2");

    const cleared = clearStudioLayerSolo(soloState);
    soloState = cleared.state;
    hiddenIds = new Set(cleared.localHiddenIds);
    expect(soloState.soloId).toBeNull();
    expect(soloState.snapshotLocalHidden).toBeNull();
    expect(hiddenIds.has("layer-3")).toBe(true);
    expect(hiddenIds.has("layer-2")).toBe(false);

    // 2. 빈 레이어만 선별 삭제한 뒤 휴지통 원장에서 복구하고 CRDT 그룹을 부활시킨다.
    const emptyIds = findEmptyLayerIds(maintenanceItems);
    expect(emptyIds).toEqual(["layer-1", "layer-4", "layer-7", "layer-10", "layer-13", "layer-16"]);

    const plan = planDeleteEmptyLayers(maintenanceItems);
    expect(plan.emptyIds).toEqual(emptyIds);
    expect(plan.emptyItems).toHaveLength(6);

    for (const emptyId of plan.emptyIds) {
      expect(doc.deleteLayerGroup(pageId, emptyId)).toBe(true);
    }
    expect(doc.getLayerGroups({ pageId })).toHaveLength(10);

    let ledger = createRecentlyDeletedLedger([], 12);
    ledger = recordRecentlyDeletedEntry(ledger, {
      kind: "layer",
      pageKey: pageId,
      items: plan.emptyItems,
      label: "빈 레이어 일괄 정리",
      deletedAtIso: "2026-12-07T02:00:00.000Z",
    });
    expect(ledger.entries).toHaveLength(1);

    const restoredEntry = restoreRecentlyDeletedEntry(
      ledger,
      ledger.entries[0]!.entryId,
    );
    expect(restoredEntry.restored?.items.map((item) => item.id)).toEqual(emptyIds);
    expect(restoredEntry.nextLedger.entries).toHaveLength(0);

    for (const emptyId of emptyIds) {
      expect(doc.restoreLayerGroup(pageId, emptyId)).toBe(true);
    }
    expect(doc.getLayerGroups({ pageId })).toHaveLength(16);

    // 영구 비우기 동작까지 검증
    const purgeTarget = recordRecentlyDeletedEntry(restoredEntry.nextLedger, {
      kind: "layer",
      pageKey: pageId,
      items: [plan.emptyItems[0]!],
      deletedAtIso: "2026-12-07T02:05:00.000Z",
    });
    expect(purgeRecentlyDeletedEntry(purgeTarget).entries).toHaveLength(0);
  });

  it("광학 필터·레이어 효과 스택 반복 실행에서 NaN·픽셀 범위 이탈·메모리 발산 없이 안정 수렴한다", () => {
    let stack = EMPTY_LAYER_EFFECTS_STACK;
    const glow = createDefaultLayerEffect("glow", "fx-glow");
    const shadow = createDefaultLayerEffect("drop-shadow", "fx-shadow");
    const reliefEffect = createDefaultLayerEffect("relief", "fx-relief");
    if (reliefEffect.kind !== "relief") {
      throw new Error("Expected relief effect");
    }
    const border = createDefaultLayerEffect("border", "fx-border");

    stack = addLayerEffect(stack, glow);
    stack = addLayerEffect(stack, shadow);
    stack = addLayerEffect(stack, reliefEffect);
    stack = addLayerEffect(stack, border);
    stack = updateLayerEffect(stack, "fx-glow", { blur: 12 });
    stack = toggleLayerEffect(stack, "fx-border", false);
    stack = reorderLayerEffect(stack, 0, 2);

    const padding = computeEffectsBBoxPadding(stack);
    expect(padding.totalMargin).toBeGreaterThanOrEqual(18);
    expect(stack.effects).toHaveLength(4);

    const konvaShim = { Filters: {} };
    registerStudioKonvaFilters(konvaShim);

    const filterFields = {
      brightness: 0.12,
      contrast: 18,
      levelsBlack: 12,
      levelsWhite: 242,
      levelsGamma: 1.15,
      curve: [
        { x: 0, y: 0 },
        { x: 128, y: 144 },
        { x: 255, y: 255 },
      ],
      vignetteFx: { darkness: 35, size: 75, roundness: 85, feather: 40 },
    };

    const gpuChain = planStudioGpuFilterChain({
      brightness: filterFields.brightness,
      contrast: filterFields.contrast,
      levelsBlack: filterFields.levelsBlack,
      levelsWhite: filterFields.levelsWhite,
      levelsGamma: filterFields.levelsGamma,
      curve: filterFields.curve,
    });
    expect(gpuChain).not.toBeNull();
    expect(gpuChain![0]?.kernelId).toBe("lut-fused");
    expect(gpuChain![0]?.lut?.length).toBe(768);

    const { filters, attrs } = buildImageFilters(filterFields, konvaShim);
    expect(filters.length).toBeGreaterThan(0);

    const width = 32;
    const height = 32;
    const pixelBuffer = new Uint8ClampedArray(width * height * 4);
    const heapBefore = process.memoryUsage().heapUsed;

    for (let iteration = 0; iteration < 240; iteration += 1) {
      for (let i = 0; i < pixelBuffer.length; i += 4) {
        pixelBuffer[i] = (i + iteration) & 0xff;
        pixelBuffer[i + 1] = (i * 2 + iteration) & 0xff;
        pixelBuffer[i + 2] = (i * 3 + iteration) & 0xff;
        pixelBuffer[i + 3] = 220;
      }

      const imageData = { data: pixelBuffer, width, height };
      applyImageFilters(imageData, filters, attrs);
      const reliefResult = applyReliefLighting(
        pixelBuffer,
        width,
        height,
        reliefEffect,
      );
      expect(reliefResult.length).toBe(pixelBuffer.length);
      expect(Number.isNaN(reliefResult[0])).toBe(false);
    }

    const heapDeltaMb =
      (process.memoryUsage().heapUsed - heapBefore) / (1024 * 1024);
    expect(heapDeltaMb).toBeLessThan(96);
  });

  it("SQLite/OPFS-CRDT Outbox 및 CommandBus 저널 직렬화 왕복에서 유실·부활·발산 없이 복구된다", async () => {
    const database = await openStudioLocalDatabase({
      vfs: "memory",
      loadSqlite: loadMemorySqliteHandle,
    });
    openedDatabases.push(database);

    // 1. SqliteStudioCrdtOutbox 250건 적재 → 200건 ACK 제거 → 재삽입 부활 차단 → 나머지 왕복 검증
    const outbox = new SqliteStudioCrdtOutbox({
      acquireDatabase: () => Promise.resolve(database),
    });
    const scope = "endurance-user";
    const workId = "overnight-work-1";
    const doc = new StudioCrdtDocument();
    openedCrdtDocs.push(doc);
    doc.addPage({
      id: "page-db",
      payload: {
        version: STUDIO_CRDT_PAGE_PAYLOAD_VERSION,
        props: { bg: "#ffffff", bgGrad: null, canvasH: 1600 },
      },
    });

    const requests: StudioCrdtUpdateRequest[] = [];
    const unsubscribe = doc.subscribe((bytes) => {
      const seq = requests.length + 1;
      requests.push({
        protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
        workId,
        updateId: makeUuid(seq),
        clientSequence: seq,
        update: encodeStudioCrdtUpdate(bytes),
      });
    });

    for (let i = 0; i < 250; i += 1) {
      doc.addStroke(makeStrokeInput(i, "page-db", "page-root"));
    }
    unsubscribe();
    expect(requests.length).toBeGreaterThanOrEqual(250);

    const targetRequests = requests.slice(0, 250);
    for (const req of targetRequests) {
      await outbox.put(scope, req);
    }

    for (let i = 0; i < 200; i += 1) {
      await outbox.remove(scope, workId, targetRequests[i]!.updateId);
    }
    // ACK 완료 업데이트가 지연 재전송되어도 절대 부활하지 않는다.
    await outbox.put(scope, targetRequests[0]!);

    const pending = await outbox.list(scope, workId);
    expect(pending).toHaveLength(50);
    for (const row of pending) {
      expect(
        parsePersistedStudioCrdtUpdateRequest(row, { expectedWorkId: workId }),
      ).not.toBeNull();
    }

    // 2. CommandBus + SqliteJournalStore 250건 누적 드로잉(스냅샷 주기 50) + 재오픈 왕복 무결성
    const { bus } = await CommandBus.open(
      createSqliteJournalStore(database, workId),
      { snapshotEvery: 50 },
    );
    await bus.dispatch({ type: "scene/init", scene: createEmptyScene(1280, 1800) });
    for (let i = 0; i < 250; i += 1) {
      await bus.dispatch({
        type: "scene/add-node",
        node: makeProjectStrokeNode(`node-${i}`, i),
      });
    }
    const expectedSeq = bus.getSeq();
    const expectedDigest = sceneDigest(bus.getScene());
    expect(expectedSeq).toBe(251);

    const { bus: reopened, recovery } = await CommandBus.open(
      createSqliteJournalStore(database, workId),
    );
    expect(recovery.issues).toEqual([]);
    expect(reopened.getSeq()).toBe(expectedSeq);
    expect(sceneDigest(reopened.getScene())).toBe(expectedDigest);
  });
});
