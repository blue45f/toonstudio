"use no memo";
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { getAuthSessionRevision, getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";
import { attachmentMatchesRecord } from "./studio-bg3d-model-runtime-admission";
import { readStudioBg3dModelCacheEntry } from "./studio-bg3d-model-material-variant";
import { deriveStudioBg3dSessionGlbValidationPolicy } from "./studio-bg3d-session-glb-policy";
import type { StudioBg3dMaterialRow } from "./studio-bg3d-material-editing-plan";
import type { StudioBg3dMaterialEditorContext } from "./studio-bg3d-material-editor-controller";
import type { StudioBg3dMaterialLibraryOperation, StudioBg3dMaterialLibraryRepository } from "./studio-bg3d-material-library-repository";
import type { StudioBg3dPersonalMaterial } from "./studio-bg3d-material-library-schema";
import type { StudioBg3dMaterialLibraryRuntime } from "./studio-bg3d-material-library-runtime";

export interface StudioBg3dPersonalMaterials {
  readonly scopeKey: string;
  readonly entries: readonly StudioBg3dPersonalMaterial[];
  readonly loaded: boolean; readonly busy: boolean; readonly canSave: boolean; readonly canApply: boolean;
  readonly error: string | null; readonly notice: string | null;
  isBusy(): boolean;
  refresh(): Promise<boolean>;
  save(name: string): Promise<boolean>;
  apply(id: string): Promise<boolean>;
  rename(id: string, name: string): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  cancel(): void;
}
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
function message(cause: unknown): string { return cause instanceof Error ? cause.message : "개인 재질 보관함 작업을 완료하지 못했어요."; }
interface Input {
  readonly context: StudioBg3dMaterialEditorContext; readonly runtime?: StudioBg3dMaterialLibraryRuntime;
  readonly selected: StudioBg3dMaterialRow | null; readonly disabled: boolean;
  isEditorBusy(): boolean;
}

/** 계정·장면·선택이 왕복해도 이전 비동기 결과를 새 편집에 적용하지 않는다. 저장소는 사용자 의도 시점에 연다. */
export function useStudioBg3dPersonalMaterials(input: Input): StudioBg3dPersonalMaterials | null {
  const authRevision = useSyncExternalStore(subscribe, getAuthSessionRevision, getAuthSessionRevision);
  const actor = getAuthUserId(), owner = actor ? `user:${actor}` : "guest";
  const account = JSON.stringify([owner, authRevision]);
  const key = JSON.stringify([account, input.context.sessionKey, [...input.context.selectedIds].sort(), input.selected?.key ?? null]);
  const fence = useRef({ key, epoch: 0 });
  if (fence.current.key !== key) fence.current = { key, epoch: fence.current.epoch + 1 };
  const current = useRef(input); current.current = input;
  const mounted = useRef(false), active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<{ account: string; entries: readonly StudioBg3dPersonalMaterial[]; loaded: boolean; error: string | null; notice: string | null }>(
    { account, entries: [], loaded: false, error: null, notice: null });
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; active.current?.abort(); }; }, []);
  useLayoutEffect(() => { active.current?.abort(); }, [account, input.context.sessionKey]);
  const visible = state.account === account ? state : { account, entries: [], loaded: false, error: null, notice: null };

  const run = async (kind: "read" | "save" | "apply" | "rename" | "remove", work: (repository: StudioBg3dMaterialLibraryRepository,
    operation: StudioBg3dMaterialLibraryOperation) => Promise<string>): Promise<boolean> => {
    if (!input.runtime || active.current || input.isEditorBusy() || !mounted.current) return false;
    const requiresScene = kind === "save" || kind === "apply";
    if (requiresScene && input.disabled) return false;
    const controller = new AbortController(), epoch = fence.current.epoch, revision = input.context.live.current.revision;
    const runtime = input.runtime, cacheRevision = input.context.cacheRevision;
    active.current = controller; setBusy(true);
    setState(previous => ({ ...(previous.account === account ? previous : visible), error: null, notice: null }));
    const owns = () => mounted.current && active.current === controller && getAuthUserId() === actor && getAuthSessionRevision() === authRevision;
    const assertCurrent = () => {
      controller.signal.throwIfAborted();
      const now = current.current;
      if (!owns() || fence.current.epoch !== epoch || now.context.sessionKey !== input.context.sessionKey
        || !now.context.isCurrent() || now.context.isBlocked() || now.isEditorBusy()
        || now.runtime?.cache !== runtime.cache || now.runtime?.attachments !== runtime.attachments || now.runtime?.renderer !== runtime.renderer
        || now.context.materialBackend !== input.context.materialBackend || now.context.cacheRevision !== cacheRevision
        || (requiresScene && (now.disabled || !now.context.ready || now.context.live.current.revision !== revision)))
        throw new Error("계정·장면·선택 또는 원본이 바뀌어 이전 재질 작업을 중단했어요. 현재 상태에서 다시 실행해 주세요.");
    };
    try {
      assertCurrent();
      const { getStudioBg3dMaterialLibraryRepository } = await import("./studio-bg3d-material-library-repository"); assertCurrent();
      const repository = getStudioBg3dMaterialLibraryRepository();
      const notice = await work(repository, { signal: controller.signal, assertCurrent });
      // 적용 후에는 우리 명령이 revision을 바꿨다. 성공을 숨기지 않고, 계정 소유만 다시 확인한다.
      try {
        const entries = await repository.list(owner);
        if (owns()) setState({ account, entries, loaded: true, error: null, notice });
      } catch (cause) {
        if (kind === "read") throw cause;
        if (owns()) setState(previous => ({ ...(previous.account === account ? previous : visible), notice,
          error: `작업은 완료했지만 목록을 다시 읽지 못했어요. 재질함을 새로고침해 주세요. ${message(cause)}` }));
      }
      return true;
    } catch (cause) {
      if (owns()) setState(previous => ({ ...(previous.account === account ? previous : visible), notice: null,
        error: controller.signal.aborted ? "작업을 중단했어요. 새로고침해 현재 보관함 상태를 확인해 주세요." : message(cause) }));
      return false;
    } finally {
      if (active.current === controller) { active.current = null; if (mounted.current) setBusy(false); }
    }
  };
  if (!input.runtime) return null;
  const disabled = input.disabled || busy;
  return {
    scopeKey: JSON.stringify([account, input.context.sessionKey]),
    entries: visible.entries, loaded: visible.loaded, busy, error: visible.error, notice: visible.notice,
    canSave: !disabled && input.selected?.editable === true,
    canApply: !disabled && input.context.selectedIds.size > 0,
    isBusy: () => active.current !== null,
    refresh: () => run("read", async () => "개인 재질 보관함을 불러왔어요."),
    save: name => run("save", async (repository, operation) => {
      const selected = input.selected;
      if (!selected?.editable) throw new Error("저장할 모델 표면을 선택해 주세요.");
      const pair = [...input.context.attachments].find(([id, attachment]) => {
        const cached = readStudioBg3dModelCacheEntry(input.context.cache, id, input.context.materialBackend);
        return attachment.hash === selected.definition.source.attachmentHash && cached && attachmentMatchesRecord(attachment, cached.record);
      });
      const source = pair && readStudioBg3dModelCacheEntry(input.context.cache, pair[0], input.context.materialBackend);
      if (!source) throw new Error("저장할 재질의 검증된 원본을 찾을 수 없어요.");
      const { saveStudioBg3dPersonalMaterialSource } = await import("./studio-bg3d-material-library-source"); operation.assertCurrent?.();
      const runtime = current.current.runtime;
      if (!runtime) throw new Error("3D 모델 세션이 종료됐어요.");
      const policy = deriveStudioBg3dSessionGlbValidationPolicy(current.current.context.live.current.document, runtime.quality);
      await saveStudioBg3dPersonalMaterialSource(repository, { owner, name: name.trim(), definition: selected.definition, record: source.record }, policy, operation);
      if (runtime.refreshLibrary && operation.assertCurrent) {
        try { await runtime.refreshLibrary(operation.assertCurrent); }
        catch { return "개인 재질은 저장했어요. 원본 모델 목록은 편집창을 다시 열어 확인해 주세요."; }
      }
      return "개인 재질을 저장했어요. 원본 모델도 보관함에 함께 유지돼요.";
    }),
    apply: id => run("apply", async (repository, operation) => {
      const { applyStudioBg3dPersonalMaterial } = await import("./studio-bg3d-material-library-runtime"); operation.assertCurrent?.();
      const runtime = current.current.runtime;
      if (!runtime) throw new Error("3D 모델 세션이 종료됐어요.");
      await repository.withSource(owner, id, source => applyStudioBg3dPersonalMaterial(current.current.context, runtime, source, operation), operation);
      return "개인 재질을 선택한 모델의 모든 표면에 적용했어요. 실행 취소로 되돌릴 수 있어요.";
    }),
    rename: (id, name) => run("rename", async (repository, operation) => {
      await repository.rename(owner, id, name.trim(), operation); return "개인 재질 이름을 변경했어요.";
    }),
    remove: id => run("remove", async (repository, operation) => {
      await repository.remove(owner, id, operation); return "개인 재질함에서 제거했어요. 장면에 적용한 재질과 원본 모델은 유지돼요.";
    }),
    cancel() { active.current?.abort(); },
  };
}
