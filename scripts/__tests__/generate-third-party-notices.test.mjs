import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it, vi } from "vitest";

import {
  EMBEDDED_FIRST_PARTY_PORT_NOTICES,
  OPAQUE_WASM_POLICIES,
  isPackageSupportedByRuntime,
  isRecoverablePnpmLicenseInventoryError,
  main,
  parsePnpmLicenseInventory,
  readEmbeddedFirstPartyPortDocuments,
  readFilesystemLicenseInventory,
  readResolvedLicenseInventory,
  validateLockedNoticeFiles,
  validateOpaqueWasmThirdPartyInventory,
  validateShippedEngineNotices,
  validateVelloThirdPartyInventory,
} from "../generate-third-party-notices.mjs";
import {
  VELLO_ARTIFACT_POLICIES,
  getCanonicalVelloLicenseMetadata,
} from "../generate-third-party-notices-vello.mjs";

const REPOSITORY_ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const SCRIPT_PATH = join(
  REPOSITORY_ROOT,
  "scripts",
  "generate-third-party-notices.mjs",
);
const VELLO_DIRECTORY = join(
  REPOSITORY_ROOT,
  "crates",
  "studio-engine-vello",
);

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

describe("generated third-party notice inventory", () => {
  it("고지 정책에 고정한 Vello 버전을 정본 라이선스로 선택한다", () => {
    const pinned = {
      name: "vello", version: "0.12.1", manifest_path: "/registry/vello-0.12.1/Cargo.toml",
    };
    const metadata = new Map([
      ["vello@0.12.0", { ...pinned, version: "0.12.0" }],
      ["vello@0.12.1", pinned],
      ["vello@0.13.0", { ...pinned, version: "0.13.0" }],
    ]);
    expect(getCanonicalVelloLicenseMetadata(metadata)).toBe(pinned);
    expect(VELLO_ARTIFACT_POLICIES.find(({ id }) => id === "pkg-gpu").requiredPackages)
      .toContain("vello@0.12.1");
  });

  it("정본 Vello 버전이 없으면 다른 설치 버전의 라이선스로 대체하지 않는다", () => {
    for (const entries of [
      [],
      [["vello@0.12.0", { version: "0.12.0" }]],
      [["vello@0.13.0", { version: "0.13.0" }]],
    ]) {
      const metadata = new Map(entries);
      expect(() => getCanonicalVelloLicenseMetadata(metadata))
        .toThrow("vello@0.12.1 정본 라이선스 메타데이터가 없습니다");
    }
  });

  it.each(["--refresh-vello-notices", "--refresh-shipped-engine-notices"])(
    "%s refreshes only the selected scope and still validates every shipped inventory",
    (mode) => {
      const vello = JSON.parse(readFileSync(join(VELLO_DIRECTORY, "THIRD_PARTY_INVENTORY.json"), "utf8"));
      const refreshers = {
        vello: vi.fn(() => vello),
        all: vi.fn(() => ({ vello })),
      };
      const output = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
      try {
        main([mode], refreshers);
        expect(refreshers.vello).toHaveBeenCalledTimes(mode === "--refresh-vello-notices" ? 1 : 0);
        expect(refreshers.all).toHaveBeenCalledTimes(mode === "--refresh-shipped-engine-notices" ? 1 : 0);
        expect(output).toHaveBeenCalledWith(expect.stringContaining("opaque WASM inventories validated"));
      } finally {
        output.mockRestore();
      }
    },
  );

  it("rejects conflicting refresh scopes and read/output modes before writing", () => {
    const refreshers = { vello: vi.fn(), all: vi.fn() };
    for (const argumentsList of [
      ["--refresh-vello-notices", "--check"],
      ["--refresh-vello-notices", "--output", "unused.md"],
      ["--refresh-vello-notices", "--refresh-shipped-engine-notices"],
      ["--refresh-shipped-engine-notices", "--check"],
      ["--refresh-shipped-engine-notices", "--output", "unused.md"],
    ]) {
      expect(() => main(argumentsList, refreshers)).toThrow(/mutually exclusive/u);
    }
    expect(refreshers.vello).not.toHaveBeenCalled();
    expect(refreshers.all).not.toHaveBeenCalled();
  });

  it("only treats pnpm's missing cached package index as recoverable", () => {
    expect(
      isRecoverablePnpmLicenseInventoryError({
        stdout: JSON.stringify({
          error: {
            code: "ERR_PNPM_MISSING_PACKAGE_INDEX_FILE",
            message: "Failed to find package index",
          },
        }),
      }),
    ).toBe(true);
    expect(
      isRecoverablePnpmLicenseInventoryError({
        stderr: "ERR_PNPM_OUTDATED_LOCKFILE",
      }),
    ).toBe(false);
  });

  it("filters incompatible optional packages by os and cpu", () => {
    expect(isPackageSupportedByRuntime({ os: ["win32"], cpu: ["arm64"] })).toBe(false);
    expect(isPackageSupportedByRuntime({ os: [process.platform], cpu: [process.arch] })).toBe(true);
    expect(isPackageSupportedByRuntime({ os: [`!${process.platform}`] })).toBe(false);
    expect(isPackageSupportedByRuntime({})).toBe(true);
  });

  it("falls back only for the exact recoverable pnpm cache error", () => {
    const fallback = readResolvedLicenseInventory({
      runPnpmLicenseList: () => {
        throw Object.assign(new Error("pnpm failed"), {
          stdout: Buffer.from(
            JSON.stringify({
              error: {
                code: "ERR_PNPM_MISSING_PACKAGE_INDEX_FILE",
                message: "missing package index",
              },
            }),
          ),
        });
      },
    });

    expect(fallback.length).toBeGreaterThan(500);
    expect(() =>
      readResolvedLicenseInventory({
        runPnpmLicenseList: () => {
          throw Object.assign(new Error("pnpm failed"), {
            stderr: Buffer.from("ERR_PNPM_OUTDATED_LOCKFILE"),
          });
        },
      }),
    ).toThrow("pnpm failed");
  });

  it.each(
    ["@remotion/player", "remotion"].flatMap((name) =>
      ["4.0.545", "4.0.548", "4.0.549", "4.0.550", "4.0.551"].map((version) => [name, version]),
    ),
  )(
    "검토한 %s %s를 허용하고 미검토 버전·메타데이터는 거부한다",
    (name, version) => {
      const record = {
        name,
        versions: [version],
        paths: [`/virtual/node_modules/${name}`],
      };
      const inventory = parsePnpmLicenseInventory(JSON.stringify({
        "SEE LICENSE IN LICENSE.md": [record],
      }));
      expect(inventory).toEqual([{
        ...record,
        license: "Remotion License",
        author: "",
        homepage: "",
      }]);
      for (const unreviewedVersion of ["4.0.546", "4.0.552"]) {
        expect(() => parsePnpmLicenseInventory(JSON.stringify({
          "SEE LICENSE IN LICENSE.md": [{ ...record, versions: [unreviewedVersion] }],
        }))).toThrow(/Reviewed license metadata changed/u);
      }
      expect(() => parsePnpmLicenseInventory(JSON.stringify({
        MIT: [record],
      }))).toThrow(/Reviewed license metadata changed/u);
    },
  );

  it("rejects unreviewed license expressions from pnpm", () => {
    expect(() =>
      parsePnpmLicenseInventory(
        JSON.stringify({
          Proprietary: [
            {
              name: "unexpected-package",
              versions: ["1.0.0"],
              paths: ["/tmp/unexpected-package"],
            },
          ],
        }),
      ),
    ).toThrow("Unreviewed production license expression");
  });

  it("제거한 Mixbox가 라이선스 라벨을 바꾸어 재유입되어도 거부한다", () => {
    for (const [name, version, license] of [
      ["mixbox", "2.0.0", "CC-BY-NC-4.0"],
      ["mixbox", "2.0.1", "CC-BY-NC-4.0"],
      ["mixbox", "2.0.0", "MIT"],
    ]) {
      expect(() => parsePnpmLicenseInventory(JSON.stringify({
        [license]: [{ name, versions: [version], paths: [`/tmp/${name}`] }],
      }))).toThrow("제거한 Mixbox 패키지를 운영 의존성에 다시 포함할 수 없습니다.");
    }
  });

  it("검토되지 않은 비상업 패키지를 운영 의존성에서 거부한다", () => {
    expect(() => parsePnpmLicenseInventory(JSON.stringify({
      "CC-BY-NC-4.0": [{
        name: "unexpected-nc-package", versions: ["2.0.0"], paths: ["/tmp/unexpected-nc-package"],
      }],
    }))).toThrow("Unreviewed restricted production license package");
  });

  it("keeps the reviewed p5.brush standalone dependency licenses auditable", () => {
    const inventory = parsePnpmLicenseInventory(
      JSON.stringify({
        MIT: [
          {
            name: "p5.brush",
            versions: ["2.2.1"],
            paths: ["/tmp/p5-brush"],
          },
        ],
        "LGPL-2.1": [
          {
            name: "p5",
            versions: ["2.3.1"],
            paths: ["/tmp/p5"],
          },
        ],
        "SGI-B-2.0": [
          {
            name: "libtess",
            versions: ["1.2.2"],
            paths: ["/tmp/libtess"],
          },
        ],
      }),
    );

    expect(inventory.map(({ name, license }) => [name, license])).toEqual([
      ["libtess", "SGI-B-2.0"],
      ["p5", "LGPL-2.1"],
      ["p5.brush", "MIT"],
    ]);
  });

  it("accepts the reviewed dual-license expression used by Hokusai WASM", () => {
    const inventory = parsePnpmLicenseInventory(
      JSON.stringify({
        "MIT OR Apache-2.0": [
          {
            name: "dual-licensed-wasm-provider",
            versions: ["0.3.0"],
            paths: ["/tmp/dual-licensed-wasm-provider"],
          },
        ],
      }),
    );

    expect(inventory[0]).toMatchObject({
      name: "dual-licensed-wasm-provider",
      license: "MIT OR Apache-2.0",
    });
  });

  it("reconstructs a complete reviewed production graph from installed packages", () => {
    const inventory = readFilesystemLicenseInventory();

    expect(inventory.length).toBeGreaterThan(500);
    expect(
      inventory.every(
        (entry) =>
          entry.versions.length > 0
          && entry.paths.length > 0
          && entry.paths.every((path) => existsSync(join(path, "package.json"))),
      ),
    ).toBe(true);
    expect(
      inventory.some(
        (entry) =>
          entry.name === "@dimforge/rapier3d-deterministic-compat"
          && entry.versions.includes("0.21.0")
          && entry.license === "Apache-2.0",
      ),
    ).toBe(true);
    expect(
      inventory.some(
        (entry) =>
          entry.name === "mixbox",
      ),
    ).toBe(false);
  });

  it("validates both Vello feature inventories and every opaque WASM provenance boundary", () => {
    const result = validateShippedEngineNotices();

    expect(result.vello.cpuPackageCount).toBe(91);
    expect(result.vello.gpuPackageCount).toBe(149);
    expect(result.opaque).toHaveLength(3);
    expect(
      result.vello.inventory.artifacts.find(({ id }) => id === "pkg-gpu"),
    ).toMatchObject({
      features: ["hybrid", "lottie", "svg"],
    });
    expect(
      result.vello.inventory.packages.map(({ name, version }) =>
        `${name}@${version}`,
      ),
    ).toEqual(
      expect.arrayContaining([
        "vello@0.12.1",
        "vello_hybrid@0.2.0",
        "vello_cpu@0.5.0",
        "vello_common@0.5.0",
        "vello_encoding@0.12.1",
        "vello_shaders@0.12.1",
        "glifo@0.6.0",
        "skrifa@0.50.0",
        "read-fonts@0.47.0",
        "fearless_simd_macros@0.1.0",
        "velato@0.12.0",
        "vello_svg@0.11.0",
        "usvg@0.48.1",
        "parley@0.14.0",
        "harfrust@0.16.2",
        "skrifa@0.49.0",
      ]),
    );
    expect(
      result.opaque.flatMap(({ inventory }) =>
        inventory.components.map(({ name }) => name),
      ),
    ).toEqual([
      "google/ink",
      "abseil-cpp",
      "google/ink-stroke-modeler",
      "abseil-cpp",
      "libmypaint",
    ]);
  });

  it("fails when a Vello feature inventory omits a shipped Cargo package", () => {
    const inventory = JSON.parse(
      readFileSync(
        join(VELLO_DIRECTORY, "THIRD_PARTY_INVENTORY.json"),
        "utf8",
      ),
    );
    inventory.packages = inventory.packages.filter(
      ({ name, version }) => `${name}@${version}` !== "vello@0.12.1",
    );

    expect(() =>
      validateVelloThirdPartyInventory({
        directory: VELLO_DIRECTORY,
        inventory,
        validateFiles: false,
      }),
    ).toThrow("pkg-gpu references an unreviewed package: vello@0.12.1");
  });

  it("패키지 개수를 유지해도 실제 CPU 빌드에 없던 GPU 전용 crate로 바꾼 inventory를 거부한다", () => {
    const inventory = JSON.parse(readFileSync(join(VELLO_DIRECTORY, "THIRD_PARTY_INVENTORY.json"), "utf8"));
    const cpu = inventory.artifacts.find(({ id }) => id === "pkg");
    expect(cpu.packages).not.toContain("vello@0.12.1");
    cpu.packages[0] = "vello@0.12.1";
    expect(() => validateVelloThirdPartyInventory({ inventory, validateFiles: false }))
      .toThrow("pkg 실제 --locked 빌드 패키지 목록 changed");
  });

  it("다른 실제 빌드 영수증을 가리키는 notice inventory를 거부한다", () => {
    const inventory = JSON.parse(readFileSync(join(VELLO_DIRECTORY, "THIRD_PARTY_INVENTORY.json"), "utf8"));
    inventory.buildProvenanceSha256 = "0".repeat(64);
    expect(() => validateVelloThirdPartyInventory({ inventory, validateFiles: false }))
      .toThrow("Vello 실제 빌드 영수증이 notice inventory와 다릅니다");
  });

  it("fails when an opaque WASM inventory omits a component or artifact", () => {
    const policy = OPAQUE_WASM_POLICIES[0];
    const inventory = JSON.parse(
      readFileSync(
        join(policy.directory, "THIRD_PARTY_INVENTORY.json"),
        "utf8",
      ),
    );
    const missingComponent = structuredClone(inventory);
    missingComponent.components.pop();
    expect(() =>
      validateOpaqueWasmThirdPartyInventory(policy, {
        inventory: missingComponent,
        validateFiles: false,
      }),
    ).toThrow("opaque WASM inventory is malformed");

    const missingArtifact = structuredClone(inventory);
    missingArtifact.artifacts.pop();
    expect(() =>
      validateOpaqueWasmThirdPartyInventory(policy, {
        inventory: missingArtifact,
        validateFiles: false,
      }),
    ).toThrow("artifact file set changed");
  });

  it("fails when a hash-pinned opaque WASM artifact file is omitted", () => {
    const policy = OPAQUE_WASM_POLICIES[0];
    const directory = mkdtempSync(
      join(tmpdir(), "toonstudio-opaque-engine-artifact-test-"),
    );
    try {
      for (const path of [
        ...policy.requiredNoticeFiles,
        "THIRD_PARTY_NOTICES.sha256",
        policy.artifactFiles[0],
      ]) {
        copyFileSync(join(policy.directory, path), join(directory, path));
      }
      const inventory = JSON.parse(
        readFileSync(
          join(policy.directory, "THIRD_PARTY_INVENTORY.json"),
          "utf8",
        ),
      );

      expect(() =>
        validateOpaqueWasmThirdPartyInventory(policy, {
          directory,
          inventory,
        }),
      ).toThrow(
        `artifact provenance no longer matches ${policy.artifactFiles[1]}`,
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("fails when the NOTICE artifact hash table disagrees with the inventory", () => {
    // 인벤토리와 무결성 파일만 갱신하고 NOTICE 를 다시 만들지 않은 wasm 재빌드를 흉내 낸다.
    // NOTICE 자체의 잠금(THIRD_PARTY_NOTICES.sha256)은 새 NOTICE 로 맞춰 두어, 해시 표 검사만 실패하게 한다.
    for (const policy of OPAQUE_WASM_POLICIES) {
      const directory = mkdtempSync(
        join(tmpdir(), "toonstudio-opaque-notice-hash-test-"),
      );
      try {
        for (const path of [
          ...policy.requiredNoticeFiles,
          "THIRD_PARTY_NOTICES.sha256",
          ...policy.artifactFiles,
        ]) {
          copyFileSync(join(policy.directory, path), join(directory, path));
        }
        const inventory = JSON.parse(
          readFileSync(join(directory, "THIRD_PARTY_INVENTORY.json"), "utf8"),
        );
        expect(() =>
          validateOpaqueWasmThirdPartyInventory(policy, { directory, inventory }),
        ).not.toThrow();

        const target = inventory.artifacts[0];
        const staleNotice = readFileSync(join(directory, "NOTICE"), "utf8").replace(
          target.sha256,
          "0".repeat(64),
        );
        writeFileSync(join(directory, "NOTICE"), staleNotice, "utf8");
        const lines = [
          "# ToonStudio shipped third-party notice lock v1",
          ...[...policy.requiredNoticeFiles]
            .sort()
            .map((path) => `${sha256(readFileSync(join(directory, path)))}  ${path}`),
          "",
        ];
        writeFileSync(
          join(directory, "THIRD_PARTY_NOTICES.sha256"),
          lines.join("\n"),
          "utf8",
        );
        expect(() =>
          validateOpaqueWasmThirdPartyInventory(policy, { directory, inventory }),
        ).toThrow(`NOTICE lists a stale SHA-256 for ${target.path}`);
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }
  });

  it("fails when a hash-locked shipped license copy is omitted or changed", () => {
    const directory = mkdtempSync(
      join(tmpdir(), "toonstudio-engine-notice-lock-test-"),
    );
    const requiredFiles = ["LICENSE", "NOTICE", "THIRD_PARTY_INVENTORY.json"];
    try {
      for (const path of requiredFiles) {
        writeFileSync(join(directory, path), `${path}\n`, "utf8");
      }
      const sortedRequiredFiles = [...requiredFiles].sort();
      writeFileSync(
        join(directory, "THIRD_PARTY_NOTICES.sha256"),
        `${sortedRequiredFiles.map(
          (path) => `${sha256(readFileSync(join(directory, path)))}  ${path}`,
        ).join("\n")}\n`,
        "utf8",
      );
      expect(validateLockedNoticeFiles(directory, requiredFiles).size).toBe(3);

      rmSync(join(directory, "THIRD_PARTY_INVENTORY.json"));
      expect(() =>
        validateLockedNoticeFiles(directory, requiredFiles),
      ).toThrow(
        "Required shipped third-party notice file is missing: THIRD_PARTY_INVENTORY.json",
      );
      writeFileSync(
        join(directory, "THIRD_PARTY_INVENTORY.json"),
        "THIRD_PARTY_INVENTORY.json\n",
        "utf8",
      );

      rmSync(join(directory, "LICENSE"));
      expect(() =>
        validateLockedNoticeFiles(directory, requiredFiles),
      ).toThrow("Required shipped third-party notice file is missing: LICENSE");

      writeFileSync(join(directory, "LICENSE"), "changed\n", "utf8");
      expect(() =>
        validateLockedNoticeFiles(directory, requiredFiles),
      ).toThrow("Shipped third-party notice hash mismatch for LICENSE");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("collects the embedded first-party port licenses fail-closed", () => {
    // Adversarial-review probe (Lens 2): the dli/paint and croquis.js code
    // ports shipped without any distribution-notice coverage. Before the fix
    // these exports did not exist and the generated dist notice omitted both
    // upstreams; now the checked-in verbatim copies are mandatory inputs.
    expect(
      EMBEDDED_FIRST_PARTY_PORT_NOTICES.map(({ licensePath }) =>
        licensePath.slice(licensePath.indexOf("third_party")),
      ),
    ).toEqual([
      join("third_party", "dli-paint", "LICENSE"),
      join("third_party", "dli-paint", "LICENSE"),
      join("third_party", "croquis-js", "LICENSE-MIT"),
      join("third_party", "klecks", "LICENSE"),
      join("third_party", "sumi", "LICENSE"),
    ]);

    const documents = readEmbeddedFirstPartyPortDocuments();
    expect(documents).toHaveLength(5);
    for (const document of documents) {
      expect(document.text).toContain("Permission is hereby granted");
      expect(document.text).toContain(
        "The above copyright notice and this permission notice shall be included",
      );
    }
    expect(documents[0].text).toContain("Copyright (c) 2017 David Li");
    expect(documents[1].text).toContain("Copyright (c) 2017 David Li");
    expect(documents[2].text).toContain("JongChan Choi");
    expect(documents[3].text).toContain("bitbof");
    // Sumi 업스트림 LICENSE 는 저작권 줄이 템플릿 자리 표시자("YOUR NAME")라 MIT 머리글로 고정한다.
    expect(documents[4].text).toContain("MIT License");

    const directory = mkdtempSync(
      join(tmpdir(), "toonstudio-embedded-port-license-test-"),
    );
    try {
      const missing = [
        {
          ...EMBEDDED_FIRST_PARTY_PORT_NOTICES[0],
          licensePath: join(directory, "LICENSE"),
        },
      ];
      expect(() => readEmbeddedFirstPartyPortDocuments(missing)).toThrow(
        "First-party embedded port license copy is missing",
      );

      writeFileSync(
        join(directory, "LICENSE"),
        "MIT License\n\nCopyright (c) 2017 David Li (http://david.li)\n",
        "utf8",
      );
      expect(() => readEmbeddedFirstPartyPortDocuments(missing)).toThrow(
        "First-party embedded port license changed and needs review",
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("passes the full legal audit without pnpm's package index", () => {
    const output = execFileSync(
      process.execPath,
      [
        SCRIPT_PATH,
        "--check",
        "--inventory-source",
        "filesystem",
      ],
      {
        cwd: REPOSITORY_ROOT,
        encoding: "utf8",
      },
    );

    expect(output).toMatch(
      /^License audit passed \(\d+ pnpm entries, 91\/149 Vello CPU\/GPU crates, 3 opaque WASM inventories, \d+ license texts, \d+ npm packages without a root license file\)\.\n$/u,
    );
  });

  it("writes complete pnpm, Hokusai, Vello, and opaque WASM notices", () => {
    const directory = mkdtempSync(
      join(tmpdir(), "toonstudio-third-party-notice-test-"),
    );
    const outputPath = join(directory, "THIRD_PARTY_NOTICES.generated.md");
    try {
      execFileSync(
        process.execPath,
        [
          SCRIPT_PATH,
          "--output",
          outputPath,
          "--inventory-source",
          "filesystem",
        ],
        {
          cwd: REPOSITORY_ROOT,
          encoding: "utf8",
        },
      );
      const notice = readFileSync(outputPath, "utf8");
      expect(notice).toContain("WebCanvas: Copyright (c) 2023 - 2026 ThorVG Project");
      expect(notice).toContain("ThorVG core: Copyright (c) 2020 - 2026 ThorVG Project");
      expect(notice).toContain("Copyright (c) Microsoft Corporation.");
      expect(notice).toContain("web-ifc 0.0.81에 내장된 geokernel 0.10.0 — MPL-2.0");
      expect(notice).toContain("Copyright (c) 2026 Quim Moya.");
      expect(notice).toContain(
        "https://github.com/ThatOpen/engine_web-ifc/blob/43189a7d65cd6e471d3fb674939dd1844ee46ac6/src/ts/geokernel/geokernel.js",
      );
      expect(notice).toContain("## Pinned Hokusai Rust/WASM inventory");
      expect(notice).toContain(
        "| `hokusai-core` | 0.3.0 | MIT OR Apache-2.0 |",
      );
      expect(notice).toContain(
        "| `wasm-bindgen` | 0.2.123 | MIT OR Apache-2.0 |",
      );
      expect(notice).toContain(
        "Copyright (c) 2026 Re:Earth and contributors",
      );
      expect(notice).toContain("Copyright (c) 2014 Alex Crichton");
      expect(notice).toContain("UNICODE LICENSE V3");
      expect(notice).toContain("Copyright © 1991-2023 Unicode, Inc.");
      expect(notice).toContain(
        "33d9a6fa21ca4fa711da7066655aa2ba854545ee",
      );
      expect(notice).toContain(
        "sha512-lw6/vOl86+CkJ8d3V01mlbGAC0A49gc1HbwGcqGeKjk5SGRLiF15jyUuA8aYEvizcPNTu4Ta4A+Ut2DJgsa7AQ==",
      );
      expect(notice).toContain(
        "6cc2f3fa1611d32ad7563f7092aa1bf58741124302630cef7d21561ecd7b7284",
      );
      expect(notice).toContain("## Pinned Vello CPU/GPU Rust/WASM inventories");
      expect(notice).toContain("| `vello` | 0.12.1 | Apache-2.0 OR MIT | pkg-gpu |");
      expect(notice).toContain("| `velato` | 0.12.0 | Apache-2.0 OR MIT | pkg-gpu |");
      expect(notice).toContain("| `vello_svg` | 0.11.0 | Apache-2.0 OR MIT | pkg-gpu |");
      expect(notice).toContain("| `harfrust` | 0.16.2 | MIT | pkg, pkg-gpu |");
      expect(notice).toContain("## Locked opaque WASM engine provenance");
      expect(notice).toContain("`google/ink-stroke-modeler`");
      expect(notice).toContain("`abseil-cpp`");
      expect(notice).toContain("`libmypaint`");
      // Lens-2 regression: MIT permission notices for the hand-ported
      // dli/paint, croquis.js, and Klecks code must reach the dist notice.
      // These four assertions fail on the pre-fix generator.
      expect(notice).toContain(
        "dli/paint (Fluid Paint) painting.frag CPU port",
      );
      expect(notice).toContain("Copyright (c) 2017 David Li");
      expect(notice).toContain(
        "croquis.js (@disjukr/croquis-js 0.0.3) capsule pen + pulled-string port",
      );
      expect(notice).toContain("JongChan Choi");
      expect(notice).toContain(
        "Klecks brush kernel re-implementations",
      );
      expect(notice).toContain(
        "Sumi bristle map + FS_DAB dry-brush threshold port",
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
