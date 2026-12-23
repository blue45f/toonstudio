import { describe, expect, it } from "vitest";

import {
  parseStudioAutosave,
  serializeStudioAutosave,
  studioAutosaveHasContent,
  studioSharedAutosaveCompatibility,
  type StudioAutosavePayload,
} from "../studio-autosave";
import {
  appendStudioPagesHistorySnapshot,
  createStudioLifecycleEmergencyAutosave,
  createStudioPendingStrokeEmergencyAutosave,
  mergeStudioPendingStrokeElements,
  projectStudioPendingStrokes,
  stripStudioPendingStrokeEchoes,
} from "../workspace/pending-stroke-durability";

function basePayload(pagesList: StudioAutosavePayload["pagesList"]): StudioAutosavePayload {
  return {
    version: 2,
    savedAt: "2026-07-18T00:00:00.000Z",
    pagesList,
  };
}

describe("pending stroke commit merge", () => {
  it("replaces an already streamed local stroke without duplicating its document identity", () => {
    const remoteBefore = { id: "remote-before", value: "remote" };
    const streamed = { id: "local", value: "streaming" };
    const remoteAfter = { id: "remote-after", value: "remote" };
    const final = { id: "local", value: "final" };

    const merged = mergeStudioPendingStrokeElements(
      [remoteBefore, streamed, remoteAfter, streamed],
      [final],
    );

    expect(merged).toEqual([remoteBefore, final, remoteAfter]);
    expect(merged.filter(({ id }) => id === "local")).toHaveLength(1);
  });

  it("appends missing strokes in batch order and keeps the last duplicate pending geometry", () => {
    const existing = { id: "existing", value: "stable" };
    const first = { id: "new-a", value: "first" };
    const latest = { id: "new-a", value: "latest" };
    const second = { id: "new-b", value: "second" };

    expect(mergeStudioPendingStrokeElements([existing], [first, second, latest])).toEqual([
      existing,
      latest,
      second,
    ]);
  });

  it("inserts new strokes targeting a lower layer group immediately after that group, underneath higher layers", () => {
    const bg1 = { id: "bg-1", groupId: "layer-bg" };
    const bg2 = { id: "bg-2", groupId: "layer-bg" };
    const line1 = { id: "line-1", groupId: "layer-line" };
    const line2 = { id: "line-2", groupId: "layer-line" };
    const newBgStroke1 = { id: "bg-3", groupId: "layer-bg" };
    const newBgStroke2 = { id: "bg-4", groupId: "layer-bg" };
    const newEmptyGroupStroke = { id: "hi-1", groupId: "layer-highlight" };

    const merged = mergeStudioPendingStrokeElements(
      [bg1, bg2, line1, line2],
      [newBgStroke1, newBgStroke2, newEmptyGroupStroke],
    );

    expect(merged).toEqual([
      bg1,
      bg2,
      newBgStroke1,
      newBgStroke2,
      line1,
      line2,
      newEmptyGroupStroke,
    ]);
  });
});

describe("아직 확정하지 않은 획의 자리", () => {
  // 획은 그은 뒤 잠시 모아 두었다가 확정한다. 그사이 내보내기, 페이지 작업, 비상 저장이 이 투영을 쓴다.
  const color = { id: "color-1", groupId: "layer-color" };
  const line = { id: "line-1", groupId: "layer-line" };

  it("아래 레이어에 그은 획이 위 레이어를 덮지 않고, 확정했을 때와 같은 자리에 놓인다", () => {
    const pending = [{ id: "color-2", groupId: "layer-color" }, { id: "loose" }, { id: "color-3", groupId: "layer-color" }];
    const projected = projectStudioPendingStrokes([{ id: "page-1", elements: [color, line] }], { pageId: "page-1", strokes: pending });
    expect(projected.pagesList[0]?.elements.map(({ id }) => id)).toEqual(["color-1", "color-2", "color-3", "line-1", "loose"]);
    expect(projected.pagesList[0]?.elements).toEqual(mergeStudioPendingStrokeElements<{ id: string; groupId?: string }>([color, line], pending));
    expect(projected.appliedStrokeIds).toEqual(["color-2", "loose", "color-3"]);
  });

  it("첫 레이어 지우개를 비상 저장하면 합성 경로도 직렬화되어 다시 열 때 보존된다", () => {
    const groups = [{ id: "color", name: "채색" }, { id: "line", name: "선화" }];
    const elements = [
      { id: "blue", type: "draw", groupId: "color", kind: "rect", points: [0, 0, 32, 32], fill: "#0000ff", stroke: "#0000ff", strokeWidth: 0 },
      { id: "black", type: "draw", groupId: "line", kind: "rect", points: [0, 0, 32, 32], fill: "#000000", stroke: "#000000", strokeWidth: 0 },
    ];
    const page = { id: "page-1", elements, groups };
    const stroke = { id: "erase", type: "draw", groupId: "line", kind: "freehand", mode: "eraser", points: [0, 16, 32, 16], stroke: "#000000", strokeWidth: 12 };
    const pending = { pageId: page.id, strokes: [stroke] };
    const payload = basePayload([page]);
    const result = createStudioLifecycleEmergencyAutosave({ payload, pending, reason: "pagehide", savedAt: "2026-07-24T00:00:00.000Z", documentScope: { kind: "local" } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const expected = [groups[0], { ...groups[1], compositePath: [{ id: "erase:line" }] }];
    const parsed = parseStudioAutosave(serializeStudioAutosave(result.payload));
    expect(parsed?.pagesList[0]).toMatchObject({ groups: expected, elements: [...elements, stroke] });
    expect(page.groups).toEqual(groups);
    expect(projectStudioPendingStrokes(result.projection.pagesList, pending).pagesList).toEqual(result.projection.pagesList);
  });

  it("탭을 닫을 때의 비상 저장본에도 같은 자리로 남는다", () => {
    const stroke = { id: "color-2", groupId: "layer-color" };
    const result = createStudioLifecycleEmergencyAutosave({
      payload: basePayload([{ id: "page-1", elements: [color, line] }]),
      pending: { pageId: "page-1", strokes: [stroke] },
      reason: "pagehide",
      savedAt: "2026-07-24T00:00:00.000Z",
      documentScope: { kind: "local" },
    });
    expect(result.ok && (result.payload.pagesList as { elements: { id: string }[] }[])[0]?.elements.map(({ id }) => id))
      .toEqual(["color-1", "color-2", "line-1"]);
  });
});

describe("pending stroke history echo stripping", () => {
  it("removes only echoed local pending IDs while preserving remote order", () => {
    const remoteBefore = { id: "remote-before" };
    const localEcho = { id: "local-pending" };
    const remoteAfter = { id: "remote-after" };
    const source = [{
      id: "page-1",
      elements: [remoteBefore, localEcho, remoteAfter, localEcho],
    }];

    const result = stripStudioPendingStrokeEchoes(source, {
      pageId: "page-1",
      strokes: [{ id: "local-pending" }],
    });

    expect(result.status).toBe("stripped");
    expect(result.removedStrokeIds).toEqual(["local-pending"]);
    expect(result.pagesList[0]?.elements).toEqual([remoteBefore, remoteAfter]);
    expect(source[0]?.elements).toHaveLength(4);
  });

  it("returns the original snapshot by identity when no local echo exists", () => {
    const source = [{ id: "page-1", elements: [{ id: "remote" }] }];
    const result = stripStudioPendingStrokeEchoes(source, {
      pageId: "page-1",
      strokes: [{ id: "local-pending" }],
    });

    expect(result.status).toBe("unchanged");
    expect(result.pagesList).toBe(source);
  });
});

describe("pending stroke durability", () => {
  it("안정 편집만 있어도 debounce 전에 lifecycle 영수증을 가진 복구본을 만든다", () => {
    const result = createStudioLifecycleEmergencyAutosave({
      payload: basePayload([{ id: "page-1", elements: [{ id: "stable-edit" }] }]),
      pending: null,
      reason: "route-change",
      savedAt: "2026-07-18T01:02:03.000Z",
      documentScope: { kind: "local" },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.projection.status).toBe("no-pending");
    expect(result.payload.lifecycleDurability).toEqual({
      kind: "lifecycle-snapshot",
      reason: "route-change",
      savedAt: "2026-07-18T01:02:03.000Z",
    });
    expect(result.payload.pagesList[0]?.elements).toEqual([{ id: "stable-edit" }]);
    expect(
      parseStudioAutosave(serializeStudioAutosave(result.payload))?.lifecycleDurability
    ).toEqual(result.payload.lifecycleDurability);
  });

  it("마지막 요소 삭제처럼 빈 결과가 된 dirty snapshot도 lifecycle 영수증으로 복구 가능하다", () => {
    const result = createStudioLifecycleEmergencyAutosave({
      payload: basePayload([{ id: "page-1", elements: [] }]),
      pending: null,
      reason: "pagehide",
      savedAt: "2026-07-18T01:02:03.500Z",
      documentScope: { kind: "local" },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(studioAutosaveHasContent(result.payload)).toBe(true);
    expect(
      studioAutosaveHasContent(parseStudioAutosave(serializeStudioAutosave(result.payload))!)
    ).toBe(true);
  });

  it("lifecycle 복구는 대기 획을 투영하고 안정 상태·대기 획 영수증을 함께 남긴다", () => {
    const result = createStudioLifecycleEmergencyAutosave({
      payload: basePayload([{ id: "page-1", elements: [{ id: "stable-edit" }] }]),
      pending: { pageId: "page-1", strokes: [{ id: "pending-stroke" }] },
      reason: "pointerup",
      savedAt: "2026-07-18T01:02:04.000Z",
      documentScope: { kind: "local" },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payload.pagesList[0]?.elements).toEqual([
      { id: "stable-edit" },
      { id: "pending-stroke" },
    ]);
    expect(result.payload.lifecycleDurability).toMatchObject({
      kind: "lifecycle-snapshot",
      reason: "pointerup",
      pendingStrokePageId: "page-1",
      pendingStrokeIds: ["pending-stroke"],
    });
    expect(result.payload.pendingStrokeDurability?.strokeIds).toEqual(["pending-stroke"]);
  });

  it("같은 task의 교차 페이지 커밋 두 개를 최신 ref history에 순서대로 보존한다", () => {
    const initial = [[
      { id: "page-1", elements: [] as Array<{ id: string }> },
      { id: "page-2", elements: [] as Array<{ id: string }> },
    ]];
    const pendingPage = [
      { id: "page-1", elements: [{ id: "deferred" }] },
      initial[0]![1]!,
    ];
    const first = appendStudioPagesHistorySnapshot(initial, 0, pendingPage);
    const immediatePage = [
      first.history[first.historyIndex]![0]!,
      { id: "page-2", elements: [{ id: "immediate" }] },
    ];
    const second = appendStudioPagesHistorySnapshot(
      first.history,
      first.historyIndex,
      immediatePage
    );

    expect(second.history).toHaveLength(3);
    expect(second.history[1]?.[0]?.elements).toEqual([{ id: "deferred" }]);
    expect(second.history[1]?.[1]?.elements).toEqual([]);
    expect(second.history[2]?.[0]?.elements).toEqual([{ id: "deferred" }]);
    expect(second.history[2]?.[1]?.elements).toEqual([{ id: "immediate" }]);
    expect(second.historyIndex).toBe(2);
  });

  it("가벼운 편집은 옛 200개 상한을 넘어 계속 쌓인다 — 예산 근처에도 못 간다", () => {
    const seed = { id: "page", elements: [{ id: "seed" }] };
    let result = appendStudioPagesHistorySnapshot([], -1, [seed]);

    for (let i = 0; i < 605; i += 1) {
      const previous = result.history[result.historyIndex]![0]!;
      const pages = [{ ...previous, elements: [...previous.elements, { id: `stroke-${i}` }] }];
      result = appendStudioPagesHistorySnapshot(result.history, result.historyIndex, pages);
    }

    // 오늘의 상한이었다면 여기서 200 이고 처음 406단계가 조용히 사라졌다.
    expect(result.history).toHaveLength(606);
    expect(result.historyIndex).toBe(605);
    expect(result.history[0]?.[0]?.elements).toEqual([{ id: "seed" }]);
    expect(result.evictedCount).toBe(0);
    expect(result.retainedBytes).toBeLessThan(result.budgetBytes);
  });

  it("개수 방벽은 예산이 헐거워도 배열 길이를 묶고, 그때도 앞에서만 자른다", () => {
    const maxEntries = 24;
    let result = appendStudioPagesHistorySnapshot([], -1, [
      { id: "page", elements: [{ id: "seed" }] },
    ], { maxEntries });

    for (let i = 0; i < 60; i += 1) {
      const previous = result.history[result.historyIndex]![0]!;
      const pages = [{ ...previous, elements: [...previous.elements, { id: `stroke-${i}` }] }];
      result = appendStudioPagesHistorySnapshot(
        result.history,
        result.historyIndex,
        pages,
        { maxEntries }
      );
    }

    expect(result.history).toHaveLength(maxEntries);
    expect(result.historyIndex).toBe(maxEntries - 1);
    expect(result.evictedForBudget).toBe(false);
    expect(result.history.at(-1)?.[0]?.elements.at(-1)).toEqual({ id: "stroke-59" });
  });

  it("무거운 커밋 하나가 예산을 넘기면 앞에서 여러 단계를 한 번에 버린다", () => {
    const retention = { budgetBytes: 8_000, minEntries: 2 };
    type HeavyPage = { id: string; elements: { id: string; points?: number[] }[] };
    let result = appendStudioPagesHistorySnapshot<HeavyPage>([], -1, [
      { id: "page", elements: [{ id: "stroke", points: [0, 0] }] },
    ], retention);

    for (let i = 0; i < 8; i += 1) {
      const previous = result.history[result.historyIndex]![0]!;
      const pages = [{ ...previous, elements: [...previous.elements, { id: `light-${i}` }] }];
      result = appendStudioPagesHistorySnapshot(
        result.history,
        result.historyIndex,
        pages,
        retention
      );
    }
    const depthBefore = result.history.length;
    expect(result.evictedCount).toBe(0);

    // 3,000 샘플 획 하나를 다시 굽는 커밋 — 이 하나가 예산을 여러 엔트리분 넘긴다.
    const base = result.history[result.historyIndex]![0]!;
    const heavy = [{
      ...base,
      elements: base.elements.map((element, index) =>
        index === 0 ? { ...element, points: Array.from({ length: 6_000 }, () => 1) } : element
      ),
    }];
    result = appendStudioPagesHistorySnapshot(
      result.history,
      result.historyIndex,
      heavy,
      retention
    );

    expect(result.evictedForBudget).toBe(true);
    expect(result.evictedCount).toBeGreaterThan(1);
    expect(result.history).toHaveLength(depthBefore + 1 - result.evictedCount);
    expect(result.historyIndex).toBe(result.history.length - 1);
    expect(result.history.at(-1)).toBe(heavy);
    expect(result.appendedEntryBytes).toBeGreaterThan(48_000);
  });

  it("undo 뒤 새 커밋은 redo 분기를 잘라내고 현재 snapshot 뒤에만 추가한다", () => {
    const history = [
      [{ id: "p", elements: [{ id: "0" }] }],
      [{ id: "p", elements: [{ id: "1" }] }],
      [{ id: "p", elements: [{ id: "discard-redo" }] }],
    ];
    const result = appendStudioPagesHistorySnapshot(
      history,
      1,
      [{ id: "p", elements: [{ id: "new-branch" }] }]
    );

    expect(result.history).toHaveLength(3);
    expect(result.history[2]?.[0]?.elements).toEqual([{ id: "new-branch" }]);
  });

  it("대상 페이지만 복사하고 원본 스냅샷은 변경하지 않는다", () => {
    const first = { id: "page-1", elements: [{ id: "old-1" }], bg: "#fff" };
    const second = { id: "page-2", elements: [{ id: "old-2" }], bg: "#eee" };
    const pages = [first, second];
    const stroke = { id: "stroke-1", type: "draw", points: [1, 2] };

    const result = projectStudioPendingStrokes(pages, {
      pageId: "page-2",
      strokes: [stroke],
    });

    expect(result.status).toBe("projected");
    expect(result.pagesList).not.toBe(pages);
    expect(result.pagesList[0]).toBe(first);
    expect(result.pagesList[1]).not.toBe(second);
    expect(result.pagesList[1]?.elements).toEqual([{ id: "old-2" }, stroke]);
    expect(second.elements).toEqual([{ id: "old-2" }]);
  });

  it("기존 요소와 배치 내부의 중복 ID를 모두 제거해 재실행해도 멱등적이다", () => {
    const pages = [{ id: "page-1", elements: [{ id: "old" }, { id: "already" }] }];
    const pending = {
      pageId: "page-1",
      strokes: [
        { id: "already", type: "draw" },
        { id: "new", type: "draw" },
        { id: "new", type: "draw", variant: 2 },
        { id: "", type: "draw" },
      ],
    };

    const first = projectStudioPendingStrokes(pages, pending);
    const replay = projectStudioPendingStrokes(first.pagesList, pending);

    expect(first.status).toBe("projected");
    expect(first.appliedStrokeIds).toEqual(["new"]);
    expect(first.duplicateStrokeIds).toEqual(["already", "new"]);
    expect(first.invalidStrokeIndexes).toEqual([3]);
    expect(replay.status).toBe("no-new-strokes");
    expect(replay.pagesList).toBe(first.pagesList);
    expect(first.pagesList[0]?.elements).toHaveLength(3);
  });

  it("누락되거나 중복된 페이지 ID에는 스트로크를 임의로 붙이지 않는다", () => {
    const missingPages = [{ id: "page-1", elements: [] }];
    const duplicatePages = [
      { id: "page-1", elements: [] },
      { id: "page-1", elements: [] },
    ];
    const pending = { pageId: "page-1", strokes: [{ id: "stroke-1" }] };

    const missing = projectStudioPendingStrokes(missingPages, {
      ...pending,
      pageId: "missing",
    });
    const ambiguous = projectStudioPendingStrokes(duplicatePages, pending);

    expect(missing).toMatchObject({ status: "page-missing", pagesList: missingPages });
    expect(ambiguous).toMatchObject({ status: "page-ambiguous", pagesList: duplicatePages });
  });

  it("공동 작품의 정확한 work/revision과 원인 영수증을 비상 자동저장에 기록한다", () => {
    const result = createStudioPendingStrokeEmergencyAutosave({
      payload: basePayload([{ id: "page-1", elements: [{ id: "old" }] }]),
      pending: { pageId: "page-1", strokes: [{ id: "stroke-1", type: "draw" }] },
      reason: "route-change",
      savedAt: "2026-07-18T01:02:03.000Z",
      documentScope: { kind: "shared", workId: "shared-work", revision: 7 },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payload).toMatchObject({
      savedAt: "2026-07-18T01:02:03.000Z",
      sourceWorkId: "shared-work",
      sourceRevision: 7,
      pendingStrokeDurability: {
        kind: "pending-strokes",
        reason: "route-change",
        pageId: "page-1",
        strokeIds: ["stroke-1"],
        savedAt: "2026-07-18T01:02:03.000Z",
      },
    });
    expect(
      studioSharedAutosaveCompatibility(result.payload, {
        workId: "shared-work",
        revision: 7,
      })
    ).toEqual({ compatible: true, reason: "match" });
  });

  it("공동 작품의 오래된 source revision을 현재 revision으로 조용히 바꾸지 않는다", () => {
    const result = createStudioPendingStrokeEmergencyAutosave({
      payload: {
        ...basePayload([{ id: "page-1", elements: [] }]),
        sourceWorkId: "shared-work",
        sourceRevision: 6,
      },
      pending: { pageId: "page-1", strokes: [{ id: "stroke-1" }] },
      reason: "unmount",
      savedAt: "2026-07-18T01:02:03.000Z",
      documentScope: { kind: "shared", workId: "shared-work", revision: 7 },
    });

    expect(result).toMatchObject({ ok: false, reason: "source-metadata-mismatch" });
  });

  it("로컬 문서에는 공동 작품 source 메타데이터가 섞이지 않는다", () => {
    const result = createStudioPendingStrokeEmergencyAutosave({
      payload: {
        ...basePayload([{ id: "page-1", elements: [] }]),
        sourceWorkId: "stale-shared-work",
        sourceRevision: 2,
      },
      pending: { pageId: "page-1", strokes: [{ id: "stroke-1" }] },
      reason: "pagehide",
      savedAt: "2026-07-18T01:02:03.000Z",
      documentScope: { kind: "local" },
    });

    expect(result).toMatchObject({ ok: false, reason: "source-metadata-mismatch" });
  });

  it("비상 영수증을 직렬화·파싱 왕복에서 보존하고 손상된 영수증은 버린다", () => {
    const result = createStudioPendingStrokeEmergencyAutosave({
      payload: basePayload([{ id: "page-1", elements: [] }]),
      pending: { pageId: "page-1", strokes: [{ id: "stroke-1" }] },
      reason: "visibility-hidden",
      savedAt: "2026-07-18T01:02:03.000Z",
      documentScope: { kind: "local" },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = parseStudioAutosave(serializeStudioAutosave(result.payload));
    const malformed = parseStudioAutosave(
      JSON.stringify({
        pagesList: [{ id: "page-1", elements: [{ id: "stroke-1" }] }],
        pendingStrokeDurability: {
          kind: "pending-strokes",
          reason: "unknown",
          pageId: "page-1",
          strokeIds: ["stroke-1"],
          savedAt: "2026-07-18T01:02:03.000Z",
        },
      })
    );

    expect(parsed?.pendingStrokeDurability).toEqual(result.payload.pendingStrokeDurability);
    expect(malformed?.pendingStrokeDurability).toBeUndefined();
  });

  it("새로 합칠 스트로크가 없으면 기존 자동저장을 덮어쓸 페이로드를 만들지 않는다", () => {
    const result = createStudioPendingStrokeEmergencyAutosave({
      payload: basePayload([{ id: "page-1", elements: [{ id: "stroke-1" }] }]),
      pending: { pageId: "page-1", strokes: [{ id: "stroke-1" }] },
      reason: "unmount",
      savedAt: "2026-07-18T01:02:03.000Z",
      documentScope: { kind: "local" },
    });

    expect(result).toMatchObject({ ok: false, reason: "no-new-strokes" });
  });
});
