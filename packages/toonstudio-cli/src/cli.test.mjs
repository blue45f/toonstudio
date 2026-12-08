import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  CLI_VERSION,
  buildMcpConfig,
  classifyLicense,
  createGpuPairingSession,
  parseImageDimensionsFromBuffer,
  planCutSafeSlices,
  runCli,
} from "./index.mjs";

const tempDirs = [];

function createTempDir(prefix = "toonstudio-cli-test-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makePngBuffer(width, height) {
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8;
  buf[25] = 6;
  return buf;
}

function makeJpegBuffer(width, height) {
  const buf = Buffer.alloc(20);
  // SOI
  buf[0] = 0xff;
  buf[1] = 0xd8;
  // APP0 (minimal 4-byte segment)
  buf[2] = 0xff;
  buf[3] = 0xe0;
  buf.writeUInt16BE(4, 4);
  buf[6] = 0x00;
  buf[7] = 0x00;
  // SOF0
  buf[8] = 0xff;
  buf[9] = 0xc0;
  buf.writeUInt16BE(11, 10);
  buf[12] = 8; // precision
  buf.writeUInt16BE(height, 13);
  buf.writeUInt16BE(width, 15);
  buf[17] = 3; // components
  return buf;
}

function makeWebpVp8xBuffer(width, height) {
  const buf = Buffer.alloc(30);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(22, 4);
  buf.write("WEBP", 8, "ascii");
  buf.write("VP8X", 12, "ascii");
  buf.writeUInt32LE(10, 16);
  const w = width - 1;
  const h = height - 1;
  buf[24] = w & 0xff;
  buf[25] = (w >> 8) & 0xff;
  buf[26] = (w >> 16) & 0xff;
  buf[27] = h & 0xff;
  buf[28] = (h >> 8) & 0xff;
  buf[29] = (h >> 16) & 0xff;
  return buf;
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

describe("@toonstudio/cli core help & version", () => {
  it("prints Korean-first help and version cleanly", async () => {
    const help = await execCli(["--help"]);
    expect(help.exitCode).toBe(0);
    expect(help.stdout).toContain("ToonStudio CLI");
    expect(help.stdout).toContain("init");
    expect(help.stdout).toContain("slice");
    expect(help.stdout).toContain("rights-check");
    expect(help.stdout).toContain("mcp");
    expect(help.stdout).toContain("gpu-pair");
    expect(help.stdout).toContain("doctor");

    const ver = await execCli(["--version"]);
    expect(ver.exitCode).toBe(0);
    expect(ver.stdout.trim()).toBe(`toonstudio v${CLI_VERSION}`);

    const unknown = await execCli(["not-a-command"]);
    expect(unknown.exitCode).toBe(2);
    expect(unknown.stderr).toContain("알 수 없는 명령");
  });
});

describe("pure Node Buffer image header parser", () => {
  it("parses PNG, JPEG, and WebP dimensions accurately and rejects corrupt data", () => {
    expect(parseImageDimensionsFromBuffer(makePngBuffer(690, 2560))).toEqual({
      format: "png",
      width: 690,
      height: 2560,
    });
    expect(parseImageDimensionsFromBuffer(makeJpegBuffer(720, 1280))).toEqual({
      format: "jpg",
      width: 720,
      height: 1280,
    });
    expect(parseImageDimensionsFromBuffer(makeWebpVp8xBuffer(800, 1280))).toEqual({
      format: "webp",
      width: 800,
      height: 1280,
    });
    expect(parseImageDimensionsFromBuffer(Buffer.from("not an image"))).toBeNull();
  });
});

describe("toonstudio init", () => {
  it("scaffolds a complete ToonStudio local project and prevents accidental overwrite", async () => {
    const base = createTempDir();
    const target = join(base, "my-webtoon");
    const res = await execCli([
      "init",
      target,
      "--title",
      "별빛 아틀리에",
      "--template",
      "webtoon-vertical",
      "--json",
    ]);

    expect(res.exitCode).toBe(0);
    const payload = JSON.parse(res.stdout);
    expect(payload.ok).toBe(true);
    expect(payload.title).toBe("별빛 아틀리에");
    expect(payload.canvas).toEqual({
      widthPx: 800,
      heightPx: 8000,
      dpi: 72,
      colorSpace: "sRGB",
    });

    expect(existsSync(join(target, "toonstudio.project.json"))).toBe(true);
    expect(existsSync(join(target, "episodes", "ep01", "episode.json"))).toBe(true);
    expect(existsSync(join(target, "assets", "3d", "README.md"))).toBe(true);
    expect(existsSync(join(target, "rights-bom.json"))).toBe(true);
    expect(existsSync(join(target, "README.md"))).toBe(true);

    // Refuses overwrite without --force
    const duplicate = await execCli(["init", target, "--json"]);
    expect(duplicate.exitCode).toBe(1);
    expect(JSON.parse(duplicate.stdout).ok).toBe(false);

    // Overwrites cleanly with --force and cuttoon template
    const forced = await execCli(["init", target, "--template", "cuttoon", "--force", "--json"]);
    expect(forced.exitCode).toBe(0);
    const forcedPayload = JSON.parse(forced.stdout);
    expect(forcedPayload.template).toBe("cuttoon");
    expect(forcedPayload.canvas.widthPx).toBe(1080);
  });
});

describe("toonstudio slice", () => {
  it("reads real PNG/JPEG headers and plans cut-safe slices without modifying files", async () => {
    const dir = createTempDir();
    const naverPngPath = join(dir, "ep01-strip.png");
    const pngBytes = makePngBuffer(690, 2560);
    writeFileSync(naverPngPath, pngBytes);

    const res = await execCli(["slice", dir, "--platform", "naver", "--dry-run", "--json"]);
    expect(res.exitCode).toBe(0);
    const payload = JSON.parse(res.stdout);
    expect(payload.ok).toBe(true);
    expect(payload.binaryModified).toBe(false);
    expect(payload.summary.totalPlannedSlices).toBe(2);
    expect(payload.files[0].widthPx).toBe(690);
    expect(payload.files[0].heightPx).toBe(2560);
    expect(payload.files[0].mobileReadability.viewportWidthPx).toBe(375);
    expect(payload.files[0].mobileReadability.scaleRatio).toBeCloseTo(375 / 690, 2);
    // Original PNG file bytes remain completely untouched
    expect(readFileSync(naverPngPath).equals(pngBytes)).toBe(true);
  });

  it("aligns slice boundaries to safeCutYs from JSON manifest and flags width/format violations", async () => {
    const dir = createTempDir();
    const manifestPath = join(dir, "manifest.json");
    writeFileSync(
      manifestPath,
      JSON.stringify({
        images: [
          {
            fileName: "ep01-01.jpg",
            width: 800,
            height: 2400,
            bytes: 900_000,
            format: "jpg",
            safeCutYs: [1100, 2150],
          },
        ],
      }),
      "utf8",
    );

    const globalRes = await execCli(["slice", manifestPath, "--platform", "global", "--dry-run", "--json"]);
    expect(globalRes.exitCode).toBe(0);
    const globalPayload = JSON.parse(globalRes.stdout);
    expect(globalPayload.files[0].slicePlan.slices.map((slice) => slice.endY)).toEqual([1100, 2150, 2400]);
    expect(globalPayload.files[0].slicePlan.slices.every((slice) => slice.alignedToSafeCut)).toBe(true);

    // Kakao expects 720px width, so 800px fails pre-flight
    const kakaoRes = await execCli(["slice", manifestPath, "--platform", "kakao", "--dry-run", "--json"]);
    expect(kakaoRes.exitCode).toBe(1);
    const kakaoPayload = JSON.parse(kakaoRes.stdout);
    expect(kakaoPayload.blockingIssues.some((issue) => issue.code === "WIDTH_MISMATCH")).toBe(true);

    // WebP format is blocked on Ridi
    const webpPath = join(dir, "cut.webp");
    writeFileSync(webpPath, makeWebpVp8xBuffer(720, 1280));
    const ridiRes = await execCli(["slice", webpPath, "--platform", "ridi", "--dry-run", "--json"]);
    expect(ridiRes.exitCode).toBe(1);
    expect(JSON.parse(ridiRes.stdout).blockingIssues.some((issue) => issue.code === "UNSUPPORTED_FORMAT")).toBe(true);
  });

  it("plans single slice cleanly when height fits within maxSliceHeight", () => {
    const plan = planCutSafeSlices({ height: 1000, maxSliceHeight: 1280, totalBytes: 500_000 });
    expect(plan.needsSlicing).toBe(false);
    expect(plan.sliceCount).toBe(1);
  });
});

describe("toonstudio rights-check", () => {
  it("passes with exit code 0 on cleared and attribution-required assets", async () => {
    const dir = createTempDir();
    writeFileSync(
      join(dir, "rights-bom.json"),
      JSON.stringify({
        schema: "toonstudio.rights-bom/1",
        assets: [
          { id: "a1", label: "옥상 3D 배경", license: "CC0" },
          { id: "a2", label: "오리지널 선화", license: "commercial-cleared" },
          { id: "a3", label: "효과음 팩", license: "CC-BY-4.0", attribution: "Author A" },
        ],
      }),
      "utf8",
    );

    const res = await execCli(["rights-check", dir, "--json"]);
    expect(res.exitCode).toBe(0);
    const payload = JSON.parse(res.stdout);
    expect(payload.ok).toBe(true);
    expect(payload.counts).toEqual({
      total: 3,
      cc0: 1,
      commercialCleared: 1,
      attributionRequired: 1,
      blocked: 0,
    });
  });

  it("exits with code 2 when any non-commercial or unverified asset is detected", async () => {
    const dir = createTempDir();
    writeFileSync(
      join(dir, "rights-bom.json"),
      JSON.stringify({
        assets: [
          { id: "clean-1", label: "기본 브러시", license: "CC0" },
          { id: "blocked-1", label: "비상업 팬아트 소품", license: "CC-BY-NC" },
        ],
      }),
      "utf8",
    );
    mkdirSync(join(dir, "assets", "3d"), { recursive: true });
    writeFileSync(
      join(dir, "assets", "3d", "prop.meta.json"),
      JSON.stringify({ id: "prop-gpl", label: "GPL 소품", license: "GPL-3.0" }),
      "utf8",
    );

    const res = await execCli(["rights-check", dir, "--json"]);
    expect(res.exitCode).toBe(2);
    const payload = JSON.parse(res.stdout);
    expect(payload.ok).toBe(false);
    expect(payload.counts.blocked).toBe(2);
    expect(classifyLicense("CC-BY-NC").bucket).toBe("blocked-non-commercial");
  });
});

describe("toonstudio mcp", () => {
  it("outputs ready-to-paste client configs with zero hardcoded secrets", async () => {
    for (const client of ["claude", "codex", "gemini", "cursor", "antigravity", "generic"]) {
      const res = await execCli(["mcp", "--client", client, "--print-config"]);
      expect(res.exitCode).toBe(0);
      const parsed = JSON.parse(res.stdout);
      expect(parsed.mcpServers.toonstudio.env.TOONSTUDIO_API_KEY).toBe("${TOONSTUDIO_API_KEY}");
      expect(parsed.mcpServers.toonstudio.env.TOONSTUDIO_ZERO_BILL_GUARD).toBe("1");
      expect(parsed.mcpServers["blender-53"]).toBeDefined();
      expect(parsed.mcpServers.tripo.env.TRIPO_API_KEY).toBe("${TRIPO_API_KEY}");
      expect(parsed.mcpServers.meshy).toEqual({
        ...(client === "codex" || client === "cursor" ? { type: "stdio" } : {}),
        command: "npx",
        args: ["-y", "@meshy-ai/meshy-mcp-server@0.6.13"],
        env: { MESHY_API_KEY: "${MESHY_API_KEY}" },
      });
      if (client === "codex" || client === "cursor") {
        expect(parsed.mcpServers.toonstudio.type).toBe("stdio");
      }
    }

    const minimal = buildMcpConfig({ client: "claude", includeWorkflowServers: false });
    expect(Object.keys(minimal.config.mcpServers)).toEqual(["toonstudio"]);
  });
});

describe("toonstudio gpu-pair", () => {
  it("generates a short-lived pairing code, deep-link, and real hardware snapshot", async () => {
    const res = await execCli(["gpu-pair", "--ttl", "180", "--json"]);
    expect(res.exitCode).toBe(0);
    const payload = JSON.parse(res.stdout);
    expect(payload.ok).toBe(true);
    expect(payload.pairingCode).toMatch(/^TS-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/u);
    expect(payload.deepLink).toContain(`https://www.toonstudio.cloud/devices?pair=${payload.pairingCode}`);
    expect(payload.hardware.cpuCores).toBeGreaterThan(0);
    expect(payload.hardware.totalMemoryGb).toBeGreaterThan(0);
    expect(payload.ttlSeconds).toBe(180);

    const invalid = createGpuPairingSession({ ttlSeconds: 10 });
    expect(invalid.ok).toBe(false);
    expect(invalid.exitCode).toBe(2);
  });
});

describe("toonstudio doctor", () => {
  it("runs deterministically offline and never leaks API key values", async () => {
    const dir = createTempDir();
    await execCli(["init", dir, "--title", "진단 테스트"]);

    const sentinelSecret = "example-placeholder-not-real-987654";
    const res = await execCli(
      ["doctor", "--project-dir", dir, "--offline", "--json"],
      { env: { TOONSTUDIO_API_KEY: sentinelSecret } },
    );

    expect(res.exitCode).toBe(0);
    expect(res.stdout).not.toContain(sentinelSecret);
    const payload = JSON.parse(res.stdout);
    expect(payload.ok).toBe(true);
    expect(payload.checks.find((check) => check.id === "node-runtime")?.status).toBe("ok");
    expect(payload.checks.find((check) => check.id === "project-structure")?.status).toBe("ok");
    expect(payload.checks.find((check) => check.id === "rights-bom")?.status).toBe("ok");
    expect(payload.checks.find((check) => check.id === "network-api")?.status).toBe("skipped");
  });

  it("reports failure when project Rights BOM has blocked assets", async () => {
    const dir = createTempDir();
    await execCli(["init", dir]);
    writeFileSync(
      join(dir, "rights-bom.json"),
      JSON.stringify({ assets: [{ id: "bad", label: "비상업 폰트", license: "non-commercial" }] }),
      "utf8",
    );

    const res = await execCli(["doctor", "--project-dir", dir, "--offline", "--json"]);
    expect(res.exitCode).toBe(1);
    const payload = JSON.parse(res.stdout);
    expect(payload.ok).toBe(false);
    expect(payload.checks.find((check) => check.id === "rights-bom")?.status).toBe("fail");
  });
});
