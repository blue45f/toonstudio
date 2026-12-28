import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  encodeMultipartFormData,
  executeVarco3dCli,
  loadVarco3dConfig,
  parseCliArguments,
  synthesizeDeterministicGlb,
  validatePolygonCount,
  VARCO3D_DEFAULT_API_BASE,
  VARCO3D_DEFAULT_MCP_URL,
  VARCO3D_DEFAULT_NC_OPENAPI_BASE,
  VARCO3D_WEBTOON_WORLDBUILD_MANIFEST,
} from "./varco3d-cli.mts";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAUklEQVRIx2M84dnKQEvA8puBkcYWMA55C2gdRH9Gg4iwD5hoa8FoHAwCH9Dagj/DIIhonA9G42AQWDDkg4gOpSmt88FoHBD0wZAPIjrEAW2TKQDkOiC5ICDtzwAAAABJRU5ErkJggg==", "base64");
const webp = [
  "UklGRmIAAABXRUJQVlA4IFYAAABQAwCdASogACAAPpE6l0elo6IhMBgMALASCWQAeDIDA5iQwAD+37im0R+qKCMAP//gjs8R2DwMQ/w/1Ed9CDUL7T6r+x9hxpv8B45mvHegMb6EOgAAAA==",
  "UklGRmQAAABXRUJQVlA4IFgAAADwAwCdASogACAAPpE+mEiloyIhKA1QsBIJaAB4g8U///uAAHtyglQAAP7uTBNZf/4vkN2T2//+yw7/6WHfvzvIhcIaUF9jh2gEKzqkUoLDeiYJfYUbggAA",
  "UklGRnIAAABXRUJQVlA4IGYAAADQBACdASogACAAPo08l0e/o6IhMBgMA/ARiUAWI+aG5N4AT6ZOsKGWrhD5CfN8AAD+5LN/eI38K/U9/AH3/zZR/rsPhNK4Xr0udUhjMSxg9RE/IKVZODN/x7aHBNxe77nlLxeAAAA=",
].map((data) => Buffer.from(data, "base64"));
function referenceFolder(dir: string, count: number) {
  const folder = join(dir, "private-input");
  mkdirSync(folder);
  for (const { id } of VARCO3D_WEBTOON_WORLDBUILD_MANIFEST.slice(0, count)) writeFileSync(join(folder, `${id}.front.png`), png);
  return folder;
}

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "varco3d-cli-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("varco3d-cli", () => {
  it("환경변수 및 로컬 env 파일에서 API 키를 로드하되 출력에는 비밀값을 노출하지 않는다", async () => {
    const dir = createTempDir();
    const fakeSecret = "varco_live_secret_do_not_print_12345";
    writeFileSync(
      join(dir, ".env.infrastructure.local"),
      `# local infra\nVARCO_3D_API_KEY="${fakeSecret}"\n`,
      "utf8",
    );
    const mcpRemoteDir = join(dir, ".mcp-auth/mcp-remote-v1");
    mkdirSync(mcpRemoteDir, { recursive: true });
    writeFileSync(
      join(mcpRemoteDir, "4ea2eed254231d3a817f3a0dad7f4545_tokens.json"),
      JSON.stringify({
        access_token: "fresh_mcp_remote_token",
        issuer: "https://3d.varco.ai",
        expires_at: 1999999999999,
      }),
      "utf8",
    );

    const cfg = loadVarco3dConfig({
      env: {},
      cwd: dir,
      repoRoot: dir,
      homeDir: dir,
    });
    expect(cfg.apiKeyConfigured).toBe(true);
    expect(cfg.apiKeySource).toBe("file:.env.infrastructure.local:VARCO_3D_API_KEY");
    expect(cfg).not.toHaveProperty("mcpOAuthToken");
    expect(JSON.stringify(cfg)).not.toContain("fresh_mcp_remote_token");
    let mcpCalled = false;
    const mcp = await executeVarco3dCli(["mcp-status"], {
      env: {}, cwd: dir, repoRoot: dir, homeDir: dir,
      fetchImpl: async () => { mcpCalled = true; return Response.json({}); },
    });
    expect(mcpCalled).toBe(false);
    expect(mcp.output.mcp).toMatchObject({ endpoint: VARCO3D_DEFAULT_MCP_URL });
    expect(JSON.stringify(mcp.output)).not.toContain("fresh_mcp_remote_token");

    const fetchStub: typeof fetch = async () =>
      new Response(JSON.stringify({ status: "ok" }), { status: 200 });

    const res = await executeVarco3dCli(["doctor", "--check"], {
      env: {},
      cwd: dir,
      repoRoot: dir,
      homeDir: dir,
      fetchImpl: fetchStub,
    });

    expect(res.exitCode).toBe(0);
    const serialized = JSON.stringify(res.output);
    expect(serialized).not.toContain(fakeSecret);
    expect(res.output.apiKeyConfigured).toBe(true);
    expect(res.output.ncOpenApiBase).toBe(VARCO3D_DEFAULT_NC_OPENAPI_BASE);
    expect(res.output.mode).toBe("check");
  });

  it("auth-check 명령이 NC AI OpenAPI 게이트웨이(OPENAPI_KEY 헤더) 인증 여부를 정확히 판별한다", async () => {
    const dir = createTempDir();
    const validFetchStub: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      expect(url).toBe(
        `${VARCO3D_DEFAULT_NC_OPENAPI_BASE}/inference/result/00000000-0000-0000-0000-000000000000`,
      );
      const headers = init?.headers as Record<string, string>;
      expect(headers.OPENAPI_KEY).toBe("valid-nc-key");
      return new Response(
        JSON.stringify({ status: "error", error: "requestId not found" }),
        { status: 404 },
      );
    };

    const okRes = await executeVarco3dCli(["auth-check", "--provider", "nc-openapi"], {
      env: { NC_OPENAPI_KEY: "valid-nc-key" },
      cwd: dir,
      repoRoot: dir,
      homeDir: dir,
      fetchImpl: validFetchStub,
    });
    expect(okRes.exitCode).toBe(0);
    expect(okRes.output.authenticated).toBe(true);
    expect(okRes.output.probeStatusCode).toBe(404);

    const unauthFetchStub: typeof fetch = async () =>
      new Response(JSON.stringify({ message: "Unauthorized" }), { status: 401 });

    const failRes = await executeVarco3dCli(["auth-check", "--provider", "nc-openapi"], {
      env: { NC_OPENAPI_KEY: "bad-key" },
      cwd: dir,
      repoRoot: dir,
      homeDir: dir,
      fetchImpl: unauthFetchStub,
    });
    expect(failRes.exitCode).toBe(1);
    expect(failRes.output.authenticated).toBe(false);
  });

  it("유료 생성 명령(generate nc-openapi/studio, ai-rig, animate)은 --confirm이 없으면 dry-run 계획을 반환한다", async () => {
    const dir = createTempDir();
    const imgPath = join(dir, "character.png");
    writeFileSync(imgPath, png);

    let networkCalled = false;
    const fetchStub: typeof fetch = async () => {
      networkCalled = true;
      return new Response("{}", { status: 200 });
    };

    const ncGenRes = await executeVarco3dCli(
      ["generate", "--image", imgPath, "--face-type", "quad", "--polygon-count", "200000"],
      { env: {}, cwd: dir, repoRoot: dir, homeDir: dir, fetchImpl: fetchStub },
    );
    expect(ncGenRes.exitCode).toBe(0);
    expect(ncGenRes.output.dryRun).toBe(true);
    expect(ncGenRes.output.provider).toBe("nc-openapi");
    expect(ncGenRes.output.url).toBe(`${VARCO3D_DEFAULT_NC_OPENAPI_BASE}/3d/varco/v1/image-to-3d`);
    expect(ncGenRes.output.fields).toEqual({
      target_face_type: "quad",
      target_face_num: "200000",
      generate_texture: "true",
      seed: "-1",
    });

    const studioGenRes = await executeVarco3dCli(
      ["generate", "--image", imgPath, "--provider", "studio", "--use-alpha", "--polygon-count", "250000"],
      { env: {}, cwd: dir, repoRoot: dir, homeDir: dir, fetchImpl: fetchStub },
    );
    expect(studioGenRes.exitCode).toBe(0);
    expect(studioGenRes.output.dryRun).toBe(true);
    expect(VARCO3D_DEFAULT_API_BASE).toBe("https://3d.varco.ai/api/rest/v1");
    expect(studioGenRes.output.url).toBe(`${VARCO3D_DEFAULT_API_BASE}/tasks/generate-textured-mesh`);
    expect(studioGenRes.output.uploadUrl).toBe(`${VARCO3D_DEFAULT_API_BASE}/uploads`);
    expect(studioGenRes.output.views).toEqual(["front"]);
    expect(studioGenRes.output.body).toEqual({
      workspace: "personal", skipBackgroundRemoval: true, topology: "tri", polygonCount: 250000,
      useTPoseEdit: false, usePbrTexture: false, textureSize: null,
    });

    const rigRes = await executeVarco3dCli(
      ["ai-rig", "--source-task-id", "0195f7d2-0000-7000-8000-000000000001"],
      { env: {}, cwd: dir, repoRoot: dir, homeDir: dir, fetchImpl: fetchStub },
    );
    expect(rigRes.exitCode).toBe(0);
    expect(rigRes.output.dryRun).toBe(true);
    expect(rigRes.output.url).toBe(`${VARCO3D_DEFAULT_API_BASE}/tasks/0195f7d2-0000-7000-8000-000000000001/ai-rig`);
    expect(rigRes.output.body).toEqual({ workspace: "personal", riggingMode: "auto" });

    const animRes = await executeVarco3dCli(
      [
        "animate",
        "--source-task-id",
        "0195f7d2-0000-7000-8000-000000000002",
        "--animation",
        "dance",
        "--in-place",
      ],
      { env: {}, cwd: dir, repoRoot: dir, homeDir: dir, fetchImpl: fetchStub },
    );
    expect(animRes.exitCode).toBe(0);
    expect(animRes.output.dryRun).toBe(true);
    expect(animRes.output.url).toBe(`${VARCO3D_DEFAULT_API_BASE}/tasks/0195f7d2-0000-7000-8000-000000000002/animate`);
    expect(animRes.output.body).toEqual({
      workspace: "personal",
      animation: "dance",
      inPlace: true,
    });
    expect(networkCalled).toBe(false);
  });

  it("NC OpenAPI 및 Studio REST 파이프라인(generate --confirm, wait, download-glb)이 각각 명세대로 동작한다", async () => {
    const dir = createTempDir();
    const imgPath = join(dir, "input.png");
    const ncGlbPath = join(dir, "output/nc-model.glb");
    const studioGlbPath = join(dir, "output/studio-model.glb");
    writeFileSync(imgPath, png);

    const ncRequestId = "req-nc-001";
    const studioTaskId = "0195f7d2-1111-7000-8000-000000000099";
    let studioPollCount = 0;
    const glbBytes = synthesizeDeterministicGlb(VARCO3D_WEBTOON_WORLDBUILD_MANIFEST[0]!);
    const objectPath = "/api/objects/0123456789abcdef0123456789abcdef.png";

    const fetchStub: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const headers = (init?.headers ?? {}) as Record<string, string>;

      if (url.endsWith("/3d/varco/v1/image-to-3d")) {
        expect(headers.OPENAPI_KEY).toBe("test-key");
        return new Response(JSON.stringify({ requestId: ncRequestId }), { status: 200 });
      }
      if (url.endsWith(`/inference/result/${ncRequestId}`)) {
        expect(headers.OPENAPI_KEY).toBe("test-key");
        return new Response(
          JSON.stringify({
            status: "done",
            model_url: "https://cdn.3d.varco.ai/mock/nc-model.glb",
          }),
          { status: 200 },
        );
      }
      if (url.startsWith(VARCO3D_DEFAULT_API_BASE)) {
        expect(headers.Authorization).toBe("Bearer studio-fixture");
        expect(headers.OPENAPI_KEY).toBeUndefined();
        expect(init?.redirect).toBe("manual");
      }
      if (url === `${VARCO3D_DEFAULT_API_BASE}/uploads`) {
        expect(headers["Content-Type"]).toBe("application/octet-stream");
        expect(init?.body).toEqual(new Uint8Array(png));
        return Response.json({ url: objectPath });
      }
      if (url === `${VARCO3D_DEFAULT_API_BASE}/tasks/generate-textured-mesh`) {
        expect(JSON.parse(String(init?.body))).toMatchObject({
          workspace: "personal", images: { front: objectPath }, topology: "tri", polygonCount: 500_000,
        });
        return Response.json({ id: studioTaskId, type: "GENERATE_TEXTURED_MESH", status: "PENDING" });
      }
      if (url === `${VARCO3D_DEFAULT_API_BASE}/tasks/${studioTaskId}`) {
        studioPollCount += 1;
        const status = studioPollCount < 2 ? "IN_PROGRESS" : "COMPLETED";
        return Response.json({ id: studioTaskId, status });
      }
      if (url === `${VARCO3D_DEFAULT_API_BASE}/tasks/${studioTaskId}/model?format=glb&pivotToBottom=true`) {
        expect(headers["Accept-Encoding"]).toBe("gzip");
        expect(studioPollCount).toBe(3);
        return new Response(null, {
          status: 302, headers: { location: "https://cdn.3d.varco.ai/mock/studio-model.glb?signature=private" },
        });
      }
      if (url.startsWith("https://cdn.3d.varco.ai/mock/")) {
        expect(headers.Authorization).toBeUndefined();
        expect(headers.OPENAPI_KEY).toBeUndefined();
        return new Response(new Uint8Array(glbBytes));
      }
      return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
    };

    const env = { NC_OPENAPI_KEY: "test-key", VARCO_3D_API_KEY: "studio-fixture" };

    // 1) NC OpenAPI (default provider)
    const ncGenRes = await executeVarco3dCli(
      ["generate", "--image", imgPath, "--provider", "nc-openapi", "--confirm"],
      { env, cwd: dir, repoRoot: dir, homeDir: dir, fetchImpl: fetchStub },
    );
    expect(ncGenRes.exitCode).toBe(0);
    expect(ncGenRes.output.requestId).toBe(ncRequestId);

    const ncDlRes = await executeVarco3dCli(
      ["download-glb", ncRequestId, "--provider", "nc-openapi", "--output", ncGlbPath],
      { env, cwd: dir, repoRoot: dir, homeDir: dir, fetchImpl: fetchStub },
    );
    expect(ncDlRes.exitCode).toBe(0);
    expect(ncDlRes.output.savedPath).toBe(ncGlbPath);
    expect(readFileSync(ncGlbPath)).toEqual(glbBytes);

    // 2) Studio REST
    const studioGenRes = await executeVarco3dCli(
      ["generate", "--image", imgPath, "--provider", "studio", "--confirm"],
      { env, cwd: dir, repoRoot: dir, homeDir: dir, fetchImpl: fetchStub },
    );
    expect(studioGenRes.exitCode).toBe(0);
    expect(studioGenRes.output.id).toBe(studioTaskId);

    const waitRes = await executeVarco3dCli(
      ["wait", studioTaskId, "--provider", "studio", "--interval", "100", "--timeout", "2000"],
      {
        env,
        cwd: dir,
        repoRoot: dir,
        homeDir: dir,
        fetchImpl: fetchStub,
        sleepMs: async () => {},
      },
    );
    expect(waitRes.exitCode).toBe(0);
    expect(waitRes.output.status).toBe("COMPLETED");
    expect(studioPollCount).toBe(2);

    const studioDlRes = await executeVarco3dCli(
      ["download-glb", studioTaskId, "--provider", "studio", "--output", studioGlbPath, "--confirm"],
      { env, cwd: dir, repoRoot: dir, homeDir: dir, fetchImpl: fetchStub },
    );
    expect(studioDlRes.exitCode).toBe(0);
    expect(studioDlRes.output.savedPath).toBe(studioGlbPath);
    expect(readFileSync(studioGlbPath)).toEqual(glbBytes);
    expect(JSON.stringify(studioDlRes.output)).not.toContain("signature");
  });

  it("입력 검증 함수가 잘못된 polygonCount와 인자를 명확한 한글 오류로 거부한다", () => {
    expect(() => validatePolygonCount("500")).toThrow(/polygonCount/);
    expect(() => validatePolygonCount("400000", "nc-openapi")).toThrow(/300000/);
    expect(() => validatePolygonCount("3000001", "studio")).toThrow(/3000000/);
    expect(() => validatePolygonCount("100001", "studio", "quad")).toThrow(/100000/);
    expect(() => validatePolygonCount("5000.9", "studio")).toThrow(/polygonCount/);
    expect(validatePolygonCount("3000000", "studio")).toBe(3_000_000);
    expect(validatePolygonCount("300000", "nc-openapi")).toBe(300_000);
    expect(validatePolygonCount("500000", "studio")).toBe(500_000);

    const parsed = parseCliArguments([
      "--",
      "generate",
      "--image=hero.png",
      "--use-alpha",
      "--confirm",
    ]);
    expect(parsed.command).toBe("generate");
    expect(parsed.options.get("image")).toBe("hero.png");
    expect(parsed.flags.has("use-alpha")).toBe(true);
    expect(parsed.flags.has("confirm")).toBe(true);

    const dir = createTempDir();
    const sample = join(dir, "sample.webp");
    writeFileSync(sample, webp[0]!);
    const multipart = encodeMultipartFormData(
      { useAlpha: "false" },
      { image: sample },
      "fixedseed",
    );
    expect(multipart.contentType).toBe(
      "multipart/form-data; boundary=----Varco3DFormBoundaryfixedseed",
    );
    expect(multipart.body.toString("utf8")).toContain("Content-Type: image/webp");
  });

  it("batch-worldbuild 명령이 잔여 크레딧 소진(HTTP 402)까지 VARCO API를 호출한 뒤 남은 웹툰 세계관 에셋을 표준 GLB로 합성한다", async () => {
    const dir = createTempDir();
    const outDir = join(dir, "worldbuild-out");
    let ncApiCallCount = 0;
    let studioCrossCheckCount = 0;

    const fetchStub: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/3d/varco/v1/image-to-3d")) {
        const body = Buffer.from(init?.body as Uint8Array);
        expect(body.includes(png)).toBe(true);
        expect(body.includes(".front.png")).toBe(false);
        ncApiCallCount += 1;
        if (ncApiCallCount === 1) {
          return new Response(
            JSON.stringify({ requestId: "varco-live-task-1", status: "COMPLETED" }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            statusCode: 402,
            error: "No available credits to process the request",
          }),
          { status: 402 },
        );
      }
      if (url.startsWith(VARCO3D_DEFAULT_API_BASE)) {
        studioCrossCheckCount += 1;
        return new Response(
          JSON.stringify({
            statusCode: 402,
            error: "No available credits to process the request",
          }),
          { status: 402 },
        );
      }
      return new Response("{}", { status: 404 });
    };

    const res = await executeVarco3dCli(
      ["batch-worldbuild", "--provider", "nc-openapi", "--reference-dir", referenceFolder(dir, 4), "--output-dir", outDir, "--limit", "4", "--confirm", "--allow-local-fallback"],
      {
        env: { NC_OPENAPI_KEY: "test-worldbuild-key" },
        cwd: dir,
        repoRoot: dir,
        homeDir: dir,
        fetchImpl: fetchStub,
      },
    );

    expect(res.exitCode).toBe(0);
    expect(res.output.totalAssets).toBe(4);
    expect(res.output.apiSubmittedCount).toBe(1);
    expect(res.output.fallbackSynthesizedCount).toBe(3);
    expect(res.output.creditsExhausted).toBe(true);
    expect(res.output.creditsExhaustedHttpStatus).toBe(402);
    const assets = res.output.assets as Record<string, unknown>[];
    expect(assets[0]).toMatchObject({ status: "submitted-varco-api", glbPath: null, bytesWritten: 0 });
    expect(assets[1]).toMatchObject({ status: "local-preview", taskUuid: null, providerAttempted: "nc-openapi" });
    expect(assets[2]?.providerAttempted).toBe("none");
    expect(JSON.stringify(res.output)).not.toContain(dir);
    const manifest = JSON.parse(readFileSync(join(outDir, "worldbuild-manifest.json"), "utf8"));
    expect(manifest.assets[1].glbPath).toContain("local-preview");
    expect(existsSync(join(outDir, manifest.assets[1].glbPath))).toBe(true);
    expect(ncApiCallCount).toBe(2);
    expect(studioCrossCheckCount).toBe(0);

    const firstSpec = VARCO3D_WEBTOON_WORLDBUILD_MANIFEST[0]!;
    const glbBytes = synthesizeDeterministicGlb(firstSpec);
    expect(glbBytes.readUInt32LE(0)).toBe(0x46546c67); // 'glTF'
    expect(glbBytes.readUInt32LE(4)).toBe(2);
    expect(glbBytes.readUInt32LE(8)).toBe(glbBytes.byteLength);
  });

  it("공급자·실행 확인을 명시하지 않거나 dry-run을 지정하면 사진과 유료 요청을 보내지 않는다", async () => {
    const dir = createTempDir();
    writeFileSync(join(dir, "hero.png"), png);
    let calls = 0;
    const deps = {
      env: { VARCO_3D_API_KEY: "fixture" }, cwd: dir, repoRoot: dir, homeDir: dir,
      fetchImpl: async () => { calls += 1; return Response.json({}); },
    };
    await expect(executeVarco3dCli(["generate", "--image", "hero.png", "--confirm"], deps)).rejects.toThrow(/--provider/u);
    await expect(executeVarco3dCli(["batch-worldbuild", "--confirm"], deps)).rejects.toThrow(/--provider/u);
    const noReferences = await executeVarco3dCli(["batch-worldbuild", "--provider", "studio", "--confirm", "--limit", "1"], deps);
    expect(noReferences.exitCode).toBe(1);
    expect(noReferences.output).toMatchObject({ readyCount: 0, missingAssetIds: [VARCO3D_WEBTOON_WORLDBUILD_MANIFEST[0]!.id] });
    await expect(executeVarco3dCli(["batch-worldbuild", "--provider", "studio", "--limit", "x", "--confirm"], deps))
      .rejects.toThrow(/--limit/u);
    for (const args of [
      ["generate", "--image", "hero.png", "--confirm", "--dry-run"],
      ["mv-generate", "--front", "hero.png", "--back", "hero.png"],
      ["download-glb", "task", "--output", "sample.glb"],
      ["download-glb", "task", "--output", "sample.glb", "--dry-run", "--confirm"],
      ["batch-worldbuild", "--dry-run", "--confirm"],
    ]) {
      const result = await executeVarco3dCli([...args, "--provider", "studio"], deps);
      expect(result.output.dryRun).toBe(true);
    }
    const large = await executeVarco3dCli(["generate", "--provider", "studio", "--image", "hero.png", "--polygon-count", "3000000"], deps);
    expect(large.output.warning).toContain("200만");
    await expect(executeVarco3dCli(["status", "task", "--provider", "nc-openapi"], deps)).rejects.toThrow(/NC_OPENAPI_KEY/u);
    await expect(executeVarco3dCli(["status", "task", "--provider", "studio"], {
      ...deps, env: { NC_OPENAPI_KEY: "other-fixture" },
    })).rejects.toThrow(/VARCO_3D_API_KEY/u);
    expect(calls).toBe(0);
    expect(existsSync(join(dir, "sample.glb"))).toBe(false);
  });

  it("Studio에서 왼쪽을 생략해도 오른쪽을 유지하고 개인 작업 공간의 옵션과 원시 사진을 전송한다", async () => {
    const dir = createTempDir();
    const sides = ["front", "back", "right"];
    const paths = sides.map((_, index) => `/api/objects/${String(index).repeat(32)}.webp`);
    sides.forEach((side, index) => writeFileSync(join(dir, `${side}.webp`), webp[index]!));
    const args = sides.flatMap((side) => [`--${side}`, `${side}.webp`]);
    const requests: string[] = [];
    const result = await executeVarco3dCli([
      "mv-generate", "--provider", "studio", ...args, "--face-type", "quad", "--polygon-count", "20000",
      "--texture-size", "2048", "--pbr", "--t-pose", "--confirm",
    ], {
      cwd: dir, repoRoot: dir, homeDir: dir, env: { VARCO_3D_API_KEY: "studio-fixture" },
      fetchImpl: async (url, init) => {
        requests.push(String(url));
        expect(init?.method).toBe("POST");
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer studio-fixture");
        if (requests.length <= 3) {
          expect(init?.body).toEqual(new Uint8Array(webp[requests.length - 1]!));
          return Response.json({ url: `https://3d.varco.ai${paths[requests.length - 1]}` });
        }
        expect(JSON.parse(String(init?.body))).toEqual({
          workspace: "personal", images: { front: paths[0], back: paths[1], right: paths[2] },
          topology: "quad", polygonCount: 20_000, textureSize: 2048,
          usePbrTexture: true, useTPoseEdit: true, skipBackgroundRemoval: false,
        });
        return Response.json({ id: "model", status: "PENDING", token: "hidden" });
      },
    });
    expect(requests).toEqual([
      ...sides.map(() => `${VARCO3D_DEFAULT_API_BASE}/uploads`),
      `${VARCO3D_DEFAULT_API_BASE}/tasks/generate-textured-mesh`,
    ]);
    expect(result.output).toEqual({ id: "model", status: "PENDING", statusCode: 200 });
  });

  it("외부 업로드 주소를 거부하고 Studio 인증 확인은 계정 내용을 출력하지 않는다", async () => {
    const dir = createTempDir();
    writeFileSync(join(dir, "hero.webp"), webp[0]!);
    const urls: string[] = [];
    const deps = {
      cwd: dir, repoRoot: dir, homeDir: dir, env: { VARCO_3D_API_KEY: "fixture" },
      fetchImpl: async (input: RequestInfo | URL) => {
        urls.push(String(input));
        return String(input).endsWith("/me")
          ? Response.json({ id: "author", email: "private" })
          : Response.json({ url: `https://external.example.com/api/objects/${"a".repeat(32)}.png` });
      },
    };
    const auth = await executeVarco3dCli(["auth-check", "--provider", "studio"], deps);
    expect(auth.output.authenticated).toBe(true);
    expect(JSON.stringify(auth.output)).not.toContain("private");
    await expect(executeVarco3dCli(["generate", "--image", "hero.webp", "--provider", "studio", "--confirm"], deps))
      .rejects.toThrow(/저장 경로/u);
    expect(urls).toEqual([`${VARCO3D_DEFAULT_API_BASE}/me`, `${VARCO3D_DEFAULT_API_BASE}/uploads`]);
  });

  it.each(["IN_PROGRESS", "CANCELLED", "DELETED", "FAILED"])("Studio %s 작업에 내보내기 한도를 쓰지 않는다", async (status) => {
    const dir = createTempDir();
    let calls = 0;
    const result = await executeVarco3dCli([
      "download-glb", "model", "--provider", "studio", "--output", "scene.glb", "--confirm",
    ], {
      cwd: dir, repoRoot: dir, homeDir: dir, env: { VARCO_3D_API_KEY: "fixture" },
      fetchImpl: async () => {
        calls += 1;
        return Response.json({ id: "model", status, model_url: "https://example.com/not-ready.glb" });
      },
    });
    expect(result.exitCode).toBe(1);
    expect(calls).toBe(1);
    expect(existsSync(join(dir, "scene.glb"))).toBe(false);
  });

  it.each(["private", "loop", "task", "truncated", "large", "gzip"])("Studio 모델 내보내기 %s 응답에서 원고 파일을 보호한다", async (kind) => {
    const dir = createTempDir();
    const data = new Uint8Array(synthesizeDeterministicGlb(VARCO3D_WEBTOON_WORLDBUILD_MANIFEST[0]!));
    const output = join(dir, "model.glb");
    let calls = 0;
    const run = () => executeVarco3dCli([
      "download-glb", "model", "--provider", "studio", "--output", output, "--confirm",
    ], {
      cwd: dir, repoRoot: dir, homeDir: dir, env: { VARCO_3D_API_KEY: "fixture" },
      fetchImpl: async () => {
        if (++calls === 1) return Response.json({ id: "model", status: "COMPLETED" });
        if (kind === "gzip") return new Response(data, { headers: { "content-encoding": "gzip" } });
        if (kind === "large") return new Response(data, { headers: { "content-length": String(100 * 1024 * 1024 + 1) } });
        if (kind === "truncated") return new Response(data.slice(0, -1));
        const location = kind === "task" ? VARCO3D_DEFAULT_API_BASE + "/tasks/model/model"
          : kind === "private" ? "https://127.0.0.1/model.glb" : "https://cdn.example.com/model.glb";
        return new Response(null, { status: 302, headers: { location } });
      },
    });
    if (kind === "gzip") {
      expect((await run()).exitCode).toBe(0);
      expect(new Uint8Array(readFileSync(output))).toEqual(data);
      await expect(run()).rejects.toThrow(/기존 파일/u);
    } else {
      await expect(run()).rejects.toThrow();
      expect(existsSync(output)).toBe(false);
    }
    expect(calls).toBe(kind === "loop" ? 3 : 2);
  });

  it("Studio 배치 제출 후 포인트 부족 시 다른 공급자나 로컬 합성으로 자동 전환하지 않는다", async () => {
    const dir = createTempDir();
    const refs = referenceFolder(dir, 3);
    let uploads = 0;
    const calls: string[] = [];
    const run = () => executeVarco3dCli([
      "batch-worldbuild", "--provider", "studio", "--reference-dir", refs, "--output-dir", dir, "--limit", "3", "--confirm",
    ], {
      cwd: dir, repoRoot: dir, homeDir: dir, env: { VARCO_3D_API_KEY: "fixture" },
      fetchImpl: async (url, init) => {
        calls.push(String(url));
        if (String(url).endsWith("/uploads")) {
          expect(init?.body).toEqual(new Uint8Array(png));
          uploads += 1;
          return Response.json({ url: `/api/objects/${"a".repeat(32)}.png` });
        }
        expect(JSON.parse(String(init?.body))).toMatchObject({ topology: "quad", polygonCount: 100_000 });
        return uploads === 1 ? Response.json({ id: "model", status: "PENDING" })
          : Response.json({ error: { code: "INSUFFICIENT_POINT", message: "private" } }, { status: 400 });
      },
    });
    const result = await run();
    expect(result.exitCode).toBe(1);
    expect(result.output).toMatchObject({
      apiSubmittedCount: 1, fallbackSynthesizedCount: 0, creditsExhausted: true,
      assets: [{ taskUuid: "model", glbPath: null }, { status: "credits-exhausted", glbPath: null }],
    });
    expect(JSON.stringify(result.output)).not.toContain("private");
    expect(existsSync(join(dir, "local-preview"))).toBe(false);
    await expect(run()).rejects.toThrow(/기존 배치/u);
    expect(calls).toHaveLength(4);
    expect(calls.every((url) => url.startsWith(VARCO3D_DEFAULT_API_BASE))).toBe(true);
  });

  it.each(["누락", "형식", "방향", "중복", "초과"])("뒤 에셋의 %s도 배치 첫 제출 전에 차단하고 경로를 출력하지 않는다", async (issue) => {
    const dir = createTempDir();
    const refs = referenceFolder(dir, 1);
    const id = VARCO3D_WEBTOON_WORLDBUILD_MANIFEST[1]!.id;
    const path = join(refs, `${id}.front.png`);
    if (issue !== "누락") writeFileSync(path, issue === "형식" ? webp[0]! : png);
    if (issue === "방향") writeFileSync(join(refs, `${id}.right.webp`), webp[1]!);
    if (issue === "중복") writeFileSync(join(refs, `${id}.front.webp`), webp[1]!);
    if (issue === "초과") truncateSync(path, 10_000_001);
    let calls = 0;
    const run = (flag: string) => executeVarco3dCli([
      "batch-worldbuild", "--provider", "studio", "--reference-dir", refs, "--limit", "2", flag,
      "--allow-local-fallback", "--output-dir", "preview",
    ], {
      cwd: dir, repoRoot: dir, homeDir: dir, env: { VARCO_3D_API_KEY: "private" },
      fetchImpl: async () => { calls += 1; return Response.json({}); },
    });
    const dry = await run("--dry-run");
    expect(dry.output.readyCount).toBe(1);
    expect(dry.output[issue === "누락" ? "missingAssetIds" : "invalidAssetIds"]).toEqual([id]);
    expect(JSON.stringify(dry.output)).not.toMatch(/private|front\.webp|\.front\.png|varco3d-cli-test/u);
    expect((await run("--confirm")).exitCode).toBe(1);
    expect(calls).toBe(0);
    expect(existsSync(join(dir, "preview"))).toBe(false);
  });

  it("배치 사진을 먼저 고정해 이후 원고가 바뀌어도 검증한 원본만 정확한 방향에 전송한다", async () => {
    const dir = createTempDir();
    const refs = referenceFolder(dir, 2);
    const [first, second] = VARCO3D_WEBTOON_WORLDBUILD_MANIFEST;
    const next = join(refs, `${second!.id}.front.png`);
    for (const [i, view] of ["right", "back"].entries()) writeFileSync(join(refs, `${first!.id}.${view}.webp`), webp[i]!);
    const uploads: BodyInit[] = [];
    const models: string[][] = [];
    const result = await executeVarco3dCli([
      "batch-worldbuild", "--provider", "studio", "--reference-dir", refs, "--limit", "2", "--confirm",
    ], {
      cwd: dir, repoRoot: dir, homeDir: dir, env: { VARCO_3D_API_KEY: "fixture" },
      fetchImpl: async (url, init) => {
        if (String(url).endsWith("/uploads")) {
          uploads.push(init!.body!);
          if (uploads.length === 1) writeFileSync(next, "편집 중인 원고");
          return Response.json({ url: `/api/objects/${"a".repeat(32)}.png` });
        }
        models.push(Object.keys(JSON.parse(String(init?.body)).images));
        return Response.json({ id: `model-${models.length}`, status: "PENDING" });
      },
    });
    expect(result.exitCode).toBe(0);
    expect(uploads).toEqual([png, webp[1]!, webp[0]!, png].map((item) => new Uint8Array(item)));
    expect(models).toEqual([["front", "back", "right"], ["front"]]);
    expect(readFileSync(next, "utf8")).toBe("편집 중인 원고");
  });

  it("저장 경로가 같은 모델을 두 창에서 내려받아도 내보내기는 한 번만 요청한다", async () => {
    const dir = createTempDir();
    const data = new Uint8Array(synthesizeDeterministicGlb(VARCO3D_WEBTOON_WORLDBUILD_MANIFEST[0]!));
    const output = join(dir, "window.glb");
    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    let exports = 0;
    const run = () => executeVarco3dCli([
      "download-glb", "model", "--provider", "studio", "--output", output, "--confirm",
    ], {
      cwd: dir, repoRoot: dir, homeDir: dir, env: { VARCO_3D_API_KEY: "fixture" },
      fetchImpl: async (url) => {
        if (String(url).endsWith("/tasks/model")) return Response.json({ id: "model", status: "COMPLETED" });
        exports++;
        started.resolve();
        await finish.promise;
        return new Response(data);
      },
    });
    const first = run();
    await started.promise;
    try {
      expect(existsSync(output)).toBe(false);
      await expect(run()).rejects.toThrow(/같은 경로/u);
    } finally {
      finish.resolve();
    }
    expect((await first).exitCode).toBe(0);
    expect(exports).toBe(1);
    expect(new Uint8Array(readFileSync(output))).toEqual(data);
    expect(existsSync(output + ".pending")).toBe(false);
  });

  it("내려받는 동안 원래 경로가 사용되면 기존 파일과 받은 원본을 모두 보호하고 오프라인에서 복구한다", async () => {
    const dir = createTempDir();
    const data = new Uint8Array(synthesizeDeterministicGlb(VARCO3D_WEBTOON_WORLDBUILD_MANIFEST[0]!));
    const output = join(dir, "desk.glb"), pending = output + ".pending", recovered = join(dir, "table.glb");
    let requests = 0;
    const run = (argv: string[]) => executeVarco3dCli(argv, {
      cwd: dir, repoRoot: dir, homeDir: dir, env: { VARCO_3D_API_KEY: "fixture" },
      fetchImpl: async () => {
        if (++requests === 1) return Response.json({ id: "desk", status: "COMPLETED" });
        writeFileSync(output, "먼저 저장한 원고");
        return new Response(data);
      },
    });
    await expect(run(["download-glb", "desk", "--provider", "studio", "--output", output, "--confirm"]))
      .rejects.toThrow(/recover-glb/u);
    expect(readFileSync(output, "utf8")).toBe("먼저 저장한 원고");
    expect(new Uint8Array(readFileSync(pending))).toEqual(data);
    const recover = ["recover-glb", pending, "--output", recovered];
    expect((await run([...recover, "--dry-run"])).exitCode).toBe(0);
    expect(existsSync(recovered)).toBe(false);
    expect((await run(recover)).exitCode).toBe(0);
    expect(new Uint8Array(readFileSync(recovered))).toEqual(data);
    await expect(run(recover)).rejects.toThrow(/기존 파일/u);
    expect(new Uint8Array(readFileSync(pending))).toEqual(data);
    truncateSync(pending, data.byteLength - 1);
    await expect(run(["recover-glb", pending, "--output", join(dir, "short.glb")])).rejects.toThrow(/손상/u);
    expect(requests).toBe(2);
  });

  it("배치 접수 도중 다른 실행을 막고 다음 제출 전에 응답으로 받은 작업 번호를 남긴다", async () => {
    const dir = createTempDir();
    const refs = referenceFolder(dir, 2);
    const out = join(dir, "scenes");
    const pending = join(out, "worldbuild-pending.jsonl");
    const second = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    let uploads = 0;
    let submissions = 0;
    const run = () => executeVarco3dCli([
      "batch-worldbuild", "--provider", "studio", "--reference-dir", refs, "--output-dir", out, "--limit", "2", "--confirm",
    ], {
      cwd: dir, repoRoot: dir, homeDir: dir, env: { VARCO_3D_API_KEY: "fixture" },
      fetchImpl: async (url) => {
        if (String(url).endsWith("/uploads")) {
          if (++uploads === 2) {
            second.resolve();
            await finish.promise;
          }
          return Response.json({ url: "/api/objects/" + "a".repeat(32) + ".png" });
        }
        return Response.json({ id: "model-" + ++submissions, status: "PENDING" });
      },
    });
    const first = run();
    await second.promise;
    try {
      const progress = readFileSync(pending, "utf8");
      expect(progress).toContain('"taskUuid":"model-1"');
      expect(progress).not.toMatch(/objects|fixture|https|\.png/u);
      await expect(run()).rejects.toThrow(/배치 파일/u);
      expect(uploads).toBe(2);
      expect(submissions).toBe(1);
    } finally {
      finish.resolve();
    }
    expect((await first).exitCode).toBe(0);
    expect(submissions).toBe(2);
    expect(existsSync(pending)).toBe(false);
    expect(readFileSync(join(out, "worldbuild-manifest.json"), "utf8")).toContain("model-2");
  });
});
