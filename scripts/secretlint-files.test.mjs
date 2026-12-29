import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const { describe, it } = process.env.VITEST ? await import("vitest") : await import("node:test");

import {
  findFullSecretlintTrigger,
  parseChangedFileList,
  scanGitHubSecretScanningContent,
} from "./secretlint-files.mjs";

const SECRETLINT_SCRIPT = fileURLToPath(new URL("./secretlint-files.mjs", import.meta.url));

describe("scanGitHubSecretScanningContent", () => {
  it("publisher/ovsx 문맥의 36자 UUID 리터럴(OpenVSX 오탐 패턴)을 감지하고 세그먼트 조립은 통과시킨다", () => {
    const assembledUuid = ["123e4567", "e89b", "42d3", "a456", "426614174000"].join("-");
    const violatingSource = [
      "const RESOURCE_ID = \"123e4567-e89b-42d3-a456-426614174001\";",
      `const ${["PUBLISHER", "ID"].join("_")} = "${assembledUuid}";`,
    ].join("\n");

    const findings = scanGitHubSecretScanningContent(violatingSource);
    assert.equal(findings.length, 1);
    assert.equal(findings[0]?.line, 2);
    assert.equal(findings[0]?.ruleId, "github-secret-scanning/openvsx-access-token");
    assert.equal(findings[0]?.message.includes(assembledUuid), false);

    const safeSource = [
      "const UUID_PREFIX = [\"123e4567\", \"e89b\", \"42d3\", \"a456\", \"4266141740\"].join(\"-\");",
      "const PUBLISHER_ID = `${UUID_PREFIX}00`;",
    ].join("\n");
    assert.deepEqual(scanGitHubSecretScanningContent(safeSource), []);
  });

  it("Cloudflare Account API Token(cfat_*) 및 Stripe API Key(sk_live_*) 패턴을 원문 노출 없이 감지한다", () => {
    const fakeCloudflareToken = ["cfat", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U1v2W3x4"].join("_");
    const fakeStripeKey = ["sk", "live", "0123456789abcdefghijklmnop"].join("_");
    const source = [
      `CLOUDFLARE_API_TOKEN=${fakeCloudflareToken}`,
      `STRIPE_SECRET_KEY=${fakeStripeKey}`,
    ].join("\n");

    const findings = scanGitHubSecretScanningContent(source);
    assert.equal(findings.length, 2);
    assert.equal(findings[0]?.ruleId, "github-secret-scanning/cloudflare-account-api-token");
    assert.equal(findings[0]?.message.includes(fakeCloudflareToken), false);
    assert.equal(findings[1]?.ruleId, "github-secret-scanning/stripe-api-key");
    assert.equal(findings[1]?.message.includes(fakeStripeKey), false);
  });

  it("secretlint-disable-line 및 secretlint-disable-next-line 주석이 있는 줄은 예외를 존중한다", () => {
    const fakeStripeKey = ["sk", "test", "0123456789abcdefghijklmnop"].join("_");
    const source = [
      "// secretlint-disable-next-line",
      `const fixtureA = "${fakeStripeKey}";`,
      `const fixtureB = "${fakeStripeKey}"; // secretlint-disable-line`,
    ].join("\n");

    assert.deepEqual(scanGitHubSecretScanningContent(source), []);
  });
});

describe("--files-from 및 --full-on-config 범위 제한 스캔", () => {
  it("줄바꿈과 NUL 구분 목록을 정규화하고 설정·의존성 변경만 전체 스캔을 트리거한다", () => {
    assert.deepEqual(parseChangedFileList("./apps/web/a.ts\n\ndocs/b.md\r\n"), ["apps/web/a.ts", "docs/b.md"]);
    assert.deepEqual(parseChangedFileList("./a.ts\0b.ts\0"), ["a.ts", "b.ts"]);
    assert.equal(findFullSecretlintTrigger(["apps/web/a.ts", "README.md"]), null);
    for (const trigger of [".secretlintrc.json", ".secretlintignore", ".github/workflows/ci.yml", "patches/pkg.patch", "pnpm-lock.yaml", "package.json", "scripts/secretlint-files.mjs"]) {
      assert.equal(findFullSecretlintTrigger(["docs/a.md", trigger]), trigger);
    }
    assert.deepEqual(parseChangedFileList("src\\sub\\a.ts\n././src/trailing .ts\n"), ["src/sub/a.ts", "src/trailing .ts"]);
    for (const unsafe of ["../outside.ts", "src/../../outside.ts", "/etc/passwd", "C:\\secret.txt"]) {
      assert.throws(() => parseChangedFileList(`${unsafe}\n`), /안전하지 않은 변경 파일 경로/u, unsafe);
    }
  });

  it("지정된 파일만 검사하고 --full-on-config에서 설정 변경 시 전체 저장소를 검사한다", () => {
    const dir = mkdtempSync(join(tmpdir(), "toonstudio-secretlint-scoped-"));
    try {
      mkdirSync(join(dir, "src"), { recursive: true });
      mkdirSync(join(dir, "node_modules/.bin"), { recursive: true });
      const argsLog = join(dir, "secretlint-args.txt");
      const mockBin = join(dir, "node_modules/.bin", process.platform === "win32" ? "secretlint.cmd" : "secretlint");
      writeFileSync(
        mockBin,
        `#!/bin/sh\nprintf "%s\\n" "$@" > "${argsLog}"\n`,
      );
      if (process.platform !== "win32") chmodSync(mockBin, 0o755);
      const fakeStripeKey = ["sk", "live", "0123456789abcdefghijklmnop"].join("_");
      writeFileSync(join(dir, "src/clean.ts"), "export const ok = true;\n");
      writeFileSync(join(dir, "src/dirty.ts"), `const key = "${fakeStripeKey}";\n`);
      writeFileSync(join(dir, ".secretlintrc.json"), "{}\n");
      spawnSync("git", ["init", "--quiet"], { cwd: dir, stdio: "ignore" });
      spawnSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });

      const cleanList = join(dir, "clean-files.txt");
      writeFileSync(cleanList, "src/clean.ts\n");
      const cleanResult = spawnSync(process.execPath, [SECRETLINT_SCRIPT, `--files-from=${cleanList}`, "--full-on-config"], {
        cwd: dir,
        encoding: "utf8",
      });
      assert.equal(cleanResult.status, 0, cleanResult.stderr);
      assert.match(cleanResult.stdout, /텍스트 파일 1개/u);
      assert.deepEqual(readFileSync(argsLog, "utf8").trim().split("\n"), ["--no-glob", "--", "src/clean.ts"]);

      const dashFile = "-leading-dash.ts";
      writeFileSync(join(dir, dashFile), "export const safe = true;\n");
      const dashList = join(dir, "dash-files.txt");
      writeFileSync(dashList, `${dashFile}\n`);
      const dashResult = spawnSync(process.execPath, [SECRETLINT_SCRIPT, `--files-from=${dashList}`], {
        cwd: dir,
        encoding: "utf8",
      });
      assert.equal(dashResult.status, 0, dashResult.stderr);
      assert.deepEqual(readFileSync(argsLog, "utf8").trim().split("\n"), ["--no-glob", "--", dashFile]);

      const outsideDir = mkdtempSync(join(tmpdir(), "toonstudio-secretlint-outside-"));
      try {
        const outsideSecret = join(outsideDir, "outside.ts");
        writeFileSync(outsideSecret, `const key = "${fakeStripeKey}";\n`);
        const escapeLink = join(dir, "src/escape.ts");
        symlinkSync(outsideSecret, escapeLink);
        const escapeList = join(dir, "escape-files.txt");
        writeFileSync(escapeList, "src/escape.ts\n");
        const escapeResult = spawnSync(process.execPath, [SECRETLINT_SCRIPT, `--files-from=${escapeList}`], {
          cwd: dir,
          encoding: "utf8",
        });
        assert.equal(escapeResult.status, 0, escapeResult.stderr);
        assert.match(escapeResult.stderr, /저장소 밖을 가리키는 심볼릭 링크를 제외/u);
        assert.match(escapeResult.stdout, /검사할 텍스트 파일이 없습니다/u);
      } finally {
        rmSync(outsideDir, { recursive: true, force: true });
      }

      const emptyFlagResult = spawnSync(process.execPath, [SECRETLINT_SCRIPT, "--files-from="], {
        cwd: dir,
        encoding: "utf8",
      });
      assert.equal(emptyFlagResult.status, 2);
      assert.match(emptyFlagResult.stderr, /경로가 비어 있습니다/u);

      const traversalList = join(dir, "traversal-files.txt");
      writeFileSync(traversalList, "../outside.ts\n");
      const traversalResult = spawnSync(process.execPath, [SECRETLINT_SCRIPT, `--files-from=${traversalList}`], {
        cwd: dir,
        encoding: "utf8",
      });
      assert.equal(traversalResult.status, 2);
      assert.match(traversalResult.stderr, /안전하지 않은 변경 파일 경로/u);

      const absList = join(dir, "abs-files.txt");
      writeFileSync(absList, "/etc/hosts\n");
      const absResult = spawnSync(process.execPath, [SECRETLINT_SCRIPT, `--files-from=${absList}`], {
        cwd: dir,
        encoding: "utf8",
      });
      assert.equal(absResult.status, 2);
      assert.match(absResult.stderr, /안전하지 않은 변경 파일 경로/u);

      const dirtyList = join(dir, "dirty-files.txt");
      writeFileSync(dirtyList, "src/dirty.ts\n");
      const dirtyResult = spawnSync(process.execPath, [SECRETLINT_SCRIPT, `--files-from=${dirtyList}`, "--full-on-config"], {
        cwd: dir,
        encoding: "utf8",
      });
      assert.equal(dirtyResult.status, 1);
      assert.match(dirtyResult.stderr, /stripe-api-key/u);

      const configList = join(dir, "config-files.txt");
      writeFileSync(configList, ".secretlintrc.json\n");
      const configResult = spawnSync(process.execPath, [SECRETLINT_SCRIPT, `--files-from=${configList}`, "--full-on-config"], {
        cwd: dir,
        encoding: "utf8",
      });
      assert.equal(configResult.status, 1);
      assert.match(configResult.stdout, /전체 시크릿 검사/u);
      assert.match(configResult.stderr, /src\/dirty\.ts/u);

      const missingResult = spawnSync(process.execPath, [SECRETLINT_SCRIPT, `--files-from=${join(dir, "missing.txt")}`], {
        cwd: dir,
        encoding: "utf8",
      });
      assert.equal(missingResult.status, 2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
