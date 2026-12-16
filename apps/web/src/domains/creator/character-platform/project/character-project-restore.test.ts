import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { unzipSync, zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";

import { sanitizeAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { CharacterAuthoringAuthority } from "../application/character-authoring-authority";
import { validateCharacterDocumentV3, type CharacterDocumentV3 } from "../document/character-document-document";
import { createEmptyCharacterSurfaceInkDocument } from "../surface-ink/character-surface-ink";

import { sha256Hex } from "./character-project-format";
import { rebaseCharacterDocumentV3Identity } from "./character-project-identity";
import { openCharacterProjectFile } from "./character-project-open";
import { restoreCharacterProject, type CharacterProjectRestoreDependencies, type CharacterProjectRestoreLive } from "./character-project-restore";
import {
  buildCharacterProjectFile,
  type CharacterProjectSaveCapture,
  type CharacterProjectSaveDependencies,
  type CharacterProjectSavePaintRuntime,
} from "./character-project-save";
import {
  FIXTURE_MODEL_ID,
  fixtureAvatarForge,
  fixtureDocument,
  fixtureModelBytes,
  fixturePaintSettings,
  fixturePngBytes,
  fixturePreset,
} from "./character-project.test-fixture";

import type { CharacterPartPresetV1 } from "../presets/character-part-preset";
import type { CharacterProjectSurfacePaintPlan } from "./character-project-decode";

const DEVICE_B_MODEL_ID = "device-b-model-9";

function freshDocument(modelId: string): CharacterDocumentV3 {
  const document = fixtureDocument(modelId);
  return validateCharacterDocumentV3({ ...document, recipe: { ...document.recipe, slots: {} }, surfaceInk: createEmptyCharacterSurfaceInkDocument(), revision: 0 });
}

async function deviceA() {
  const model = fixtureModelBytes();
  const png = fixturePngBytes();
  const paint = fixturePaintSettings(png, await sha256Hex(png));
  const document = fixtureDocument();
  const forge = fixtureAvatarForge();
  const presets: CharacterPartPresetV1[] = [
    fixturePreset("eyes:authored-here", FIXTURE_MODEL_ID, "eyes:round"),
    fixturePreset("eyes:applied", "other-model", "eyes:cat"),
    fixturePreset("eyes:unrelated", "other-model", "eyes:sleepy"),
  ];
  const h = poserTestHost({
    activeModelId: FIXTURE_MODEL_ID,
    status: "ready",
    vrm: {},
    libraryEntries: [{ id: FIXTURE_MODEL_ID, name: "폴리봇 (내 모델)", source: "sqlite-opfs", thumbnail: null, createdAt: 0, updatedAt: 0, contentHash: `sha256:${await sha256Hex(model)}`, byteSize: model.byteLength }],
    avatarForgeState: forge,
  });
  const dependencies: CharacterProjectSaveDependencies = {
    fetchBundledModel: async () => null,
    readStoredModel: async () => new Blob([model.slice()]),
    collectPaint: async () => ({ settings: paint, pngs: new Map([[paint.textures[0]?.hash ?? "", png]]) }),
    captureThumbnail: async () => png,
  };
  return { model, png, paint, document, forge, presets, h, dependencies };
}

/** 다른 브라우저: 모델이 없고, 설치하면 새 UUID를 받는다. */
function deviceB(options: { readonly forgeSupported?: boolean } = {}) {
  const calls: string[] = [];
  let authority: CharacterAuthoringAuthority | null = null;
  let installed: Uint8Array | null = null;
  const presets: CharacterPartPresetV1[] = [];
  const paintRuntime = { kind: "fake-paint-runtime" };
  const h = poserTestHost({
    activeModelId: "",
    status: "empty",
    vrm: null,
    libraryEntries: [],
    avatarForgeState: fixtureAvatarForge(),
    proportionRigStatus: "empty",
    texturePaintRuntimeRef: { current: null },
    async handleGeneratedVrmFile(file: File) {
      calls.push("install");
      installed = new Uint8Array(await file.arrayBuffer());
      h.libraryEntries = [{ id: DEVICE_B_MODEL_ID, name: file.name, source: "sqlite-opfs", thumbnail: null, createdAt: 1, updatedAt: 1, contentHash: `sha256:${await sha256Hex(installed)}`, byteSize: installed.byteLength }];
      Object.assign(h, { activeModelId: DEVICE_B_MODEL_ID, status: "ready", vrm: {}, proportionRigStatus: "ready", avatarForgeState: sanitizeAvatarForgeState({}) });
      Object.assign(h, { texturePaintRuntimeRef: { current: paintRuntime } });
      authority = new CharacterAuthoringAuthority(freshDocument(DEVICE_B_MODEL_ID));
    },
    loadModelFromLibraryEntry: vi.fn((entry: { id: string }) => {
      calls.push(`load:${entry.id}`);
      Object.assign(h, { activeModelId: entry.id, status: "ready", vrm: {}, proportionRigStatus: "ready" });
      Object.assign(h, { texturePaintRuntimeRef: { current: paintRuntime } });
      authority = new CharacterAuthoringAuthority(freshDocument(entry.id));
    }),
    handleAvatarForgeChange(state: unknown) {
      calls.push("forge");
      const next = sanitizeAvatarForgeState(state);
      h.avatarForgeState = options.forgeSupported === false ? { ...next, proportions: sanitizeAvatarForgeState({}).proportions } : next;
      if (options.forgeSupported === false) h.error = "이 VRM은 안전한 관절 비율 편집을 지원하지 않아요.";
    },
  });
  const read = (): CharacterProjectRestoreLive => {
    const current = authority;
    return {
      h,
      authoring: {
        hydrated: current !== null,
        get snapshot() { return current ? current.getSnapshot() : { document: freshDocument("unloaded") }; },
        dispatch: (command) => {
          calls.push(`dispatch:${command.operations.map((operation) => operation.kind).join("+")}`);
          if (!current) throw new Error("not hydrated");
          return current.dispatch(command);
        },
        saveNow: async () => true,
      },
      hostRuntime: { pending: false, error: null },
      presets,
      importPresets: async (json) => {
        calls.push("presets");
        const values = JSON.parse(json) as CharacterPartPresetV1[];
        presets.push(...values);
        return values.length;
      },
    };
  };
  const painted: { runtime: unknown; paint: CharacterProjectSurfacePaintPlan }[] = [];
  const dependencies: Partial<CharacterProjectRestoreDependencies> = {
    sleep: async () => undefined,
    fetchBundledModel: async () => null,
    findStoredModelByHash: async () => null,
    rehydratePaint: async (runtime, paint) => {
      calls.push("paint");
      painted.push({ runtime, paint });
    },
  };
  /** 사용자가 다른 캐릭터를 고른 것처럼 호스트·권위·페인트 런타임을 바꾼다(기록에는 남기지 않는다). */
  const switchTo = (modelId: string) => {
    Object.assign(h, { activeModelId: modelId, status: "ready", vrm: {}, proportionRigStatus: "ready" });
    Object.assign(h, { texturePaintRuntimeRef: { current: { kind: "other-paint-runtime" } } });
    authority = new CharacterAuthoringAuthority(freshDocument(modelId));
  };
  return { h, read, calls, presets, painted, dependencies, paintRuntime, switchTo, installed: () => installed, authority: () => authority };
}

describe("character project file — save on one device, open on another", () => {
  it("restores the same state through the existing install, document, forge, paint and preset paths", async () => {
    const a = await deviceA();
    const saved = await buildCharacterProjectFile({
      h: a.h, document: a.document, presets: a.presets, projectId: "project-roundtrip-1", createdAt: "2026-12-01T00:00:00.000Z",
      now: new Date("2026-12-01T01:00:00.000Z"), dependencies: a.dependencies,
    });
    expect(saved.manifest.model).toMatchObject({ storage: "embedded", source: { kind: "library" }, sourceModelId: FIXTURE_MODEL_ID });
    expect(saved.manifest.model.license.receipt?.licenseIdentifier).toBe("CC0");
    expect(saved.fileName).toMatch(/\.toonchar\.zip$/u);

    const plan = await openCharacterProjectFile(new File([saved.bytes], saved.fileName));
    expect(plan.issues).toEqual([]);
    const b = deviceB();
    const steps: string[] = [];
    const report = await restoreCharacterProject(plan, { read: b.read, dependencies: b.dependencies, onStep: (step) => steps.push(step) });

    expect(report.issues).toEqual([]);
    expect(report.modelId).toBe(DEVICE_B_MODEL_ID);
    // 저장 대상 키는 복원이 실제로 쓴(기기 ID를 옮긴) 문서다.
    expect(report.documentId).toBe(`character-shaper:${DEVICE_B_MODEL_ID}`);
    expect(report.restored).toEqual(expect.arrayContaining(["model", "character-document-v3", "surface-ink", "avatar-forge", "surface-paint", "surface-paint-png", "presets"]));
    expect(b.calls).toEqual(["install", "dispatch:restore-document", "forge", "paint", "presets"]);
    expect(steps).toEqual(["model", "document", "forge", "paint", "presets"]);
    // 모델: 바이트 그대로.
    expect(Buffer.from(b.installed() ?? []).equals(Buffer.from(a.model))).toBe(true);
    // 저작 문서: 기기 ID만 옮기고 나머지는 같다. 한 번의 실행 취소 단계다.
    const snapshot = b.authority()?.getSnapshot();
    const expected = rebaseCharacterDocumentV3Identity(a.document, { modelId: FIXTURE_MODEL_ID, documentId: a.document.documentId }, { modelId: DEVICE_B_MODEL_ID, documentId: `character-shaper:${DEVICE_B_MODEL_ID}` });
    for (const section of ["recipe", "surfaceInk", "groom", "pose", "expression", "look", "deformation", "topology"] as const) {
      expect(snapshot?.document[section]).toEqual(expected[section]);
    }
    expect(snapshot?.document.surfaceInk.layers[0]?.strokes[0]?.topologyRevision).toBe(`${DEVICE_B_MODEL_ID}:Root/Body:geometry-v2:5f2c`);
    // 기기 A의 모델 ID는 어디에도(호환 투영 지문 문자열 안까지) 남지 않는다.
    expect(JSON.stringify(snapshot?.document)).not.toContain(FIXTURE_MODEL_ID);
    const fingerprint = snapshot?.document.sourceReceipts.find((receipt) => receipt.kind === "compatibility-projection")?.sourceFingerprint;
    expect(typeof fingerprint === "string" ? JSON.parse(fingerprint).model.assetId : null).toBe(DEVICE_B_MODEL_ID);
    expect(snapshot?.historyLength).toBe(1);
    expect(snapshot?.recentLabels).toEqual(["프로젝트 파일 열기"]);
    expect(report.documentUndoable).toBe(true);
    // 아바타 포지: 둘레까지 같다.
    expect(sanitizeAvatarForgeState(b.h.avatarForgeState)).toEqual(a.forge);
    // 표면 페인팅: 같은 기록, 같은 PNG 바이트.
    expect(b.painted[0]?.runtime).toBe(b.paintRuntime);
    expect(b.painted[0]?.paint.settings).toEqual(a.paint);
    expect(Buffer.from(b.painted[0]?.paint.pngs.get(a.paint.textures[0]?.hash ?? "") ?? []).equals(Buffer.from(a.png))).toBe(true);
    // 프리셋: 이 캐릭터와 관련된 두 개만, 모델 ID를 옮겨서.
    expect(b.presets.map((preset) => [preset.presetId, preset.sourceModel.assetId])).toEqual([
      ["eyes:authored-here", DEVICE_B_MODEL_ID],
      ["eyes:applied", "other-model"],
    ]);
  });

  it("reports what could not be applied and restores the rest", async () => {
    const a = await deviceA();
    const saved = await buildCharacterProjectFile({ h: a.h, document: a.document, presets: [], projectId: "project-partial-1", createdAt: "2026-12-01T00:00:00.000Z", dependencies: a.dependencies });
    const full = await openCharacterProjectFile(new File([saved.bytes], saved.fileName));
    const plan = { ...full, documentV3: null };
    const b = deviceB({ forgeSupported: false });
    const report = await restoreCharacterProject(plan, {
      read: b.read, settleTimeoutMs: 50,
      dependencies: { ...b.dependencies, rehydratePaint: async () => { throw new Error("binding-missing"); } },
    });
    // 체형이 적용되지 않으면 포지 처리기를 한 번 더 부른 뒤 포기한다.
    expect(b.calls).toEqual(["install", "dispatch:replace-surface-ink", "forge", "forge"]);
    expect(report.restored).toEqual(["model", "surface-ink"]);
    expect(report.issues.map((issue) => [issue.role, issue.code])).toEqual([["avatar-forge", "entry-not-applied"], ["surface-paint", "entry-not-applied"]]);
    expect(report.issues[0]?.detail).toContain("관절 비율");
    expect(report.issues[1]?.detail).toBe("binding-missing");
    expect(b.authority()?.getSnapshot().document.surfaceInk).toEqual(rebaseCharacterDocumentV3Identity(a.document,
      { modelId: FIXTURE_MODEL_ID, documentId: a.document.documentId }, { modelId: DEVICE_B_MODEL_ID, documentId: `character-shaper:${DEVICE_B_MODEL_ID}` }).surfaceInk);
  });

  it("stores a reference when the model bytes are unavailable and refuses to open where that model is missing", async () => {
    const a = await deviceA();
    const saved = await buildCharacterProjectFile({
      h: a.h, document: a.document, presets: [], projectId: "project-reference-1", createdAt: "2026-12-01T00:00:00.000Z",
      dependencies: { ...a.dependencies, readStoredModel: async () => null },
    });
    expect(saved.manifest.model).toMatchObject({ storage: "reference", referenceReason: "library-row-missing", sha256: await sha256Hex(a.model) });
    expect(saved.manifest.entries.some((entry) => entry.role === "model")).toBe(false);
    expect(saved.notes.map((note) => note.code)).toContain("model-reference");
    const plan = await openCharacterProjectFile(new File([saved.bytes], saved.fileName));
    const b = deviceB();
    await expect(restoreCharacterProject(plan, { read: b.read, dependencies: b.dependencies })).rejects.toMatchObject({ code: "model-unresolved" });
    expect(b.calls).toEqual([]);

    const local = { id: "already-here", name: "폴리봇", source: "sqlite-opfs" as const, thumbnail: null, createdAt: 0, updatedAt: 0, contentHash: `sha256:${await sha256Hex(a.model)}` as const };
    const c = deviceB();
    const report = await restoreCharacterProject(plan, { read: c.read, dependencies: { ...c.dependencies, findStoredModelByHash: async () => local } });
    expect(c.calls[0]).toBe("load:already-here");
    expect(report.modelId).toBe("already-here");
  });

  it("prefers the bundled catalog entry when the embedded bytes match the bundled file", async () => {
    const a = await deviceA();
    const bundledHost = { ...a.h, activeModelId: "polybot", libraryEntries: [{ id: "polybot", name: "폴리봇 (로봇)", source: "sample" as const, thumbnail: null, createdAt: 0, updatedAt: 0 }] };
    const saved = await buildCharacterProjectFile({
      h: bundledHost, document: fixtureDocument("polybot"), presets: [], projectId: "project-bundled-1", createdAt: "2026-12-01T00:00:00.000Z",
      dependencies: { ...a.dependencies, fetchBundledModel: async () => a.model },
    });
    expect(saved.manifest.model.source).toEqual({ kind: "bundled", bundledId: "polybot" });
    const plan = await openCharacterProjectFile(new File([saved.bytes], saved.fileName));
    const b = deviceB();
    const report = await restoreCharacterProject(plan, { read: b.read, dependencies: { ...b.dependencies, fetchBundledModel: async () => a.model } });
    expect(b.calls.slice(0, 2)).toEqual(["load:polybot", "dispatch:restore-document"]);
    expect(report.modelId).toBe("polybot");
  });

  it("reports 3D pen strokes as restored when the document carried them past a damaged side file", async () => {
    const a = await deviceA();
    const saved = await buildCharacterProjectFile({ h: a.h, document: a.document, presets: [], projectId: "project-ink-side-1", createdAt: "2026-12-01T00:00:00.000Z", dependencies: a.dependencies });
    const files = unzipSync(saved.bytes);
    const ink = files["state/surface-ink.json"] as Uint8Array;
    ink[ink.indexOf(0x30)] = 0x31; // 같은 길이로 숫자 하나를 바꿔 SHA-256만 어긋나게 한다.
    const damaged = zipSync(Object.fromEntries(Object.entries(files).map(([path, data]) => [path, [data, { level: 0 }]])));
    const plan = await openCharacterProjectFile(new File([damaged], saved.fileName));
    expect(plan.surfaceInk).toBeNull();
    const b = deviceB();
    const report = await restoreCharacterProject(plan, { read: b.read, dependencies: b.dependencies });
    expect(report.restored).toContain("surface-ink");
    expect(report.issues.filter((issue) => !issue.informational)).toEqual([]);
    expect(b.authority()?.getSnapshot().document.surfaceInk.layers[0]?.strokes).toHaveLength(2);
  });

  it("writes byte-identical files for the same state and save time", async () => {
    const a = await deviceA();
    const input = { h: a.h, document: a.document, presets: a.presets, projectId: "project-stable-1", createdAt: "2026-12-01T00:00:00.000Z", dependencies: a.dependencies };
    const first = await buildCharacterProjectFile({ ...input, now: new Date("2026-12-01T02:00:00.000Z") });
    const second = await buildCharacterProjectFile({ ...input, now: new Date("2026-12-01T02:00:00.000Z") });
    expect(Buffer.from(second.bytes).equals(Buffer.from(first.bytes))).toBe(true);
  });
});

describe("character project file — a save reads one consistent snapshot", () => {
  it("uses the paint runtime and capture taken when save was pressed, not refs that changed while reading the model", async () => {
    const a = await deviceA();
    // 런타임·장면의 내용은 보지 않고 어느 객체가 쓰였는지만 본다.
    const clickRuntime = { kind: "click-time-runtime" } as unknown as CharacterProjectSavePaintRuntime;
    const clickCapture = { kind: "click-time-capture" } as unknown as CharacterProjectSaveCapture;
    const h = poserTestHost({ ...a.h, texturePaintRuntimeRef: { current: clickRuntime }, captureRef: { current: clickCapture } });
    const seen: unknown[] = [];
    await buildCharacterProjectFile({
      h, document: a.document, presets: [], projectId: "project-snapshot-1", createdAt: "2026-12-01T00:00:00.000Z",
      sources: { paintRuntime: clickRuntime, capture: clickCapture },
      dependencies: {
        ...a.dependencies,
        readStoredModel: async () => {
          Object.assign(h, { texturePaintRuntimeRef: { current: { kind: "later-runtime" } } });
          Object.assign(h, { captureRef: { current: { kind: "later-capture" } } });
          return new Blob([a.model.slice()]);
        },
        collectPaint: async (runtime) => { seen.push(runtime); return null; },
        captureThumbnail: async (capture) => { seen.push(capture); return a.png; },
      },
    });
    expect(seen).toEqual([clickRuntime, clickCapture]);
  });

  it("stops with a clear message when the model changes during the save", async () => {
    const a = await deviceA();
    let current = true;
    const collectPaint = vi.fn(async () => null);
    const captureThumbnail = vi.fn(async () => a.png);
    const failure = await buildCharacterProjectFile({
      h: a.h, document: a.document, presets: [], projectId: "project-snapshot-2", createdAt: "2026-12-01T00:00:00.000Z",
      isCurrent: () => current,
      dependencies: {
        ...a.dependencies,
        readStoredModel: async () => { current = false; return new Blob([a.model.slice()]); },
        collectPaint,
        captureThumbnail,
      },
    }).catch((error: unknown) => error);
    expect(failure).toMatchObject({ code: "target-changed", message: expect.stringContaining("바뀌어") });
    expect(collectPaint).not.toHaveBeenCalled();
    expect(captureThumbnail).not.toHaveBeenCalled();
  });
});

describe("character project file — the open stays on the character it restored", () => {
  const SWITCHED = "다른 캐릭터로 바뀌어 적용하지 않았어요";

  async function savedPlan() {
    const a = await deviceA();
    const saved = await buildCharacterProjectFile({
      h: a.h, document: a.document, presets: a.presets, projectId: "project-target-1", createdAt: "2026-12-01T00:00:00.000Z", dependencies: a.dependencies,
    });
    return openCharacterProjectFile(new File([saved.bytes], saved.fileName));
  }

  it("stops before the body shape when another character is picked, and never writes into it", async () => {
    const plan = await savedPlan();
    const b = deviceB();
    const report = await restoreCharacterProject(plan, {
      read: b.read, dependencies: b.dependencies,
      onStep: (step) => { if (step === "forge") b.switchTo("someone-else"); },
    });
    expect(b.calls).toEqual(["install", "dispatch:restore-document"]);
    expect(b.painted).toEqual([]);
    expect(b.presets).toEqual([]);
    expect(report.restored).toEqual(["model", "character-document-v3", "surface-ink"]);
    expect(report.issues.map((issue) => [issue.role, issue.code])).toEqual([
      ["avatar-forge", "entry-not-applied"], ["surface-paint", "entry-not-applied"], ["presets", "entry-not-applied"],
    ]);
    for (const issue of report.issues) expect(issue.message).toContain(SWITCHED);
  });

  it("does not take another character's paint runtime while waiting for paint to get ready", async () => {
    const plan = await savedPlan();
    const b = deviceB();
    let ticks = 0;
    const report = await restoreCharacterProject(plan, {
      read: b.read,
      dependencies: {
        ...b.dependencies,
        sleep: async () => {
          if (b.h.texturePaintPersistenceStatus !== "restoring" || ++ticks !== 2) return;
          b.switchTo("someone-else");
          b.h.texturePaintPersistenceStatus = "idle";
        },
      },
      onStep: (step) => { if (step === "paint") b.h.texturePaintPersistenceStatus = "restoring"; },
    });
    expect(b.painted).toEqual([]);
    expect(report.restored).toEqual(["model", "character-document-v3", "surface-ink", "avatar-forge"]);
    expect(report.issues.map((issue) => [issue.role, issue.code])).toEqual([["surface-paint", "entry-not-applied"], ["presets", "entry-not-applied"]]);
    for (const issue of report.issues) expect(issue.message).toContain(SWITCHED);
  });

  it("restores into the loaded model without reloading it when that model is already active", async () => {
    const a = await deviceA();
    const bundledHost = { ...a.h, activeModelId: "polybot", libraryEntries: [{ id: "polybot", name: "폴리봇 (로봇)", source: "sample" as const, thumbnail: null, createdAt: 0, updatedAt: 0 }] };
    const saved = await buildCharacterProjectFile({
      h: bundledHost, document: fixtureDocument("polybot"), presets: [], projectId: "project-bundled-2", createdAt: "2026-12-01T00:00:00.000Z",
      dependencies: { ...a.dependencies, fetchBundledModel: async () => a.model },
    });
    const plan = await openCharacterProjectFile(new File([saved.bytes], saved.fileName));
    const b = deviceB();
    b.h.loadModelFromLibraryEntry(bundledHost.libraryEntries[0]);
    b.calls.length = 0;
    const report = await restoreCharacterProject(plan, { read: b.read, dependencies: { ...b.dependencies, fetchBundledModel: async () => a.model } });
    expect(b.h.loadModelFromLibraryEntry).toHaveBeenCalledTimes(1);
    expect(b.calls[0]).toBe("dispatch:restore-document");
    expect(report.modelId).toBe("polybot");
    expect(report.restored).toContain("character-document-v3");
  });

  it("waits for the reloaded model's new VRM instead of trusting the previous render", async () => {
    const plan = await savedPlan();
    const b = deviceB();
    // 이 기기에 같은 모델이 이미 떠 있지만 라이브러리 행에 해시가 없어 같은 모델인지 알 수 없다 → 설치 경로로 다시 불러온다.
    const previousVrm = poserTestHost({ vrm: {} }).vrm;
    Object.assign(b.h, { activeModelId: DEVICE_B_MODEL_ID, status: "ready", vrm: previousVrm, proportionRigStatus: "ready" });
    b.h.libraryEntries = [{ id: DEVICE_B_MODEL_ID, name: "폴리봇", source: "sqlite-opfs", thumbnail: null, createdAt: 0, updatedAt: 0 }];
    const install = b.h.handleGeneratedVrmFile;
    let pending: { readonly vrm: typeof previousVrm; sleeps: number } | null = null;
    b.h.handleGeneratedVrmFile = async (file: File) => {
      const result = await install(file);
      // 렌더가 아직 커밋되지 않아 이전 VRM이 보인다. 두 번 쉰 뒤에 새 VRM이 커밋된다.
      pending = { vrm: b.h.vrm, sleeps: 2 };
      b.h.vrm = previousVrm;
      return result;
    };
    const report = await restoreCharacterProject(plan, {
      read: b.read,
      dependencies: {
        ...b.dependencies,
        sleep: async () => {
          if (!pending || --pending.sleeps > 0) return;
          b.h.vrm = pending.vrm;
          pending = null;
          b.calls.push("commit");
        },
      },
    });
    expect(b.calls.slice(0, 3)).toEqual(["install", "commit", "dispatch:restore-document"]);
    expect(report.restored).toContain("avatar-forge");
  });
});
