import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { URL } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

import { runDesignToolsCommand } from "./commands/design-tools.mjs";
import {
  CLI_VERSION,
  buildCliCreditCascadeReport,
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
    expect(help.stdout).toContain("design-tools");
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

describe("toonstudio design-tools", () => {
  const model = "gemini-example-image-3";
  const preview = ["--image-dry-run", "--model", model];
  const command = async (argv, run) => {
    let output = "";
    const env = { PATH: "", HOME: "/unused-home", GEMINI_API_KEY: "hidden-input", NODE_OPTIONS: "hidden-input" };
    const exitCode = await runDesignToolsCommand(argv, {
      env, stdout: (chunk) => { output += chunk; }, stderr: (chunk) => { output += chunk; },
    }, run);
    return { exitCode, output };
  };
  const success = (data) => ({ status: 0, stdout: JSON.stringify(data) });

  it("프로젝트의 문서·잔액 허용 목록에 생성 권한과 인증 정보가 없다", () => {
    const config = readFileSync(new URL("../../../.codex/config.toml", import.meta.url), "utf8");
    expect(config).toContain("[mcp_servers.openwiki]");
    const flow = config.split("[mcp_servers.google_flow_balance]")[1].split("\n[")[0];
    expect(flow).toContain('command = "gflow"');
    expect(JSON.parse(flow.match(/^args = (.*)$/mu)[1])).toEqual(["mcp", "run", "--no-spend"]);
    expect(JSON.parse(flow.match(/^enabled_tools = (.*)$/mu)[1])).toEqual(["gflow_auth_status", "gflow_get_credits"]);
    expect(flow).toContain('default_tools_approval_mode = "prompt"');
    expect(flow).not.toMatch(/env_vars|http_headers|bearer_token|--refresh|--profile/iu);
    const expected = {
      geminiDocs: ["https://gemini-api-docs-mcp.dev", ["gemini_search_docs", "gemini_get_doc"]],
      meshy_balance: ["https://mcp.meshy.ai/mcp", ["get_balance"]],
      tripo_studio: ["https://msapi.tripo3d.ai/mcp", []],
    };
    for (const [name, [url, tools]] of Object.entries(expected)) {
      const section = config.split("[mcp_servers." + name + "]")[1].split("\n[")[0];
      expect(section).toContain('url = "' + url + '"');
      expect(JSON.parse(section.match(/^enabled_tools = (.*)$/mu)[1])).toEqual(tools);
      expect(section).not.toMatch(/command|env_vars|http_headers|bearer_token/iu);
    }
  });

  it("설치·미확인 잔액·실행 권한을 구분하고 예시를 오프라인으로 제공한다", async () => {
    const result = await execCli(["design-tools"], { env: { PATH: "" } });
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      cli: { "gemini-api": { installed: false }, gflow: { installed: false } },
      googleAiStudio: { imageMode: "dry-run-only", videoMode: "dry-run-only", apiCredits: null }, accountCheck: "not_requested",
      googleFlow: { credits: null, balanceCheck: "--check flow-credits" }, tripoStudio: { credits: null }, generationAllowed: false,
    });
    const { workflows } = buildCliCreditCascadeReport({
      env: { MESHY_API_KEY: "placeholder" }, cliAvailability: { gemini: { installed: true } },
    }).tiers.tier2;
    expect(workflows.googleFlow).toMatchObject({
      ready: false, readinessScope: "local-configuration", accountVerified: false, creditBalanceVerified: false, availableCredits: null,
    });
    expect(workflows.meshy).toMatchObject({ accountVerified: false, availableCredits: null });
    const brief = await execCli(["design-tools", "--brief"]);
    expect(JSON.parse(brief.stdout).brief.image).toContain("갈매기");
  });

  it("Flow 공개 이미지 한도와 동영상 크레딧을 분리하고 웹 계정은 미확인으로 둔다", async () => {
    const run = vi.fn();
    const fetchImpl = vi.fn();
    let output = "";
    const exitCode = await runDesignToolsCommand(["--check", "flow"], {
      env: {}, fetchImpl, stdout: (chunk) => { output += chunk; },
    }, run);
    expect(run).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(exitCode).toBe(0);
    expect(JSON.parse(output)).toMatchObject({
      target: "flow", scope: "offline-guide", accountVerified: false, loggedIn: null, plan: null,
      credits: null, remainingImages: null, generationAllowed: false, sourcesChecked: "2026-12-12",
      links: { account: "https://labs.google/fx/tools/flow", activity: "https://one.google.com/ai/activity" },
      publishedLimits: {
        imageCreditCost: 0, imageResetHoursFromFirstUse: 24,
        imagesPerDay: {
          free: { "1K": 20, "2K": "not_available" }, plusAndPro: { "1K": 150, "2K": 75 }, ultra: { "1K": 600, "2K": 300 },
        },
        dailyVideoCredits: 50, extraMonthlyVideoCredits: { plus: 200, pro: 1000, ultra5x: 10000, ultra20x: 25000 },
      },
    });
  });

  it("명시적 요청만 gflow 기본 프로필에서 영상 크레딧을 읽고 개인 식별자와 구독 추정은 제외한다", async () => {
    for (const credits of [0, 145]) {
      const run = vi.fn(() => success({
        status: "ok", authenticated: true, credits,
        email: "hidden-output", profile: "hidden-output", sku: "hidden-output", subscription_credits: 42,
      }));
      const result = await command(["--check", "flow-credits"], run);
      expect(run).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledWith("gflow", ["credits", "user", "--json"], expect.objectContaining({
        shell: false, stdio: ["ignore", "pipe", "ignore"],
      }));
      expect(JSON.stringify(run.mock.calls)).not.toContain("hidden-input");
      expect(result.exitCode).toBe(0);
      expect(result.output).not.toContain("hidden-output");
      expect(JSON.parse(result.output)).toMatchObject({
        target: "flow-credits", scope: "default-profile", wallet: "google-flow-video", ok: true,
        accountVerified: true, credits, loggedIn: true, remainingImages: null, plan: null, generationAllowed: false,
      });
    }
  });

  it("로그인과 프로필 오류, 알 수 없는 응답은 잔액 미확인으로 유지한다", async () => {
    for (const [response, error] of [
      [{ error: { code: "ENOENT" } }, "not_installed"], [{ status: 3 }, "auth_required"],
      [{ status: 11 }, "profile_unavailable"], [{ status: 31 }, "unverified"],
      [success({ authenticated: false, status: "ok", credits: 50 }), "unverified"],
      [success({ authenticated: true, status: "ok", credits: 1, error: "hidden-output" }), "unverified"],
      [success({ total_credits: 150, profiles: [] }), "unverified"],
      ...[null, 0.3, -1, "100"].map((credits) => [success({ status: "ok", authenticated: true, credits }), "unverified"]),
    ]) {
      const run = vi.fn(() => ({ ...response, stderr: "hidden-output" }));
      const result = await command(["--check", "flow-credits"], run);
      expect(run).toHaveBeenCalledTimes(1);
      expect(result.exitCode).toBe(1);
      expect(result.output).not.toContain("hidden-output");
      expect(JSON.parse(result.output)).toMatchObject({
        ok: false, error, accountVerified: false, loggedIn: null, credits: null,
        plan: null, remainingImages: null, generationAllowed: false,
      });
    }
  });

  it("AI Studio는 기존 로컬 설정만 요약하고 인증 성공이나 무료 이용 가능성을 추정하지 않는다", async () => {
    for (const [sources, configured] of [
      [["config", "unset"], true], [["unset", "config"], true], [["unset", "unset"], false],
    ]) {
      const run = vi.fn(() => success(sources));
      const result = await command(["--check", "ai-studio"], run);
      expect(run).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledWith("gemini-api", [
        "whoami", "--dry-run", "--no-keyring", "--no-interactive",
        "--jq", '[.credentials["api-key"].source, .credentials["access-token"].source]',
      ], expect.objectContaining({
        shell: false, env: expect.objectContaining({ GEMINI_NO_KEYRING: "true" }),
        stdio: ["ignore", "pipe", "ignore"],
      }));
      expect(JSON.stringify(run.mock.calls)).not.toContain("hidden-input");
      expect(result.output).not.toMatch(/hidden-input|unused-home|api-key|access-token/u);
      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.output)).toMatchObject({
        target: "ai-studio", scope: "local-config", localCredentialConfigured: configured,
        loggedIn: null, accountVerified: false, plan: null, apiVerified: false, apiCredits: null,
        remainingImages: null, generationAllowed: false, imageMode: "dry-run-only",
        links: { account: "https://aistudio.google.com/", billing: "https://aistudio.google.com/billing" },
      });
    }
  });

  it("설치 누락이나 예상 밖의 응답에도 AI Studio 확인 링크만 유지하고 개인 정보를 숨긴다", async () => {
    for (const [response, error] of [
      [{ error: { code: "ENOENT" } }, "not_installed"],
      [{ error: { code: "ETIMEDOUT" } }, "unverified"],
      [success({ loggedIn: true, project: "hidden-output" }), "unverified"],
      [success(["config", "hidden-output"]), "unverified"],
      [success(["keyring", "unset"]), "unverified"],
      [success(["env", "unset"]), "unverified"],
      [success(["config"]), "unverified"],
    ]) {
      const run = vi.fn(() => ({ ...response, stderr: "hidden-output" }));
      const result = await command(["--check", "ai-studio"], run);
      expect(run).toHaveBeenCalledTimes(1);
      expect(result.exitCode).toBe(1);
      expect(result.output).not.toMatch(/hidden-output|hidden-input|unused-home/u);
      expect(JSON.parse(result.output)).toMatchObject({
        ok: false, error, accountVerified: false, loggedIn: null, localCredentialConfigured: null,
        apiCredits: null, remainingImages: null, generationAllowed: false,
        links: { plans: "https://ai.google.dev/gemini-api/docs/google-ai-plans" },
      });
    }
  });

  it("계정 없이 지정한 모델과 화면 비율의 오프라인 요청 한 건만 확인한다", async () => {
    let cwd;
    const run = vi.fn((file, args, options) => {
      cwd = options.cwd;
      expect(file).toBe("gemini-api");
      expect(args).toEqual([
        "image", expect.stringContaining("주황 바람막이"), "--model", model,
        "--aspect-ratio", "16:9", "--image-size", "1K", "--dry-run",
        "--server-url", "https://preview.invalid", "--no-interactive", "--no-retries", "--output-format", "json",
      ]);
      expect(options.env.HOME).toBe(cwd);
      expect(options.env.USERPROFILE).toBe(cwd);
      expect(options.env.GEMINI_NO_KEYRING).toBe("true");
      expect(JSON.stringify(options)).not.toContain("hidden-input");
      expect(options.shell).toBe(false);
      return success({
        dry_run: true,
        request: {
          method: "POST", url: "https://preview.invalid/v1beta/interactions", headers: { trace: "hidden-output" },
          body: { model, input: args[1], response_format: { type: "image", image_size: "1K", aspect_ratio: "16:9" } },
        },
      });
    });
    const result = await command(preview, run);
    expect(result.exitCode).toBe(0);
    expect(run).toHaveBeenCalledTimes(1);
    expect(existsSync(cwd)).toBe(false);
    expect(JSON.parse(result.output)).toMatchObject({ dryRun: true, model, generationAllowed: false });
    expect(result.output).not.toContain("hidden-output");
  });

  it("동영상은 합성 움직임 한 장면과 가로 화면 규격만 검사하고 생성하거나 상태를 조회하지 않는다", async () => {
    const video = ["--video-dry-run", "--model", "gemini-example-video"];
    const run = vi.fn((_file, args) => success({
      dry_run: true,
      request: {
        method: "POST", url: "https://preview.invalid/v1beta/interactions", headers: { trace: "hidden-output" },
        body: {
          model: video[2], input: args[1], stream: false, background: true,
          response_format: { type: "video", resolution: "720p", aspect_ratio: "16:9" },
        },
      },
    }));
    const result = await command(video, run);
    expect(run).toHaveBeenCalledTimes(1);
    const [file, args, options] = run.mock.calls[0];
    expect(file).toBe("gemini-api");
    expect(args).toEqual([
      "video", expect.stringContaining("갈매기"), "--model", video[2],
      "--aspect-ratio", "16:9", "--resolution", "720p", "--dry-run",
      "--server-url", "https://preview.invalid", "--no-interactive", "--no-retries", "--output-format", "json",
    ]);
    expect(options.env).toMatchObject({ HOME: options.cwd, USERPROFILE: options.cwd, GEMINI_NO_KEYRING: "true" });
    expect(options.shell).toBe(false);
    expect(existsSync(options.cwd)).toBe(false);
    expect(JSON.stringify(options)).not.toMatch(/hidden-input|unused-home/u);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.output)).toEqual({
      target: "video", ok: true, dryRun: true, model: video[2], resolution: "720p",
      aspectRatio: "16:9", generationAllowed: false,
    });
    const original = JSON.parse(run.mock.results[0].value.stdout);
    for (const change of [
      { background: false }, { stream: true }, { model: "other" }, { input: "private" },
      { response_format: { type: "image", resolution: "720p", aspect_ratio: "16:9" } },
      { response_format: { type: "video", resolution: "1080p", aspect_ratio: "16:9" } },
    ]) {
      const response = structuredClone(original);
      Object.assign(response.request.body, change);
      const rejected = await command(video, () => success(response));
      expect(rejected.exitCode).toBe(1);
      expect(rejected.output).not.toMatch(/hidden-output|private/u);
      expect(JSON.parse(rejected.output)).toMatchObject({ ok: false, error: "unverified", generationAllowed: false });
    }
  });

  it("원고, 임의 명령, 유료 실행 옵션은 자식 프로세스를 시작하기 전에 거절한다", async () => {
    const run = vi.fn();
    for (const argv of [
      ["--video-dry-run"], ["--video-dry-run", "--model", model, "--async"],
      ["--video-dry-run", "--model", "gemini-m --execute"], ["--check", "video"],
      ["--image-dry-run"], [...preview, "--execute"], ["--image-dry-run", "--model", "--execute"],
      ["--image-dry-run", "--model", "gemini-test --execute"], ["--check", "image"], ["--check", "toString"],
      ["--check", "meshy", "--confirm"], ["--prompt", "hidden-input"], ["--check", "flow", "--login"],
      ["--check", "flow-credits", "--refresh"], ["--check", "flow-credits", "--profile", "hidden-input"],
      ["--check", "ai-studio", "--api-key", "hidden-input"], ["--check", "ai-studio", "--execute"],
    ]) {
      const result = await command(argv, run);
      expect(result.exitCode).toBe(2);
      expect(result.output).not.toContain("hidden-input");
    }
    expect(run).not.toHaveBeenCalled();
  });

  it("기존 계정별로 읽기 명령만 쓰고, 잔액 0과 미확인을 구분한다", async () => {
    for (const [target, args, response, fields] of [
      ["claude", ["auth", "status"], { loggedIn: true }, { loggedIn: true, apiCredits: null }],
      ["meshy", ["balance", "get", "--format", "json", "--no-update-check"],
        { ok: true, command: "balance.get", result: { balance: 26 } }, { credits: 26, wallet: "meshy" }],
      ["tripo", ["balance", "--json", "--no-open"], { balance: 0, frozen: 30 }, { credits: 0, wallet: "tripo-developer" }],
    ]) {
      const run = vi.fn(() => success({ ...response, private: "hidden-output" }));
      const result = await command(["--check", target], run);
      expect(run).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledWith(target, args, expect.objectContaining({ shell: false }));
      expect(JSON.stringify(run.mock.calls)).not.toContain("hidden-input");
      expect(result.exitCode).toBe(0);
      expect(result.output).not.toContain("hidden-output");
      expect(JSON.parse(result.output)).toMatchObject({ ...fields, generationAllowed: false });
    }
  });

  it("설치 누락·인증 오류·불완전한 응답에서 진단 오류 원문을 노출하거나 재시도하지 않는다", async () => {
    for (const [argv, response, error] of [
      [preview, { error: { code: "ENOENT" } }, "not_installed"],
      [preview, success({ dry_run: true, request: { body: { model: "other" } } }), "unverified"],
      [preview, success({ dry_run: false }), "unverified"],
      [["--check", "claude"], { status: 1 }, "auth_required"],
      [["--check", "meshy"], { status: 3 }, "auth_required"],
      [["--check", "meshy"], success({ ok: false, result: { balance: 40 } }), "unverified"],
      [["--check", "tripo"], success({ balance: -1 }), "unverified"],
      [["--check", "tripo"], { status: 0, stdout: "hidden-output" }, "unverified"],
      [["--check", "tripo"], { error: { code: "ETIMEDOUT" } }, "unverified"],
    ]) {
      const run = vi.fn(() => ({ ...response, stderr: "hidden-output" }));
      const result = await command(argv, run);
      expect(run).toHaveBeenCalledTimes(1);
      expect(result.exitCode).toBe(1);
      expect(result.output).not.toContain("hidden-output");
      expect(JSON.parse(result.output)).toMatchObject({ ok: false, error, generationAllowed: false });
    }
  });

  it("공개 문서 서버에 초기화와 도구 목록만 보낸다", async () => {
    for (const complete of [true, false]) {
      const fetchImpl = vi.fn(async (url, options) => {
        expect(url).toBe("https://gemini-api-docs-mcp.dev");
        expect(options).toMatchObject({ credentials: "omit", redirect: "error", method: "POST" });
        const { id, method } = JSON.parse(options.body);
        if (method === "initialize") {
          return Response.json({
            jsonrpc: "2.0", id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} } },
          }, { headers: { "mcp-session-id": "session-private" } });
        }
        expect(options.headers["mcp-session-id"]).toBe("session-private");
        if (method === "notifications/initialized") return new Response(null, { status: 202 });
        const tools = [{ name: "gemini_search_docs" }, { name: "unrelated" }];
        if (complete) tools.push({ name: "gemini_get_doc" });
        const data = JSON.stringify({ jsonrpc: "2.0", id, result: { tools } });
        return new Response(": keepalive\r\n\r\ndata: " + data + "\r\n\r\n", {
          headers: { "content-type": "text/event-stream" },
        });
      });
      const result = await execCli(["design-tools", "--check", "gemini-docs"], { fetchImpl });
      expect(result.exitCode).toBe(complete ? 0 : 1);
      expect(fetchImpl.mock.calls.map(([, options]) => JSON.parse(options.body).method))
        .toEqual(["initialize", "notifications/initialized", "tools/list"]);
      expect(result.stdout).not.toMatch(/session-private|unrelated/u);
      if (complete) expect(JSON.parse(result.stdout).tools).toEqual(["gemini_search_docs", "gemini_get_doc"]);
    }
  });
});
