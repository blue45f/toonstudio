import { unzipSync, zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";

import { readStudioZipArchive } from "../../studio-zip-reader";

import { readCharacterProjectArchive, type CharacterProjectArchiveRead } from "./character-project-archive-read";
import { writeCharacterProjectArchive, type CharacterProjectWriteFile } from "./character-project-archive-write";
import { decodeCharacterProjectEntries } from "./character-project-decode";
import {
  CHARACTER_PROJECT_KIND,
  CharacterProjectError,
  migrateCharacterProjectManifest,
  sha256Hex,
  type CharacterProjectManifestV1,
} from "./character-project-format";
import { describeCharacterProjectModelLicense } from "./character-project-license";
import {
  FIXTURE_DOCUMENT_ID,
  FIXTURE_MODEL_ID,
  fixtureAvatarForge,
  fixtureDocument,
  fixtureModelBytes,
  fixturePaintSettings,
  fixturePngBytes,
  fixturePreset,
} from "./character-project.test-fixture";
import { inspectVrmGlbBytes } from "../../vrm/vrm-library";

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

async function realisticProject() {
  const model = fixtureModelBytes();
  const png = fixturePngBytes();
  const pngHash = await sha256Hex(png);
  const forge = fixtureAvatarForge();
  const document = fixtureDocument();
  const paint = fixturePaintSettings(png, pngHash);
  const presets = [fixturePreset("eyes:mine", FIXTURE_MODEL_ID)];
  const files: CharacterProjectWriteFile[] = [
    { role: "model", path: "model/Polybot.vrm", mediaType: "model/vrm", data: model },
    { role: "avatar-forge", path: "state/avatar-forge.json", mediaType: "application/json", data: encode(forge) },
    { role: "character-document-v3", path: "state/character-document-v3.json", mediaType: "application/json", data: encode(document) },
    { role: "surface-ink", path: "state/surface-ink.json", mediaType: "application/json", data: encode(document.surfaceInk) },
    { role: "groom", path: "state/groom.json", mediaType: "application/json", data: encode(document.groom) },
    { role: "surface-paint", path: "state/surface-paint.json", mediaType: "application/json", data: encode(paint) },
    { role: "surface-paint-png", path: `paint/${pngHash}.png`, mediaType: "image/png", data: png },
    { role: "presets", path: "state/presets.json", mediaType: "application/json", data: encode(presets) },
    { role: "thumbnail", path: "thumbnail.png", mediaType: "image/png", data: png },
  ];
  const manifest: Omit<CharacterProjectManifestV1, "entries"> = {
    kind: CHARACTER_PROJECT_KIND,
    schemaVersion: 1,
    projectId: "project-0001-test",
    displayName: "폴리봇 테스트",
    createdAt: "2026-12-01T00:00:00.000Z",
    savedAt: "2026-12-01T00:05:00.000Z",
    generator: { app: "toonstudio-web", surface: "character-shaper", build: null },
    model: {
      name: "폴리봇 (로봇)", mediaType: "model/vrm", sha256: await sha256Hex(model), bytes: model.byteLength,
      storage: "embedded", referenceReason: null, source: { kind: "bundled", bundledId: "polybot" },
      sourceModelId: FIXTURE_MODEL_ID, sourceDocumentId: FIXTURE_DOCUMENT_ID,
      license: describeCharacterProjectModelLicense({ gltfJson: inspectVrmGlbBytes(model).json }),
    },
  };
  const written = await writeCharacterProjectArchive({ manifest, files, modifiedAt: new Date(Date.UTC(2026, 11, 1)) });
  return { written, model, png, pngHash, forge, document, paint, presets };
}

function rezip(bytes: Uint8Array, change: (files: Record<string, Uint8Array>) => void): Uint8Array {
  const files = unzipSync(bytes);
  change(files);
  return zipSync(Object.fromEntries(Object.entries(files).map(([path, data]) => [path, [data, { level: 0 }]])));
}

function project(read: CharacterProjectArchiveRead) {
  if (read.kind !== "character-project") throw new Error("expected a character project");
  return read;
}

describe("character project file — round trip", () => {
  it("restores a byte-identical model, deep-equal JSON state and identical PNG bytes", async () => {
    const { written, model, png, pngHash, forge, document, paint, presets } = await realisticProject();
    const read = project(await readCharacterProjectArchive(new Blob([written.bytes])));
    expect(read.issues).toEqual([]);
    const plan = decodeCharacterProjectEntries(read);

    expect(plan.model.kind).toBe("embedded");
    expect(plan.model.kind === "embedded" && Buffer.from(plan.model.bytes).equals(Buffer.from(model))).toBe(true);
    expect(plan.avatarForge).toEqual(forge);
    expect(plan.avatarForge?.proportions.bodyShape).toEqual({ chestWidth: 0.4, waistWidth: -0.35, thighThickness: 0.25 });
    expect(plan.documentV3).toEqual(document);
    expect(plan.surfaceInk).toEqual(document.surfaceInk);
    expect(plan.surfaceInk?.layers[0]?.strokes).toHaveLength(2);
    expect(plan.groom).toEqual(document.groom);
    expect(plan.surfacePaint?.settings).toEqual(paint);
    expect(Buffer.from(plan.surfacePaint?.pngs.get(`sha256:${pngHash}`) ?? []).equals(Buffer.from(png))).toBe(true);
    expect(plan.presets).toEqual(presets);
    expect(Buffer.from(plan.thumbnail ?? []).equals(Buffer.from(png))).toBe(true);
    expect(plan.license.authority).toBe("verified");
    expect(plan.license.receipt?.licenseIdentifier).toBe(written.manifest.model.license.receipt?.licenseIdentifier);
    expect(plan.issues).toEqual([]);
  });

  it("lists every stored file with media type, length and SHA-256 and stores VRM/PNG without recompression", async () => {
    const { written, model } = await realisticProject();
    const roles = written.manifest.entries.map((entry) => entry.role);
    expect(roles).toEqual(["model", "avatar-forge", "character-document-v3", "surface-ink", "groom", "surface-paint", "surface-paint-png", "presets", "thumbnail"]);
    const modelEntry = written.manifest.entries[0];
    expect(modelEntry).toMatchObject({ path: "model/Polybot.vrm", mediaType: "model/vrm", bytes: model.byteLength, sha256: await sha256Hex(model) });
    const archive = await readStudioZipArchive(written.bytes);
    const methods = Object.fromEntries(archive.entries.map((entry) => [entry.path, entry.compressionMethod]));
    expect(methods["character-package.json"]).toBe(8);
    expect(methods["model/Polybot.vrm"]).toBe(0);
    expect(methods["thumbnail.png"]).toBe(0);
    expect(methods["state/character-document-v3.json"]).toBe(8);
    expect(archive.entries[0]?.path).toBe("character-package.json");
  });
});

describe("character project file — corruption", () => {
  it("names the entry whose SHA-256 no longer matches and keeps the other entries", async () => {
    const { written, forge } = await realisticProject();
    const tampered = rezip(written.bytes, (files) => {
      const bytes = files["state/character-document-v3.json"] as Uint8Array;
      const index = bytes.indexOf(0x34); // 문자 "4"(revision 등)를 같은 길이의 다른 숫자로 바꾼다.
      bytes[index] = 0x35;
    });
    const read = project(await readCharacterProjectArchive(tampered));
    expect(read.issues.map((issue) => [issue.code, issue.path])).toEqual([["entry-hash-mismatch", "state/character-document-v3.json"]]);
    expect(read.issues[0]?.message).toContain("state/character-document-v3.json");
    const plan = decodeCharacterProjectEntries(read);
    expect(plan.documentV3).toBeNull();
    expect(plan.avatarForge).toEqual(forge);
    expect(plan.surfaceInk?.layers[0]?.strokes).toHaveLength(2);
  });

  it("refuses to open when a flipped byte breaks the required model", async () => {
    const { written } = await realisticProject();
    const archive = await readStudioZipArchive(written.bytes);
    const modelEntry = archive.getEntry("model/Polybot.vrm");
    const corrupted = written.bytes.slice();
    corrupted[(modelEntry?.dataOffset ?? 0) + 4096] ^= 0xff;
    const read = project(await readCharacterProjectArchive(corrupted));
    expect(read.issues[0]).toMatchObject({ code: "entry-unreadable", path: "model/Polybot.vrm" });
    expect(() => decodeCharacterProjectEntries(read)).toThrow(expect.objectContaining({ code: "model-missing" }));
  });

  it("reports a missing entry and restores the rest", async () => {
    const { written, document } = await realisticProject();
    const read = project(await readCharacterProjectArchive(rezip(written.bytes, (files) => { delete files["state/surface-ink.json"]; })));
    expect(read.issues).toEqual([expect.objectContaining({ code: "entry-missing", role: "surface-ink", path: "state/surface-ink.json" })]);
    const plan = decodeCharacterProjectEntries(read);
    expect(plan.surfaceInk).toBeNull();
    expect(plan.documentV3).toEqual(document);
  });

  it("drops an entry that fails its existing validator instead of half-applying it", async () => {
    const { written } = await realisticProject();
    const project1 = await readCharacterProjectArchive(written.bytes);
    const read = project(project1);
    const brokenGroom = new Map(read.files);
    brokenGroom.set("state/groom.json", encode({ version: 1, topologyRevision: "", groups: [] }));
    const plan = decodeCharacterProjectEntries({ ...read, files: brokenGroom });
    expect(plan.groom).toBeNull();
    expect(plan.issues).toEqual([expect.objectContaining({ code: "entry-invalid", role: "groom" })]);
  });

  it("refuses an unknown future schema before reading entries", async () => {
    const { written } = await realisticProject();
    const future = rezip(written.bytes, (files) => {
      const manifest = JSON.parse(new TextDecoder().decode(files["character-package.json"]));
      files["character-package.json"] = encode({ ...manifest, schemaVersion: 2 });
    });
    await expect(readCharacterProjectArchive(future)).rejects.toMatchObject({ code: "schema-newer", message: expect.stringContaining("v2") });
  });

  it("migrates older manifests only through explicit steps", async () => {
    const { written } = await realisticProject();
    const current = JSON.parse(JSON.stringify(written.manifest)) as Record<string, unknown>;
    const legacy: Record<string, unknown> = { ...current, schemaVersion: 0, title: current.displayName };
    delete legacy.displayName;
    const migrate = vi.fn((value: Record<string, unknown>) => {
      const { title, ...rest } = value;
      return { ...rest, displayName: title, schemaVersion: 1 };
    });
    expect(migrateCharacterProjectManifest(legacy, [{ from: 0, migrate }]).displayName).toBe(written.manifest.displayName);
    expect(migrate).toHaveBeenCalledTimes(1);
    expect(() => migrateCharacterProjectManifest(legacy)).toThrow(expect.objectContaining({ code: "schema-unsupported" }));
  });

  it("recognises a Blender character package by its manifest kind", async () => {
    const zip = zipSync({ "delivery/character-package.json": encode({ schemaVersion: 1, kind: "toonstudio.character-package" }) });
    await expect(readCharacterProjectArchive(zip)).resolves.toEqual({ kind: "blender-package" });
  });
});

const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ (crcTable[(crc ^ byte) & 0xff] ?? 0);
  return (crc ^ 0xffffffff) >>> 0;
}

interface RawEntry { readonly name: string; readonly data: Uint8Array; readonly method?: 0 | 8; readonly declaredSize?: number }

/** 일부러 잘못된 ZIP을 만든다(fflate는 중복 이름·거짓 크기를 만들지 않는다). */
function rawZip(entries: readonly RawEntry[], declaredCount = entries.length): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = new TextEncoder().encode(entry.name);
    const size = entry.declaredSize ?? entry.data.byteLength;
    const header = (signature: number, centralRecord: boolean) => {
      const bytes = new Uint8Array((centralRecord ? 46 : 30) + name.byteLength);
      const view = new DataView(bytes.buffer);
      view.setUint32(0, signature, true);
      const base = centralRecord ? 2 : 0;
      if (centralRecord) view.setUint16(4, 20, true);
      view.setUint16(4 + base, 20, true);
      view.setUint16(8 + base, entry.method ?? 0, true);
      view.setUint32(14 + base, crc32(entry.data), true);
      view.setUint32(18 + base, entry.data.byteLength, true);
      view.setUint32(22 + base, size, true);
      view.setUint16(26 + base, name.byteLength, true);
      if (centralRecord) view.setUint32(42, offset, true);
      bytes.set(name, centralRecord ? 46 : 30);
      return bytes;
    };
    const local = header(0x04034b50, false);
    central.push(header(0x02014b50, true));
    parts.push(local, entry.data);
    offset += local.byteLength + entry.data.byteLength;
  }
  const centralBytes = central.reduce((sum, part) => sum + part.byteLength, 0);
  const eocd = new Uint8Array(22);
  const view = new DataView(eocd.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, declaredCount, true);
  view.setUint16(10, declaredCount, true);
  view.setUint32(12, centralBytes, true);
  view.setUint32(16, offset, true);
  return new Uint8Array(Buffer.concat([...parts, ...central, eocd]));
}

describe("character project file — zip safety (rejected before inflation)", () => {
  const manifest = encode({ kind: CHARACTER_PROJECT_KIND, schemaVersion: 1 });
  const cases: readonly [string, Uint8Array, RegExp][] = [
    ["path traversal", rawZip([{ name: "character-package.json", data: manifest }, { name: "../escape.json", data: manifest }]), /안전하지 않은 파일 경로/u],
    ["absolute path", rawZip([{ name: "/character-package.json", data: manifest }]), /안전하지 않은 파일 경로/u],
    ["duplicate names", rawZip([{ name: "character-package.json", data: manifest }, { name: "Character-Package.json", data: manifest }]), /두 번 들어 있어요/u],
    ["oversized entry", rawZip([{ name: "character-package.json", data: manifest, method: 8, declaredSize: 300_000_000 }]), /크기 한도/u],
    ["too many entries", rawZip([{ name: "character-package.json", data: manifest }], 400), /파일 수가 안전 한도/u],
    ["zip bomb ratio", rawZip([{ name: "character-package.json", data: new Uint8Array(64), method: 8, declaredSize: 64 * 1_000 }]), /압축 폭탄/u],
  ];
  it.each(cases)("rejects %s", async (_label, zip, message) => {
    const inflateRaw = vi.fn(async () => new Uint8Array());
    const failure = await readCharacterProjectArchive(zip, { inflateRaw }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(CharacterProjectError);
    expect(failure).toMatchObject({ code: "zip-unsafe", message: expect.stringMatching(message) });
    expect(inflateRaw).not.toHaveBeenCalled();
  });
});
