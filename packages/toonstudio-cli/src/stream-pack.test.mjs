import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  BROWSER_DIRECT_BUDGET_BYTES,
  createStreamPack,
  evaluateBrowserBudget,
  parseGlbHeader,
  parsePsdHeader,
  parseSkpHeader,
  planStreamChunks,
  runCli,
} from "./index.mjs";

const tempDirs = [];

function createTempDir(prefix = "toonstudio-stream-pack-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeSkpBuffer(versionStr = "{21.0.391}", extraPayloadBytes = 128) {
  const prefix = Buffer.from([0xff, 0xfe, 0xff, 0x0e]);
  const title = Buffer.from("SketchUp Model", "utf16le");
  const verPrefix = Buffer.from([0xff, 0xfe, 0xff, versionStr.length]);
  const ver = Buffer.from(versionStr, "utf16le");
  const tail = Buffer.alloc(extraPayloadBytes, 0x5a);
  return Buffer.concat([prefix, title, verPrefix, ver, tail]);
}

function makeGlbBuffer(jsonPayload, binPayloadBytes = 64, paddingByte = 0x20) {
  const rawJson = Buffer.from(JSON.stringify(jsonPayload), "utf8");
  const jsonPadLen = (4 - (rawJson.length % 4)) % 4;
  const paddedJson = Buffer.concat([rawJson, Buffer.alloc(jsonPadLen, paddingByte)]);

  const binPadLen = (4 - (binPayloadBytes % 4)) % 4;
  const binChunkData = Buffer.alloc(binPayloadBytes + binPadLen, 0x33);

  const totalLength = 12 + 8 + paddedJson.length + 8 + binChunkData.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // "glTF"
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonChunkHeader = Buffer.alloc(8);
  jsonChunkHeader.writeUInt32LE(paddedJson.length, 0);
  jsonChunkHeader.writeUInt32LE(0x4e4f534a, 4); // "JSON"

  const binChunkHeader = Buffer.alloc(8);
  binChunkHeader.writeUInt32LE(binChunkData.length, 0);
  binChunkHeader.writeUInt32LE(0x004e4942, 4); // "BIN\0"

  return Buffer.concat([header, jsonChunkHeader, paddedJson, binChunkHeader, binChunkData]);
}

function makePsdBuffer({ version = 1, channels = 4, height = 24000, width = 1600, bitDepth = 8, colorMode = 3, extraBytes = 64 } = {}) {
  const header = Buffer.alloc(26);
  header.write("8BPS", 0, "ascii");
  header.writeUInt16BE(version, 4);
  header.writeUInt16BE(channels, 12);
  header.writeUInt32BE(height, 14);
  header.writeUInt32BE(width, 18);
  header.writeUInt16BE(bitDepth, 22);
  header.writeUInt16BE(colorMode, 24);
  return Buffer.concat([header, Buffer.alloc(extraBytes, 0x11)]);
}

async function execCli(argv, options = {}) {
  let stdout = "";
  let stderr = "";
  const exitCode = await runCli(argv, {
    ...options,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  });
  return { exitCode, stdout, stderr };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("toonstudio stream-pack 바이너리 헤더 검사기", () => {
  it(".skp UTF-16LE 시그니처와 버전 문자열을 정확히 추출한다", () => {
    const buf = makeSkpBuffer("{22.0.354}", 64);
    const parsed = parseSkpHeader(buf);
    expect(parsed.format).toBe("skp");
    expect(parsed.valid).toBe(true);
    expect(parsed.signature).toBe("SketchUp Model");
    expect(parsed.version).toBe("22.0.354");
    expect(parsed.encoding).toBe("utf16le-bom");

    const invalid = parseSkpHeader(Buffer.from("not-a-valid-sketchup-header-data"));
    expect(invalid.valid).toBe(false);
    expect(invalid.warnings.length).toBeGreaterThan(0);
  });

  it("GLB JSON의 레거시 NUL 패딩과 내부 공백을 구분한다", () => {
    const glb = makeGlbBuffer({ asset: { version: "2.0", generator: "A B" } }, 64, 0);
    const jsonEnd = 20 + glb.readUInt32LE(12);
    expect(glb.at(jsonEnd - 1)).toBe(0);
    expect(parseGlbHeader(glb)).toMatchObject({ jsonParsed: true, generator: "A B" });
  });

  it("청크 이름의 바깥쪽 하이픈만 제거하고 비어 있으면 기본 이름을 쓴다", () => {
    const firstChunkName = (fileName) =>
      planStreamChunks({ fileName, fileSizeBytes: 16, maxChunkBytes: 32 }).chunks[0].fileName;
    expect(firstChunkName("-교실-전경-.glb")).toBe("교실-전경.part-0000.chunk");
    expect(firstChunkName("-.glb")).toBe("asset.part-0000.chunk");
    expect(firstChunkName("chapter.01.glb")).toBe("chapter.01.part-0000.chunk");
  });

  it(".glb glTF v2 매직·길이·JSON 청크 메타데이터(mesh/node/material/image)를 파싱한다", () => {
    const glb = makeGlbBuffer({
      asset: { version: "2.0", generator: "Blender 5.3" },
      meshes: [{ name: "Hall" }, { name: "Pillar" }],
      nodes: [{ name: "Root" }, { name: "HallNode" }, { name: "Cam" }],
      materials: [{ name: "Marble" }],
      images: [{ name: "MarbleAlbedo" }, { name: "FloorRough" }],
      textures: [{ source: 0 }, { source: 1 }],
    });
    const parsed = parseGlbHeader(glb, glb.length);
    expect(parsed.format).toBe("glb");
    expect(parsed.valid).toBe(true);
    expect(parsed.version).toBe(2);
    expect(parsed.lengthMatchesFile).toBe(true);
    expect(parsed.jsonParsed).toBe(true);
    expect(parsed.assetVersion).toBe("2.0");
    expect(parsed.generator).toBe("Blender 5.3");
    expect(parsed.meshCount).toBe(2);
    expect(parsed.nodeCount).toBe(3);
    expect(parsed.materialCount).toBe(1);
    expect(parsed.imageCount).toBe(2);

    const bad = parseGlbHeader(Buffer.alloc(32, 0x00), 32);
    expect(bad.valid).toBe(false);
  });

  it(".psd(버전 1)와 .psb(버전 2) 8BPS 헤더 및 CMYK/장편 경고를 판독한다", () => {
    const psd = makePsdBuffer({ version: 1, channels: 4, height: 22000, width: 1600, bitDepth: 8, colorMode: 3 });
    const parsedPsd = parsePsdHeader(psd);
    expect(parsedPsd.format).toBe("psd");
    expect(parsedPsd.valid).toBe(true);
    expect(parsedPsd.version).toBe(1);
    expect(parsedPsd.channels).toBe(4);
    expect(parsedPsd.width).toBe(1600);
    expect(parsedPsd.height).toBe(22000);
    expect(parsedPsd.bitDepth).toBe(8);
    expect(parsedPsd.colorMode).toBe("RGB");
    expect(parsedPsd.warnings).toEqual([]);

    const psbCmyk = makePsdBuffer({ version: 2, channels: 4, height: 48000, width: 1600, bitDepth: 16, colorMode: 4 });
    const parsedPsb = parsePsdHeader(psbCmyk);
    expect(parsedPsb.format).toBe("psb");
    expect(parsedPsb.valid).toBe(true);
    expect(parsedPsb.version).toBe(2);
    expect(parsedPsb.colorMode).toBe("CMYK");
    expect(parsedPsb.warnings.some((w) => w.includes("CMYK"))).toBe(true);
    expect(parsedPsb.warnings.some((w) => w.includes("16bit"))).toBe(true);
  });
});

describe("toonstudio stream-pack 브라우저 예산 및 결정론적 스트리밍 분할", () => {
  it("256 MiB 기준으로 브라우저 직접 로드와 로컬 컴패니언 스트리밍 필수를 구분한다", () => {
    const direct = evaluateBrowserBudget(BROWSER_DIRECT_BUDGET_BYTES);
    expect(direct.status).toBe("browser-direct");
    expect(direct.requiresLocalCompanion).toBe(false);

    const streamRequired = evaluateBrowserBudget(BROWSER_DIRECT_BUDGET_BYTES + 1);
    expect(streamRequired.status).toBe("local-companion-stream-required");
    expect(streamRequired.requiresLocalCompanion).toBe(true);
    expect(streamRequired.labelKo).toContain("256 MiB");
  });

  it("결정론적 청크 범위를 빈틈없이 계산하고 실제 스트리밍으로 .chunk + SHA-256 매니페스트를 생성한다", async () => {
    const dir = createTempDir();
    const glbPath = join(dir, "academy-hall.glb");
    const outDir = join(dir, "out-chunks");
    // 100 KiB 이상의 실제 GLB 파일을 생성하고 0.03 MiB(~31 KiB) 단위로 다중 청크 분할
    const glbData = makeGlbBuffer(
      {
        asset: { version: "2.0", generator: "ToonStudio Test" },
        meshes: [{ name: "MainHall" }],
        nodes: [{ name: "MainHallNode" }],
        materials: [{ name: "Stone" }],
        images: [{ name: "StoneTex" }],
      },
      100 * 1024,
    );
    writeFileSync(glbPath, glbData);

    const planOnly = planStreamChunks({
      fileSizeBytes: glbData.length,
      maxChunkBytes: 32 * 1024,
      fileName: "academy-hall.glb",
    });
    expect(planOnly.chunkCount).toBe(Math.ceil(glbData.length / (32 * 1024)));
    expect(planOnly.chunks[0].offsetBytes).toBe(0);
    expect(planOnly.chunks.at(-1).endOffsetBytes).toBe(glbData.length);

    // 1) --dry-run 은 --out 이 있어도 파일을 쓰지 않아야 함
    const dryRes = await execCli([
      "stream-pack",
      glbPath,
      "--max-chunk-mb",
      "0.03",
      "--out",
      outDir,
      "--dry-run",
      "--json",
    ]);
    expect(dryRes.exitCode).toBe(0);
    expect(existsSync(outDir)).toBe(false);
    const dryPayload = JSON.parse(dryRes.stdout);
    expect(dryPayload.dryRun).toBe(true);
    expect(dryPayload.chunking.written).toBe(false);
    expect(dryPayload.header.meshCount).toBe(1);
    expect(dryPayload.handoff.serveCommand).toBe("toonstudio gpu-pair --serve");

    // 2) 실제 쓰기 모드: 스트리밍 청크 + SHA-256 매니페스트 생성 후 바이트 단위 원본 복원 검증
    const writeRes = await execCli([
      "stream-pack",
      glbPath,
      "--max-chunk-mb",
      "0.03",
      "--out",
      outDir,
      "--json",
    ]);
    expect(writeRes.exitCode).toBe(0);
    const manifestPath = join(outDir, "stream-pack.manifest.json");
    expect(existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    expect(manifest.schema).toBe("toonstudio.stream-pack-manifest/1");
    expect(manifest.chunking.written).toBe(true);
    expect(manifest.chunking.chunks.length).toBeGreaterThanOrEqual(3);

    const rebuiltParts = [];
    for (const chunk of manifest.chunking.chunks) {
      const partBytes = readFileSync(join(outDir, chunk.fileName));
      expect(partBytes.length).toBe(chunk.sizeBytes);
      const actualSha = createHash("sha256").update(partBytes).digest("hex");
      expect(chunk.sha256).toBe(actualSha);
      rebuiltParts.push(partBytes);
    }

    const rebuilt = Buffer.concat(rebuiltParts);
    expect(rebuilt.equals(glbData)).toBe(true);
    const expectedWholeSha = createHash("sha256").update(glbData).digest("hex");
    expect(manifest.sourceFile.sha256).toBe(expectedWholeSha);
  });

  it("사람이 읽기 쉬운 출력과 도움말·오류 종료 코드를 정확히 반환한다", async () => {
    const dir = createTempDir();
    const psdPath = join(dir, "ep49-cut001.psd");
    writeFileSync(psdPath, makePsdBuffer({ version: 1, width: 1600, height: 18000, channels: 4, bitDepth: 8, colorMode: 3 }));

    const human = await execCli(["stream-pack", psdPath, "--dry-run"]);
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("1600×18000px");
    expect(human.stdout).toContain("toonstudio gpu-pair --serve");
    expect(human.stdout).toContain("체크리스트");

    const help = await execCli(["stream-pack", "--help"]);
    expect(help.exitCode).toBe(0);
    expect(help.stdout).toContain("--max-chunk-mb");

    const rootHelp = await execCli(["--help"]);
    expect(rootHelp.stdout).toContain("stream-pack");

    const missing = await execCli(["stream-pack", join(dir, "missing.skp")]);
    expect(missing.exitCode).toBe(2);
    expect(missing.stderr).toContain("스트림 팩 처리 실패");

    const badMb = await execCli(["stream-pack", psdPath, "--max-chunk-mb", "0"]);
    expect(badMb.exitCode).toBe(2);

    const skpPath = join(dir, "castle.skp");
    writeFileSync(skpPath, makeSkpBuffer("{23.1.340}", 200));
    const report = await createStreamPack({ filePath: skpPath, dryRun: true });
    expect(report.header.format).toBe("skp");
    expect(report.header.valid).toBe(true);
    expect(report.header.version).toBe("23.1.340");
  });
});
