/**
 * 검증을 마친 열기 계획을 앱의 기존 경로로만 적용한다(브라우저 전용, 화면에서 지연 로드).
 *
 * 순서와 이유:
 * 1. 모델 설치 — 번들 샘플은 바이트가 같을 때 카탈로그 항목으로(`loadModelFromLibraryEntry`), 그 밖에는
 *    Blender 패키지 가져오기와 같은 설치 경로(`handleGeneratedVrmFile`: 검증 → 라이브러리 저장 → 로드)로 넣는다.
 *    그 모델이 이미 떠 있고 준비됐으면 다시 불러오지 않는다. 불러올 때는 시작 전 VRM과 다른 새 VRM이 커밋된 뒤에야
 *    (이전 렌더의 ready 값을 믿지 않고) 저작 권위가 새 모델 문서로 수화되기를 기다린다. 모델을 다시 불러오면 기존 규칙대로
 *    포저·문서 기록이 새로 시작한다.
 * 2. 저작 문서 V3 — 기기별 ID를 옮긴 뒤 저작 권위에 명령 하나(`restore-document`, 문서가 깨졌으면 펜선·그룸 교체)로
 *    보낸다. 이 명령이 실행 취소 한 단계다. 표면 펜선 런타임은 이 문서를 그대로 그린다. 문서 적용(파츠 재생)이 끝날 때까지 기다린다.
 * 3. 아바타 포지 — 포지 변경 처리기(`handleAvatarForgeChange`)로 넣어 비율 리그와 둘레(`bodyShape`)가 적용되게 한다.
 *    문서의 체형 카드 재생이 사용자 비율을 덮지 않도록 문서 뒤에 둔다.
 * 4. 표면 페인팅 — 모든 PNG를 검증·해독한 뒤 한 번에 교체한다(`rehydrateStudioVrmTexturePaintRuntime`, `replaceDocument`).
 * 5. 프리셋 — 이 기기에 없는 ID만 기존 프리셋 저장소로 가져온다(같은 ID는 덮지 않는다).
 *
 * 모델 단계가 끝나면 대상(모델 ID·VRM 객체·복원할 저작 문서 ID)을 기록하고, 문서를 보내기 전·체형 시도 전후와 성공
 * 판정·페인트 런타임을 받기 전마다 대상이 그대로인지 확인한다. 어긋나면(다른 캐릭터로 바뀜) 남은 단계를 멈추고
 * "적용하지 않은 항목"으로 보고한다. 화면은 이 작업 동안 모델·캐릭터 전환을 잠그지만, 이 확인이 마지막 방어선이다.
 *
 * 어느 단계가 실패해도 그 항목만 이유와 함께 보고하고 다음 항목을 진행한다. 모델 설치 실패만 열기 전체를 멈춘다.
 */
import { sanitizeAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { verifyStudioVrmTexturePaintArtifact } from "../../vrm/studio-vrm-texture-paint-artifact";
import { rehydrateStudioVrmTexturePaintRuntime, studioVrmSurfacePaintTextureArtifactReceipt } from "../../vrm/studio-vrm-texture-paint-persistence";
import {
  canonicalizeVrmContentHash,
  durableVrmLibraryEntry,
  getStoredVrmModelByHash,
  SAMPLE_VRM_ENTRIES,
  savedLegacySampleVrmEntry,
  selectableSampleVrmUrl,
  type VrmLibraryEntry,
} from "../../vrm/vrm-library";

import { characterProjectIssue, characterProjectRoleLabel, type CharacterProjectIssue } from "./character-project-archive-read";
import { characterProjectDocumentCarries } from "./character-project-decode";
import { CharacterProjectError, sha256Hex, type CharacterProjectEntryRole } from "./character-project-format";
import {
  rebaseCharacterDocumentV3Identity,
  rebaseCharacterGroomIdentity,
  rebaseCharacterProjectPresets,
  rebaseCharacterSurfaceInkIdentity,
  type CharacterProjectIdentity,
} from "./character-project-identity";

import type { CharacterProjectOpenPlan, CharacterProjectSurfacePaintPlan } from "./character-project-decode";
import type { CharacterAuthoringCommand, CharacterAuthoringOperation, CharacterAuthoringReceipt } from "../application/character-authoring-authority";
import type { CharacterDocumentV3 } from "../document/character-document-document";
import type { CharacterPartPreset } from "../presets/character-part-preset";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

export type CharacterProjectRestoreStep = "model" | "document" | "forge" | "paint" | "presets";

export interface CharacterProjectAuthoringPort {
  readonly hydrated: boolean;
  readonly snapshot: { readonly document: CharacterDocumentV3 };
  dispatch(command: CharacterAuthoringCommand): CharacterAuthoringReceipt;
  saveNow(): Promise<boolean>;
}

/** 매 프레임 최신 렌더 값을 읽는 창구. 설치 뒤 권위·런타임 객체가 새로 만들어지므로 값을 붙잡아 두지 않는다. */
export interface CharacterProjectRestoreLive {
  readonly h: StudioVrmPoserHost;
  readonly authoring: CharacterProjectAuthoringPort;
  readonly hostRuntime: { readonly pending: boolean; readonly error: string | null };
  readonly presets: readonly CharacterPartPreset[];
  readonly importPresets: (json: string) => Promise<number>;
}

export type CharacterProjectPaintRuntime = Parameters<typeof rehydrateStudioVrmTexturePaintRuntime>[0];

export interface CharacterProjectRestoreDependencies {
  readonly fetchBundledModel: (url: string, signal?: AbortSignal) => Promise<Uint8Array | null>;
  readonly findStoredModelByHash: (hash: string) => Promise<VrmLibraryEntry | null>;
  readonly rehydratePaint: (runtime: CharacterProjectPaintRuntime, paint: CharacterProjectSurfacePaintPlan, signal?: AbortSignal) => Promise<void>;
  readonly sleep: (ms: number) => Promise<void>;
}

export interface CharacterProjectRestoreOptions {
  readonly read: () => CharacterProjectRestoreLive;
  readonly signal?: AbortSignal;
  readonly onStep?: (step: CharacterProjectRestoreStep) => void;
  /** 모델 설치·수화를 기다리는 한도(기본 90초). */
  readonly modelTimeoutMs?: number;
  /** 문서 적용·체형 리그·런타임 준비를 기다리는 한도(기본 15초). */
  readonly settleTimeoutMs?: number;
  readonly dependencies?: Partial<CharacterProjectRestoreDependencies>;
}

export interface CharacterProjectRestoreReport {
  readonly modelId: string;
  /** 복원이 실제로 쓴 저작 문서 ID(기기 ID를 옮긴 대상). 화면은 이 문서로 저장 대상을 기억한다. */
  readonly documentId: string;
  readonly restored: readonly CharacterProjectEntryRole[];
  readonly issues: readonly CharacterProjectIssue[];
  readonly notes: readonly string[];
  /** 저작 문서 복원이 실행 취소 한 단계로 기록됐는지. */
  readonly documentUndoable: boolean;
}

function aborted(): CharacterProjectError {
  return new CharacterProjectError("aborted", "프로젝트 파일 열기를 취소했어요.");
}

function reason(error: unknown): string | null {
  return error instanceof Error && error.message ? error.message.slice(0, 500) : null;
}

async function defaultFetchBundledModel(url: string, signal?: AbortSignal): Promise<Uint8Array | null> {
  try {
    const response = await fetch(url, { signal, credentials: "same-origin" });
    return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}

async function defaultFindStoredModelByHash(hash: string): Promise<VrmLibraryEntry | null> {
  const record = await getStoredVrmModelByHash(hash);
  return record ? durableVrmLibraryEntry(record) : null;
}

/** PNG를 모두 검증한 뒤 런타임 표면을 한 번에 바꾼다. 하나라도 실패하면 아무것도 바꾸지 않는다. */
async function defaultRehydratePaint(runtime: CharacterProjectPaintRuntime, paint: CharacterProjectSurfacePaintPlan, signal?: AbortSignal): Promise<void> {
  const artifacts = new Map<string, Awaited<ReturnType<typeof verifyStudioVrmTexturePaintArtifact>>>();
  for (const texture of paint.settings.textures) {
    if (artifacts.has(texture.hash)) continue;
    const bytes = paint.pngs.get(texture.hash);
    if (!bytes) throw new Error(`${texture.hash} PNG가 없어요.`);
    artifacts.set(texture.hash, await verifyStudioVrmTexturePaintArtifact(studioVrmSurfacePaintTextureArtifactReceipt(texture), bytes, { signal }));
  }
  await rehydrateStudioVrmTexturePaintRuntime(runtime, paint.settings, {
    replaceDocument: true,
    signal,
    dependencies: {
      getArtifact: async (hash) => {
        const artifact = artifacts.get(hash);
        if (!artifact) throw new Error(`${hash} PNG가 없어요.`);
        return artifact;
      },
    },
  });
}

function libraryEntries(h: StudioVrmPoserHost): readonly VrmLibraryEntry[] {
  return Array.isArray(h.libraryEntries) ? h.libraryEntries : [];
}

/** 기다림이 한도를 넘었다. 단계 대기(`settle`)는 이것만 "적용하지 못함"으로 바꾸고 다른 오류는 그대로 올린다. */
class RestoreTimeout extends CharacterProjectError {
  constructor(label: string) {
    super("restore-failed", `${label} 시간이 너무 오래 걸려 멈췄어요.`);
  }
}

/** 복원하던 대상(모델·VRM·저작 문서)이 바뀌었다. 남은 단계를 멈추고 적용하지 않은 항목으로 보고한다. */
class RestoreTargetLost extends Error {}

/** 저작 문서 단계가 맡는 역할(문서가 펜선·그룸을 싣고 있으면 함께 복원한다). */
function documentRoles(plan: CharacterProjectOpenPlan): CharacterProjectEntryRole[] {
  if (!plan.documentV3) return [...(plan.surfaceInk ? ["surface-ink" as const] : []), ...(plan.groom ? ["groom" as const] : [])];
  const document = plan.documentV3;
  return ["character-document-v3", ...(["surface-ink", "groom"] as const).filter((role) => characterProjectDocumentCarries(document, role))];
}

export async function restoreCharacterProject(
  plan: CharacterProjectOpenPlan,
  options: CharacterProjectRestoreOptions,
): Promise<CharacterProjectRestoreReport> {
  const deps: CharacterProjectRestoreDependencies = {
    fetchBundledModel: defaultFetchBundledModel,
    findStoredModelByHash: defaultFindStoredModelByHash,
    rehydratePaint: defaultRehydratePaint,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    ...options.dependencies,
  };
  const { read, signal } = options;
  const modelTimeout = options.modelTimeoutMs ?? 90_000;
  const settleTimeout = options.settleTimeoutMs ?? 15_000;
  const issues: CharacterProjectIssue[] = [...plan.issues];
  const notes: string[] = [];
  const restored: CharacterProjectEntryRole[] = [];
  const model = plan.manifest.model;

  const waitFor = async <T>(label: string, timeoutMs: number, check: (live: CharacterProjectRestoreLive) => T | null): Promise<T> => {
    const started = Date.now();
    for (;;) {
      if (signal?.aborted) throw aborted();
      const value = check(read());
      if (value !== null) return value;
      if (Date.now() - started > timeoutMs) throw new RestoreTimeout(label);
      await deps.sleep(40);
    }
  };
  // 렌더와 효과 사이에 런타임이 다시 바뀔 수 있으므로 조건이 연속 세 번(약 120 ms) 유지돼야 끝난 것으로 본다.
  const settle = async (label: string, check: (live: CharacterProjectRestoreLive) => boolean): Promise<boolean> => {
    let stable = 0;
    try {
      await waitFor(label, settleTimeout, (live) => {
        stable = check(live) ? stable + 1 : 0;
        return stable >= 3 ? true : null;
      });
      return true;
    } catch (error) {
      if (error instanceof RestoreTimeout) return false;
      throw error;
    }
  };
  // 불러오기를 시작하기 전의 VRM과 다른 새 VRM이 커밋돼야 끝난 것으로 본다(이전 렌더의 ready 값을 믿지 않는다).
  const modelReady = (id: string, previousVrm: unknown) => waitFor("모델 불러오기", modelTimeout, (live) => {
    const h = live.h;
    if (h.activeModelId === id && h.status === "error") {
      throw new CharacterProjectError("restore-failed", "프로젝트의 모델을 불러오지 못했어요.", typeof h.error === "string" ? h.error : null);
    }
    return h.activeModelId === id && h.status === "ready" && h.vrm && h.vrm !== previousVrm ? id : null;
  });

  // ── 1. 모델 ────────────────────────────────────────────────────────────────
  options.onStep?.("model");
  const host = read().h;
  if (host.cutPaintSession) {
    throw new CharacterProjectError("precondition", "작품 컷 채색을 편집하는 중에는 다른 프로젝트 파일을 열 수 없어요.");
  }
  // 이미 그 모델이 떠 있으면 다시 불러오지 않고 지금 저작 권위에 복원한다(앞의 내려받기를 기다린 뒤라 지금 값을 다시 읽는다).
  const alreadyActive = (id: string) => {
    const live = read().h;
    return live.activeModelId === id && live.status === "ready" && Boolean(live.vrm);
  };
  const loadEntry = async (entry: VrmLibraryEntry): Promise<string> => {
    if (alreadyActive(entry.id)) return entry.id;
    const live = read().h;
    const previousVrm: unknown = live.vrm;
    live.loadModelFromLibraryEntry(entry);
    return modelReady(entry.id, previousVrm);
  };
  const expectedHash = model.sha256 ? `sha256:${model.sha256}` : null;
  let modelId: string | null = null;
  if (model.source.kind === "bundled") {
    const bundledId = model.source.bundledId;
    const entry = SAMPLE_VRM_ENTRIES.find((candidate) => candidate.id === bundledId) ?? savedLegacySampleVrmEntry(bundledId);
    const url = selectableSampleVrmUrl(bundledId);
    let usable = Boolean(entry && url) && plan.model.kind === "reference";
    if (entry && url && plan.model.kind === "embedded" && model.sha256) {
      const bytes = await deps.fetchBundledModel(url, signal);
      usable = bytes !== null && await sha256Hex(bytes) === model.sha256;
    }
    if (entry && usable && typeof host.loadModelFromLibraryEntry === "function") modelId = await loadEntry(entry);
  }
  if (modelId === null && plan.model.kind === "embedded") {
    const local = expectedHash ? libraryEntries(host).find((entry) => canonicalizeVrmContentHash(entry.contentHash) === expectedHash) : undefined;
    if (local && alreadyActive(local.id)) modelId = local.id;
    else {
      if (typeof host.handleGeneratedVrmFile !== "function") {
        throw new CharacterProjectError("precondition", "이 화면에서는 모델을 설치할 수 없어요.");
      }
      // 라이브러리 이름은 파일 이름에서 온다. 저장 때 모델 이름을 그대로 써서 「내 모델」 목록에 같은 이름으로 보이게 한다.
      const extension = model.mediaType === "model/vrm" ? "vrm" : "glb";
      const previousVrm: unknown = read().h.vrm;
      await host.handleGeneratedVrmFile(new File([plan.model.bytes.slice()], `${model.name}.${extension}`, { type: "model/gltf-binary" }));
      const installedId = await waitFor("모델 설치", modelTimeout, (live) => {
        const installed = libraryEntries(live.h).find((entry) => canonicalizeVrmContentHash(entry.contentHash) === expectedHash);
        if (!installed && !live.h.isUploading && typeof live.h.libraryError === "string" && live.h.libraryError) {
          throw new CharacterProjectError("restore-failed", "프로젝트의 모델을 설치하지 못했어요.", live.h.libraryError);
        }
        return installed ? installed.id : null;
      });
      modelId = await modelReady(installedId, previousVrm);
      if (libraryEntries(read().h).find((entry) => entry.id === installedId)?.source === "memory") {
        notes.push("모델을 이 기기에 저장하지 못해 현재 탭에만 있어요. 새로 고치기 전에 프로젝트 파일로 다시 저장해 두세요.");
      }
    }
  }
  if (modelId === null && plan.model.kind === "reference" && expectedHash) {
    const local = libraryEntries(host).find((entry) => canonicalizeVrmContentHash(entry.contentHash) === expectedHash)
      ?? await deps.findStoredModelByHash(expectedHash);
    if (local && typeof host.loadModelFromLibraryEntry === "function") modelId = await loadEntry(local);
  }
  if (modelId === null) {
    throw new CharacterProjectError("model-unresolved", "프로젝트 파일에 모델 원본이 없고 이 기기에서도 같은 모델을 찾지 못해 열 수 없어요.", model.name);
  }
  restored.push("model");
  const targetId = modelId;
  const targetVrm: unknown = read().h.vrm;
  await waitFor("캐릭터 저작 문서 준비", modelTimeout, (live) => {
    if (live.h.activeModelId !== targetId || live.h.vrm !== targetVrm) {
      throw new CharacterProjectError("restore-failed", "프로젝트를 여는 동안 다른 캐릭터로 바뀌어 멈췄어요.");
    }
    return live.authoring.hydrated && live.authoring.snapshot.document.model.assetId === targetId
      && live.h.proportionRigStatus !== "applying" && live.h.proportionRigStatus !== "empty" ? true : null;
  });

  const current = read().authoring.snapshot.document;
  const from: CharacterProjectIdentity = { modelId: model.sourceModelId, documentId: model.sourceDocumentId };
  const to: CharacterProjectIdentity = { modelId: targetId, documentId: current.documentId };
  // 이 대상(모델 ID·VRM 객체·저작 문서)에만 쓴다. 사용자가 다른 캐릭터로 바꾸면 남은 단계를 멈춘다.
  const onTarget = (live: CharacterProjectRestoreLive) => live.h.activeModelId === targetId && live.h.vrm === targetVrm
    && live.h.status === "ready" && live.authoring.hydrated && live.authoring.snapshot.document.documentId === to.documentId;
  const assertTarget = (live: CharacterProjectRestoreLive = read()) => {
    if (!onTarget(live)) throw new RestoreTargetLost();
  };
  // 저작 문서 단계가 맡는 역할: 문서(와 문서가 실은 펜선·그룸), 그리고 문서를 못 쓸 때 대신 쓸 보조 파일.
  const documentStepRoles: readonly CharacterProjectEntryRole[] = [...new Set<CharacterProjectEntryRole>([
    ...documentRoles(plan),
    ...(plan.surfaceInk ? ["surface-ink" as const] : []),
    ...(plan.groom ? ["groom" as const] : []),
  ])];
  const pending = new Set<CharacterProjectEntryRole>([
    ...documentStepRoles,
    ...(plan.avatarForge ? ["avatar-forge" as const] : []),
    ...(plan.surfacePaint ? ["surface-paint" as const] : []),
    ...(plan.presets && plan.presets.length > 0 ? ["presets" as const] : []),
  ]);
  const settled = (...roles: readonly CharacterProjectEntryRole[]) => { for (const role of roles) pending.delete(role); };
  let documentUndoable = false;

  // ── 2. 저작 문서(펜선·그룸 포함) ──────────────────────────────────────────
  const restoreDocument = async () => {
    options.onStep?.("document");
    assertTarget();
    const operations: CharacterAuthoringOperation[] = [];
    const applied: CharacterProjectEntryRole[] = [];
    const tryOperation = (role: CharacterProjectEntryRole, build: () => CharacterAuthoringOperation) => {
      try {
        operations.push(build());
        applied.push(role);
      } catch (error) {
        settled(role);
        issues.push(characterProjectIssue("entry-not-applied", { role, path: null }, `${characterProjectRoleLabel(role)}: 이 모델에 맞추지 못해 복원하지 않았어요.`, reason(error)));
      }
    };
    const documentV3 = plan.documentV3;
    if (documentV3) tryOperation("character-document-v3", () => ({ kind: "restore-document", document: rebaseCharacterDocumentV3Identity(documentV3, from, to) }));
    if (operations.length > 0) {
      // 문서가 실어 온 펜선·그룸은 같은 명령으로 함께 복원된다.
      applied.push(...documentRoles(plan).filter((role) => role !== "character-document-v3"));
    } else {
      // 문서가 없거나 이 모델에 맞추지 못했으면 보조 파일의 펜선·그룸만 교체한다.
      const surfaceInk = plan.surfaceInk;
      const groom = plan.groom;
      if (surfaceInk) tryOperation("surface-ink", () => ({ kind: "replace-surface-ink", surfaceInk: rebaseCharacterSurfaceInkIdentity(surfaceInk, from, to) }));
      if (groom) tryOperation("groom", () => ({ kind: "replace-groom", groom: rebaseCharacterGroomIdentity(groom, from, to, current.topology.revision) }));
    }
    if (operations.length === 0) {
      settled(...documentStepRoles);
      return;
    }
    assertTarget();
    const authoring = read().authoring;
    const latest = authoring.snapshot.document;
    const receipt = authoring.dispatch({
      commandId: `character.project-open/${Date.now().toString(36)}`,
      label: "프로젝트 파일 열기",
      source: "user",
      expectedDocumentId: latest.documentId,
      expectedRevision: latest.revision,
      operations,
    });
    settled(...documentStepRoles);
    if (receipt.status === "applied" || receipt.status === "noop") {
      restored.push(...applied);
      documentUndoable = receipt.status === "applied";
      // 새 문서가 렌더에 반영된 뒤에야 문서 적용(파츠 재생) 대기 상태를 믿을 수 있다.
      if (documentUndoable) await settle("저작 문서 반영", (live) => { assertTarget(live); return live.authoring.snapshot.document !== latest; });
      if (!await authoring.saveNow()) {
        assertTarget();
        notes.push("복원한 저작 문서를 이 기기 저장소에 바로 저장하지 못했어요. 잠시 뒤 자동 저장을 다시 시도해요.");
      }
    } else {
      for (const role of applied) {
        issues.push(characterProjectIssue("entry-not-applied", { role, path: null }, `${characterProjectRoleLabel(role)}: 저작 문서에 적용하지 못했어요.`, receipt.reason));
      }
    }
    if (!await settle("저작 문서 적용", (live) => { assertTarget(live); return !live.hostRuntime.pending; })) {
      notes.push("저작 문서를 캐릭터에 적용하는 데 시간이 오래 걸리고 있어요. 화면이 바뀌지 않으면 저작 도구에서 다시 적용해 주세요.");
    }
    assertTarget();
    const hostError = read().hostRuntime.error;
    if (hostError) issues.push(characterProjectIssue("entry-not-applied", { role: "character-document-v3", path: null }, "저작 문서 일부를 이 모델에 적용하지 못했어요. 원본 문서는 보존했어요.", hostError));
  };

  // ── 3. 아바타 포지(체형 비율·둘레) ────────────────────────────────────────
  const restoreForge = async () => {
    if (!plan.avatarForge) return;
    options.onStep?.("forge");
    assertTarget();
    const expected = sanitizeAvatarForgeState(plan.avatarForge);
    const expectedProportions = JSON.stringify(expected.proportions);
    if (typeof read().h.handleAvatarForgeChange !== "function") {
      settled("avatar-forge");
      issues.push(characterProjectIssue("entry-not-applied", { role: "avatar-forge", path: null }, "이 화면에서는 아바타 포지를 적용할 수 없어요."));
      return;
    }
    // 포지 처리기는 캡처(새 모델의 라이브러리 썸네일 포함)·리그 적용 중에는 아무것도 하지 않으므로 한가해질 때 부르고,
    // 그 사이에 막혔으면 한 번 더 부른다. 부르기 전후와 성공 판정마다 대상이 그대로인지 확인한다.
    const idle = (live: CharacterProjectRestoreLive) => !live.h.isCapturing && !live.h.isThumbnailCapturing && !live.h.isSharingPose
      && live.h.proportionRigStatus !== "applying";
    let ok = false;
    for (let attempt = 0; attempt < 2 && !ok; attempt += 1) {
      assertTarget();
      await settle("체형 적용 준비", (live) => { assertTarget(live); return idle(live); });
      assertTarget();
      read().h.handleAvatarForgeChange(expected, { keepsHeight: true });
      ok = await settle("체형 적용", (live) => {
        assertTarget(live);
        return idle(live) && !live.hostRuntime.pending
          && JSON.stringify(sanitizeAvatarForgeState(live.h.avatarForgeState).proportions) === expectedProportions;
      });
    }
    settled("avatar-forge");
    if (ok) restored.push("avatar-forge");
    else {
      const latest = read().h;
      issues.push(characterProjectIssue("entry-not-applied", { role: "avatar-forge", path: null },
        "체형 비율(둘레 포함)을 이 모델에 적용하지 못했어요. 얼굴·헤어 값은 적용했어요.", typeof latest.error === "string" && latest.error ? latest.error : null));
    }
  };

  // ── 4. 표면 페인팅 ─────────────────────────────────────────────────────────
  const restorePaint = async () => {
    const paint = plan.surfacePaint;
    if (!paint) return;
    options.onStep?.("paint");
    assertTarget();
    let runtime: CharacterProjectPaintRuntime | null = null;
    try {
      // 런타임은 VRM마다 새로 만들어진다. 대상 VRM이 그대로일 때만 받는다.
      runtime = await waitFor("표면 페인팅 준비", settleTimeout, (live) => {
        assertTarget(live);
        return live.h.texturePaintPersistenceStatus === "restoring" ? null : live.h.texturePaintRuntimeRef?.current ?? null;
      });
    } catch (error) {
      if (!(error instanceof RestoreTimeout)) throw error;
    }
    if (!runtime) {
      settled("surface-paint");
      issues.push(characterProjectIssue("entry-not-applied", { role: "surface-paint", path: null }, "표면 페인팅을 받을 편집 화면이 준비되지 않아 복원하지 않았어요."));
      return;
    }
    try {
      await deps.rehydratePaint(runtime, paint, signal);
      settled("surface-paint");
      restored.push("surface-paint", "surface-paint-png");
      read().h.texturePaintInvalidateRef?.current?.();
    } catch (error) {
      if (signal?.aborted) throw aborted();
      // 다른 캐릭터로 바뀌어 런타임이 정리됐다면 그 사실로 보고한다.
      assertTarget();
      settled("surface-paint");
      issues.push(characterProjectIssue("entry-not-applied", { role: "surface-paint", path: null }, "표면 페인팅을 복원하지 못했어요. 칠은 하나도 바꾸지 않았어요.", reason(error)));
    }
  };

  // ── 5. 프리셋 ──────────────────────────────────────────────────────────────
  const restorePresets = async () => {
    if (!plan.presets || plan.presets.length === 0) return;
    options.onStep?.("presets");
    assertTarget();
    const live = read();
    const existing = new Set(live.presets.map((preset) => preset.presetId));
    const rebased = rebaseCharacterProjectPresets(plan.presets, from, to);
    const fresh = rebased.filter((preset) => !existing.has(preset.presetId));
    const imported = fresh.length === 0 ? 0 : await live.importPresets(JSON.stringify(fresh));
    settled("presets");
    if (imported === fresh.length) restored.push("presets");
    else issues.push(characterProjectIssue("entry-not-applied", { role: "presets", path: null }, "파츠 프리셋을 이 기기에 저장하지 못했어요."));
    if (fresh.length < rebased.length) notes.push(`같은 ID의 프리셋 ${rebased.length - fresh.length}개는 이 기기에 이미 있어 덮어쓰지 않았어요.`);
  };

  try {
    await restoreDocument();
    await restoreForge();
    await restorePaint();
    await restorePresets();
  } catch (error) {
    if (!(error instanceof RestoreTargetLost)) throw error;
    for (const role of pending) {
      issues.push(characterProjectIssue("entry-not-applied", { role, path: null }, `${characterProjectRoleLabel(role)}: 다른 캐릭터로 바뀌어 적용하지 않았어요.`));
    }
  }

  return Object.freeze({
    modelId: targetId,
    documentId: to.documentId,
    restored: Object.freeze(restored),
    issues: Object.freeze(issues),
    notes: Object.freeze(notes),
    documentUndoable,
  });
}
