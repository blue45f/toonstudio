/**
 * 캐릭터 셰이퍼 「프로젝트 파일로 저장 · 프로젝트 파일 열기」 상태 기계.
 *
 * - 형식·검증·복원 코드(fflate, ZIP 리더, 계약 검증기)는 버튼을 누를 때 동적 import로 불러온다.
 * - 저장은 사용자 제스처 안에서 저장 위치를 먼저 고른다(File System Access). 지원하지 않거나 쓸 수 없으면
 *   내려받기로 대신한다. 고른 파일 핸들은 이 탭 세션 동안만 "모델 + 저작 문서"(같은 캐릭터)별로 기억해 다시 저장할 때
 *   묻지 않는다. 같은 모델의 다른 캐릭터나 파일 선택 창으로 연 사본은 그 핸들에 묶지 않는다.
 * - 새로 고른 파일은 Chromium이 「바꾸기」 확인 즉시 비운다. 그래서 새 선택 창 뒤의 저장은 취소를 내지 않고, 만들기가
 *   실패하면 그 파일을 기억해 다시 누르면 같은 파일에 쓰게 하고 비어 있을 수 있다고 알린다.
 * - 저장은 누른 순간의 문서·표면 페인팅 런타임·캡처 장면·모델 신원으로 만들고, 열기·저장이 도는 동안에는
 *   `busyReason`으로 셰이퍼의 모델·캐릭터 전환과 편집을 잠근다(`withCharacterProjectFileLock`).
 * - 열기는 검증 → 확인(검토) → 적용 순서다. 확인 전에는 앱 상태를 바꾸지 않고, 실패하면 열기 전 선택을 되돌린다.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import "./character-project-file-i18n";

import type { CharacterShaperBinding } from "./character-shaper-ui-contract";
import type { CharacterProjectEntryRole } from "../character-platform/project/character-project-format";
import type { CharacterProjectOpenPlan } from "../character-platform/project/character-project-decode";
import type { CharacterProjectRestoreStep } from "../character-platform/project/character-project-restore";
import type { CharacterProjectSaveSources, CharacterProjectSaveStep } from "../character-platform/project/character-project-save";
import type { CharacterPlatformWorkbenchState } from "../character-platform/ui/use-character-platform-workbench";
import type { StudioVrmPoserHost } from "../vrm/StudioVrmPoserHost";

import {
  chooseSaveFileTarget,
  writeBlobToFileHandle,
  type FileHandleStoreLike,
  type FileSystemFileHandleLike,
} from "@/shared/lib/file-system-access";
import { translateNow } from "@/shared/lib/i18n";

/** 화면이 `t(key, vars, fallback)`로 푸는 문구 또는 형식 모듈이 만든 해요체 원문. */
export type CharacterProjectFileText =
  | { readonly key: string; readonly fallback: string; readonly vars?: Readonly<Record<string, string | number>> }
  | { readonly raw: string };

export interface CharacterProjectFileStatus {
  readonly tone: "progress" | "good" | "info" | "bad";
  readonly text: CharacterProjectFileText;
  readonly details: readonly CharacterProjectFileText[];
}

export interface CharacterProjectFileReview {
  readonly fileName: string;
  readonly displayName: string;
  readonly savedAt: string;
  readonly fromBlender: boolean;
  readonly modelName: string;
  readonly modelSize: string | null;
  readonly modelEmbedded: boolean;
  readonly licenseLine: string;
  readonly licensePersonal: boolean;
  readonly entries: readonly { readonly role: CharacterProjectEntryRole; readonly ok: boolean }[];
  /** 확인이 필요한 문제. */
  readonly issues: readonly CharacterProjectFileText[];
  /** 참고 정보(잃는 것이 없는 문제, 예: 저작 문서가 대신 복원하는 손상된 보조 파일). */
  readonly notes: readonly CharacterProjectFileText[];
  readonly thumbnailUrl: string | null;
}

export interface CharacterProjectFileControl {
  readonly busy: boolean;
  /** 열기·저장이 도는 동안 모델·캐릭터 전환과 편집을 막는 이유. 셰이퍼 바인딩의 `busyReason`에 접어 넣는다. */
  readonly busyReason: string | null;
  /** 앱 상태를 바꾸지 않고 고른 파일도 건드리지 않은 단계(검증·기억한 파일로 만드는 중)만 취소할 수 있다. */
  readonly cancellable: boolean;
  readonly status: CharacterProjectFileStatus | null;
  readonly review: CharacterProjectFileReview | null;
  readonly saveDisabledReason: CharacterProjectFileText | null;
  readonly openDisabledReason: CharacterProjectFileText | null;
  readonly save: () => void;
  readonly openFile: (file: File) => void;
  readonly confirmOpen: () => void;
  /** 검토를 그만둔다. 아직 파일을 확인하는 중이면 확인을 멈춘다(해독한 내용도 놓는다). */
  readonly cancelReview: () => void;
  readonly cancelTask: () => void;
  readonly dismiss: () => void;
}

type Phase =
  | { readonly kind: "idle" }
  | { readonly kind: "saving"; readonly step: CharacterProjectSaveStep | "target" | "write"; readonly cancellable: boolean }
  | { readonly kind: "reading" }
  | { readonly kind: "review"; readonly plan: CharacterProjectOpenPlan; readonly review: CharacterProjectFileReview }
  | { readonly kind: "opening"; readonly step: CharacterProjectRestoreStep }
  | { readonly kind: "done"; readonly status: CharacterProjectFileStatus };

const P = "studio.characterProjectFile";
const IDLE: Phase = Object.freeze({ kind: "idle" });
const text = (key: string, fallback: string, vars?: Readonly<Record<string, string | number>>): CharacterProjectFileText =>
  vars ? { key: `${P}.${key}`, fallback, vars } : { key: `${P}.${key}`, fallback };
const PICKER_TYPES = Object.freeze([{ description: "ToonStudio character project", accept: { "application/zip": [".zip"] } }]);
const PICKED_FILE_MAY_BE_EMPTY = text("pickedFileMayBeEmpty", "고른 파일이 비어 있을 수 있어요. 「프로젝트 파일로 저장」을 다시 누르면 같은 파일에 저장해요.");

interface RememberedProject {
  readonly projectId: string;
  readonly createdAt: string;
  readonly fileName: string;
}

/**
 * 이 탭 세션 동안만 기억한다(영속 저장소에 쓰지 않는다). 둘 다 모델 ID + 저작 문서 ID(같은 캐릭터)가 키다.
 * 파일 핸들을 프로젝트 ID가 아니라 캐릭터로 묶어, 같은 프로젝트의 사본을 연 다른 캐릭터가 이 파일에 쓰지 못하게 한다.
 */
const rememberedProjects = new Map<string, RememberedProject>();
const sessionHandles = new Map<string, FileSystemFileHandleLike>();
const SESSION_HANDLE_STORE: FileHandleStoreLike = Object.freeze({
  load: async (key: string) => sessionHandles.get(key) ?? null,
  store: async (key: string, handle: FileSystemFileHandleLike) => { sessionHandles.set(key, handle); return true; },
  forget: async (key: string) => sessionHandles.delete(key),
});

function characterKey(modelId: string, documentId: string): string {
  return `${modelId}\u0000${documentId}`;
}

export function forgetCharacterProjectFileSessionForTests(): void {
  rememberedProjects.clear();
  sessionHandles.clear();
}

/**
 * 프로젝트 파일 작업이 도는 동안 셰이퍼 바인딩을 잠근다: 라이브러리·에셋·편집 컨트롤(busyReason), 요약 바 모델 선택
 * (modelSwitchLockReason), 실행 취소·다시 실행. 작업이 없으면 같은 바인딩을 그대로 돌려준다.
 */
export function withCharacterProjectFileLock(binding: CharacterShaperBinding, reason: string | null): CharacterShaperBinding {
  if (!reason) return binding;
  return {
    ...binding,
    busyReason: reason,
    modelSwitchLockReason: reason,
    history: { ...binding.history, canUndo: false, canRedo: false },
    undo: () => undefined,
    redo: () => undefined,
  };
}

function newProjectId(): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; // NOSONAR S2245 비보안 식별자
  return `project-${random}`;
}

/** 저장 선택기에 미리 넣을 이름(형식 모듈의 파일 이름 규칙과 같다). 형식 코드는 지연 로드하므로 여기서 다시 만든다. */
function suggestedFileName(host: StudioVrmPoserHost): string {
  const entries: readonly { readonly id?: unknown; readonly name?: unknown }[] = Array.isArray(host.libraryEntries) ? host.libraryEntries : [];
  const name = entries.find((entry) => entry.id === host.activeModelId)?.name;
  const stem = (typeof name === "string" ? name : "").normalize("NFKC").replace(/[\\/:*?"<>|\s]+/gu, "-").replace(/-+/gu, "-").replace(/^[-.]+|[-.]+$/gu, "");
  return `${stem.length > 0 ? stem.slice(0, 48) : "character"}.toonchar.zip`;
}

function megabytes(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(2)} MB`;
}

function errorText(error: unknown): { readonly code: string | null; readonly message: string; readonly detail: string | null } {
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string" && error instanceof Error) {
    const detail = "detail" in error && typeof error.detail === "string" ? error.detail : null;
    return { code: error.code, message: error.message, detail };
  }
  if (error instanceof DOMException && error.name === "AbortError") return { code: "aborted", message: "", detail: null };
  return { code: null, message: error instanceof Error && error.message ? error.message : "알 수 없는 오류가 났어요.", detail: null };
}

function downloadBlob(blob: Blob, fileName: string): boolean {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function" || typeof document === "undefined") return false;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

type ProjectIssue = CharacterProjectOpenPlan["issues"][number];

function issueText(issue: ProjectIssue): CharacterProjectFileText {
  return { raw: issue.detail ? `${issue.message} (${issue.detail})` : issue.message };
}

/** 저작 문서가 이 역할의 내용을 싣고 있으면 그 행은 문서 기준이다(손상된 보조 파일과 상관없이 복원된다). */
function documentCarries(plan: CharacterProjectOpenPlan, role: "surface-ink" | "groom"): boolean {
  const document = plan.documentV3;
  if (!document) return false;
  return role === "surface-ink" ? document.surfaceInk.layers.some((layer) => layer.strokes.length > 0) : document.groom.groups.length > 0;
}

function reviewOf(plan: CharacterProjectOpenPlan, fileName: string): CharacterProjectFileReview {
  const fromDocument = plan.documentV3 !== null;
  const present: Readonly<Record<CharacterProjectEntryRole, boolean>> = {
    model: true,
    "avatar-forge": plan.avatarForge !== null,
    "character-document-v3": fromDocument,
    "surface-ink": fromDocument ? documentCarries(plan, "surface-ink") : plan.surfaceInk !== null,
    groom: fromDocument ? documentCarries(plan, "groom") : plan.groom !== null,
    "surface-paint": plan.surfacePaint !== null,
    "surface-paint-png": plan.surfacePaint !== null,
    presets: plan.presets !== null,
    thumbnail: plan.thumbnail !== null,
  };
  const carried = (["surface-ink", "groom"] as const).filter((role) => documentCarries(plan, role));
  const roles = [...new Set<CharacterProjectEntryRole>(["model", ...plan.manifest.entries.map((entry) => entry.role), ...carried])]
    .filter((role) => role !== "surface-paint-png");
  const license = plan.license;
  // GLB·참조 모델은 파일에 적힌 이용 조건을 확인할 방법이 없다. 그 값의 「허락」으로 개인 이동용 안내를 끄지 않는다.
  const unverified = plan.licenseSource === "manifest";
  return Object.freeze({
    fileName,
    displayName: plan.manifest.displayName,
    savedAt: plan.manifest.savedAt,
    fromBlender: plan.origin === "blender-package",
    modelName: plan.manifest.model.name,
    modelSize: plan.manifest.model.bytes === null ? null : megabytes(plan.manifest.model.bytes),
    modelEmbedded: plan.model.kind === "embedded",
    licenseLine: [
      unverified ? translateNow(`${P}.licenseUnverified`, "파일에 적힌 정보(확인 안 됨)") : null,
      license.badge, license.summary, license.bundledNotice?.label,
    ].filter(Boolean).join(" · "),
    licensePersonal: unverified || license.redistribution.decision !== "allow",
    entries: Object.freeze(roles.map((role) => Object.freeze({ role, ok: present[role] }))),
    issues: Object.freeze(plan.issues.filter((issue) => !issue.informational).map(issueText)),
    notes: Object.freeze(plan.issues.filter((issue) => issue.informational).map(issueText)),
    thumbnailUrl: plan.thumbnail && typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
      ? URL.createObjectURL(new Blob([plan.thumbnail.slice()], { type: "image/png" })) : null,
  });
}

export interface UseCharacterProjectFileInput {
  readonly h: StudioVrmPoserHost;
  readonly controller: Pick<CharacterPlatformWorkbenchState, "authoring" | "binding" | "hostRuntime" | "presets" | "importPresets">;
  /**
   * 적용을 시작하기 직전에 호출한다(캐릭터 자산 선택 해제 등). 되돌리는 함수를 돌려주면 열기가 실패했을 때 불러
   * 열기 전 선택으로 돌아간다.
   */
  readonly onBeforeOpen?: () => (() => void) | void;
}

export function useCharacterProjectFile({ h, controller, onBeforeOpen }: UseCharacterProjectFileInput): CharacterProjectFileControl {
  const [phase, setPhase] = useState<Phase>(IDLE);
  const phaseRef = useRef<Phase>(IDLE);
  const liveRef = useRef({ h, controller, onBeforeOpen });
  const taskRef = useRef<AbortController | null>(null);
  const aliveRef = useRef(true);
  const reviewUrlRef = useRef<string | null>(null);
  useLayoutEffect(() => { liveRef.current = { h, controller, onBeforeOpen }; });
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      taskRef.current?.abort();
      if (reviewUrlRef.current) URL.revokeObjectURL(reviewUrlRef.current);
    };
  }, []);

  const busy = phase.kind === "saving" || phase.kind === "reading" || phase.kind === "opening";
  const cancellable = phase.kind === "reading" || (phase.kind === "saving" && phase.cancellable);
  const update = useCallback((next: Phase) => {
    if (!aliveRef.current) return;
    if (next.kind !== "review" && reviewUrlRef.current) {
      URL.revokeObjectURL(reviewUrlRef.current);
      reviewUrlRef.current = null;
    }
    phaseRef.current = next;
    setPhase(next);
  }, []);
  const fail = useCallback((key: "saveFailed" | "openFailed", fallback: string, error: unknown, extra: readonly CharacterProjectFileText[] = []) => {
    const { code, message, detail } = errorText(error);
    if (code === "aborted" && extra.length === 0) {
      update({ kind: "done", status: { tone: "info", text: key === "saveFailed" ? text("saveCancelled", "저장을 취소했어요.") : text("openCancelled", "열기를 취소했어요."), details: [] } });
      return;
    }
    update({ kind: "done", status: {
      tone: "bad",
      text: text(key, fallback, { reason: message }),
      details: [...(detail ? [text("detailCause", "원인: {detail}", { detail })] : []), ...extra],
    } });
  }, [update]);

  const save = useCallback(() => {
    if (taskRef.current) return;
    const { h: host, controller: workbench } = liveRef.current;
    const modelId = typeof host.activeModelId === "string" ? host.activeModelId : "";
    // 누른 순간의 저작 문서로 같은 캐릭터인지 가른다(같은 모델의 다른 캐릭터는 다른 파일이다).
    const document = workbench.authoring.snapshot.document;
    const key = characterKey(modelId, document.documentId);
    const remembered = rememberedProjects.get(key);
    const projectId = remembered?.projectId ?? newProjectId();
    const createdAt = remembered?.createdAt ?? new Date().toISOString();
    // 기다리는 동안 ref가 다른 모델의 것으로 바뀔 수 있으므로 누른 순간의 런타임·장면·VRM을 잡아 둔다.
    const sources: CharacterProjectSaveSources = { paintRuntime: host.texturePaintRuntimeRef?.current ?? null, capture: host.captureRef?.current ?? null };
    const vrm: unknown = host.vrm;
    const isCurrent = () => liveRef.current.h.activeModelId === modelId && liveRef.current.h.vrm === vrm;
    const reusingHandle = sessionHandles.has(key);
    const task = new AbortController();
    taskRef.current = task;
    update({ kind: "saving", step: "target", cancellable: false });
    void (async () => {
      let pickedFresh = false;
      try {
        // 저장 위치는 사용자 제스처가 살아 있을 때 먼저 고른다(무거운 파일 만들기 전에).
        const target = await chooseSaveFileTarget({
          suggestedName: remembered?.fileName ?? suggestedFileName(host),
          types: PICKER_TYPES,
          handleKey: key,
          handleStore: SESSION_HANDLE_STORE,
        });
        if (target.kind === "cancelled") {
          update({ kind: "done", status: { tone: "info", text: text("saveCancelled", "저장을 취소했어요."), details: [] } });
          return;
        }
        // 새 선택 창으로 고른 파일은 이미 비워졌다. 여기서부터는 취소를 내지 않고, 실패해도 다음 저장이 이 파일에 쓰게 기억한다.
        pickedFresh = target.kind === "file-handle" && !reusingHandle;
        if (pickedFresh && target.kind === "file-handle") {
          rememberedProjects.set(key, { projectId, createdAt, fileName: target.handle.name || remembered?.fileName || suggestedFileName(host) });
        }
        const buildCancellable = !pickedFresh;
        update({ kind: "saving", step: "model", cancellable: buildCancellable });
        const { buildCharacterProjectFile } = await import("../character-platform/project/character-project-save");
        const result = await buildCharacterProjectFile({
          h: host,
          document,
          presets: workbench.presets,
          projectId,
          createdAt,
          signal: task.signal,
          sources,
          isCurrent,
          onStep: (step) => update({ kind: "saving", step, cancellable: buildCancellable }),
        });
        const blob = new Blob([result.bytes], { type: "application/zip" });
        const details: CharacterProjectFileText[] = result.notes.map((note) => ({ raw: note.message }));
        let fileName = result.fileName;
        let wroteHandle = false;
        if (target.kind === "file-handle") {
          // 쓰기는 끝까지 간다(기억한 파일은 교체 파일에 쓰고 닫을 때 바뀌며, 새로 고른 파일은 이미 비어 있다).
          update({ kind: "saving", step: "write", cancellable: false });
          try {
            await writeBlobToFileHandle(target.handle, blob);
            wroteHandle = true;
            fileName = target.handle.name || fileName;
          } catch {
            sessionHandles.delete(key);
            if (pickedFresh) details.unshift(text("pickedFileEmptyDownloaded", "고른 파일은 비어 있을 수 있어요. 내려받은 파일을 쓰세요."));
          }
        }
        if (!wroteHandle) {
          if (target.kind !== "picker-unavailable") details.unshift(text("permissionFallback", "저장 위치를 쓸 수 없어 내려받기로 저장했어요."));
          if (!downloadBlob(blob, fileName)) throw new Error(translateNow(`${P}.downloadUnavailable`, "이 브라우저에서는 파일을 내려받을 수 없어요."));
        }
        rememberedProjects.set(key, { projectId, createdAt, fileName });
        update({ kind: "done", status: {
          tone: details.length > 0 ? "info" : "good",
          text: wroteHandle
            ? text("saved", "프로젝트 파일을 저장했어요 · {name} · {size}", { name: fileName, size: megabytes(blob.size) })
            : text("savedDownload", "프로젝트 파일을 내려받았어요 · {name} · {size}", { name: fileName, size: megabytes(blob.size) }),
          details,
        } });
      } catch (error) {
        // 새로 고른(이미 비워진) 파일을 아직 기억하고 있으면 다시 눌러 같은 파일에 쓸 수 있다고 알린다.
        fail("saveFailed", "프로젝트 파일을 저장하지 못했어요: {reason}", error, pickedFresh && sessionHandles.has(key) ? [PICKED_FILE_MAY_BE_EMPTY] : []);
      } finally {
        if (taskRef.current === task) taskRef.current = null;
      }
    })();
  }, [fail, update]);

  const openFile = useCallback((file: File) => {
    if (taskRef.current) return;
    const task = new AbortController();
    taskRef.current = task;
    update({ kind: "reading" });
    void (async () => {
      try {
        const { openCharacterProjectFile } = await import("../character-platform/project/character-project-open");
        const plan = await openCharacterProjectFile(file, { signal: task.signal });
        if (task.signal.aborted) throw new DOMException("aborted", "AbortError");
        const review = reviewOf(plan, file.name);
        if (!aliveRef.current) {
          if (review.thumbnailUrl) URL.revokeObjectURL(review.thumbnailUrl);
          return;
        }
        if (reviewUrlRef.current) URL.revokeObjectURL(reviewUrlRef.current);
        reviewUrlRef.current = review.thumbnailUrl;
        update({ kind: "review", plan, review });
      } catch (error) {
        fail("openFailed", "프로젝트 파일을 열지 못했어요: {reason}", error);
      } finally {
        if (taskRef.current === task) taskRef.current = null;
      }
    })();
  }, [fail, update]);

  const confirmOpen = useCallback(() => {
    if (phase.kind !== "review" || taskRef.current) return;
    const { plan, review } = phase;
    const task = new AbortController();
    taskRef.current = task;
    const undoBeforeOpen = liveRef.current.onBeforeOpen?.();
    liveRef.current.controller.binding.cancelPreview?.();
    update({ kind: "opening", step: "model" });
    void (async () => {
      try {
        const { restoreCharacterProject } = await import("../character-platform/project/character-project-restore");
        const report = await restoreCharacterProject(plan, {
          signal: task.signal,
          onStep: (step) => update({ kind: "opening", step }),
          read: () => {
            const live = liveRef.current;
            return {
              h: live.h,
              authoring: live.controller.authoring,
              hostRuntime: live.controller.hostRuntime,
              presets: live.controller.presets,
              importPresets: live.controller.importPresets,
            };
          },
        });
        if (plan.origin === "character-project") {
          // 복원이 실제로 쓴 캐릭터(모델 + 저작 문서)로 기억한다. 파일 선택 창으로 연 파일은 이 캐릭터가 앞서 저장한
          // 파일(같은 projectId의 사본일 수도 있다)과 다를 수 있으므로 그 핸들을 잊어 다음 저장이 선택 창을 띄우게 한다.
          const restoredKey = characterKey(report.modelId, report.documentId);
          sessionHandles.delete(restoredKey);
          rememberedProjects.set(restoredKey, { projectId: plan.manifest.projectId, createdAt: plan.manifest.createdAt, fileName: review.fileName });
        }
        const problems = report.issues.filter((issue) => !issue.informational);
        update({ kind: "done", status: {
          tone: problems.length > 0 || report.notes.length > 0 ? "info" : "good",
          text: problems.length > 0
            ? text("openedWithIssues", "프로젝트를 열었어요 · {name} · 확인할 항목 {count}개", { name: plan.manifest.displayName, count: problems.length })
            : text("opened", "프로젝트를 열었어요 · {name}", { name: plan.manifest.displayName }),
          details: [
            ...problems.map(issueText),
            ...report.issues.filter((issue) => issue.informational).map(issueText),
            ...report.notes.map((note) => ({ raw: note })),
            ...(report.documentUndoable ? [text("undoAvailable", "실행 취소 한 번으로 저작 문서 복원을 되돌릴 수 있어요.")] : []),
          ],
        } });
      } catch (error) {
        // 열지 못했으면(모델을 찾지 못함 등) 열기 전에 풀었던 캐릭터 선택·컷 연결을 되돌린다.
        if (typeof undoBeforeOpen === "function") undoBeforeOpen();
        fail("openFailed", "프로젝트 파일을 열지 못했어요: {reason}", error);
      } finally {
        if (taskRef.current === task) taskRef.current = null;
      }
    })();
  }, [fail, phase, update]);

  const cancelReview = useCallback(() => {
    const current = phaseRef.current.kind;
    if (current === "review") update(IDLE);
    else if (current === "reading") taskRef.current?.abort();
  }, [update]);

  const { authoring, binding, hostRuntime } = controller;
  const capturing = Boolean(h.isCapturing || h.isSharingPose || h.isThumbnailCapturing);
  const saveDisabledReason: CharacterProjectFileText | null = busy ? text("disabled.busy", "다른 프로젝트 파일 작업이 끝나기를 기다리는 중이에요.")
    : h.status !== "ready" || !h.vrm ? text("disabled.model", "모델을 불러온 뒤 저장할 수 있어요.")
      : !authoring.hydrated ? text("disabled.authoring", "캐릭터 저작 문서를 불러오는 중이에요.")
        : hostRuntime.pending ? text("disabled.applying", "저작 문서를 캐릭터에 적용하는 중이에요. 끝난 뒤 다시 시도해 주세요.")
          : capturing ? text("disabled.capturing", "캡처가 끝난 뒤 다시 시도해 주세요.")
            : binding.previewEntryId ? text("disabled.preview", "후보 미리보기를 확정하거나 취소한 뒤 다시 시도해 주세요.")
              : h.texturePaintStrokeActive ? text("disabled.painting", "표면 드로잉 획을 마친 뒤 다시 시도해 주세요.") : null;
  const openDisabledReason: CharacterProjectFileText | null = busy ? text("disabled.busy", "다른 프로젝트 파일 작업이 끝나기를 기다리는 중이에요.")
    : h.cutPaintSession ? text("disabled.cutPaint", "작품 컷 채색을 편집하는 중에는 프로젝트 파일을 열 수 없어요.")
      : h.vrmCreativeReadOnly || h.broadcastPreviewActive ? text("disabled.readOnly", "읽기 전용 상태에서는 프로젝트 파일을 열 수 없어요.")
        : h.isUploading ? text("disabled.uploading", "모델을 올리는 중이에요. 끝난 뒤 다시 시도해 주세요.")
          : capturing ? text("disabled.capturing", "캡처가 끝난 뒤 다시 시도해 주세요.") : null;
  const busyReason = phase.kind === "saving"
    ? translateNow(`${P}.lock.saving`, "프로젝트 파일을 저장하는 중이에요. 끝날 때까지 캐릭터를 바꿀 수 없어요.")
    : phase.kind === "opening" ? translateNow(`${P}.lock.opening`, "프로젝트 파일을 여는 중이에요. 끝날 때까지 캐릭터를 바꿀 수 없어요.") : null;

  const status: CharacterProjectFileStatus | null = phase.kind === "saving"
    ? { tone: "progress", text: text(`step.${phase.step}`, "프로젝트 파일을 만드는 중이에요"), details: [] }
    : phase.kind === "reading" ? { tone: "progress", text: text("reading", "프로젝트 파일을 확인하는 중이에요 · ZIP 구조 · SHA-256"), details: [] }
      : phase.kind === "review" ? { tone: "info", text: text("reviewReady", "확인을 마쳤어요. 내용을 보고 「이 프로젝트 열기」를 눌러 주세요."), details: [] }
        : phase.kind === "opening" ? { tone: "progress", text: text(`open.${phase.step}`, "프로젝트를 여는 중이에요"), details: [] }
          : phase.kind === "done" ? phase.status : null;

  return {
    busy,
    busyReason,
    cancellable,
    status,
    review: phase.kind === "review" ? phase.review : null,
    saveDisabledReason,
    openDisabledReason,
    save,
    openFile,
    confirmOpen,
    cancelReview,
    cancelTask: () => { if (cancellable) taskRef.current?.abort(); },
    dismiss: () => { if (!busy) update(IDLE); },
  };
}
