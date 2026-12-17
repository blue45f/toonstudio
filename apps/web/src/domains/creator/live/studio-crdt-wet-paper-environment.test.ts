import {
  hasValidStudioLegacyPigmentArchiveStroke,
  STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION,
} from "@toonstudio/contracts/studio-legacy-pigment-archive";
import { describe, expect, it } from "vitest";

import { StudioCrdtDocument, type StudioCrdtStrokeInput, type StudioCrdtStrokeRecord } from "./studio-crdt-document";
import {
  studioCrdtStrokeToDrawElement,
  studioDrawElementToCrdtStroke,
  type StudioCrdtCompatibleDrawElement,
} from "./studio-crdt-page-bridge";

// 협업 문서는 획에 기록된 젖은 종이 환경을 늘 정규화된 값으로만 주고받는다.
// 쓰는 쪽과 읽는 쪽이 같은 정규화를 거쳐야 두 클라이언트가 같은 획을 같은 모양으로 굽는다.

const STROKE: StudioCrdtCompatibleDrawElement = {
  id: "wet-paper-environment-stroke",
  type: "draw",
  points: [10, 20, 30, 40],
  pressures: [0.3, 0.8],
  stroke: "#123456",
  strokeWidth: 7,
  brush: "watercolor--curtis-bake",
};
const NON_CANONICAL = { tiltXDeg: 25.4, tiltYDeg: -0, gravityStrength: 0.5, dryingMode: "dry" } as const;
const CANONICAL = { tiltXDeg: 25, tiltYDeg: 0, gravityStrength: 0.5, dryingMode: "dry" } as const;

function record(input: StudioCrdtStrokeInput, orderIndex = 0): StudioCrdtStrokeRecord {
  return { ...input, status: "finalized", deleted: false, orderIndex };
}

function storedEnvironment(input: StudioCrdtStrokeInput): Record<string, unknown> | undefined {
  const value = input.payload.extensions?.wetPaperEnvironment;
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}

function storedStroke(document: StudioCrdtDocument, id: string): StudioCrdtStrokeRecord {
  const stroke = document.getStroke(id);
  if (!stroke) throw new Error(`문서에서 획 ${id}을 찾지 못했다.`);
  return stroke;
}

describe("젖은 종이 환경 · 협업 문서 왕복", () => {
  it("쓰는 쪽은 비정규 환경을 정규화된 값으로 확장 필드에 싣는다", () => {
    const input = studioDrawElementToCrdtStroke("page-1", { ...STROKE, wetPaperEnvironment: NON_CANONICAL });
    const stored = storedEnvironment(input);

    expect(stored).toEqual(CANONICAL);
    expect(Object.keys(stored ?? {})).toEqual(["tiltXDeg", "tiltYDeg", "gravityStrength", "dryingMode"]);
    expect(Object.is(stored?.tiltYDeg, 0)).toBe(true);

    // 읽은 요소를 다시 쓰면 같은 페이로드가 나온다.
    const decoded = studioCrdtStrokeToDrawElement(record(input));
    expect(decoded.wetPaperEnvironment).toEqual(CANONICAL);
    expect(studioDrawElementToCrdtStroke("page-1", decoded)).toEqual(input);
  });

  it("중립 환경은 키를 쓰지 않고, 환경은 페이로드 버전을 바꾸지 않는다", () => {
    const plain = studioDrawElementToCrdtStroke("page-1", STROKE);
    for (const neutral of [
      { tiltXDeg: 0, tiltYDeg: 0, gravityStrength: 0.5, dryingMode: "auto" },
      { tiltXDeg: 40, tiltYDeg: -10, gravityStrength: 0, dryingMode: "auto" },
    ] as const) {
      const input = studioDrawElementToCrdtStroke("page-1", { ...STROKE, wetPaperEnvironment: neutral });
      expect(input.payload.extensions).toBeUndefined();
      expect(JSON.stringify(input)).toBe(JSON.stringify(plain));
    }

    const tilted = studioDrawElementToCrdtStroke("page-1", { ...STROKE, wetPaperEnvironment: NON_CANONICAL });
    expect(storedEnvironment(tilted)).toEqual(CANONICAL);
    expect(tilted.payload.version).toBe(plain.payload.version);
  });

  it("보존 필드와 함께 v7로 인코딩해도 엄격 검사를 통과하고 문서와 동료를 거쳐 환경을 되돌려 준다", () => {
    const input = studioDrawElementToCrdtStroke("page-1", {
      ...STROKE,
      colorizeMaskEnabled: false,
      wetPaperEnvironment: NON_CANONICAL,
    });
    expect(input.payload.version).toBe(STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION);
    expect(storedEnvironment(input)).toEqual(CANONICAL);
    expect(hasValidStudioLegacyPigmentArchiveStroke(input.payload)).toBe(true);
    // 엄격 검사가 실제로 키 목록을 본다는 대조군: 모르는 키가 끼면 거절한다.
    expect(hasValidStudioLegacyPigmentArchiveStroke({
      ...input.payload,
      extensions: { ...input.payload.extensions, someFutureKey: 1 },
    })).toBe(false);

    const author = new StudioCrdtDocument();
    let peer: StudioCrdtDocument | undefined;
    try {
      expect(() => author.addStroke(input)).not.toThrow();
      peer = new StudioCrdtDocument(author.encodeStateAsUpdate());
      for (const document of [author, peer]) {
        const stored = storedStroke(document, input.id);
        expect(stored.payload.version).toBe(STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION);
        const restored = studioCrdtStrokeToDrawElement(stored);
        expect(restored.wetPaperEnvironment).toEqual(CANONICAL);
        expect(restored.colorizeMaskEnabled).toBe(false);
      }
    } finally {
      peer?.destroy();
      author.destroy();
    }
  });

  it("읽는 쪽은 범위를 벗어난 값을 정규화하고, 망가진 값은 버린다", () => {
    const input = studioDrawElementToCrdtStroke("page-1", STROKE);

    const clamped = studioCrdtStrokeToDrawElement(record({
      ...input,
      payload: { ...input.payload, extensions: { wetPaperEnvironment: { tiltXDeg: 999, dryingMode: "flood" } } },
    }));
    expect(clamped.wetPaperEnvironment).toEqual({ tiltXDeg: 60, tiltYDeg: 0, gravityStrength: 0.5, dryingMode: "auto" });

    const nonsense = studioCrdtStrokeToDrawElement(record({
      ...input,
      payload: { ...input.payload, extensions: { wetPaperEnvironment: "nonsense" } },
    }, 1));
    expect(Object.hasOwn(nonsense, "wetPaperEnvironment")).toBe(false);

    const absent = studioCrdtStrokeToDrawElement(record(input, 2));
    expect(Object.hasOwn(absent, "wetPaperEnvironment")).toBe(false);
  });
});
