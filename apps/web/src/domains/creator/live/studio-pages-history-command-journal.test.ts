import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createStudioPagesHistoryCommandJournal,
  summarizeStudioHistorySnapshot,
} from "../workspace/pages-history-command-journal";

function pages(elementCount: number, id = "page-1") {
  return [
    {
      id,
      elements: Array.from({ length: elementCount }, (_, index) => ({
        id: `element-${index}`,
      })),
      canvasH: 2_000,
    },
  ];
}

describe("StudioPagesHistoryCommandJournal", () => {
  it("records bounded forward and inverse snapshot receipts", () => {
    const bridge = createStudioPagesHistoryCommandJournal();

    bridge.recordTransition({
      mutationKind: "elements.commit",
      previousPages: pages(1),
      nextPages: pages(2),
      previousHistoryIndex: 0,
      nextHistoryIndex: 1,
    });

    const plan = bridge.replayPlan();
    expect(plan.recordCount).toBe(1);
    expect(plan.batches).toHaveLength(1);
    expect(plan.batches[0]?.operations[0]).toMatchObject({
      kind: "studio.history.transition",
      payload: {
        mutationKind: "elements.commit",
        snapshot: {
          historyIndex: 1,
          pageCount: 1,
          elementCount: 2,
        },
      },
    });
    expect(JSON.parse(bridge.serialize())).toMatchObject({
      format: "toonspectrum:studio-command-journal",
      version: 1,
    });
  });

  it("gives same-count, same-index content edits distinct forward and inverse identities", () => {
    const bridge = createStudioPagesHistoryCommandJournal();
    const previousPages = [
      {
        id: "page-1",
        elements: [
          {
            id: "element-1",
            x: 10,
            text: "before",
            points: [0, 1],
            fill: "#111111",
          },
        ],
        canvasH: 2_000,
      },
    ];
    const nextPages = [
      {
        id: "page-1",
        elements: [
          {
            id: "element-1",
            x: 11,
            text: "after",
            points: [0, 2],
            fill: "#eeeeee",
          },
        ],
        canvasH: 2_000,
      },
    ];

    bridge.recordTransition({
      mutationKind: "element.patch",
      previousPages,
      nextPages,
      previousHistoryIndex: 4,
      nextHistoryIndex: 4,
    });

    const serialized = JSON.parse(bridge.serialize()) as {
      records: Array<{
        command: {
          payloadChecksum: string;
          payload: { snapshot: { contentDigest: string } };
        };
        inverse: {
          payloadChecksum: string;
          payload: { snapshot: { contentDigest: string } };
        };
      }>;
    };
    const record = serialized.records[0];
    expect(record?.command.payload.snapshot.contentDigest).not.toBe(
      record?.inverse.payload.snapshot.contentDigest
    );
    expect(record?.command.payloadChecksum).not.toBe(
      record?.inverse.payloadChecksum
    );
  });

  it("collapses consecutive pointer edits into one final forward/inverse transition", () => {
    const bridge = createStudioPagesHistoryCommandJournal();

    bridge.recordTransition({
      mutationKind: "transform.drag",
      previousPages: pages(1),
      nextPages: pages(2),
      previousHistoryIndex: 0,
      nextHistoryIndex: 1,
      coalesceKey: "transform:selected",
    });
    bridge.recordTransition({
      mutationKind: "transform.drag",
      previousPages: pages(2),
      nextPages: pages(3),
      previousHistoryIndex: 1,
      nextHistoryIndex: 1,
      coalesceKey: "transform:selected",
    });

    expect(bridge.recordUndo({ pages: pages(1), historyIndex: 0 })).toBe("recorded");
    const undoBatch = bridge.replayPlan().batches.at(-1);
    expect(undoBatch?.operations).toHaveLength(1);
    expect(undoBatch?.operations.map((operation) =>
      (operation.payload as { snapshot: { elementCount: number } }).snapshot.elementCount
    )).toEqual([1]);

    expect(bridge.recordRedo({ pages: pages(3), historyIndex: 1 })).toBe("recorded");
    const redoBatch = bridge.replayPlan().batches.at(-1);
    expect(redoBatch?.operations.map((operation) =>
      (operation.payload as { snapshot: { elementCount: number } }).snapshot.elementCount
    )).toEqual([3]);
  });

  it("does not append every coalesced pointer sample before a journal boundary", () => {
    const bridge = createStudioPagesHistoryCommandJournal();
    for (let index = 0; index < 256; index += 1) {
      bridge.recordTransition({
        mutationKind: "transform.drag",
        previousPages: pages(index + 1),
        nextPages: pages(index + 2),
        previousHistoryIndex: index === 0 ? 0 : 1,
        nextHistoryIndex: 1,
        coalesceKey: "transform:selected",
      });
    }

    const plan = bridge.replayPlan();
    expect(plan.recordCount).toBe(1);
    expect(plan.batches).toHaveLength(1);
    expect(plan.batches[0]?.operations).toHaveLength(1);
    expect(
      (plan.batches[0]?.operations[0]?.payload as {
        snapshot: { elementCount: number };
      }).snapshot.elementCount
    ).toBe(257);
  });

  it("keeps actor undo/redo ordering aligned across divergent history", () => {
    const bridge = createStudioPagesHistoryCommandJournal();
    bridge.recordTransition({
      mutationKind: "first",
      previousPages: pages(0),
      nextPages: pages(1),
      previousHistoryIndex: 0,
      nextHistoryIndex: 1,
    });
    bridge.recordTransition({
      mutationKind: "second",
      previousPages: pages(1),
      nextPages: pages(2),
      previousHistoryIndex: 1,
      nextHistoryIndex: 2,
    });

    expect(bridge.recordUndo({ pages: pages(1), historyIndex: 1 })).toBe("recorded");
    bridge.recordTransition({
      mutationKind: "divergent",
      previousPages: pages(1),
      nextPages: pages(3),
      previousHistoryIndex: 1,
      nextHistoryIndex: 2,
    });

    expect(bridge.recordRedo({ pages: pages(3), historyIndex: 2 })).toBe("rebased");
    expect(bridge.recordUndo({ pages: pages(1), historyIndex: 1 })).toBe("rebased");
  });

  it("compacts a bounded prefix and continues a verified global sequence", () => {
    const bridge = createStudioPagesHistoryCommandJournal({
      maxRecords: 8,
      compactAt: 4,
    });
    for (let index = 0; index < 6; index += 1) {
      bridge.recordTransition({
        mutationKind: `step-${index}`,
        previousPages: pages(index),
        nextPages: pages(index + 1),
        previousHistoryIndex: index,
        nextHistoryIndex: index + 1,
      });
    }

    const plan = bridge.replayPlan();
    expect(plan.checkpoint).not.toBeNull();
    expect(plan.recordCount).toBe(2);
    expect(plan.nextSequence).toBe(7);
    expect(plan.checkpoint).toMatchObject({
      upToSequence: 4,
      state: {
        historyIndex: 4,
        elementCount: 4,
      },
    });
  });

  it("resets the local command horizon after an external history replacement", () => {
    const bridge = createStudioPagesHistoryCommandJournal();
    bridge.recordTransition({
      mutationKind: "before-reset",
      previousPages: pages(0),
      nextPages: pages(1),
      previousHistoryIndex: 0,
      nextHistoryIndex: 1,
    });
    bridge.reset();

    expect(bridge.replayPlan()).toMatchObject({
      checkpoint: null,
      recordCount: 0,
      nextSequence: 1,
    });
    expect(bridge.recordUndo({ pages: pages(0), historyIndex: 0 })).toBe("rebased");
  });

  it("rebases an undo horizon miss to the authoritative resulting snapshot", () => {
    const bridge = createStudioPagesHistoryCommandJournal();
    const targetPages = [
      {
        id: "page-result",
        elements: [{ id: "same-count", x: 42, fill: "#ef4444" }],
        canvasH: 3_200,
      },
    ];

    expect(
      bridge.recordUndo({ pages: targetPages, historyIndex: 7 })
    ).toBe("rebased");

    expect(bridge.replayPlan()).toMatchObject({
      checkpoint: {
        id: "checkpoint:1",
        upToSequence: 0,
        state: {
          historyIndex: 7,
          pageCount: 1,
          elementCount: 1,
          pages: [
            {
              id: "page-result",
              elementCount: 1,
              canvasH: 3_200,
            },
          ],
        },
      },
      recordCount: 0,
      nextSequence: 1,
    });
    expect(
      bridge.recordRedo({ pages: targetPages, historyIndex: 7 })
    ).toBe("rebased");
  });
});

describe("summarizeStudioHistorySnapshot", () => {
  it("bounds identity strings and exposes only structural page metadata", () => {
    const summary = summarizeStudioHistorySnapshot(
      [
        {
          id: "x".repeat(300),
          elements: [{ secret: "never copied" }],
          canvasH: 4_000,
        },
      ],
      3
    );

    expect(summary.pages[0]?.id).toHaveLength(128);
    expect(summary).toMatchObject({
      historyIndex: 3,
      pageCount: 1,
      elementCount: 1,
      pages: [
        {
          id: "x".repeat(128),
          elementCount: 1,
          canvasH: 4_000,
        },
      ],
    });
    expect(summary.contentDigest).toMatch(/^shs1-[0-9a-f]{16}$/u);
    expect(summary.pages[0]?.contentDigest).toMatch(/^shs1-[0-9a-f]{16}$/u);
  });

  it("distinguishes same-shape x, text, points, and fill mutations without copying content", () => {
    const variants = [
      { id: "element-1", x: 1, text: "before", points: [0, 1], fill: "#000000" },
      { id: "element-1", x: 2, text: "before", points: [0, 1], fill: "#000000" },
      { id: "element-1", x: 1, text: "after", points: [0, 1], fill: "#000000" },
      { id: "element-1", x: 1, text: "before", points: [0, 2], fill: "#000000" },
      { id: "element-1", x: 1, text: "before", points: [0, 1], fill: "#ffffff" },
    ];
    const summaries = variants.map((element) =>
      summarizeStudioHistorySnapshot(
        [{ id: "page-1", elements: [element], canvasH: 2_000 }],
        4
      )
    );

    expect(
      new Set(summaries.map((summary) => summary.contentDigest)).size
    ).toBe(variants.length);
    expect(
      new Set(
        summaries.map((summary) => summary.pages[0]?.contentDigest)
      ).size
    ).toBe(variants.length);
    expect(
      summaries.every((summary) => JSON.stringify(summary).length < 500)
    ).toBe(true);
  });

  it("stores only a fixed-size digest for large element strings", () => {
    const secret = "data:image/png;base64," + "A".repeat(200_000);
    const summary = summarizeStudioHistorySnapshot(
      [
        {
          id: "page-1",
          elements: [{ id: "image-1", src: secret }],
          canvasH: 2_000,
        },
      ],
      1
    );
    const serialized = JSON.stringify(summary);

    expect(serialized).not.toContain(secret.slice(0, 1_000));
    expect(serialized.length).toBeLessThan(500);
  });

  it("includes changes beyond the bounded per-page preview in the snapshot digest", () => {
    const makeManyPages = (lastX: number) =>
      Array.from({ length: 201 }, (_, index) => ({
        id: `page-${index}`,
        elements: [{ id: `element-${index}`, x: index === 200 ? lastX : index }],
        canvasH: 2_000,
      }));

    const before = summarizeStudioHistorySnapshot(makeManyPages(1), 2);
    const after = summarizeStudioHistorySnapshot(makeManyPages(2), 2);

    expect(before.pages).toHaveLength(200);
    expect(before.pageCount).toBe(201);
    expect(after.contentDigest).not.toBe(before.contentDigest);
  });
});

describe("긴 글이 든 요소의 요약", () => {
  const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const pictureUrl = (seed: number, length: number): string => {
    let state = seed;
    let body = "";
    while (body.length < length) {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) | 0;
      body += BASE64[state >>> 26];
    }
    return `data:image/png;base64,${body}`;
  };
  const FIRST = pictureUrl(1, 90_000);
  const SECOND = pictureUrl(2, 70_001);
  const image = (id: string, src: string, extra: object = {}) =>
    ({ id, type: "image", src, x: 10, y: 20.5, width: 320, height: 240, rotation: 0, ...extra });
  const snapshot = (elements: readonly unknown[]) => [{ id: "p1", canvasH: 2_000, elements }];
  const digestOf = (elements: readonly unknown[]) => summarizeStudioHistorySnapshot(snapshot(elements), 0).contentDigest;

  /** 글자마다 두 번 곱해 접는 풀이. */
  function plainDigest(value: unknown): string {
    const fold = (parts: readonly string[]): string => {
      let first = 0x811c9dc5;
      let second = 0x9e3779b9;
      for (const part of parts) {
        for (const text of [`${part.length}:`, part]) {
          for (let index = 0; index < text.length; index += 1) {
            const code = text.charCodeAt(index);
            first = Math.imul(first ^ (code & 0xff), 0x01000193);
            first = Math.imul(first ^ (code >>> 8), 0x01000193);
            second = Math.imul(second ^ code, 0x85ebca6b);
            second ^= second >>> 13;
          }
        }
      }
      return `shs1-${(first >>> 0).toString(16).padStart(8, "0")}${(second >>> 0).toString(16).padStart(8, "0")}`;
    };
    if (Array.isArray(value)) return fold(["array", String(value.length), ...value.map(plainDigest)]);
    if (typeof value === "object" && value !== null) {
      return fold(["object", ...Object.entries(value).toSorted(([left], [right]) => (left < right ? -1 : 1)).flatMap(([key, entry]) => [key, plainDigest(entry)])]);
    }
    return fold([typeof value, String(value)]);
  }

  afterEach(() => { vi.unstubAllGlobals(); });

  it("예전에 내던 값과 같다", () => {
    expect(digestOf([
      image("a", FIRST), image("k", "가".repeat(5_000)), image("m", `${"y".repeat(65_535)}😀${"z".repeat(9)}`), image("short", "data:,x"),
    ])).toBe("shs1-395f6223cbf164c6");
  });

  it("ASCII 가 아닌 글자가 어디에 있어도 글자마다 접은 값과 같다", () => {
    for (const src of [FIRST, `${FIRST}é`, `한${FIRST}`, `${FIRST.slice(0, 65_536)}\ud83d${FIRST}`, `${"a".repeat(65_535)}é`, "a".repeat(4_095), "a".repeat(4_096), "\u0000".repeat(70_000)]) {
      const element = image("a", src, { frames: [src, { src }] });
      const [page] = summarizeStudioHistorySnapshot(snapshot([element]), 0).pages;
      expect(page.contentDigest).toBe(plainDigest(snapshot([element])[0]));
    }
  });

  it("그림을 옮기거나 요소를 모두 새로 만들어도 같은 그림은 다시 접지 않는다", () => {
    const journal = createStudioPagesHistoryCommandJournal();
    const before = [image("a", FIRST), image("b", SECOND), image("c", FIRST)];
    journal.rebase({ pages: snapshot(before), historyIndex: 0 });
    const encode = vi.spyOn(TextEncoder.prototype, "encodeInto");
    try {
      const moved = before.map((element) => ({ ...element, x: element.x + 5 }));
      const record = (previous: readonly unknown[], next: readonly unknown[], index: number): void => journal.recordTransition({
        mutationKind: "elements.commit", previousPages: snapshot(previous), nextPages: snapshot(next), previousHistoryIndex: index, nextHistoryIndex: index + 1,
      });
      record(before, moved, 0);
      expect(encode).not.toHaveBeenCalled();
      expect(journal.matchesTarget({ pages: snapshot(structuredClone(moved)), historyIndex: 1 })).toBe(true);
      const replaced = [{ ...moved[0], src: pictureUrl(3, 90_000) }, ...moved.slice(1)];
      record(moved, replaced, 1);
      expect(encode).toHaveBeenCalled();
      expect(journal.matchesTarget({ pages: snapshot(moved), historyIndex: 2 })).toBe(false);
      expect(journal.matchesTarget({ pages: snapshot(structuredClone(replaced)), historyIndex: 2 })).toBe(true);
    } finally {
      encode.mockRestore();
    }
  });

  it("같은 그림이 새로 읽은 글로 들어오면 앞의 글을 놓는다", async () => {
    setFlagsFromString("--expose-gc");
    const collect = runInNewContext("gc") as () => void;
    const heldMegabytes = async (): Promise<number> => {
      for (let round = 0; round < 4; round += 1) {
        await new Promise((resolve) => { setTimeout(resolve, 5); });
        collect();
      }
      return process.memoryUsage().heapUsed / 1_048_576;
    };
    const journal = createStudioPagesHistoryCommandJournal();
    const before = await heldMegabytes();
    // 그림 여덟 장, 한 장에 4MB. 복구 지점을 되돌리면 같은 그림이 새 글로 들어온다.
    let elements = Array.from({ length: 8 }, (_, index) => image(`picture-${index}`, `data:image/png;base64,${String(index).repeat(4 * 1_048_576)}`));
    for (let restore = 0; restore < 3; restore += 1) {
      journal.rebase({ pages: snapshot(elements), historyIndex: 0 });
      elements = JSON.parse(JSON.stringify(elements)) as typeof elements;
    }
    journal.rebase({ pages: snapshot(elements), historyIndex: 0 });
    expect(await heldMegabytes() - before).toBeLessThan(48);
    expect(elements).toHaveLength(8);
  });

  it("글을 든 요소가 사라지면 그 글의 기록도 버린다", () => {
    const journal = createStudioPagesHistoryCommandJournal();
    const rebase = () => journal.rebase({ pages: snapshot([image("a", FIRST)]), historyIndex: 0 });
    vi.stubGlobal("WeakRef", class { deref() { return undefined; } });
    rebase();
    const encode = vi.spyOn(TextEncoder.prototype, "encodeInto");
    try {
      rebase();
      expect(encode).toHaveBeenCalled();
    } finally {
      encode.mockRestore();
    }
  });
});
