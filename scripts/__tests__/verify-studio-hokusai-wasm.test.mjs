import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  readFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  HOKUSAI_INTEGRITY_MANIFEST_PATH,
  HOKUSAI_PACKAGE_DIRECTORY,
  HOKUSAI_PKG_DIRECTORY,
  HOKUSAI_RELEASE_TOOLCHAIN,
} from "../studio-hokusai-wasm-release-contract.mjs";
import {
  assertSafeHokusaiWasmBinary,
  createHokusaiReleaseBuildEnvironment,
  renderIntegrityManifest,
  resolvePinnedToolchain,
  verifyCheckedInHokusaiArtifacts,
} from "../verify-studio-hokusai-wasm.mjs";

const temporaryDirectories = [];
const PACKAGE_FILES = [
  "INTEGRITY.sha256",
  "LICENSE-APACHE",
  "LICENSE-MIT",
  "LICENSE-UNICODE",
  "README.md",
  "package.json",
  "studio_hokusai_wasm.d.ts",
  "studio_hokusai_wasm.js",
  "studio_hokusai_wasm_bg.wasm",
  "studio_hokusai_wasm_bg.wasm.d.ts",
];

function copyCheckedPackage(pkgDirectory) {
  mkdirSync(pkgDirectory);
  for (const name of PACKAGE_FILES) {
    copyFileSync(join(HOKUSAI_PKG_DIRECTORY, name), join(pkgDirectory, name));
  }
}

function encodeSingleByteCustomSection(text) {
  const encoded = Buffer.from(text);
  const payloadLength = encoded.length + 2;
  if (payloadLength >= 128) {
    throw new Error("Test custom section must fit in one-byte LEB128.");
  }
  return Buffer.concat([
    Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]),
    Buffer.from([0x00, payloadLength, 0x01, 0x78]),
    encoded,
  ]);
}

function createToolchainProxyRunner({
  selectedToolchain,
  mismatchedTool,
  mismatchedVersion = "0.0.0",
} = {}) {
  const calls = [];
  const runCommand = (executable, args, options) => {
    calls.push({ executable, args, options });
    if (executable === "which" || executable === "where.exe") {
      return { status: 0, stdout: `${join("/toolchain/bin", args[0])}\n` };
    }
    // proxy의 기본 버전은 계약과 다르며, 명시한 선택값을 전달한 자식 프로세스만 통과한다.
    return spawnSync(process.execPath, [
      "-e",
      `const [tool, selectedToolchain, mismatchedTool, mismatchedVersion] = process.argv.slice(1);
       const versions = ${JSON.stringify(HOKUSAI_RELEASE_TOOLCHAIN)};
       const key = tool === "wasm-pack" ? "wasmPack" : tool;
       const version = process.env.RUSTUP_TOOLCHAIN === selectedToolchain
         && tool !== mismatchedTool ? versions[key] : mismatchedVersion;
       process.stdout.write(tool + " " + version + "\\n");`,
      basename(executable).replace(/\.exe$/u, ""),
      selectedToolchain ?? HOKUSAI_RELEASE_TOOLCHAIN.rustc,
      mismatchedTool ?? "",
      mismatchedVersion,
    ], options);
  };
  return { calls, runCommand };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("Studio Hokusai WASM checked-in artifact gate", () => {
  it("binds source inputs and generated outputs to a pinned toolchain manifest", () => {
    const result = verifyCheckedInHokusaiArtifacts();
    const manifest = renderIntegrityManifest();

    expect(result.wasmBytes).toBeGreaterThan(1_000);
    expect(manifest).toContain("# rustc 1.98.0");
    expect(manifest).toContain("# cargo 1.98.0");
    expect(manifest).toContain("# wasm-pack 0.15.0");
    expect(manifest).toContain("# wasm-bindgen 0.2.123");
    expect(manifest).toContain("source/Cargo.lock");
    expect(manifest).toContain("source/LICENSE-UNICODE");
    expect(manifest).toContain("pkg/LICENSE-UNICODE");
    expect(manifest).toContain("pkg/studio_hokusai_wasm_bg.wasm");
    // 매니페스트는 크레이트 소스와 그 산출물만 봉인한다. 예전에는 루트 package.json 과
    // 릴리스 스크립트까지 policy/ 레코드로 묶어서, 스크립트 이름 하나만 바꿔도 아무 상관 없는
    // 공급망 증명이 무효가 되고 수리하려면 핀 고정 툴체인 전체 재빌드가 필요했다.
    // 의존성 목록은 audit:licenses 가 매 실행마다 package.json + 락파일에서 다시 도출한다.
    expect(manifest).not.toContain("policy/");
  });

  it("rejects a modified checked-in package artifact", () => {
    const directory = mkdtempSync(
      join(tmpdir(), "toonstudio-hokusai-integrity-test-"),
    );
    temporaryDirectories.push(directory);
    const pkgDirectory = join(directory, "pkg");
    copyCheckedPackage(pkgDirectory);
    appendFileSync(
      join(pkgDirectory, "studio_hokusai_wasm.js"),
      "\n// unexpected mutation\n",
      "utf8",
    );

    expect(() =>
      verifyCheckedInHokusaiArtifacts({
        packageDirectory: HOKUSAI_PACKAGE_DIRECTORY,
        pkgDirectory,
        integrityManifestPath: join(
          pkgDirectory,
          basename(HOKUSAI_INTEGRITY_MANIFEST_PATH),
        ),
      }),
    ).toThrow("do not match INTEGRITY.sha256");
  });

  it("rejects unreviewed nested package entries before sealing", () => {
    const directory = mkdtempSync(
      join(tmpdir(), "toonstudio-hokusai-file-set-test-"),
    );
    temporaryDirectories.push(directory);
    const pkgDirectory = join(directory, "pkg");
    copyCheckedPackage(pkgDirectory);
    mkdirSync(join(pkgDirectory, "snippets"));

    expect(() =>
      verifyCheckedInHokusaiArtifacts({
        packageDirectory: HOKUSAI_PACKAGE_DIRECTORY,
        pkgDirectory,
        integrityManifestPath: join(
          pkgDirectory,
          basename(HOKUSAI_INTEGRITY_MANIFEST_PATH),
        ),
      }),
    ).toThrow("only reviewed top-level regular files");
  });

  it("rejects a valid WASM module that exposes a local build path", () => {
    const directory = mkdtempSync(
      join(tmpdir(), "toonstudio-hokusai-path-test-"),
    );
    temporaryDirectories.push(directory);
    const wasmPath = join(directory, "path-leak.wasm");
    writeFileSync(
      wasmPath,
      encodeSingleByteCustomSection("/Users/example/private/source.rs"),
    );

    expect(() => assertSafeHokusaiWasmBinary(wasmPath)).toThrow(
      "contains a forbidden local build path marker",
    );
  });

  it("keeps the pinned rebuild source outside the checked-in pkg directory", async () => {
    const buildDirectory = mkdtempSync(
      join(tmpdir(), "toonstudio-hokusai-isolation-test-"),
    );
    temporaryDirectories.push(buildDirectory);
    const before = readFileSync(
      join(HOKUSAI_PKG_DIRECTORY, "studio_hokusai_wasm_bg.wasm"),
    );

    const module = await import("../verify-studio-hokusai-wasm.mjs");
    const sourceDirectory = module.copyHokusaiSourceToBuildDirectory(buildDirectory);

    expect(sourceDirectory.startsWith(buildDirectory)).toBe(true);
    expect(readFileSync(join(sourceDirectory, "src/lib.rs"), "utf8")).toBe(
      readFileSync(join(HOKUSAI_PACKAGE_DIRECTORY, "src/lib.rs"), "utf8"),
    );
    expect(() => readFileSync(join(sourceDirectory, "pkg/studio_hokusai_wasm_bg.wasm"))).toThrow();
    expect(
      readFileSync(join(HOKUSAI_PKG_DIRECTORY, "studio_hokusai_wasm_bg.wasm")),
    ).toEqual(before);
  });

  it("builds from an allowlisted, offline and path-remapped environment", () => {
    const buildDirectory = mkdtempSync(
      join(tmpdir(), "toonstudio-hokusai-env-test-"),
    );
    temporaryDirectories.push(buildDirectory);
    const environment = createHokusaiReleaseBuildEnvironment({
      buildDirectory,
      cargo: "/toolchain/bin/cargo",
      rustc: "/toolchain/bin/rustc",
      wasmPack: "/tools/bin/wasm-pack",
      sourceEnvironment: {
        HOME: "/home/release-user",
        CARGO_HOME: "/home/release-user/.cargo",
        RUSTUP_HOME: "/home/release-user/.rustup",
        RUSTUP_TOOLCHAIN: "stable",
        RUSTFLAGS: "--cfg unreviewed",
        CARGO_ENCODED_RUSTFLAGS: "--cfg\u001funreviewed",
        SECRET_THAT_MUST_NOT_LEAK: "sensitive",
      },
    });

    expect(environment.SECRET_THAT_MUST_NOT_LEAK).toBeUndefined();
    expect(environment.CARGO_NET_OFFLINE).toBe("true");
    expect(environment.CARGO_INCREMENTAL).toBe("0");
    expect(environment.RUSTC).toBe("/toolchain/bin/rustc");
    expect(environment.RUSTUP_TOOLCHAIN).toBe("stable");
    expect(environment.RUSTFLAGS).toBeUndefined();
    expect(environment.CARGO_ENCODED_RUSTFLAGS).not.toContain("unreviewed");
    expect(environment.CARGO_TARGET_DIR).toBe(join(buildDirectory, "target"));
    expect(environment.TMPDIR).toBe(join(buildDirectory, "tmp"));
    expect(environment.CARGO_ENCODED_RUSTFLAGS).toContain(
      `${buildDirectory}=/toonstudio-build/session`,
    );
    expect(environment.CARGO_ENCODED_RUSTFLAGS).toContain(
      "/home/release-user/.cargo=/toonstudio-build/cargo-home",
    );
    expect(environment.CARGO_ENCODED_RUSTFLAGS).not.toContain(
      "/toonstudio-build/source-",
    );
  });
});

describe("Studio Hokusai WASM release toolchain selection", () => {
  it("keeps the probed toolchain when the build environment and working directory change", () => {
    const buildDirectory = mkdtempSync(
      join(tmpdir(), "toonstudio-hokusai-toolchain-test-"),
    );
    temporaryDirectories.push(buildDirectory);
    const sourceEnvironment = {
      HOME: join(buildDirectory, "release-user"),
      CARGO_HOME: join(buildDirectory, "original-cargo-home"),
      RUSTUP_HOME: join(buildDirectory, "rustup-home"),
      RUSTUP_TOOLCHAIN: "stable",
    };
    const { calls, runCommand } = createToolchainProxyRunner({ selectedToolchain: "stable" });
    const toolchain = resolvePinnedToolchain({ sourceEnvironment, runCommand });
    expect(toolchain.rustupToolchain).toBe("stable");
    for (const { options } of calls) {
      expect(options.env.RUSTUP_TOOLCHAIN).toBe("stable");
      expect(options.env.RUSTUP_HOME).toBe(sourceEnvironment.RUSTUP_HOME);
      expect(options.env.HOME).toBe(sourceEnvironment.HOME);
    }

    const environment = createHokusaiReleaseBuildEnvironment({
      buildDirectory,
      ...toolchain,
      sourceEnvironment: { ...sourceEnvironment, RUSTUP_TOOLCHAIN: "nightly" },
    });
    expect(environment.CARGO_HOME).not.toBe(sourceEnvironment.CARGO_HOME);
    expect(environment.RUSTUP_HOME).toBe(sourceEnvironment.RUSTUP_HOME);
    expect(environment.RUSTUP_TOOLCHAIN).toBe("stable");
    const result = runCommand(toolchain.rustc, ["--version"], {
      cwd: buildDirectory,
      env: environment,
      encoding: "utf8",
    });
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(`rustc ${HOKUSAI_RELEASE_TOOLCHAIN.rustc}`);
  });

  it.each([undefined, "", " \t"])(
    "uses the contract toolchain when RUSTUP_TOOLCHAIN is %j",
    (selection) => {
      const sourceEnvironment = { RUSTUP_TOOLCHAIN: selection };
      const { calls, runCommand } = createToolchainProxyRunner();
      const toolchain = resolvePinnedToolchain({ sourceEnvironment, runCommand });
      expect(toolchain.rustupToolchain).toBe(HOKUSAI_RELEASE_TOOLCHAIN.rustc);
      for (const { options } of calls) {
        expect(options.env.RUSTUP_TOOLCHAIN).toBe(HOKUSAI_RELEASE_TOOLCHAIN.rustc);
        expect(options.env.HOME).toBe(homedir());
        expect(options.env.RUSTUP_HOME).toBe(join(homedir(), ".rustup"));
      }
    },
  );

  it.each(["cargo", "rustc", "wasm-pack"])(
    "rejects a selected toolchain whose %s version differs from the contract",
    (mismatchedTool) => {
      const { runCommand } = createToolchainProxyRunner({
        selectedToolchain: "stable",
        mismatchedTool,
      });
      expect(() => resolvePinnedToolchain({
        sourceEnvironment: { RUSTUP_TOOLCHAIN: "stable" },
        runCommand,
      })).toThrow(`${mismatchedTool} must be`);
    },
  );

  it.each(["1.98.0-nightly", "1.98.0-beta.1"])(
    "rejects a prerelease compiler reporting %s with the same numeric version",
    (mismatchedVersion) => {
      const { runCommand } = createToolchainProxyRunner({
        selectedToolchain: "stable",
        mismatchedTool: "rustc",
        mismatchedVersion,
      });
      expect(() => resolvePinnedToolchain({
        sourceEnvironment: { RUSTUP_TOOLCHAIN: "stable" },
        runCommand,
      })).toThrow(`found ${mismatchedVersion}`);
    },
  );
});
