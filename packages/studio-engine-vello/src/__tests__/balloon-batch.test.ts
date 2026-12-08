import { beforeAll, describe, expect, it } from "vitest";

import { layoutBalloonBatch, verifySvgSafety } from "../balloon-batch";
import { loadVelloNode } from "../node";

describe("studio-engine-vello balloon batch & SVG safety", () => {
  beforeAll(async () => {
    await loadVelloNode();
  });

  it("WASM Rust 커널로 가로·세로 말풍선 배치 레이아웃, 세이프존 축소 피팅, 외곽 꼬리 앵커와 스냅샷 해시를 생성한다", () => {
    const inputs = [
      {
        id: "h-balloon",
        shape: "squircle" as const,
        emotion: "action",
        writingMode: "horizontal" as const,
        text: "이 대사는 스쿼클 세이프존 안에 맞춰 줄바꿈과 크기를 자동으로 조절합니다.",
        x: 20,
        y: 30,
        width: 220,
        height: 140,
        fontSize: 22,
        minFontSize: 10,
        tailThickness: 40,
        tailTarget: [120, 250] as const,
      },
      {
        id: "v-balloon",
        shape: "shout" as const,
        emotion: "fury",
        writingMode: "vertical" as const,
        text: "세로대사\n다음열",
        x: 300,
        y: 30,
        width: 160,
        height: 180,
        fontSize: 20,
        tailThickness: 30,
        tailTarget: [360, 290] as const,
      },
    ];

    const wasmOut = layoutBalloonBatch(inputs, { useWasm: true });
    expect(wasmOut.profile.totalItems).toBe(2);
    expect(wasmOut.profile.horizontalCount).toBe(1);
    expect(wasmOut.profile.verticalCount).toBe(1);
    expect(wasmOut.batchSnapshotHashHex).toMatch(/^[0-9a-f]{16}$/);
    expect(wasmOut.items[0]?.tailAnchor?.svgPathD.startsWith("M ")).toBe(true);
    expect(wasmOut.items[1]?.columnCount).toBeGreaterThanOrEqual(2);

    const fallbackOut = layoutBalloonBatch(inputs, { useWasm: false });
    expect(fallbackOut.profile.totalItems).toBe(2);
    expect(fallbackOut.items[0]?.tailAnchor?.svgPathD.startsWith("M ")).toBe(true);
  });

  it("SVG 스크립트 삽입 차단 및 투명 배경 감지를 정확히 보고한다", () => {
    const cleanSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><path d="M 10 10 L 110 10 L 60 70 Z" fill="#ffffff" stroke="#18181b" /></svg>';
    const cleanWasm = verifySvgSafety(cleanSvg, { useWasm: true });
    expect(cleanWasm.safe).toBe(true);
    expect(cleanWasm.hasTransparentBackground).toBe(true);

    const unsafeSvg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    const rejectedWasm = verifySvgSafety(unsafeSvg, { useWasm: true });
    expect(rejectedWasm.safe).toBe(false);
    expect(rejectedWasm.issues.length).toBeGreaterThan(0);

    const rejectedTs = verifySvgSafety(unsafeSvg, { useWasm: false });
    expect(rejectedTs.safe).toBe(false);
  });
});


describe("말풍선 미리보기와 WASM 오류 경계", () => {
  beforeAll(async () => { await loadVelloNode(); });
  const input = { id: "one", text: "AB\nCD", x: 0, y: 0, width: 220, height: 160 };

  it("명시적 세로 미리보기를 오른쪽에서 왼쪽으로 배치한다", () => {
    const out = layoutBalloonBatch([{ ...input, writingMode: "vertical" }], { useWasm: false });
    expect(out.items[0]?.columnCount).toBe(2);
    expect(out.items[0]?.lines.map((line) => line.text)).toEqual(["AB", "CD"]);
    expect(out.items[0]?.lines[0]?.x).toBeGreaterThan(out.items[0]?.lines[1]?.x ?? Infinity);
    expect(out.items[0]?.bodySvgPathD).toContain(" A ");
    expect(out.profile.usedFontShaper).toBe(false);
  });

  it("잘못된 입력과 WASM 폰트 실패를 자동 미리보기로 숨기지 않는다", () => {
    for (const useWasm of [true, false]) {
      expect(() => layoutBalloonBatch([{ ...input, width: Number.NaN }], { useWasm })).toThrow();
      expect(() => layoutBalloonBatch([input, input], { useWasm })).toThrow();
    }
    expect(() => layoutBalloonBatch([input], {
      useWasm: true, fontBytes: new Uint8Array([0, 1, 2]),
    })).toThrow();
  });

  it("꼬리 위치 변경을 스냅샷 해시에 반영하고 각 모양의 본체 경로를 만든다", () => {
    for (const useWasm of [true, false]) {
      const first = layoutBalloonBatch([{ ...input, tailTarget: [100, 250] }], { useWasm });
      const next = layoutBalloonBatch([{ ...input, tailTarget: [200, 250] }], { useWasm });
      expect(first.batchSnapshotHashHex).not.toBe(next.batchSnapshotHashHex);
      const thought = layoutBalloonBatch([{ ...input, shape: "thought" }], { useWasm });
      expect(thought.items[0]?.bodySvgPathD).toContain(" Q ");
    }
  });
});
