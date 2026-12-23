import { describe, expect, it } from "vitest";

import { buildClipDocument, FIXTURE_ROOT_ID, type FixtureLayer } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { codeOf, importSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import {
  celClip,
  encodeStoredValues,
  fixtureLayerUuidBytes,
  insertTimelineRow,
  timelineDocument,
  type MotionClipSpec,
  type TimelineItemSpec,
  type TimelineSpec,
} from "../../../../tests/corpus/formats/chunked-sqlite-motion-fixtures";
import { openNodeSqlite } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { importChunkedSqliteDocument, type ClipDocumentImportResult, type ClipSqliteDatabase } from "../chunked-sqlite-document";
import { readClipLayerRows, type ClipReaderContext } from "../chunked-sqlite-document-reader";
import { CLIP_DOCUMENT_LIMITS } from "../chunked-sqlite-document-types";
import { ClipIssueList } from "../chunked-sqlite-issues";
import { flattenClipLayerTree } from "../chunked-sqlite-layer-model";
import { CLIP_TIMELINE_LIMITS, clipTimelineCelName, readClipTimeline, type ClipTimelineLimits } from "../chunked-sqlite-timeline";

/**
 * 앞에서 뒤 순서로 위(20), 셀 폴더(10: 아래에서 위로 11 "1", 12 "2", 13 폴더 "3"{14}, 15 "2"), 배경(30). 셀은 아래쪽이 먼저다.
 */
const LAYERS: readonly FixtureLayer[] = [
  { id: FIXTURE_ROOT_ID, folder: true, children: [30, 10, 20] },
  { id: 10, name: "셀 폴더", folder: true, children: [11, 12, 13, 15] },
  { id: 11, name: "1", layerType: 1 },
  { id: 12, name: "2", layerType: 1 },
  { id: 13, name: "3", folder: true, children: [14] },
  { id: 14, name: "셀 안", layerType: 1 },
  { id: 15, name: "2", layerType: 1 },
  { id: 20, name: "위", layerType: 1 },
  { id: 30, name: "배경", layerType: 1 },
];

const ALL = [20, 10, 15, 13, 14, 12, 11, 30];
/** 1초 동안 0·10·20(1/60초)에 셀을 바꾸는 구간. */
const CELS = celClip([0, 60], [[0, "1"], [10, "2"], [20, "3"]]);

const read = (items: readonly TimelineItemSpec[], spec: Omit<TimelineSpec, "items"> = {}): Promise<ClipDocumentImportResult> => importSpec(timelineDocument(LAYERS, { items, ...spec }));
const shown = (result: ClipDocumentImportResult): number[] => result.layers.filter((layer) => layer.effectiveVisible).map((layer) => layer.id);
const hidden = (result: ClipDocumentImportResult): number[] => result.layers.filter((layer) => layer.timelineHidden).map((layer) => layer.id);
const reports = (result: ClipDocumentImportResult): string[] => [...result.warnings, ...result.unsupported].filter((issue) => issue.code.startsWith("clip-timeline")).map((issue) => issue.code);
const stored = (cel: string, visibility?: number): Uint8Array =>
  encodeStoredValues([{ name: "ImageCelName", tag: cel, type: 2, value: [0] }, ...(visibility === undefined ? [] : [{ name: "Visibility", type: 2, value: [visibility] }])]);

describe("현재 프레임의 셀", () => {
  it("이름이 맞는 셀만 보이고, 숨긴 폴더 셀의 안도 보이지 않는다", async () => {
    // 초당 24프레임의 4프레임은 1/60초로 10이다.
    const result = await read([{ layerId: 10, double: [CELS] }], { frame: 0 });
    expect([shown(result), hidden(result)]).toEqual([[20, 10, 11, 30], [15, 13, 12]]);
    expect(result.timeline).toEqual({ id: 1, frameRate: 24, currentFrame: 0, startFrame: 0, endFrame: 24 });
    // 저장된 표시 비트는 그대로 싣는다.
    expect(result.layers.every((layer) => layer.visible)).toBe(true);
    expect(reports(result)).toEqual([]);
  });

  it("같은 이름의 셀이 여럿이면 가장 아래 것을 보인다", async () => {
    const result = await read([{ layerId: 10, double: [CELS] }], { frame: 4 });
    expect([shown(result), hidden(result)]).toEqual([[20, 10, 12, 30], [15, 13, 11]]);
  });

  it("폴더 셀은 그 안까지 보인다", async () => {
    expect(shown(await read([{ layerId: 10, double: [CELS] }], { frame: 23 }))).toEqual([20, 10, 13, 14, 30]);
  });

  it("셀 자신의 표시 비트가 꺼져 있으면 고른 셀도 보이지 않는다", async () => {
    const layers = LAYERS.map((layer) => (layer.id === 11 ? { ...layer, visibility: 0 } : layer));
    const result = await importSpec(timelineDocument(layers, { items: [{ layerId: 10, double: [CELS] }] }));
    expect([shown(result), hidden(result)]).toEqual([[20, 10, 30], [15, 13, 12]]);
  });

  it("맞는 셀이 없거나 이름이 비면 셀을 모두 숨긴다", async () => {
    for (const cel of ["없는 셀", ""]) {
      const result = await read([{ layerId: 10, double: [celClip([0, 60], [[0, cel]])] }]);
      expect([shown(result), hidden(result)]).toEqual([[20, 10, 30], [15, 13, 12, 11]]);
    }
  });

  it("종류 2002도 셀을 고르고, 다른 종류나 셀을 고르는 값이 없는 항목은 셀을 바꾸지 않는다", async () => {
    expect(hidden(await read([{ layerId: 10, kind: 2002, double: [CELS] }]))).toEqual([15, 13, 12]);
    expect(hidden(await read([{ layerId: 10, kind: 1000, double: [CELS] }]))).toEqual([]);
    expect(hidden(await read([{ layerId: 10, double: [{ time: [0, 60] }] }]))).toEqual([]);
    const { layers } = await read([{ layerId: 10, double: [CELS] }, { layerId: 20, kind: 2001, double: [{ time: [0, 60] }] }]);
    const items = [10, 20, 30].map((id) => layers.find((layer) => layer.id === id)!.timeline);
    expect(items.map((item) => (item === null ? "항목 없음" : [item.kind, item.active, clipTimelineCelName(item)]))).toEqual([[2000, true, "1"], [2001, true, undefined], "항목 없음"]);
  });
});

describe("구간 밖의 레이어", () => {
  it("현재 프레임이 구간 밖이면 레이어와 폴더의 안까지 숨긴다", async () => {
    const early: MotionClipSpec = { time: [0, 10] };
    const items: readonly TimelineItemSpec[] = [{ layerId: 10, double: [celClip([0, 10], [[0, "1"]])] }, { layerId: 20, kind: 2001, double: [early] }, { layerId: 30, kind: 2003, double: [{ time: [0, 60] }] }];
    expect(shown(await read(items, { frame: 3 }))).toEqual([20, 10, 11, 30]);
    // 4프레임(10)은 구간의 끝이라 밖이다. 셀은 가까운 구간의 것을 고르므로 다른 셀도 여전히 숨는다.
    const outside = await read(items, { frame: 4 });
    expect([shown(outside), hidden(outside)]).toEqual([[30], [20, 10, 15, 13, 12]]);
  });

  it("비트 0x100이 꺼진 항목은 구간을 보지 않고 Visibility 값을 본다", async () => {
    const clip: MotionClipSpec = { time: [0, 10] };
    const item = (overrides: Partial<TimelineItemSpec>): TimelineItemSpec => ({ layerId: 20, kind: 2001, option: 0x200, double: [clip], ...overrides });
    expect(hidden(await read([item({})], { frame: 9 }))).toEqual([]);
    expect(hidden(await read([item({ stored: stored("", 0) })]))).toEqual([20]);
    expect(hidden(await read([item({ stored: stored("", 1) })], { frame: 9 }))).toEqual([]);
    expect(hidden(await read([item({ stored: stored("", 0), double: [{ ...clip, values: [{ name: "Visibility", value: 1 }] }] })]))).toEqual([]);
    expect(hidden(await read([item({ option: 0x300, stored: stored("", 1) })], { frame: 9 }))).toEqual([20]);
  });
});

describe("동작 문서 고르기", () => {
  it("배정도 문서를 먼저 쓰고, 없으면 단정도 문서를 쓴다", async () => {
    const double = [celClip([0, 60], [[0, "2"]])];
    const single = [celClip([0, 60], [[0, "3"]])];
    expect(shown(await read([{ layerId: 10, double, single }]))).toEqual([20, 10, 12, 30]);
    expect(shown(await read([{ layerId: 10, double: null, single }]))).toEqual([20, 10, 13, 14, 30]);
  });

  it("단정도 문서의 경계만 프레임에 맞춘다", async () => {
    // 끝이 10보다 조금 크면 4프레임(10)이 구간에 든다. 단정도 문서는 끝을 10으로 맞추므로 밖이다.
    const clips = [celClip([0, 10.000_01], [[0, "1"]])];
    expect(hidden(await read([{ layerId: 10, double: clips }], { frame: 4 }))).toEqual([15, 13, 12]);
    expect(hidden(await read([{ layerId: 10, single: clips }], { frame: 4 }))).toEqual([10, 15, 13, 12]);
  });

  it("배정도 문서를 읽지 못하면 단정도 문서로, 둘 다 못 읽으면 저장된 값으로 정하고 알린다", async () => {
    const lost = new TextEncoder().encode(`extrnlid${"9".repeat(32)}`);
    const single = [celClip([0, 60], [[0, "3"]])];
    const fallback = await read([{ layerId: 10, single, overrides: { TrackActionMixer2: lost } }]);
    expect([shown(fallback), reports(fallback)]).toEqual([[20, 10, 13, 14, 30], []]);
    const broken = await read([{ layerId: 10, stored: stored("2"), overrides: { TrackActionMixer2: lost, TrackActionMixer: lost } }], { frame: 23 });
    expect([shown(broken), reports(broken)]).toEqual([[20, 10, 12, 30], ["clip-timeline-motion-unreadable"]]);
    expect(broken.unsupported.find((issue) => issue.code === "clip-timeline-motion-unreadable")!.message).toContain("배정도 문서의 외부 블록이 없다, 단정도 문서의 외부 블록이 없다");
    // 문서도 저장된 값도 없으면 셀을 그대로 둔다.
    const empty = await read([{ layerId: 10 }]);
    expect([hidden(empty), reports(empty)]).toEqual([[], ["clip-timeline-motion-unreadable"]]);
    expect(empty.unsupported.find((issue) => issue.code === "clip-timeline-motion-unreadable")!.message).toContain("(동작 문서가 없다)");
  });

  it("현재 프레임과 다른 저장된 값은 쓰지 않는다", async () => {
    expect(shown(await read([{ layerId: 10, double: [CELS], stored: stored("3") }], { frame: 0 }))).toEqual([20, 10, 11, 30]);
  });

  it("깨진 저장된 값은 알리고 없는 것으로 본다", async () => {
    const result = await read([{ layerId: 10, double: [CELS], stored: new Uint8Array(5) }]);
    expect([shown(result), reports(result)]).toEqual([[20, 10, 11, 30], ["clip-timeline-value-invalid"]]);
    const long = await read([{ layerId: 10, double: [CELS], stored: new Uint8Array(16_385) }]);
    expect(reports(long)).toEqual(["clip-timeline-value-invalid"]);
  });
});

describe("현재 타임라인 찾기", () => {
  it("타임라인이 꺼져 있거나 없으면 아무것도 숨기지 않고 알리지 않는다", async () => {
    const items: readonly TimelineItemSpec[] = [{ layerId: 10, double: [CELS] }];
    const cases: readonly Omit<TimelineSpec, "items">[] = [
      { enable: 0 },
      { after: (run) => run("UPDATE AnimationCutBank SET FirstTimeLine = 0") },
      { after: (run) => run("UPDATE Project SET ProjectCutBank = 0") },
      { after: (run) => run("UPDATE AnimationCutBank SET MainId = 3") },
      { after: (run) => run("DROP TABLE AnimationCutBank") },
    ];
    for (const spec of cases) {
      const result = await read(items, spec);
      expect([result.timeline, hidden(result), reports(result), result.layers.some((layer) => layer.timeline !== null)]).toEqual([null, [], [], false]);
      expect(shown(result)).toEqual(ALL);
    }
  });

  it("CurrentIndex번째 타임라인의 항목만 쓴다", async () => {
    const second = (index: number) =>
      read([{ layerId: 10, double: [CELS] }, { layerId: 20, kind: 2001, double: [{ time: [50, 60] }] }], {
        after: (run) => {
          run("UPDATE TimeLine SET NextTimeLine = 5");
          run("UPDATE Track SET TrackNextIndex = 0");
          insertTimelineRow(run, "TimeLine", { MainId: 5, NextTimeLine: 0, FirstTrack: 12, CurrentFrame: 2, StartFrame: 1, EndFrame: 9, FrameRate: 12 });
          run("UPDATE AnimationCutBank SET CurrentIndex = ?", index);
        },
      });
    const first = await second(0);
    expect([first.timeline!.id, hidden(first)]).toEqual([1, [15, 13, 12]]);
    const other = await second(1);
    expect([other.timeline, hidden(other)]).toEqual([{ id: 5, frameRate: 12, currentFrame: 2, startFrame: 1, endFrame: 9 }, [20]]);
    const missing = await second(2);
    expect([missing.timeline, hidden(missing), reports(missing)]).toEqual([null, [], ["clip-timeline-chain-invalid"]]);
  });

  it("프레임 속도나 현재 프레임이 올바르지 않으면 적용하지 않고 알린다", async () => {
    for (const change of ["FrameRate = 0", "FrameRate = -24", "FrameRate = NULL", "CurrentFrame = NULL", "CurrentFrame = 'x'"]) {
      const result = await read([{ layerId: 10, double: [CELS] }], { after: (run) => run(`UPDATE TimeLine SET ${change}`) });
      expect([result.timeline, hidden(result), reports(result)]).toEqual([null, [], ["clip-timeline-value-invalid"]]);
    }
  });

  it("표가 없으면 알린다", async () => {
    for (const table of ["TimeLine", "Track"]) {
      const result = await read([{ layerId: 10, double: [CELS] }], { after: (run) => run(`DROP TABLE ${table}`) });
      expect([hidden(result), reports(result)]).toEqual([[], ["clip-timeline-table-missing"]]);
    }
  });

  it("배정도 열이 없는 옛 표도 읽는다", async () => {
    const result = await read([{ layerId: 10, single: [CELS] }], { after: (run) => run("ALTER TABLE Track DROP COLUMN TrackActionMixer2") });
    expect([shown(result), reports(result)]).toEqual([[20, 10, 11, 30], []]);
  });
});

describe("항목의 사슬", () => {
  const two: readonly TimelineItemSpec[] = [{ layerId: 10, double: [CELS] }, { layerId: 20, kind: 2001, double: [{ time: [50, 60] }] }];

  it("사슬에 없는 항목은 쓰지 않는다", async () => {
    const result = await read(two, { after: (run) => run("UPDATE Track SET TrackNextIndex = 0") });
    expect([hidden(result), reports(result)]).toEqual([[15, 13, 12], []]);
  });

  it("없는 항목이나 되돌아오는 연결에서 끝내고 알린다", async () => {
    for (const next of [99, 11]) {
      const result = await read(two, { after: (run) => run("UPDATE Track SET TrackNextIndex = ? WHERE MainId = 12", next) });
      expect([hidden(result), reports(result)]).toEqual([[20, 15, 13, 12], ["clip-timeline-chain-invalid"]]);
    }
  });

  it("레이어를 알 수 없는 항목은 건너뛰고 알린다", async () => {
    for (const uuid of [null, new Uint8Array(15), new Uint8Array(17), "00000000-0000-4000-8000-000000000020"]) {
      const result = await read([two[0]!, { ...two[1]!, overrides: { LayerUuidWithTrack: uuid } }]);
      expect([hidden(result), reports(result)]).toEqual([[15, 13, 12], ["clip-timeline-chain-invalid"]]);
    }
    // 어느 레이어의 것도 아닌 UUID는 조용히 지나간다.
    const stray = await read([two[0]!, { ...two[1]!, overrides: { LayerUuidWithTrack: fixtureLayerUuidBytes(77) } }]);
    expect([hidden(stray), reports(stray)]).toEqual([[15, 13, 12], []]);
  });

  it("레이어 UUID는 대소문자를 가리지 않는다", async () => {
    const uuid = "abcdef00-0000-4000-8000-0000000000fe";
    const layers = LAYERS.map((layer) => (layer.id === 20 ? { ...layer, uuid: uuid.toUpperCase() } : layer));
    const bytes = new Uint8Array(Buffer.from(uuid.replaceAll("-", ""), "hex"));
    expect(hidden(await importSpec(timelineDocument(layers, { items: [{ ...two[1]!, overrides: { LayerUuidWithTrack: bytes } }] })))).toEqual([20]);
  });

  it("같은 레이어의 항목이 여럿이면 사슬의 뒤쪽 것을 쓴다", async () => {
    const item = (cel: string): TimelineItemSpec => ({ layerId: 10, double: [celClip([0, 60], [[0, cel]])] });
    expect(shown(await read([item("1"), item("2")]))).toEqual([20, 10, 12, 30]);
  });

  it("항목이 한 묶음보다 많아도 모두 읽는다", async () => {
    const many = Array.from({ length: 70 }, (): TimelineItemSpec => ({ layerId: 30, kind: 2003, double: [{ time: [0, 60] }] }));
    expect(hidden(await read([...many, two[1]!, two[0]!]))).toEqual([20, 15, 13, 12]);
  });
});

describe("한도와 실패", () => {
  const items: readonly TimelineItemSpec[] = [{ layerId: 10, double: [CELS], stored: stored("3") }, { layerId: 20, kind: 2001, double: [{ time: [50, 60] }] }];

  /** 판독기 함수를 직접 불러 한도를 좁힌다. */
  async function readWith(limits: Partial<ClipTimelineLimits>): Promise<{ readonly hiddenIds: number[]; readonly codes: string[]; readonly paced: number }> {
    const built = buildClipDocument(timelineDocument(LAYERS, { items }));
    const db = await openNodeSqlite(built.databaseBytes, {});
    try {
      const warnings = new ClipIssueList(100);
      const unsupported = new ClipIssueList(100);
      const ctx: ClipReaderContext = { db, limits: CLIP_DOCUMENT_LIMITS, warnings, signal: undefined };
      const flat = flattenClipLayerTree(await readClipLayerRows(ctx, 1), FIXTURE_ROOT_ID, { maxLayers: 100, maxDepth: 10 }, () => undefined);
      const { parseClipContainer } = await import("../chunked-sqlite-container");
      const blocks = parseClipContainer(built.bytes).externalBlocks.flatMap((block) => (block.parsed ? [block] : []));
      let paced = 0;
      const reading = await readClipTimeline(
        ctx,
        unsupported,
        flat,
        (externalId) => {
          const block = blocks.find((candidate) => candidate.externalId === externalId);
          return block === undefined ? { kind: "absent" } : { kind: "found", data: built.bytes.subarray(block.dataOffset, block.dataOffset + block.dataLength) };
        },
        {
          limits: { ...CLIP_TIMELINE_LIMITS, ...limits },
          pace: async () => {
            paced += 1;
          },
        },
      );
      return { hiddenIds: [...reading.hidden].map((index) => flat[index]!.row.id).sort((left, right) => left - right), codes: [...warnings.toArray(), ...unsupported.toArray()].map((issue) => issue.code), paced };
    } finally {
      await db.close();
    }
  }

  it("행 수의 한도를 정확히 지킨다", async () => {
    expect(await readWith({ maxRows: 2 })).toEqual({ hiddenIds: [12, 13, 15, 20], codes: [], paced: 1 });
    expect(await readWith({ maxRows: 1 })).toEqual({ hiddenIds: [], codes: ["clip-timeline-too-long"], paced: 0 });
  });

  it("푼 문서의 합이 한도를 넘으면 그 뒤의 항목은 저장된 값으로 정한다", async () => {
    // 첫 항목(셀 폴더)부터 풀지 못하면 저장된 셀 "3"을 보이고, 레이어 20은 구간을 모르므로 그대로 둔다.
    expect(await readWith({ maxTotalBytes: 10 })).toEqual({ hiddenIds: [11, 12, 15], codes: ["clip-timeline-motion-unreadable", "clip-timeline-motion-unreadable"], paced: 1 });
  });

  /** `table`을 조회할 때 `failure`를 던지는 판독기로 가져온다. */
  const importFailing = (table: string, failure: () => never) =>
    importChunkedSqliteDocument(buildClipDocument(timelineDocument(LAYERS, { items })).bytes, {
      openSqlite: async (bytes) => {
        const db = await openNodeSqlite(bytes, {});
        const failing: ClipSqliteDatabase = {
          tableColumns: (name) => db.tableColumns(name),
          select: (request) => (request.table === table ? failure() : db.select(request)),
          close: () => db.close(),
        };
        return failing;
      },
    });

  it("타임라인 표를 읽다가 판독기가 실패하면 알리고 타임라인 없이 가져온다", async () => {
    const result = await importFailing("Track", () => {
      throw new Error("디스크 오류");
    });
    expect([result.timeline, shown(result), reports(result)]).toEqual([null, ALL, ["clip-timeline-unreadable"]]);
  });

  it("중단 신호는 그대로 던진다", async () => {
    const controller = new AbortController();
    const options = {
      signal: controller.signal,
      openSqlite: async (bytes: Uint8Array): Promise<ClipSqliteDatabase> => {
        const db = await openNodeSqlite(bytes, {});
        return {
          tableColumns: (name) => db.tableColumns(name),
          select: (request) => {
            if (request.table === "Track") controller.abort();
            return db.select(request);
          },
          close: () => db.close(),
        };
      },
    };
    expect(await codeOf(() => importChunkedSqliteDocument(buildClipDocument(timelineDocument(LAYERS, { items })).bytes, options))).toBe("aborted");
  });
});
