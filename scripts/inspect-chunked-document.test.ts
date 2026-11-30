import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { importChunkedSqliteDocument } from "../packages/studio-format-gateway/src/chunked-sqlite-document";
import { buildClipDocument, fixtureExternalId, type FixtureDocumentSpec } from "../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { createNodeSqliteOpener, openNodeSqlite, type NodeSqliteCallLog } from "../tests/corpus/formats/node-sqlite-clip-reader";

import {
  describeChunkedDocument,
  formatDocumentReportText,
  runDocumentInspectCli,
  summarizeChunkedDocument,
  type DocumentCliDeps,
} from "./inspect-chunked-document.mts";

import type { ClipSqliteOpener } from "../packages/studio-format-gateway/src/chunked-sqlite-document";


const SENTINEL_NAME = "비밀-레이어-이름-7f3a";
const SENTINEL_UUID = "deadbeef-0000-4000-8000-00000000cafe";

/** 서명 + IHDR(폭 50, 높이 40)만 있는 PNG 머리. */
function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return bytes;
}

const pixel = (): readonly [number, number, number, number] => [10, 20, 30, 255];

const SPEC: FixtureDocumentSpec = {
  canvas: { width: 100, height: 80 },
  preview: pngHeader(50, 40),
  layers: [
    { id: 1, children: [2, 3, 4, 5, 6] },
    { id: 2, name: SENTINEL_NAME, layerType: 1584, drawColor: { r: 255, g: 255, b: 255 }, uuid: SENTINEL_UUID },
    { id: 3, name: "full", raster: { width: 100, height: 80, kind: "rgba", pixelAt: pixel }, composite: 2, opacity: 128, clip: 1, drawToRenderType: 31 },
    { id: 4, name: "inside", raster: { width: 10, height: 10, kind: "rgba", pixelAt: pixel }, offset: [20, 20], renderOffset: [-20, -20], mask: { width: 10, height: 10, kind: "mask8", pixelAt: () => [255] } },
    { id: 5, name: "outside", raster: { width: 10, height: 10, kind: "gray8", pixelAt: () => [5, 255] }, offset: [95, 75], renderOffset: [0, 0], lock: 3 },
    // 색조 보정 레이어의 설정(머리만 있는 계조 반전: 종류 6, 설정 0바이트).
    { id: 6, name: "adjust", layerType: 4098, folder: false, overrides: { FilterLayerInfo: Uint8Array.of(0, 0, 0, 6, 0, 0, 0, 0) } },
  ],
};

async function bytesOf(spec: FixtureDocumentSpec): Promise<Uint8Array> {
  return buildClipDocument(spec).bytes;
}

function makeCli(files: Record<string, Uint8Array>, openSqlite = openNodeSqlite) {
  const out: string[] = [];
  const err: string[] = [];
  const deps: DocumentCliDeps = {
    readFile: (path) => {
      const bytes = files[path];
      if (bytes === undefined) throw new Error(`ENOENT: ${path}`);
      return bytes;
    },
    stdout: (text) => void out.push(text),
    stderr: (text) => void err.push(text),
    openSqlite,
  };
  return { deps, out, err };
}

describe("summarizeChunkedDocument", () => {
  it("레이어 종류·합성·표시 비트·오프셋 관계·디코드 범위를 집계한다", async () => {
    const result = await importChunkedSqliteDocument(await bytesOf(SPEC), { openSqlite: openNodeSqlite });
    const summary = summarizeChunkedDocument(result);

    expect(summary.canvas).toMatchObject({ unit: "px", unitCode: 0, width: 100, height: 80, sizeSource: "pixel-unit" });
    expect(summary.layerCount).toBe(5);
    expect(summary.kinds).toEqual({ adjustment: 1, paper: 1, raster: 3 });
    expect(summary.composite).toEqual({ "0=normal": 4, "2=multiply": 1 });
    expect(summary.opacityRaw).toEqual({ min: 128, max: 256 });
    expect(summary.clipToBelow).toBe(1);
    expect(summary.lock).toEqual({ "0": 4, "3": 1 });
    expect(summary.visibility).toEqual({ "1": 4, "3": 1 });
    expect(summary.drawToRenderType).toEqual({ "31": 1, null: 4 });
    expect(summary.placement).toEqual({ renderNegatesLayerOffset: 1, bothZero: 3, other: 1 });
    expect(summary.pixels).toEqual({
      withPixels: 3,
      colorModes: { color: 2, gray: 1 },
      extentEqualsCanvas: 1,
      extentInsideCanvas: 1,
      extentOutsideCanvas: 1,
      layersWithStoredBlocks: 3,
      layersAllInitial: 0,
      storedBlocksTotal: 3,
    });
    expect(summary.masks).toEqual({ total: 1, enabled: 1, withValues: 1, withStoredBlocks: 1, defaultValues: { "0": 1 } });
    expect(summary.preview).toEqual({ bytes: 33, width: 50, height: 40, aspectMatchesCanvas: true });
    expect(summary.warnings).toEqual({});
    expect(summary.unsupported).toEqual({ "clip-layer-adjustment-not-applied": 1 });
    expect(Object.keys(summary.exampleMessages)).toEqual(["clip-layer-adjustment-not-applied"]);
  });

  it("진단 코드별 건수는 목록이 접히기 전의 총계이고 저장된 블록이 없는 레이어를 따로 센다", async () => {
    const texts = Array.from({ length: 70 }, (_, index) => ({ id: index + 3, name: `t${index}`, layerType: 1, overrides: { TextLayerString: Uint8Array.of(1) } }));
    const spec: FixtureDocumentSpec = {
      layers: [
        { id: 1, children: [2, ...texts.map((layer) => layer.id)] },
        { id: 2, name: "empty", raster: { width: 4, height: 4, kind: "rgba", emptyBlocks: new Set([0]), pixelAt: pixel } },
        ...texts,
      ],
    };
    const result = await importChunkedSqliteDocument(await bytesOf(spec), { openSqlite: openNodeSqlite });
    const summary = summarizeChunkedDocument(result);

    expect(result.unsupported.filter((issue) => issue.code === "clip-layer-kind-not-rendered")).toHaveLength(50);
    expect(summary.unsupported).toEqual({ "clip-layer-kind-not-rendered": 70 });
    expect(summary.warnings).toEqual({});
    expect(Object.keys(summary.exampleMessages)).toEqual(["clip-layer-kind-not-rendered"]);
    expect(summary.exampleMessages["clip-layer-kind-not-rendered"]).toContain("텍스트 레이어");
    expect(summary.pixels).toMatchObject({ withPixels: 1, layersWithStoredBlocks: 0, layersAllInitial: 1, storedBlocksTotal: 0 });
  });

  it("미리보기 가로세로비가 캔버스와 1%를 넘게 다르면 맞지 않는다고 적는다(경계 포함)", async () => {
    const aspect = async (width: number, height: number) =>
      summarizeChunkedDocument(await importChunkedSqliteDocument(await bytesOf({ layers: [{ id: 1 }], canvas: { width: 1000, height: 1000 }, preview: pngHeader(width, height) }), { openSqlite: openNodeSqlite })).preview!
        .aspectMatchesCanvas;

    // 정확히 1%는 부동소수점 오차에 걸리므로 경계에서 조금 벗어난 값으로 확인한다.
    expect(await aspect(1000, 1000)).toBe(true);
    expect(await aspect(1009, 1000)).toBe(true);
    expect(await aspect(1011, 1000)).toBe(false);
    expect(await aspect(991, 1000)).toBe(true);
    expect(await aspect(989, 1000)).toBe(false);
    expect(await aspect(1000, 1011)).toBe(false);
  });

  it("PNG 머리가 너무 짧거나 크기가 0이면 크기를 모른다고 적는다", async () => {
    const short = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3);
    const zero = pngHeader(0, 0);
    for (const preview of [short, zero]) {
      const summary = summarizeChunkedDocument(await importChunkedSqliteDocument(await bytesOf({ ...SPEC, preview }), { openSqlite: openNodeSqlite }));
      expect(summary.preview).toMatchObject({ width: null, height: null, aspectMatchesCanvas: null });
    }
  });

  it("미리보기가 없으면 preview는 null이다", async () => {
    const summary = summarizeChunkedDocument(await importChunkedSqliteDocument(await bytesOf({ ...SPEC, preview: undefined }), { openSqlite: openNodeSqlite }));

    expect(summary.preview).toBeNull();
  });

  it("레이어가 없으면 opacityRaw는 null이다", async () => {
    const summary = summarizeChunkedDocument(await importChunkedSqliteDocument(await bytesOf({ layers: [{ id: 1 }] }), { openSqlite: openNodeSqlite }));

    expect(summary.opacityRaw).toBeNull();
    expect(summary.layerCount).toBe(0);
  });
});

describe("describeChunkedDocument", () => {
  it("성공하면 ok와 길이, SHA-256, 집계를 돌려준다", async () => {
    const report = await describeChunkedDocument(await bytesOf(SPEC));

    expect(report.ok).toBe(true);
    if (report.ok) {
      expect(report.byteLength).toBeGreaterThan(0);
      expect(report.sha256).toMatch(/^[0-9a-f]{64}$/u);
      expect(report.summary.layerCount).toBe(5);
    }
  });

  it("가져오기 오류는 던지지 않고 코드와 함께 돌려준다", async () => {
    const report = await describeChunkedDocument(new Uint8Array(40));

    expect(report).toMatchObject({ ok: false, code: "container-invalid" });
  });

  it("ClipDocumentError가 아닌 예외는 삼키지 않고 그대로 던진다", async () => {
    const opener = createNodeSqliteOpener({
      transformRows: (request, rows) =>
        request.table === "Canvas"
          ? [
              new Proxy(rows[0]!, {
                get() {
                  throw new TypeError("버그");
                },
              }),
            ]
          : rows,
    });

    await expect(describeChunkedDocument(await bytesOf(SPEC), opener)).rejects.toBeInstanceOf(TypeError);
  });
});

describe("문서 요약 CLI", () => {
  it("텍스트 출력은 집계만 담고 이름·UUID·미리보기 바이트는 담지 않는다", async () => {
    const { deps, out } = makeCli({ "sample.clip": await bytesOf(SPEC) });

    const code = await runDocumentInspectCli(["sample.clip"], deps);

    expect(code).toBe(0);
    const text = out.join("");
    expect(text).toContain("== sample.clip");
    expect(text).toContain("canvas: unit=px(0) value=100x80 dpi=72 -> 100x80px (pixel-unit)");
    expect(text).toContain("layers: 5 kinds: adjustment×1 paper×1 raster×3");
    expect(text).toContain("composite: 0=normal×4 2=multiply×1");
    expect(text).toContain("placement: renderNegatesLayerOffset=1 bothZero=3 other=1");
    expect(text).toContain("extent: equalsCanvas=1 insideCanvas=1 outsideCanvas=1");
    expect(text).toContain("storedBlocks: layersWithStoredBlocks=3 layersAllInitial=0 totalBlocks=3");
    expect(text).toContain("withStoredBlocks=1");
    expect(text).toContain("preview: 33 bytes 50x40 aspectMatchesCanvas=true");
    expect(text).toContain("unsupported: clip-layer-adjustment-not-applied×1");
    expect(text).not.toContain(SENTINEL_NAME);
    expect(text).not.toContain(SENTINEL_UUID);
  });

  it("--json은 보고서 배열을 출력하고 이름·UUID를 담지 않으며 경로 대신 파일명만 쓴다", async () => {
    const { deps, out } = makeCli({ "/private/home/user/sample.clip": await bytesOf(SPEC) });

    const code = await runDocumentInspectCli(["--json", "/private/home/user/sample.clip"], deps);

    expect(code).toBe(0);
    const text = out.join("");
    const parsed = JSON.parse(text) as Array<{ file: string; report: { ok: boolean } }>;
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({ file: "sample.clip", report: { ok: true } });
    expect(text).not.toContain("/private/home/user");
    expect(text).not.toContain(SENTINEL_NAME);
    expect(text).not.toContain(SENTINEL_UUID);
  });

  it("가져오기에 실패한 파일은 종료 코드 3이고 이유를 출력한다", async () => {
    const { deps, out } = makeCli({ "bad.clip": new Uint8Array(40), "good.clip": await bytesOf(SPEC) });

    const code = await runDocumentInspectCli(["bad.clip", "good.clip"], deps);

    expect(code).toBe(3);
    const text = out.join("");
    expect(text).toContain("== bad.clip\n가져오기 실패 [container-invalid]");
    expect(text).toContain("== good.clip (");
  });

  it("읽기 실패는 종료 코드 1이고 나머지 파일은 계속 처리한다", async () => {
    const { deps, out, err } = makeCli({ "good.clip": await bytesOf(SPEC) });

    const code = await runDocumentInspectCli(["missing.clip", "good.clip"], deps);

    expect(code).toBe(1);
    expect(err.join("")).toContain("missing.clip: 읽기 실패");
    expect(out.join("")).toContain("== good.clip");
  });

  it("읽기 실패와 가져오기 실패가 섞이면 순서와 상관없이 더 큰 코드(3)를 쓴다", async () => {
    const first = makeCli({ "bad.clip": new Uint8Array(40) });
    expect(await runDocumentInspectCli(["missing.clip", "bad.clip"], first.deps)).toBe(3);
    const second = makeCli({ "bad.clip": new Uint8Array(40) });
    expect(await runDocumentInspectCli(["bad.clip", "missing.clip"], second.deps)).toBe(3);
  });

  it("가져오기 중 SIGINT·SIGTERM을 받으면 멈추고 130으로 끝나며, 임시 복사본을 지우고 남은 파일은 검사하지 않는다(처리기는 가져오는 동안에만 건다)", async () => {
    for (const name of ["SIGINT", "SIGTERM"] as const) {
      const tempRoot = mkdtempSync(join(tmpdir(), "inspect-signal-test-"));
      try {
        const signals = new EventEmitter();
        const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
        const base = createNodeSqliteOpener({ tempRoot, log });
        const opened: string[] = [];
        // 판독기를 여는 동안 신호가 온 것처럼 만든다. 가져오기는 열기 직후의 중단 확인에서 멈춘다.
        const openSqlite: ClipSqliteOpener = async (bytes, context) => {
          opened.push("open");
          signals.emit(name);
          return base(bytes, context);
        };
        const listenersAtRead: number[] = [];
        const { deps, out, err } = makeCli({ "a.clip": await bytesOf(SPEC), "b.clip": await bytesOf(SPEC) }, openSqlite);
        const readFile = (path: string): Uint8Array => {
          listenersAtRead.push(signals.listenerCount("SIGINT") + signals.listenerCount("SIGTERM"));
          return deps.readFile(path);
        };

        expect(await runDocumentInspectCli(["a.clip", "b.clip"], { ...deps, readFile, signals })).toBe(130);
        expect(err.join("")).toBe("a.clip: 중단했다(SIGINT·SIGTERM). 남은 파일은 검사하지 않는다\n");
        expect(out.join("")).not.toContain("== a.clip");
        expect(opened).toEqual(["open"]);
        expect(listenersAtRead).toEqual([0]);
        expect(signals.listenerCount("SIGINT") + signals.listenerCount("SIGTERM")).toBe(0);
        expect(readdirSync(tempRoot)).toEqual([]);
        // 가져오기 자체가 중단 신호를 받아 멈췄다(열기 뒤로 질의가 없다). CLI가 끝난 뒤에 신호를 보고 130을 고르는 것만으로는 통과하지 못한다.
        expect(log.selects).toEqual([]);
        expect(log.tableColumnCalls).toBe(0);
        expect(log.closed).toBe(true);
      } finally {
        rmSync(tempRoot, { recursive: true, force: true });
      }
    }
  });

  it("경고의 예시 문구도 출력하고 외부 블록 ID는 가린다", async () => {
    const spec: FixtureDocumentSpec = {
      layers: [{ id: 1, children: [2] }, { id: 2, name: "a", raster: { width: 4, height: 4, kind: "rgba", pixelAt: () => [1, 2, 3, 4], omitExternal: true } }],
    };
    const { deps, out } = makeCli({ "d.clip": await bytesOf(spec) });

    expect(await runDocumentInspectCli(["d.clip"], deps)).toBe(0);
    const text = out.join("");
    expect(text).toContain("  - clip-offscreen-external-absent: 픽셀: 외부 블록(ID \"extrnlid…(생략)\")이 컨테이너에 없어");
    expect(text).not.toContain(fixtureExternalId(2, "render").slice(8));
  });

  it("파일 하나에서 예상 밖 예외가 나면 예외 이름만 알리고 종료 코드는 4다(다른 파일은 계속 검사한다)", async () => {
    // 첫 가져오기의 Canvas 행만 읽을 때 프로그램 오류(TypeError)를 던지게 한다. 가져오기는 이런 예외를 감싸지 않고 그대로 던진다.
    let canvasReads = 0;
    const opener = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (request.table !== "Canvas") return rows;
        canvasReads += 1;
        if (canvasReads > 1) return rows;
        return [
          new Proxy(rows[0]!, {
            get() {
              throw new TypeError("버그 비밀");
            },
          }),
        ];
      },
    });
    const { deps, out, err } = makeCli({ "bad.clip": await bytesOf(SPEC), "ok.clip": await bytesOf(SPEC) }, opener);

    expect(await runDocumentInspectCli(["bad.clip", "ok.clip"], deps)).toBe(4);
    expect(err.join("")).toBe("bad.clip: 예상 밖 오류(TypeError): 도구의 결함일 수 있다. 같은 파일로 다시 실행해 재현되면 파일을 공유하지 말고 오류 이름과 함께 알려 달라\n");
    expect(out.join("")).toContain("== ok.clip");
  });

  it("가져오기 실패 문구는 200자까지 그대로, 넘으면 200자에서 자르고 말줄임표를 붙인다(경계)", async () => {
    const prefix = "문서 DB를 열지 못했다: ";
    for (const [length, truncated] of [[200, false], [201, true]] as const) {
      const inner = "x".repeat(length - prefix.length);
      const report = await describeChunkedDocument(await bytesOf(SPEC), () => {
        throw new Error(inner);
      });
      expect(report.ok).toBe(false);
      if (!report.ok) expect(report.message).toBe(truncated ? `${(prefix + inner).slice(0, 200)}…` : prefix + inner);
    }
  });

  it("명령줄에서 직접 실행하면 동작하고, 다른 모듈이 가져오기만 하면 아무것도 출력하지 않는다", () => {
    const script = fileURLToPath(new URL("./inspect-chunked-document.mts", import.meta.url));
    const run = spawnSync(process.execPath, ["--import", "tsx", script, "--help"], { encoding: "utf8" });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("사용법: pnpm exec tsx scripts/inspect-chunked-document.mts");

    const imported = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `await import(${JSON.stringify(script)});`], { encoding: "utf8" });
    expect(imported.status).toBe(0);
    expect(imported.stdout).toBe("");
    expect(imported.stderr.replace(/^\(node:\d+\) ExperimentalWarning.*\n(?:\(Use `node --trace-warnings.*\n)?/gmu, "")).toBe("");
  });

  it("신호 없이 끝나면 처리기를 모두 떼어 낸다", async () => {
    const signals = new EventEmitter();
    const { deps } = makeCli({ "a.clip": await bytesOf(SPEC), "b.clip": await bytesOf(SPEC) });

    expect(await runDocumentInspectCli(["a.clip", "b.clip"], { ...deps, signals })).toBe(0);
    expect(signals.listenerCount("SIGINT") + signals.listenerCount("SIGTERM")).toBe(0);
  });

  it("-로 시작하는 알 수 없는 인자는 사용법 오류(2)이고, -- 뒤의 인자는 모두 파일로 본다", async () => {
    for (const typo of ["-json", "-x"]) {
      const { deps, err } = makeCli({});
      expect(await runDocumentInspectCli([typo, "a.clip"], deps)).toBe(2);
      expect(err.join("")).toContain(`알 수 없는 옵션: ${typo}`);
    }
    const { deps, err } = makeCli({});
    expect(await runDocumentInspectCli(["--", "-missing.clip"], deps)).toBe(1);
    expect(err.join("")).toContain("-missing.clip: 읽기 실패");
  });

  it("읽기 실패는 경로 없이 오류 코드로만 알린다", async () => {
    const { deps, err } = makeCli({});
    const failing = {
      ...deps,
      readFile: (path: string): Uint8Array => {
        throw Object.assign(new Error(`ENOENT: no such file or directory, open '${path}'`), { code: "ENOENT" });
      },
    };

    expect(await runDocumentInspectCli(["/home/someone/비밀/sample.clip"], failing)).toBe(1);
    expect(err.join("")).toBe("sample.clip: 읽기 실패(ENOENT): 파일이 없다. 경로와 권한을 확인한 뒤 다시 실행하라\n");
  });

  it("사용법 오류는 종료 코드 2다", async () => {
    const empty = makeCli({});
    expect(await runDocumentInspectCli([], empty.deps)).toBe(2);
    expect(empty.err.join("")).toContain("검사할 파일이 없습니다");
    const unknown = makeCli({});
    expect(await runDocumentInspectCli(["--nope", "a.clip"], unknown.deps)).toBe(2);
    expect(unknown.err.join("")).toContain("알 수 없는 옵션: --nope");
  });

  it("--help는 사용법을 출력하고 0으로 끝난다", async () => {
    const { deps, out } = makeCli({});

    expect(await runDocumentInspectCli(["--help"], deps)).toBe(0);
    expect(out.join("")).toContain("사용법: pnpm exec tsx scripts/inspect-chunked-document.mts");
    const short = makeCli({});
    expect(await runDocumentInspectCli(["-h"], short.deps)).toBe(0);
  });

  it("주입한 SQLite 판독기를 쓴다", async () => {
    const log = { selects: [] as never[], tableColumnCalls: 0, closed: false };
    const { deps } = makeCli({ "a.clip": await bytesOf(SPEC) }, createNodeSqliteOpener({ log }));

    await runDocumentInspectCli(["a.clip"], deps);

    expect(log.tableColumnCalls).toBeGreaterThan(0);
    expect(log.closed).toBe(true);
  });
});

describe("formatDocumentReportText", () => {
  it("메시지 예시는 코드마다 첫 메시지 하나만 출력한다", async () => {
    const spec: FixtureDocumentSpec = {
      layers: [{ id: 1, children: [2, 3] }, { id: 2, name: "a", layerType: 4098 }, { id: 3, name: "b", layerType: 4098 }],
    };
    const report = await describeChunkedDocument(await bytesOf(spec));
    const text = formatDocumentReportText("x.clip", report);

    expect(text.match(/- clip-layer-adjustment-not-applied:/gu)).toHaveLength(1);
    expect(text).toContain("unsupported: clip-layer-adjustment-not-applied×2");
  });

  it("실패 보고는 두 줄이다", () => {
    expect(formatDocumentReportText("x.clip", { ok: false, code: "limit-exceeded", message: "너무 크다" })).toBe("== x.clip\n가져오기 실패 [limit-exceeded]: 너무 크다");
  });
});
