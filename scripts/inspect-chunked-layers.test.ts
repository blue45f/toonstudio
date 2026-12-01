import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildClipDocument } from "../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { encodeLengthPrefixed, utf8 } from "../tests/corpus/formats/chunked-sqlite-text-fixtures";
import { encodeVectorData } from "../tests/corpus/formats/chunked-sqlite-vector-fixtures";

const SCRIPT = fileURLToPath(new URL("./inspect-chunked-layers.mts", import.meta.url));
const NAME = "같은-이름-비공개";
const TOP_TEXT = "윗칸 비공개 대사🙂";
const SECOND_GROUP = "둘째 말풍선";
const BOTTOM_TEXT = "아랫칸 비공개 대사";
const PRIVATE_FILE = "미공개원고.clip";

function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function runCli(...args: string[]) {
  return spawnSync(process.execPath, ["--import", "tsx", SCRIPT, ...args], { encoding: "utf8" });
}

describe("실원고 대조용 레이어 검사 CLI", () => {
  let directory: string;
  let file: string;
  let sourceHash: string;

  beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), "clip-layer-check-"));
    file = join(directory, PRIVATE_FILE);
    const { bytes } = buildClipDocument({
      canvas: { width: 10, height: 8 },
      // 이 픽스처의 자식 목록은 아래에서 위 순서, 판독 결과는 위에서 아래 순서다.
      layers: [
        { id: 1, children: [2, 3, 4] },
        { id: 2, name: NAME, layerType: 0, overrides: { TextLayerString: utf8(BOTTOM_TEXT) } },
        { id: 3, folder: true, children: [5] },
        {
          id: 4,
          offset: [9, -3],
          renderOffset: [-1, 1],
          raster: { kind: "rgba", width: 4, height: 6, pixelAt: (x, y) => [20 + x, 30 + y, 40 + x + y, 128] },
        },
        {
          id: 5,
          name: NAME,
          layerType: 0,
          overrides: { TextLayerString: utf8(TOP_TEXT), TextLayerStringArray: encodeLengthPrefixed([utf8(SECOND_GROUP)]) },
        },
      ],
    });
    writeFileSync(file, bytes);
    sourceHash = sha256(bytes);
  });

  afterAll(() => rmSync(directory, { recursive: true, force: true }));

  it("같은 이름의 식자를 부모와 묶음별로 식별하고, 이동한 레이어에서 캔버스 좌표의 RGBA를 읽는다", () => {
    const run = runCli("--", file, "0", "9", "1", "0", "8", "0");

    expect(run.status, run.stderr).toBe(0);
    expect(JSON.parse(run.stdout)).toMatchObject({
      sha256: sourceHash,
      width: 10,
      height: 8,
      layers: [
        { index: 0, parentIndex: null, kind: "raster", extent: { x: 8, y: -2, width: 4, height: 6 } },
        { index: 1, parentIndex: null, kind: "folder" },
        {
          index: 2, parentIndex: 1, kind: "text", nameSha256: sha256(NAME),
          textGroups: [
            { sha256: sha256(TOP_TEXT), utf16Length: TOP_TEXT.length, truncated: false },
            { sha256: sha256(SECOND_GROUP), utf16Length: SECOND_GROUP.length, truncated: false },
          ],
        },
        { index: 3, parentIndex: null, kind: "text", nameSha256: sha256(NAME), textGroups: [{ sha256: sha256(BOTTOM_TEXT) }] },
      ],
      probes: [
        { index: 0, x: 9, y: 1, rgba: [21, 33, 44, 128] },
        { index: 0, x: 8, y: 0, rgba: [20, 32, 42, 128] },
      ],
    });
    for (const privateValue of [NAME, TOP_TEXT, BOTTOM_TEXT, SECOND_GROUP, PRIVATE_FILE, directory]) {
      expect(run.stdout + run.stderr).not.toContain(privateValue);
    }
  });

  it("점 인자 없이 마스크와 벡터의 정상·부분 판독 상태를 요약한다", () => {
    const maskAndVector = buildClipDocument({
      layers: [
        { id: 1, children: [2, 3] },
        { id: 2, layerType: 0, overrides: { VectorNormalStrokeIndex: 21, VectorNormalFillIndex: 22 } },
        {
          id: 3, raster: { kind: "rgba", width: 2, height: 2, pixelAt: () => [1, 2, 3, 255] },
          mask: { kind: "mask8", width: 2, height: 2, pixelAt: () => [255] },
        },
      ],
      vectorLists: [
        { id: 21, layerId: 2, data: encodeVectorData([{ points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }]) },
        // 정상 객체 뒤 형식이 어긋난 객체가 있으면 앞부분만 집계해야 한다.
        { id: 22, layerId: 2, data: encodeVectorData([{ points: [{ x: 1, y: 2 }] }, { mark4: 70, points: [] }]) },
      ],
    });
    const summaryFile = join(directory, "vector-mask.clip");
    writeFileSync(summaryFile, maskAndVector.bytes);
    const run = runCli(summaryFile);
    expect(run.status, run.stderr).toBe(0);
    expect(JSON.parse(run.stdout)).toMatchObject({
      probes: [],
      layers: [
        { kind: "raster", mask: { enabled: true, extent: { x: 0, y: 0, width: 2, height: 2 }, hasValues: true } },
        { kind: "vector", vector: { listsTruncated: false, lists: [
          { role: "stroke", objects: 1, points: 2, truncated: false },
          { role: "fill", objects: 1, points: 1, truncated: true },
        ] } },
      ],
    });
  });

  it.each([
    ["음수 레이어 번호", ["-1", "9", "1"]],
    ["레이어 범위 안이지만 캔버스 위", ["0", "9", "-1"]],
    ["레이어 범위 안이지만 캔버스 오른쪽", ["0", "10", "1"]],
    ["캔버스 안이지만 레이어 범위 밖", ["0", "8", "4"]],
    ["폴더에 픽셀이 없음", ["1", "9", "1"]],
    ["일부만 지정한 좌표", ["0", "9"]],
  ] as const)("%s이면 원고 경로와 본문을 노출하지 않고 종료한다", (_label, args) => {
    const run = runCli(file, ...args);
    expect(run.status).toBe(2);
    expect(run.stdout).toBe("");
    expect(run.stderr.trim()).not.toBe("");
    for (const privateValue of [directory, PRIVATE_FILE, TOP_TEXT]) expect(run.stderr).not.toContain(privateValue);
  });

  it("파일을 열지 못하면 경로와 파일명 없이 읽기 오류로 종료한다", () => {
    const run = runCli(join(directory, "없는-폴더", PRIVATE_FILE));
    expect(run.status).toBe(1);
    expect(run.stdout).toBe("");
    expect(run.stderr.trim()).not.toBe("");
    expect(run.stderr).not.toContain(directory);
    expect(run.stderr).not.toContain(PRIVATE_FILE);
  });

  it("깨진 문서는 입력 내용과 경로 없이 가져오기 오류로 종료한다", () => {
    const brokenName = "비공개-손상원고.clip";
    const brokenFile = join(directory, brokenName);
    writeFileSync(brokenFile, TOP_TEXT);
    const run = runCli(brokenFile);
    expect(run.status).toBe(3);
    expect(run.stdout).toBe("");
    expect(run.stderr).toContain("container-invalid");
    for (const privateValue of [directory, brokenName, TOP_TEXT]) expect(run.stderr).not.toContain(privateValue);
  });
});
