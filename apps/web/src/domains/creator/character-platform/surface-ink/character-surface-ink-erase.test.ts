import { describe, expect, it } from "vitest";

import {
  validateCharacterSurfaceInkDocument,
  type CharacterSurfaceInkAnchor,
  type CharacterSurfaceInkDocument,
  type CharacterSurfaceInkLayer,
  type CharacterSurfaceInkStroke,
} from "../../contracts/character-document/character-surface-ink-schema";

import {
  characterSurfaceInkEraseTargets,
  characterSurfaceInkKeptRuns,
  eraseCharacterSurfaceInk,
  mapCharacterSurfaceInkSegments,
  splitCharacterSurfaceInkStroke,
  type CharacterSurfaceInkEraseHits,
} from "./character-surface-ink-erase";

function anchors(count: number, meshAssetId = "Head/Face", topologyRevision = "rev"): readonly CharacterSurfaceInkAnchor[] {
  return Array.from({ length: count }, (_, index) => ({
    meshAssetId, topologyRevision, primitiveIndex: 0, triangleIndex: index,
    barycentric: [1, 0, 0] as const, localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const,
    skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const, pressure: 0.2 + index * 0.1, width: 1,
  }));
}

function stroke(strokeId: string, count = 6, extra: Partial<CharacterSurfaceInkStroke> = {}): CharacterSurfaceInkStroke {
  return {
    strokeId, meshAssetId: "Head/Face", topologyRevision: "rev", status: "valid",
    style: { color: "#111111", widthMode: "surface", baseWidth: 0.01, opacity: 1, taperStart: 0.2, taperEnd: 0.3, pressureWidth: 0.6,
      pressureOpacity: 0, smoothing: 0, surfaceOffset: 0.001, cap: "round", join: "round", frontFacesOnly: true },
    anchors: anchors(count),
    partScope: { kind: "face", region: "eyes", side: "left" },
    ...extra,
  };
}

function layer(layerId: string, strokes: readonly CharacterSurfaceInkStroke[], extra: Partial<CharacterSurfaceInkLayer> = {}): CharacterSurfaceInkLayer {
  return { layerId, name: layerId, visible: true, locked: false, opacity: 1, blendMode: "normal", strokes, ...extra };
}

function documentOf(...layers: readonly CharacterSurfaceInkLayer[]): CharacterSurfaceInkDocument {
  return validateCharacterSurfaceInkDocument({ version: 1, layers });
}

function hits(entries: Record<string, readonly number[]>): CharacterSurfaceInkEraseHits {
  return new Map(Object.entries(entries).map(([strokeId, segments]): [string, ReadonlySet<number>] => [strokeId, new Set(segments)]));
}

function counter(prefix = "piece"): () => string {
  let next = 0;
  return () => `${prefix}:${next++}`;
}

describe("지우개 구간 계산", () => {
  it("지우지 않은 연속 구간만 남기고, 표면점 하나만 남는 구간은 버린다", () => {
    expect(characterSurfaceInkKeptRuns(6, new Set([2]))).toEqual([[0, 2], [3, 5]]);
    expect(characterSurfaceInkKeptRuns(6, new Set([0]))).toEqual([[1, 5]]);
    expect(characterSurfaceInkKeptRuns(6, new Set([4]))).toEqual([[0, 4]]);
    expect(characterSurfaceInkKeptRuns(6, new Set([1, 2]))).toEqual([[0, 1], [3, 5]]);
    expect(characterSurfaceInkKeptRuns(6, new Set([0, 1, 2, 3, 4]))).toEqual([]);
  });

  it("표면점 수가 다른 짝으로는 비율로 구간을 옮긴다", () => {
    expect([...mapCharacterSurfaceInkSegments(new Set([1, 3]), 6, 6)]).toEqual([1, 3]);
    expect([...mapCharacterSurfaceInkSegments(new Set([1]), 5, 9)].sort((a, b) => a - b)).toEqual([2, 3]);
    expect([...mapCharacterSurfaceInkSegments(new Set([3]), 9, 5)]).toEqual([1]);
  });

  it("비율이 딱 나누어떨어지는 경계에서 이웃 구간까지 지우지 않는다(소수 반올림 오차 없음)", () => {
    // 3/11 × 55 는 부동소수로 14.999…라 내림하면 14 가 된다. 정확한 값은 15.
    expect([...mapCharacterSurfaceInkSegments(new Set([3]), 12, 56)].sort((a, b) => a - b)).toEqual([15, 16, 17, 18, 19]);
    // 짝의 구간 수가 원래의 정수 배면 원래 구간마다 옮긴 구간이 겹치지 않고 빈틈없이 나뉜다.
    for (const [from, to] of [[12, 56], [11, 91], [8, 50]] as const) {
      const owners = new Array<number>(to - 1).fill(0);
      for (let segment = 0; segment < from - 1; segment += 1) {
        for (const target of mapCharacterSurfaceInkSegments(new Set([segment]), from, to)) owners[target] = (owners[target] ?? 0) + 1;
      }
      expect(owners.every((count) => count === 1)).toBe(true);
    }
  });
});

describe("획 나누기", () => {
  it("조각마다 표면점이 둘 이상이고, 메시 · 개정 · 파츠 범위를 지키며 짝은 버린다", () => {
    const source = stroke("s", 6, { pairId: "pair:1" });
    const pieces = splitCharacterSurfaceInkStroke(source, new Set([2]), counter());
    expect(pieces?.map((piece) => piece.strokeId)).toEqual(["piece:0", "piece:1"]);
    for (const piece of pieces ?? []) {
      expect(piece.anchors.length).toBeGreaterThanOrEqual(2);
      expect(piece.meshAssetId).toBe("Head/Face");
      expect(piece.topologyRevision).toBe("rev");
      expect(piece.anchors.every((anchor) => anchor.meshAssetId === piece.meshAssetId && anchor.topologyRevision === piece.topologyRevision)).toBe(true);
      expect(piece.partScope).toEqual(source.partScope);
      expect(piece).not.toHaveProperty("pairId");
    }
    expect(pieces?.[0]?.anchors).toEqual(source.anchors.slice(0, 3));
    expect(pieces?.[1]?.anchors).toEqual(source.anchors.slice(3, 6));
    // 원래 시작을 품은 조각만 시작 가늘기를, 끝을 품은 조각만 끝 가늘기를 같은 표면점 수만큼 지킨다.
    expect(pieces?.[0]?.style.taperStart).toBeCloseTo(0.5, 12);
    expect(pieces?.[0]?.style.taperEnd).toBe(0);
    expect(pieces?.[1]?.style.taperStart).toBe(0);
    expect(pieces?.[1]?.style.taperEnd).toBeCloseTo(0.75, 12);
  });

  it("식별자를 만들지 못하면 null, 지울 구간이 없으면 획을 그대로 돌려준다", () => {
    let calls = 0;
    expect(splitCharacterSurfaceInkStroke(stroke("s"), new Set([2]), () => (calls++ === 0 ? "piece:0" : null))).toBeNull();
    // 원래 획 · 다른 조각과 같은 식별자, 빈 식별자도 만들지 못한 것으로 본다.
    expect(splitCharacterSurfaceInkStroke(stroke("s"), new Set([2]), () => "s")).toBeNull();
    expect(splitCharacterSurfaceInkStroke(stroke("s"), new Set([2]), () => "piece:same")).toBeNull();
    expect(splitCharacterSurfaceInkStroke(stroke("s"), new Set([2]), () => "  ")).toBeNull();
    const source = stroke("s", 6, { pairId: "pair:1" });
    const untouched = splitCharacterSurfaceInkStroke(source, new Set([5, -1]), counter());
    expect(untouched).toHaveLength(1);
    expect(untouched?.[0]).toBe(source);
    expect(splitCharacterSurfaceInkStroke(source, new Set([0, 1, 2, 3, 4]), counter())).toEqual([]);
  });
});

describe("지우개 한 번의 문서 편집", () => {
  it("획 통째로 지우기는 맞은 획만 없애고 새 식별자를 만들지 않는다", () => {
    const document = documentOf(layer("default", [stroke("a"), stroke("b")]));
    let calls = 0;
    const result = eraseCharacterSurfaceInk(document, hits({ a: [3] }), "stroke", { nextId: () => `piece:${calls++}` });
    expect(calls).toBe(0);
    expect(result).toMatchObject({ removed: 1, split: 0, pieces: 0, aborted: null });
    expect(result.document.layers[0]?.strokes.map((item) => item.strokeId)).toEqual(["b"]);
    expect(result.document.layers[0]?.strokes[0]).toBe(document.layers[0]?.strokes[1]);
    expect(validateCharacterSurfaceInkDocument(result.document)).toEqual(result.document);
  });

  it("지나간 부분만 지우기는 획을 제자리에서 조각으로 바꾸고, 다 지운 획은 없앤다", () => {
    const document = documentOf(layer("default", [stroke("a"), stroke("b", 3), stroke("c")]));
    const result = eraseCharacterSurfaceInk(document, hits({ a: [2], b: [0, 1] }), "partial", { nextId: counter() });
    expect(result).toMatchObject({ removed: 1, split: 1, pieces: 2, aborted: null });
    expect(result.document.layers[0]?.strokes.map((item) => item.strokeId)).toEqual(["piece:0", "piece:1", "c"]);
    expect(validateCharacterSurfaceInkDocument(result.document)).toEqual(result.document);
  });

  it("대칭이 켜져 있으면 짝도 같은 구간을 지우고, 꺼져 있으면 맞은 획만 바꾼다", () => {
    const document = documentOf(layer("default", [stroke("source", 6, { pairId: "pair:1" }), stroke("mirror", 6, { pairId: "pair:1" }), stroke("other")]));
    const mirrored = eraseCharacterSurfaceInk(document, hits({ source: [2] }), "partial", { nextId: counter(), mirrorPairs: true });
    expect(mirrored).toMatchObject({ removed: 0, split: 2, pieces: 4, aborted: null });
    const strokes = mirrored.document.layers[0]?.strokes ?? [];
    expect(strokes.map((item) => item.anchors.length)).toEqual([3, 3, 3, 3, 6]);
    expect(strokes.slice(0, 4).every((item) => item.pairId === undefined)).toBe(true);
    expect(strokes[4]).toBe(document.layers[0]?.strokes[2]);

    const single = eraseCharacterSurfaceInk(document, hits({ source: [2] }), "partial", { nextId: counter() });
    expect(single).toMatchObject({ split: 1, pieces: 2 });
    expect(single.document.layers[0]?.strokes[2]).toBe(document.layers[0]?.strokes[1]);
    expect(single.document.layers[0]?.strokes[2]?.pairId).toBe("pair:1");

    const whole = eraseCharacterSurfaceInk(document, hits({ mirror: [0] }), "stroke", { nextId: counter(), mirrorPairs: true });
    expect(whole.document.layers[0]?.strokes.map((item) => item.strokeId)).toEqual(["other"]);
    expect(whole.removed).toBe(2);
  });

  it("짝의 표면점 수가 다르면 비율로 옮긴 구간을 지운다", () => {
    const document = documentOf(layer("default", [stroke("source", 5, { pairId: "p" }), stroke("mirror", 9, { pairId: "p" })]));
    const targets = characterSurfaceInkEraseTargets(document, hits({ source: [1] }), { mirrorPairs: true });
    expect([...(targets.get("mirror") ?? [])].sort((a, b) => a - b)).toEqual([2, 3]);
  });

  it("식별자를 하나라도 못 만들면 아무것도 바꾸지 않는다", () => {
    const document = documentOf(layer("default", [stroke("a"), stroke("b")]));
    let calls = 0;
    const result = eraseCharacterSurfaceInk(document, hits({ a: [2], b: [2] }), "partial", { nextId: () => (calls++ < 3 ? `piece:${calls}` : null) });
    expect(result.aborted).toBe("id");
    expect(result.document).toBe(document);
    expect(result).toMatchObject({ removed: 0, split: 0, pieces: 0 });
  });

  it("문서에 이미 있거나 조각끼리 겹치는 식별자를 받으면 문서 검사가 거부할 문서를 만들지 않고 멈춘다", () => {
    const document = documentOf(layer("default", [stroke("a"), stroke("b")]));
    const existing = eraseCharacterSurfaceInk(document, hits({ a: [2] }), "partial", { nextId: () => "b" });
    expect(existing).toMatchObject({ aborted: "id", removed: 0, split: 0, pieces: 0 });
    expect(existing.document).toBe(document);
    // 지워서 바뀌는 획 자신의 식별자도 다시 쓰지 않는다.
    let own = 0;
    expect(eraseCharacterSurfaceInk(document, hits({ a: [2] }), "partial", { nextId: () => (own++ === 0 ? "a" : "piece:1") }).aborted).toBe("id");
    const repeated = eraseCharacterSurfaceInk(document, hits({ a: [2] }), "partial", { nextId: () => "piece:same" });
    expect(repeated.aborted).toBe("id");
    expect(repeated.document).toBe(document);
  });

  it("나눈 조각은 가늘기 말고는 원래 스타일(색 출처 포함)을 그대로 지킨다", () => {
    const outline = stroke("a", 6, { style: { ...stroke("a").style, colorSource: "outline", opacity: 0.6 } });
    const document = documentOf(layer("default", [outline]));
    const result = eraseCharacterSurfaceInk(document, hits({ a: [2] }), "partial", { nextId: counter() });
    const pieces = result.document.layers[0]?.strokes ?? [];
    expect(pieces).toHaveLength(2);
    for (const piece of pieces) {
      const { taperStart: _start, taperEnd: _end, ...rest } = piece.style;
      const { taperStart: _sourceStart, taperEnd: _sourceEnd, ...source } = outline.style;
      expect(rest).toEqual(source);
      expect(piece.style.colorSource).toBe("outline");
    }
    expect(validateCharacterSurfaceInkDocument(result.document)).toEqual(result.document);
  });

  it("잠기거나 숨긴 레이어의 획과 짝은 건드리지 않는다", () => {
    const document = documentOf(
      layer("default", [stroke("open", 6, { pairId: "pair:1" })]),
      layer("locked", [stroke("locked", 6, { pairId: "pair:1" })], { locked: true }),
      layer("hidden", [stroke("hidden")], { visible: false }),
    );
    const blocked = eraseCharacterSurfaceInk(document, hits({ locked: [1], hidden: [1] }), "stroke", { nextId: counter(), mirrorPairs: true });
    expect(blocked.document).toBe(document);
    expect(blocked).toMatchObject({ removed: 0, aborted: null });
    const open = eraseCharacterSurfaceInk(document, hits({ open: [1] }), "partial", { nextId: counter(), mirrorPairs: true });
    expect(open.document.layers[1]).toBe(document.layers[1]);
    expect(open.document.layers[2]).toBe(document.layers[2]);
    expect(open.split).toBe(1);
    const custom = eraseCharacterSurfaceInk(document, hits({ hidden: [1] }), "stroke", { nextId: counter(), editableLayer: (item) => !item.locked });
    expect(custom.document.layers[2]?.strokes).toHaveLength(0);
  });

  it("없는 획 · 범위 밖 구간 번호는 무시한다", () => {
    const document = documentOf(layer("default", [stroke("a")]));
    const result = eraseCharacterSurfaceInk(document, hits({ a: [-1, 5, 1.5, Number.NaN], gone: [0] }), "partial", { nextId: counter() });
    expect(result.document).toBe(document);
    expect(result.aborted).toBeNull();
  });

  it("나눈 조각 때문에 획 수 안전 한도를 넘으면 식별자를 만들기 전에 멈추고 아무것도 바꾸지 않는다", () => {
    const full = documentOf(layer("default", Array.from({ length: 2_000 }, (_, index) => stroke(`s${index}`, 3))));
    // 끝 구간만 지우면 조각이 하나라 획 수가 그대로다 — 한도에 닿아 있어도 된다.
    const trimmed = eraseCharacterSurfaceInk(full, hits({ s0: [0], s1: [1] }), "partial", { nextId: counter() });
    expect(trimmed).toMatchObject({ removed: 0, split: 2, pieces: 2, aborted: null });
    expect(trimmed.document.layers[0]?.strokes).toHaveLength(2_000);
    expect(trimmed.document.layers[0]?.strokes.slice(0, 2).map((item) => item.anchors.length)).toEqual([2, 2]);

    const grow = documentOf(layer("default", Array.from({ length: 2_000 }, (_, index) => stroke(`s${index}`))));
    let calls = 0;
    const limited = eraseCharacterSurfaceInk(grow, hits({ s0: [2] }), "partial", { nextId: () => `piece:${calls++}` });
    expect(limited).toMatchObject({ removed: 0, split: 0, pieces: 0, aborted: "limit" });
    expect(limited.document).toBe(grow);
    expect(calls).toBe(0);
  });
});
