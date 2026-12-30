import { Bookmark, Download, Loader2, Trash2, Upload } from "lucide-react";
import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";

import { readStudioPoseAccount, StudioPoseRowConflict, useStudioPoseAccount, type StudioPoseAccount } from "../workspace/studio-private-pose-row";
import { confirmStudioDestructiveAction } from "../workspace/destructive-action-preview";
import { studioDeletePoseMaterialRequest } from "../workspace/destructive-command-catalog";
import {
  STUDIO_POSE_SCOPES,
  isStudioHumanoidBoneInScope,
  type StudioPoseScope,
} from "./humanoid-bones";
import {
  STUDIO_POSE_MATERIAL_MAX_NAME_LENGTH,
  serializeStudioPoseMaterial,
  type StudioPoseMaterial,
} from "../character-platform/pose-material";
import {
  EMPTY_STUDIO_POSE_MATERIAL_LIBRARY,
  STUDIO_POSE_MATERIAL_LIBRARY_MAX_BYTES,
  deleteStudioPoseMaterial,
  exportStudioPoseMaterialLibrary,
  importStudioPoseMaterialLibrary,
  loadStudioPoseMaterialLibrary,
  upsertStudioPoseMaterial,
  type StudioPoseMaterialLibraryFailureReason,
  type StudioPoseMaterialLibraryLoadStatus,
  type StudioPoseMaterialLibraryPayload,
  type StudioPoseMaterialStorage,
} from "../character-platform/pose-material-library";

import { poseMaterialTextNow, usePoseMaterialText } from "./studio-vrm-pose-material-i18n";
import {
  createStudioVrmPoseMaterialSqliteRepository,
  type StudioVrmPoseMaterialSqliteRepository,
} from "./studio-vrm-pose-material-sqlite-repository";

import type {
  StudioVrmPoseMaterialApplyResult,
  StudioVrmPoseMaterialCaptureOptions,
} from "./studio-vrm-pose-material-adapter";

import { translateNow, useT } from "@/shared/lib/i18n";

import "../studio-vrm-panel-status-i18n";

type StatusT = ReturnType<typeof useT>;

interface StudioVrmPoseMaterialPanelProps {
  readonly hostAccount?: StudioPoseAccount;
  readonly disabled: boolean;
  readonly activeMaterialId: string | null;
  readonly lockedBoneCount: number;
  readonly onCapture: (
    options: StudioVrmPoseMaterialCaptureOptions,
  ) => StudioPoseMaterial | null;
  readonly onApply: (
    material: StudioPoseMaterial,
    scope: StudioPoseScope,
    strength?: number,
  ) => StudioVrmPoseMaterialApplyResult | null;
  readonly onMaterialDeleted?: (materialId: string) => void;
  /** Invalidates pose provenance when merge-import replaces the content behind an existing id. */
  readonly onMaterialReplaced?: (materialId: string) => void;
  /** Explicit legacy import/test seam. Product defaults never resolve or auto-read localStorage. */
  readonly storage?: StudioPoseMaterialStorage | null;
  /** Async product/test seam. Undefined selects the shared V12 SQLite/OPFS repository. */
  readonly repository?: StudioVrmPoseMaterialSqliteRepository;
}

type MessageTone = "neutral" | "success" | "warning" | "error";

interface PanelState {
  readonly loadStatus: StudioPoseMaterialLibraryLoadStatus;
  readonly payload: StudioPoseMaterialLibraryPayload;
  readonly message: string;
  readonly messageTone: MessageTone;
  readonly authority: "hydrating" | "sqlite" | "memory" | "legacy";
}

let fallbackMaterialIdSequence = 0;

function createPoseMaterialId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `pose-${crypto.randomUUID()}`;
    }
  } catch {
    // A deterministic, bounded fallback is sufficient for storage environments without Web Crypto.
  }
  fallbackMaterialIdSequence = (fallbackMaterialIdSequence + 1) % 1_000_000;
  return `pose-${Date.now().toString(36)}-${fallbackMaterialIdSequence.toString(36)}`;
}

function canonicalizeMaterialName(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ");
}

function failureMessage(reason: StudioPoseMaterialLibraryFailureReason, t: StatusT): string {
  const messages: Record<StudioPoseMaterialLibraryFailureReason, string> = {
    "storage-unavailable": t("studio.vrmPanelStatus.poseMaterial.storageUnavailable", "이 브라우저에서는 로컬 포즈 소재 저장소를 사용할 수 없어요."),
    "storage-read-error": t("studio.vrmPanelStatus.poseMaterial.storageReadFailed", "포즈 소재 저장소를 읽지 못했어요."),
    "storage-write-error": t("studio.vrmPanelStatus.poseMaterial.storageWriteFailed", "브라우저 저장 공간에 포즈 소재를 쓰지 못했어요."),
    "library-corrupt": t("studio.vrmPanelStatus.poseMaterial.libraryCorrupt", "기존 포즈 소재 데이터가 손상되어 원문 보호를 위해 변경을 막았어요."),
    "library-future": t("studio.vrmPanelStatus.poseMaterial.libraryFuture", "더 최신 버전의 포즈 소재 데이터라 현재 버전에서는 읽기 전용이에요."),
    "replace-requires-force": t("studio.vrmPanelStatus.poseMaterial.replaceRequiresForce", "기존 라이브러리를 교체하려면 명시적인 확인이 필요해요."),
    "invalid-library": t("studio.vrmPanelStatus.poseMaterial.invalidLibrary", "ToonStudio 포즈 소재 라이브러리 JSON 형식이 아니에요."),
    "invalid-material": t("studio.vrmPanelStatus.poseMaterial.invalidMaterial", "유효하지 않은 포즈 소재예요."),
    "invalid-id": t("studio.vrmPanelStatus.poseMaterial.invalidId", "포즈 소재 식별자가 올바르지 않아요."),
    "duplicate-id": t("studio.vrmPanelStatus.poseMaterial.duplicateId", "같은 식별자의 포즈 소재가 중복되어 있어요."),
    "max-count": t("studio.vrmPanelStatus.poseMaterial.maxCount", "포즈 소재는 이 기기에 최대 64개까지 저장할 수 있어요."),
    "max-bytes": t("studio.vrmPanelStatus.poseMaterial.maxBytes", "포즈 소재 라이브러리가 256 KiB 제한을 초과해요."),
    "not-found": t("studio.vrmPanelStatus.poseMaterial.notFound", "삭제할 포즈 소재를 찾지 못했어요."),
  };
  return messages[reason];
}

function loadStatusMessage(status: StudioPoseMaterialLibraryLoadStatus, t: StatusT): string {
  if (status === "future") {
    return t("studio.vrmPanelStatus.poseMaterial.loadFuture", "더 최신 버전의 포즈 소재 저장소가 감지됐어요. 기존 데이터를 덮어쓰지 않아요.");
  }
  if (status === "corrupt") {
    return t("studio.vrmPanelStatus.poseMaterial.loadCorrupt", "손상된 포즈 소재 저장소가 감지됐어요. 복구 전까지 기존 원문을 보존해요.");
  }
  if (status === "read-error") return t("studio.vrmPanelStatus.poseMaterial.storageReadFailed", "포즈 소재 저장소를 읽지 못했어요.");
  if (status === "unavailable") return t("studio.vrmPanelStatus.poseMaterial.loadUnavailable", "이 브라우저에서는 포즈 소재를 기기에 저장할 수 없어요.");
  return "";
}

function messageClass(tone: MessageTone): string {
  if (tone === "success") return "text-good";
  if (tone === "warning") return "text-warn";
  if (tone === "error") return "text-bad";
  return "text-fg-3";
}

function scopesApplicableTo(material: StudioPoseMaterial): readonly StudioPoseScope[] {
  return STUDIO_POSE_SCOPES.filter((scope) =>
    material.bones.some((entry) => isStudioHumanoidBoneInScope(entry.bone, scope))
  );
}

function applicableScopeOrAuthored(
  material: StudioPoseMaterial,
  candidate: StudioPoseScope | undefined,
): StudioPoseScope {
  return candidate && scopesApplicableTo(material).includes(candidate)
    ? candidate
    : material.scope;
}

function poseMaterialContentMatches(
  left: StudioPoseMaterial,
  right: StudioPoseMaterial,
): boolean {
  const leftJson = serializeStudioPoseMaterial(left);
  const rightJson = serializeStudioPoseMaterial(right);
  return leftJson !== null && leftJson === rightJson;
}

export function StudioVrmPoseMaterialPanel(props: StudioVrmPoseMaterialPanelProps) {
  const [opened] = useState(readStudioPoseAccount);
  const account = useStudioPoseAccount();
  if (opened !== account || (props.hostAccount && props.hostAccount !== account)) {
    return <p role="status" className="mt-3 text-xs text-warn [word-break:keep-all]">{poseMaterialTextNow("accountChanged")}</p>;
  }
  return <AccountPoseMaterials {...props} hostAccount={account} />;
}

function AccountPoseMaterials({
  hostAccount,
  disabled,
  activeMaterialId,
  lockedBoneCount,
  onCapture,
  onApply,
  onMaterialDeleted,
  onMaterialReplaced,
  storage,
  repository: repositoryOverride,
}: StudioVrmPoseMaterialPanelProps & { hostAccount: StudioPoseAccount }) {
  const t = useT();
  const text = usePoseMaterialText();
  const nameInputId = useId();
  const captureScopeId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const legacyStorageSeam = storage !== undefined;
  const storageAdapter = storage ?? null;
  const [repository] = useState<StudioVrmPoseMaterialSqliteRepository>(() =>
    repositoryOverride ?? createStudioVrmPoseMaterialSqliteRepository()
  );
  const mountedRef = useRef(false);
  const mutationGenerationRef = useRef(0);
  const mutationTailRef = useRef<Promise<void>>(Promise.resolve());
  const [panelState, setPanelState] = useState<PanelState>(() => {
    if (!legacyStorageSeam) {
      return {
        loadStatus: "missing",
        payload: EMPTY_STUDIO_POSE_MATERIAL_LIBRARY,
        message: t("studio.vrmPanelStatus.poseMaterial.hydrating", "SQLite/OPFS 포즈 소재를 불러오는 중이에요."),
        messageTone: "neutral",
        authority: "hydrating",
      };
    }
    const loaded = loadStudioPoseMaterialLibrary(storageAdapter);
    const message = loadStatusMessage(loaded.status, t);
    return {
      loadStatus: loaded.status,
      payload: loaded.payload,
      message,
      messageTone: message ? "warning" : "neutral",
      authority: "legacy",
    };
  });
  const [materialName, setMaterialName] = useState("");
  const [captureScope, setCaptureScope] = useState<StudioPoseScope>("full");
  const [applyScopes, setApplyScopes] = useState<Partial<Record<string, StudioPoseScope>>>({});
  /** 적용 강도 0..1 — 1이면 소재 회전 전체, 0이면 rest-relative identity. */
  const [applyStrength, setApplyStrength] = useState(1);
  const [importing, setImporting] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [reload, setReload] = useState(0);
  const applyRef = useRef(onApply);
  applyRef.current = onApply;
  const current = () => mountedRef.current && hostAccount.isCurrent();
  const strengthSliderId = useId();

  useEffect(() => {
    mountedRef.current = true;
    if (legacyStorageSeam) {
      return () => {
        mountedRef.current = false;
        mutationGenerationRef.current += 1;
      };
    }

    const hydrationGeneration = mutationGenerationRef.current;
    void repository.load().then((payload) => {
      if (
        !mountedRef.current || !hostAccount.isCurrent()
        || mutationGenerationRef.current !== hydrationGeneration
      ) return;
      setPanelState({
        loadStatus: payload.materials.length === 0 ? "missing" : "loaded",
        payload,
        message: "",
        messageTone: "neutral",
        authority: "sqlite",
      });
    }).catch((error: unknown) => {
      if (
        !mountedRef.current || !hostAccount.isCurrent()
        || mutationGenerationRef.current !== hydrationGeneration
      ) return;
      setPanelState({
        loadStatus: "read-error",
        payload: EMPTY_STUDIO_POSE_MATERIAL_LIBRARY,
        message: translateNow(
          "studio.vrmPanelStatus.poseMaterial.hydrationFailed",
          { detail: error instanceof Error ? error.message : String(error) },
          "SQLite/OPFS 포즈 소재를 검증해 불러오지 못했어요. 원문 보호를 위해 변경을 막았어요: {detail}",
        ),
        messageTone: "error",
        authority: "memory",
      });
    });

    return () => {
      mountedRef.current = false;
      mutationGenerationRef.current += 1;
    };
  }, [legacyStorageSeam, repository, hostAccount, reload]);

  const storageReadOnly = ["future", "corrupt", "read-error", "unavailable"].includes(
    panelState.loadStatus
  ) || panelState.authority === "hydrating";
  const mutationDisabled = disabled || storageReadOnly || importing || conflict;
  function reloadLibrary() {
    if (!current()) return;
    setApplyScopes({});
    setConflict(false);
    setPanelState(previous => ({ ...previous, message: "", authority: "hydrating" }));
    setReload(value => value + 1);
  }

  function inMemoryStorage(
    payload: StudioPoseMaterialLibraryPayload,
  ): StudioPoseMaterialStorage {
    let value = JSON.stringify(payload);
    return {
      getItem: () => value,
      setItem: (_key, next) => {
        value = next;
      },
    };
  }

  function commitMutation(
    result: ReturnType<typeof upsertStudioPoseMaterial>,
    successMessage: string,
    committed?: () => void,
  ): boolean {
    if (!current() || mutationDisabled) return false;
    if (!result.ok) {
      setPanelState((current) => ({
        ...current,
        message: failureMessage(result.reason, t),
        messageTone: "error",
      }));
      return false;
    }
    if (!legacyStorageSeam) {
      const generation = mutationGenerationRef.current + 1;
      mutationGenerationRef.current = generation;
      const optimisticPayload = result.payload;
      setPanelState({
        loadStatus: "loaded",
        payload: optimisticPayload,
        message: t("studio.vrmPanelStatus.poseMaterial.savingToSqlite", "SQLite/OPFS에 저장하는 중이에요."),
        messageTone: "neutral",
        authority: "sqlite",
      });
      const persisted = mutationTailRef.current
        .catch(() => undefined)
        .then(() => repository.save(optimisticPayload));
      mutationTailRef.current = persisted.then(() => undefined, () => undefined);
      void persisted.then((payload) => {
        if (!current()) return;
        committed?.();
        if (mutationGenerationRef.current !== generation) return;
        setPanelState({
          loadStatus: "loaded",
          payload,
          message: successMessage,
          messageTone: "success",
          authority: "sqlite",
        });
      }).catch((error: unknown) => {
        if (!current() || mutationGenerationRef.current !== generation) return;
        if (error instanceof StudioPoseRowConflict) {
          setConflict(true);
          setPanelState(previous => ({ ...previous, message: "", authority: "memory" }));
          return;
        }
        setPanelState({
          loadStatus: "loaded",
          payload: optimisticPayload,
          message: t(
            "studio.vrmPanelStatus.poseMaterial.saveFailedMemoryOnly",
            { detail: error instanceof Error ? error.message : String(error) },
            "SQLite/OPFS 저장에 실패해 변경을 현재 탭 메모리에만 유지해요. 현재 탭 메모리 임시 · 새로고침 시 사라짐: {detail}",
          ),
          messageTone: "error",
          authority: "memory",
        });
      });
      return true;
    }
    setPanelState({
      loadStatus: "loaded",
      payload: result.payload,
      message: successMessage,
      messageTone: "success",
      authority: "legacy",
    });
    committed?.();
    return true;
  }

  function handleSave(): void {
    if (!current() || mutationDisabled) return;
    const name = canonicalizeMaterialName(materialName);
    if (!name) {
      setPanelState((current) => ({
        ...current,
        message: t("studio.vrmPanelStatus.poseMaterial.nameRequired", "포즈 소재 이름을 입력해 주세요."),
        messageTone: "warning",
      }));
      return;
    }
    const material = onCapture({
      id: createPoseMaterialId(),
      name,
      scope: captureScope,
      description: "",
      tags: [],
    });
    if (!material) {
      setPanelState((current) => ({
        ...current,
        message: t("studio.vrmPanelStatus.poseMaterial.captureFailed", "현재 캐릭터의 normalized 포즈를 안전하게 읽지 못했어요."),
        messageTone: "error",
      }));
      return;
    }
    if (
      commitMutation(
        upsertStudioPoseMaterial(
          legacyStorageSeam ? storageAdapter : inMemoryStorage(panelState.payload),
          material,
        ),
        poseMaterialTextNow("saved", { name: material.name, count: material.bones.length }),
      )
    ) {
      setMaterialName("");
    }
  }

  async function handleApply(material: StudioPoseMaterial): Promise<void> {
    if (!current() || mutationDisabled) return;
    if (!legacyStorageSeam && repository.checkSnapshot) {
      const generation = mutationGenerationRef.current;
      try {
        await mutationTailRef.current;
        await repository.checkSnapshot();
      } catch (error) {
        if (!current() || generation !== mutationGenerationRef.current) return;
        if (error instanceof StudioPoseRowConflict) setConflict(true);
        else setPanelState(previous => ({ ...previous, message: failureMessage("storage-read-error", t), messageTone: "error" }));
        return;
      }
      if (!current() || generation !== mutationGenerationRef.current || applyRef.current !== onApply) return;
    }
    const scope = applicableScopeOrAuthored(material, applyScopes[material.id]);
    const result = onApply(material, scope, applyStrength);
    if (!result) {
      setPanelState((current) => ({
        ...current,
        message: t("studio.vrmPanelStatus.poseMaterial.applyFailed", "포즈 소재 적용에 실패해 캐릭터 상태를 변경하지 않았어요."),
        messageTone: "error",
      }));
      return;
    }
    const details = [
      poseMaterialTextNow("applied", { count: result.appliedBones.length }),
      result.skippedLocked.length > 0
        ? poseMaterialTextNow("keptLocked", { count: result.skippedLocked.length })
        : "",
      result.skippedMissing.length > 0
        ? poseMaterialTextNow("skippedMissing", { count: result.skippedMissing.length })
        : "",
      result.skippedOutsideScope.length > 0
        ? poseMaterialTextNow("keptOutside", { count: result.skippedOutsideScope.length })
        : "",
    ].filter(Boolean);
    setPanelState((current) => ({
      ...current,
      message: `“${material.name}” · ${details.join(" · ")}`,
      messageTone: result.appliedBones.length > 0 ? "success" : "warning",
    }));
  }

  async function handleDelete(material: StudioPoseMaterial): Promise<void> {
    const generation = mutationGenerationRef.current;
    if (!current() || mutationDisabled || !(await confirmStudioDestructiveAction(
      studioDeletePoseMaterialRequest(material.name),
    ))) return;
    if (!current() || generation !== mutationGenerationRef.current) return;
    commitMutation(
      deleteStudioPoseMaterial(
        legacyStorageSeam ? storageAdapter : inMemoryStorage(panelState.payload),
        material.id,
      ),
      poseMaterialTextNow("deleted", { name: material.name }),
      () => onMaterialDeleted?.(material.id),
    );
  }

  function handleExport(): void {
    if (!current()) return;
    const result = exportStudioPoseMaterialLibrary(
      legacyStorageSeam ? storageAdapter : inMemoryStorage(panelState.payload),
    );
    if (!result.ok) {
      setPanelState((current) => ({
        ...current,
        message: failureMessage(result.reason, t),
        messageTone: "error",
      }));
      return;
    }
    try {
      const url = URL.createObjectURL(new Blob([result.json], { type: "application/json" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "toonstudio-pose-materials-v1.json";
      anchor.click();
      URL.revokeObjectURL(url);
      setPanelState((current) => ({
        ...current,
        message: poseMaterialTextNow("exported", { count: result.count }),
        messageTone: "success",
      }));
    } catch {
      setPanelState((current) => ({
        ...current,
        message: t("studio.vrmPanelStatus.poseMaterial.exportFileFailed", "포즈 소재 파일을 만들지 못했어요."),
        messageTone: "error",
      }));
    }
  }

  async function handleImport(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file || !current() || mutationDisabled) return;
    const generation = mutationGenerationRef.current;
    setImporting(true);
    try {
      if (file.size > STUDIO_POSE_MATERIAL_LIBRARY_MAX_BYTES) {
        setPanelState((current) => ({
          ...current,
          message: t("studio.vrmPanelStatus.poseMaterial.importTooLarge", "가져올 JSON이 256 KiB 제한을 초과해요."),
          messageTone: "error",
        }));
        return;
      }
      const json = await file.text();
      if (!current() || generation !== mutationGenerationRef.current) return;
      const result = importStudioPoseMaterialLibrary(
        legacyStorageSeam ? storageAdapter : inMemoryStorage(panelState.payload),
        json,
        "merge",
      );
      commitMutation(result, poseMaterialTextNow("merged"), () => {
        if (!result.ok) return;
        const previousById = new Map(
          panelState.payload.materials.map((material) => [material.id, material]),
        );
        setApplyScopes({});
        for (const material of result.payload.materials) {
          const previous = previousById.get(material.id);
          if (previous && !poseMaterialContentMatches(previous, material)) {
            onMaterialReplaced?.(material.id);
          }
        }
      });
    } catch {
      if (!current()) return;
      setPanelState((current) => ({
        ...current,
        message: t("studio.vrmPanelStatus.poseMaterial.importReadFailed", "포즈 소재 JSON 파일을 읽지 못했어요."),
        messageTone: "error",
      }));
    } finally {
      input.value = "";
      setImporting(false);
    }
  }

  return (
    <details className="group mt-3.5 rounded-xl border border-accent/25 bg-accent-soft/15 p-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-xs font-semibold text-fg [&::-webkit-details-marker]:hidden">
        <Bookmark size={15} className="text-accent" aria-hidden />
        {text("title")}
        <span className="ml-auto rounded-md bg-card px-2 py-0.5 text-xs tabular-nums text-fg-3">
          {panelState.payload.materials.length}/64
        </span>
      </summary>

      <p className="mt-1 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
        {text("intro")}
      </p>

      <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_8rem]">
        <label htmlFor={nameInputId} className="sr-only">{text("name")}</label>
        <input
          id={nameInputId}
          type="text"
          value={materialName}
          maxLength={STUDIO_POSE_MATERIAL_MAX_NAME_LENGTH}
          disabled={mutationDisabled}
          onChange={(event) => setMaterialName(event.target.value)}
          placeholder={text("namePlaceholder")}
          className="min-h-11 min-w-0 rounded-lg border border-line bg-card px-3 text-xs text-fg placeholder:text-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45"
        />
        <label htmlFor={captureScopeId} className="sr-only">{text("captureScope")}</label>
        <select
          id={captureScopeId}
          value={captureScope}
          disabled={mutationDisabled}
          onChange={(event) => setCaptureScope(event.target.value as StudioPoseScope)}
          className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45"
        >
          {STUDIO_POSE_SCOPES.map((scope) => (
            <option key={scope} value={scope}>{text("saveScope", { scope: text(`scope.${scope}`) })}</option>
          ))}
        </select>
      </div>

      <button
        type="button"
        disabled={mutationDisabled || !materialName.trim()}
        title={
          mutationDisabled
            ? text("saveUnavailable")
            : !materialName.trim()
              ? text("saveNeedsName")
              : undefined
        }
        onClick={handleSave}
        className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-accent/40 bg-accent-soft px-3 text-xs font-semibold text-accent transition-colors hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-45"
      >
        <Bookmark size={14} aria-hidden /> {text("save")}
      </button>

      {disabled ? (
        <p className="mt-2 text-xs leading-relaxed text-warn" role="status">
          {text("liveWork")}
        </p>
      ) : null}
      {lockedBoneCount > 0 ? (
        <p className="mt-1 text-xs text-fg-3">{text("lockedBones", { count: lockedBoneCount })}</p>
      ) : null}

      <div className="mt-3 rounded-lg border border-line/50 bg-card/40 px-2.5 py-2">
        <label
          htmlFor={strengthSliderId}
          className="flex items-center justify-between gap-2 text-xs font-semibold text-fg-2"
        >
          <span>{text("strength")}</span>
          <span className="tabular-nums text-fg-3">{Math.round(applyStrength * 100)}%</span>
        </label>
        <input
          id={strengthSliderId}
          aria-label={text("strength")}
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={applyStrength}
          disabled={disabled}
          onChange={(event) => setApplyStrength(Number(event.target.value))}
          className="mt-1.5 w-full accent-accent disabled:opacity-45"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(applyStrength * 100)}
          aria-valuetext={`${Math.round(applyStrength * 100)}%`}
        />
        <p className="mt-1 text-xs leading-relaxed text-fg-3">
          {text("strengthHint")}
        </p>
      </div>

      {conflict ? <p role="alert" className="mt-2 text-xs text-warn [word-break:keep-all]">{text("conflict")}</p> : null}
      {conflict || panelState.loadStatus === "read-error" ? (
        <button type="button" onClick={reloadLibrary} disabled={importing || panelState.authority === "hydrating"}
          className="mt-2 min-h-11 rounded-lg border border-line px-3 text-xs text-fg">{text("reload")}</button>
      ) : null}
      {panelState.message ? (
        <p
          className={`mt-2 text-xs leading-relaxed ${messageClass(panelState.messageTone)}`}
          role="status"
          aria-live="polite"
          data-studio-vrm-pose-material-authority={panelState.authority}
        >
          {panelState.message}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2 border-t border-line/45 pt-3">
        <button
          type="button"
          disabled={storageReadOnly || panelState.payload.materials.length === 0 || importing}
          title={
            panelState.payload.materials.length === 0
              ? text("exportEmpty")
              : undefined
          }
          onClick={handleExport}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-45"
        >
          <Download size={13} aria-hidden /> {text("exportJson")}
        </button>
        <button
          type="button"
          disabled={mutationDisabled}
          title={mutationDisabled ? text("mergeUnavailable") : undefined}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-45"
        >
          {importing ? <Loader2 size={13} className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Upload size={13} aria-hidden />}
          {text("mergeJson")}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          tabIndex={-1}
          onChange={(event) => void handleImport(event)}
        />
      </div>

      {panelState.payload.materials.length === 0 ? (
        <p className="mt-3 rounded-lg border border-dashed border-line/60 bg-card/25 px-3 py-4 text-center text-xs text-fg-3">
          {t("studio.vrmPanelStatus.poseMaterial.empty", "저장된 범용 포즈 소재가 없어요.")}
        </p>
      ) : (
        <div className="mt-3 space-y-2">
          {panelState.payload.materials.map((material) => {
            const applicableScopes = scopesApplicableTo(material);
            const selectedScope = applicableScopeOrAuthored(
              material,
              applyScopes[material.id],
            );
            const isActive = activeMaterialId === material.id;
            return (
              <article
                key={material.id}
                className={`rounded-xl border p-2.5 ${
                  isActive ? "border-accent/60 bg-accent-soft/35" : "border-line bg-card/65"
                }`}
              >
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-fg" title={material.name}>{material.name}</p>
                    <p className="mt-0.5 text-xs tabular-nums text-fg-3">
                      {text("summary", { scope: text(`scope.${material.scope}`), count: material.bones.length })}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={mutationDisabled}
                    onClick={() => void handleDelete(material)}
                    className="grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-card text-fg-3 hover:border-bad/40 hover:text-bad disabled:opacity-45"
                    aria-label={text("deleteNamed", { name: material.name })}
                  >
                    <Trash2 size={14} aria-hidden />
                  </button>
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_6.5rem]">
                  <label className="sr-only" htmlFor={`pose-material-scope-${material.id}`}>{text("applyScope")}</label>
                  <select
                    id={`pose-material-scope-${material.id}`}
                    value={selectedScope}
                    disabled={disabled}
                    onChange={(event) =>
                      setApplyScopes((current) => ({
                        ...current,
                        [material.id]: event.target.value as StudioPoseScope,
                      }))
                    }
                    className="min-h-11 min-w-0 rounded-lg border border-line bg-card px-2 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45"
                  >
                    {applicableScopes.map((scope) => (
                      <option key={scope} value={scope}>{text("applyToScope", { scope: text(`scope.${scope}`) })}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={mutationDisabled}
                    onClick={() => void handleApply(material)}
                    className="min-h-11 rounded-lg border border-accent/40 bg-accent-soft px-3 text-xs font-semibold text-accent hover:bg-accent/15 disabled:opacity-45"
                  >
                    {text("apply")}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </details>
  );
}
