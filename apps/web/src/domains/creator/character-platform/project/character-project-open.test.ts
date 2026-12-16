import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { describe, expect, it } from "vitest";

import { inspectVrmGlbBytes } from "../../vrm/vrm-library";
import { buildStudioPackageArchiveBytes } from "../../studio-package-archive";

import { readCharacterProjectArchive } from "./character-project-archive-read";
import { writeCharacterProjectArchive, type CharacterProjectWriteFile } from "./character-project-archive-write";
import { decodeCharacterProjectEntries } from "./character-project-decode";
import {
  CHARACTER_PROJECT_KIND,
  CHARACTER_PROJECT_TEXT_LIMITS,
  sha256Hex,
  type CharacterProjectManifestV1,
  type CharacterProjectModelLicense,
} from "./character-project-format";
import { describeCharacterProjectModelLicense } from "./character-project-license";
import { openCharacterProjectFile } from "./character-project-open";
import { buildCharacterProjectFile } from "./character-project-save";
import {
  FIXTURE_DOCUMENT_ID,
  FIXTURE_MODEL_ID,
  fixtureAvatarForge,
  fixtureBlenderPackage,
  fixtureDocument,
  fixtureModelBytes,
  fixtureVrm1Bytes,
  fixtureVrmWithTitle,
} from "./character-project.test-fixture";

import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const LONG_TITLE = "T".repeat(512);

async function libraryHost(model: Uint8Array): Promise<StudioVrmPoserHost> {
  return poserTestHost({
    activeModelId: FIXTURE_MODEL_ID, status: "ready", vrm: {},
    libraryEntries: [{ id: FIXTURE_MODEL_ID, name: "긴 제목 모델", source: "sqlite-opfs", thumbnail: null, createdAt: 0, updatedAt: 0, contentHash: `sha256:${await sha256Hex(model)}`, byteSize: model.byteLength }],
    avatarForgeState: fixtureAvatarForge(),
  });
}

async function saveWith(model: Uint8Array) {
  return buildCharacterProjectFile({
    h: await libraryHost(model), document: fixtureDocument(), presets: [], projectId: "project-long-title-1", createdAt: "2026-12-01T00:00:00.000Z",
    now: new Date("2026-12-01T01:00:00.000Z"),
    dependencies: { readStoredModel: async () => new Blob([model.slice()]), collectPaint: async () => null, captureThumbnail: async () => null },
  });
}

/** 매니페스트를 직접 쓴 프로젝트(라이선스·모델 형식을 시험마다 바꾼다). */
async function handWrittenProject(options: {
  readonly mediaType: "model/vrm" | "model/gltf-binary";
  readonly source: CharacterProjectManifestV1["model"]["source"];
  readonly license: CharacterProjectModelLicense;
  readonly extraFiles?: readonly CharacterProjectWriteFile[];
}) {
  const model = fixtureModelBytes();
  const extension = options.mediaType === "model/vrm" ? "vrm" : "glb";
  return writeCharacterProjectArchive({
    modifiedAt: new Date(Date.UTC(2026, 11, 1)),
    files: [{ role: "model", path: `model/hero.${extension}`, mediaType: options.mediaType, data: model }, ...(options.extraFiles ?? [])],
    manifest: {
      kind: CHARACTER_PROJECT_KIND, schemaVersion: 1, projectId: "project-hand-0001", displayName: "손으로 쓴 프로젝트",
      createdAt: "2026-12-01T00:00:00.000Z", savedAt: "2026-12-01T00:00:00.000Z",
      generator: { app: "toonstudio-web", surface: "character-shaper", build: null },
      model: {
        name: "hero", mediaType: options.mediaType, sha256: await sha256Hex(model), bytes: model.byteLength, storage: "embedded", referenceReason: null,
        source: options.source, sourceModelId: FIXTURE_MODEL_ID, sourceDocumentId: FIXTURE_DOCUMENT_ID, license: options.license,
      },
    },
  });
}

const CLAIMED_LICENSE: CharacterProjectModelLicense = {
  authority: "verified", receipt: null, unknownReason: null, badge: "이용 조건 확인", summary: "CC0 1.0 · 누구나 재배포 가능",
  details: [], licenseUrl: null, bundledNotice: { label: "가짜 고지", summary: "파일이 주장하는 고지예요.", licenseUrl: "https://example.com/terms" },
  redistribution: { decision: "allow", reasons: [] },
};

describe("character project file — license text fits the manifest bounds", () => {
  it.each([
    ["VRM 0.x (Polybot)", fixtureModelBytes, " · VRM 0.x"],
    ["VRM 1.0 (Avatar_Orion)", fixtureVrm1Bytes, " · VRM 1.0"],
  ] as const)("saves and reopens %s with a 512-character title", async (_label, bytes, suffix) => {
    const model = fixtureVrmWithTitle(bytes(), LONG_TITLE);
    expect(describeCharacterProjectModelLicense({ gltfJson: inspectVrmGlbBytes(model).json }).authority).toBe("verified");
    const saved = await saveWith(model);
    const summary = saved.manifest.model.license.summary;
    expect(summary.length).toBeLessThanOrEqual(CHARACTER_PROJECT_TEXT_LIMITS.licenseSummary);
    expect(summary.endsWith(`…${suffix}`)).toBe(true);
    expect(summary.startsWith("TTTT")).toBe(true);
    const plan = await openCharacterProjectFile(new File([saved.bytes], saved.fileName));
    expect(plan.model.kind === "embedded" && Buffer.from(plan.model.bytes).equals(Buffer.from(model))).toBe(true);
    expect(plan.license.summary).toBe(summary);
  });

  it("clamps on code-point boundaries and never splits a surrogate pair", () => {
    // 512바이트 안의 제목(ASCII 280 + 이모지 58). UTF-16으로 그냥 자르면 289번째 자리에서 이모지 한 쌍이 갈린다.
    const title = `${"a".repeat(280)}${"😀".repeat(58)}`;
    const license = describeCharacterProjectModelLicense({ gltfJson: inspectVrmGlbBytes(fixtureVrmWithTitle(fixtureModelBytes(), title)).json });
    expect(license.summary.length).toBeLessThanOrEqual(CHARACTER_PROJECT_TEXT_LIMITS.licenseSummary);
    expect(license.summary).toMatch(/^a{280}(?:😀){4}… · VRM 0\.x$/u);
  });

  it("opens a Blender package whose VRM has a 512-character title through the shared entry", async () => {
    const zip = await fixtureBlenderPackage(fixtureVrmWithTitle(fixtureModelBytes(), LONG_TITLE));
    const plan = await openCharacterProjectFile(new File([zip], "long.toonchar.zip"));
    expect(plan.origin).toBe("blender-package");
    expect(plan.license.summary.endsWith("… · VRM 0.x")).toBe(true);
  });
});

describe("character project file — the shared entry respects Blender package limits", () => {
  it("opens a Blender package with more files than a project file may hold", async () => {
    const zip = await fixtureBlenderPackage(fixtureModelBytes(), { extraFiles: 170 });
    const plan = await openCharacterProjectFile(new File([zip], "many.toonchar.zip"));
    expect(plan.origin).toBe("blender-package");
  });

  it("still applies the project limits to project manifests", async () => {
    const files = Object.fromEntries(Array.from({ length: 170 }, (_, index) => [`extra/file-${index}.txt`, new TextEncoder().encode("x")]));
    const zip = new Uint8Array(await buildStudioPackageArchiveBytes([
      { path: "character-package.json", data: encode({ kind: CHARACTER_PROJECT_KIND, schemaVersion: 1 }) },
      ...Object.entries(files).map(([path, data]) => ({ path, data })),
    ], { crc32ExecutionMode: "direct-headless" }));
    await expect(readCharacterProjectArchive(zip)).rejects.toMatchObject({ code: "zip-unsafe", message: expect.stringMatching(/파일 수가 안전 한도\(160개\)/u) });
  });

  it("names the shared limit, not a project limit, when a ZIP of unknown kind is too large", async () => {
    const file = new File([await fixtureBlenderPackage(fixtureModelBytes())], "huge.toonchar.zip");
    Object.defineProperty(file, "size", { value: 600_000_000 });
    const failure = await openCharacterProjectFile(file).catch((error: unknown) => error);
    expect(failure).toMatchObject({ code: "zip-unsafe" });
    expect((failure as Error).message).toMatch(/520 MB/u);
    expect((failure as Error).message).not.toMatch(/프로젝트 파일/u);
  });

  it("names the shared entry-count limit before the kind is known", async () => {
    const zip = await fixtureBlenderPackage(fixtureModelBytes(), { extraFiles: 300 });
    const failure = await openCharacterProjectFile(new File([zip], "crowded.toonchar.zip")).catch((error: unknown) => error);
    expect(failure).toMatchObject({ code: "zip-unsafe", message: expect.stringMatching(/파일 수가 안전 한도\(256개\)/u) });
  });
});

describe("character project file — Blender display names", () => {
  it.each([
    ["Hero\n", "Hero"],
    ["Hero\tA", "Hero A"],
    [" ", "fixture-hero"],
  ])("opens a package named %j as %j", async (displayName, expected) => {
    const zip = await fixtureBlenderPackage(fixtureModelBytes(), { displayName });
    const plan = await openCharacterProjectFile(new File([zip], "named.toonchar.zip"));
    expect(plan.manifest.displayName).toBe(expected);
    expect(plan.manifest.model.name).toBe(expected);
  });
});

describe("character project file — review license comes from the model, not the manifest", () => {
  it("labels manifest-supplied terms of a GLB as unverified and keeps the personal-use warning", async () => {
    const written = await handWrittenProject({ mediaType: "model/gltf-binary", source: { kind: "library" }, license: CLAIMED_LICENSE });
    const read = await readCharacterProjectArchive(written.bytes);
    if (read.kind !== "character-project") throw new Error("expected a project");
    const plan = decodeCharacterProjectEntries(read);
    expect(plan.licenseSource).toBe("manifest");
    expect(plan.license.bundledNotice).toBeNull();
  });

  it("re-derives the bundled notice from the local catalog only for bundled models", async () => {
    const library = await handWrittenProject({ mediaType: "model/vrm", source: { kind: "library" }, license: CLAIMED_LICENSE });
    const libraryRead = await readCharacterProjectArchive(library.bytes);
    if (libraryRead.kind !== "character-project") throw new Error("expected a project");
    const libraryPlan = decodeCharacterProjectEntries(libraryRead);
    expect(libraryPlan.licenseSource).toBe("model");
    expect(libraryPlan.license.bundledNotice).toBeNull();

    const bundled = await handWrittenProject({ mediaType: "model/vrm", source: { kind: "bundled", bundledId: "alicia" }, license: CLAIMED_LICENSE });
    const bundledRead = await readCharacterProjectArchive(bundled.bytes);
    if (bundledRead.kind !== "character-project") throw new Error("expected a project");
    expect(decodeCharacterProjectEntries(bundledRead).license.bundledNotice?.label).toBe("니코니 솔리드 라이선스");
  });
});

describe("character project file — side files the document already carries", () => {
  it("treats a damaged 3D pen file as informational when the authoring document is intact", async () => {
    const document = fixtureDocument();
    const written = await handWrittenProject({
      mediaType: "model/vrm", source: { kind: "library" }, license: CLAIMED_LICENSE,
      extraFiles: [
        { role: "character-document-v3", path: "state/character-document-v3.json", mediaType: "application/json", data: encode(document) },
        { role: "surface-ink", path: "state/surface-ink.json", mediaType: "application/json", data: encode({ broken: true }) },
      ],
    });
    const read = await readCharacterProjectArchive(written.bytes);
    if (read.kind !== "character-project") throw new Error("expected a project");
    const plan = decodeCharacterProjectEntries(read);
    expect(plan.documentV3?.surfaceInk.layers[0]?.strokes).toHaveLength(2);
    expect(plan.surfaceInk).toBeNull();
    const inkIssue = plan.issues.find((issue) => issue.role === "surface-ink");
    expect(inkIssue).toMatchObject({ code: "entry-invalid", informational: true });
    expect(inkIssue?.message).toContain("복원은 저작 문서에서 해요");
  });
});
