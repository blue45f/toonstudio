import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { VELLO_BUILD_PROVENANCE_FILE } from "./vello-artifact-contract.mjs";

const SCRIPT_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT = resolve(SCRIPT_DIRECTORY, "..");
const CANONICAL_VELLO_LICENSE_PACKAGE_KEY = "vello@0.12.1";

// 2026-12-14 실제 --locked wasm32 cargo tree. GPU의 네 vendored crate도 외부 고지 대상이다.
export const VELLO_ARTIFACT_POLICIES = Object.freeze([
  Object.freeze({
    id: "pkg",
    features: Object.freeze([]),
    expectedExternalPackageCount: 91,
    requiredPackages: Object.freeze([
      "vello_cpu@0.5.0", "vello_common@0.5.0", "parley@0.14.0",
      "harfrust@0.16.2", "skrifa@0.49.0", "roxmltree@0.21.3",
      "glifo@0.6.0", "skrifa@0.50.0", "read-fonts@0.46.0", "read-fonts@0.47.0",
    ]),
  }),
  Object.freeze({
    id: "pkg-gpu",
    features: Object.freeze(["hybrid", "lottie", "svg"]),
    expectedExternalPackageCount: 149,
    requiredPackages: Object.freeze([
      CANONICAL_VELLO_LICENSE_PACKAGE_KEY, "vello_hybrid@0.2.0", "vello_cpu@0.5.0", "velato@0.12.0",
      "vello_svg@0.11.0", "usvg@0.48.1", "wgpu@30.0.1", "parley@0.14.0",
      "harfrust@0.16.2", "skrifa@0.49.0", "roxmltree@0.21.3",
      "vello_common@0.2.0", "vello_common@0.5.0", "glifo@0.6.0", "skrifa@0.50.0",
      "read-fonts@0.46.0", "read-fonts@0.47.0", "vello_encoding@0.12.1", "vello_shaders@0.12.1",
    ]),
  }),
]);
export const VELLO_REQUIRED_NOTICE_FILES = Object.freeze([
  VELLO_BUILD_PROVENANCE_FILE,
  "THIRD_PARTY_INVENTORY.json",
  "pkg/NOTICE",
  "pkg/THIRD_PARTY_LICENSES.txt",
  "pkg-gpu/NOTICE",
  "pkg-gpu/THIRD_PARTY_LICENSES.txt",
]);

// Vendored forks wired through [patch.crates-io] in the crate manifest. A
// locked package with no registry source must be one of these, and its
// recorded inventory source is the fork's repo-relative path so provenance
// stays truthful per fork. refresh derives the path from cargo metadata and
// fails if it is not declared here.
export const VELLO_VENDORED_PACKAGE_SOURCES = Object.freeze({
  wgpu: "path:crates/vendor/wgpu-toon",
  vello_hybrid: "path:crates/vendor/vello-hybrid",
  velato: "path:crates/vendor/velato",
  vello_svg: "path:crates/vendor/vello-svg",
});

export const REVIEWED_RUST_LICENSE_EXPRESSIONS = new Set([
  "(MIT OR Apache-2.0) AND Unicode-3.0",
  "0BSD OR MIT OR Apache-2.0",
  "Apache-2.0/MIT",
  "Apache-2.0 OR MIT",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "MIT",
  "MIT OR Apache-2.0",
  "MIT OR Apache-2.0 OR Zlib",
  "MIT OR Zlib OR Apache-2.0",
  "MIT/Apache-2.0",
  "Unicode-3.0",
  "Unlicense OR MIT",
  "Zlib",
  "Zlib OR Apache-2.0 OR MIT",
]);

export function getCanonicalVelloLicenseMetadata(metadataByKey) {
  const metadata = metadataByKey.get(CANONICAL_VELLO_LICENSE_PACKAGE_KEY);
  if (!metadata) {
    throw new Error(
      `${CANONICAL_VELLO_LICENSE_PACKAGE_KEY} 정본 라이선스 메타데이터가 없습니다. 고지 정책과 --locked Cargo graph를 확인하세요.`,
    );
  }
  return metadata;
}

export function vendoredVelloSource(packageMetadata, key) {
  const derived = `path:${relative(REPOSITORY_ROOT, dirname(packageMetadata.manifest_path)).replaceAll("\\", "/")}`;
  if (VELLO_VENDORED_PACKAGE_SOURCES[packageMetadata.name] !== derived) {
    throw new Error(`Undeclared vendored Vello package: ${key} at ${derived}.`);
  }
  return derived;
}
