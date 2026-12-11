import { useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { captureLayeredStageStorageGuard } from "./layered-stage-storage-authority";
import type { LayeredStageRecoveryCandidate, LayeredStageRecoveryPreview } from "./layered-stage-storage-recovery";

interface Props {
  readonly actorId: string | null;
  readonly documentId: string;
  readonly documentIdentity: string;
  readonly revision: number;
  readonly disabled: boolean;
  readonly buttonClass: string;
  readonly onRestore: (preview: LayeredStageRecoveryPreview, revision: number, identity: string) => Promise<void>;
  readonly onDownloadBlob: (blob: Blob, filename: string) => void;
}

/** 저장 충돌이나 읽기 실패 때도 양쪽 원문을 확인하고 명시적으로 복원한다. */
export function LayeredStageStorageRecoveryControls(props: Props) {
  const bt = useBilingual("LayeredStageStorageRecoveryControls");
  const current = useRef(props);
  current.current = props;
  const mounted = useRef(true);
  const busyRef = useRef(false);
  const listGuard = useRef<ReturnType<typeof captureLayeredStageStorageGuard> | null>(null);
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState(false);
  const [candidates, setCandidates] = useState<readonly LayeredStageRecoveryCandidate[]>([]);
  const [nextKey, setNextKey] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ readonly value: LayeredStageRecoveryPreview; readonly scope: Props; readonly guard: ReturnType<typeof captureLayeredStageStorageGuard> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    listGuard.current = null;
    setPreview(null); setCandidates([]); setNextKey(null); setOpened(false);
  }, [props.actorId, props.documentId, props.documentIdentity, props.revision]);

  const guardFor = (scope: Props) => captureLayeredStageStorageGuard(() => {
    const live = current.current;
    if (!mounted.current || live.actorId !== scope.actorId || live.documentId !== scope.documentId
      || live.documentIdentity !== scope.documentIdentity || live.revision !== scope.revision) {
      throw new Error(bt("현재 계정이나 원고가 바뀌어 복원 작업을 중단했어요. 보존된 원본을 다시 확인해 주세요.", "The account or document changed. Review the preserved original again."));
    }
  });
  const run = async (work: () => Promise<void>) => {
    if (busyRef.current || current.current.disabled) return;
    busyRef.current = true; setBusy(true); setError(null); setNotice(null);
    try { await work(); }
    catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : bt("보존된 원고를 확인하지 못했어요. 원본은 유지돼요.", "Could not inspect the preserved artwork. The original remains stored."));
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const list = (afterKey?: string) => void run(async () => {
    const scope = current.current;
    const guard = guardFor(scope);
    const { layeredStageSqliteStorage } = await import("./layered-stage-sqlite-storage");
    guard.assertCurrent();
    const result = await layeredStageSqliteStorage.listRecovery(scope.actorId, scope.documentId, afterKey);
    guard.assertCurrent();
    listGuard.current = guard;
    setCandidates((previous) => afterKey ? [...previous, ...result.candidates] : result.candidates);
    setNextKey(result.nextKey); setPreview(null); setOpened(true);
  });
  const inspect = (candidate: LayeredStageRecoveryCandidate) => void run(async () => {
    if (!listGuard.current) return;
    listGuard.current.assertCurrent();
    const scope = current.current;
    const guard = guardFor(scope);
    setPreview(null);
    const { layeredStageSqliteStorage } = await import("./layered-stage-sqlite-storage");
    guard.assertCurrent();
    const value = await layeredStageSqliteStorage.previewRecovery(candidate, scope.actorId, scope.documentId);
    guard.assertCurrent();
    setPreview({ value, scope, guard });
  });
  const downloadRecord = (candidate: LayeredStageRecoveryCandidate) => {
    try {
      if (!listGuard.current) return;
      listGuard.current.assertCurrent();
      props.onDownloadBlob(new Blob([candidate.sourceRaw], { type: "application/json;charset=utf-8" }), "toonstudio-preserved-manuscript-record.json");
    } catch (cause) { setError(cause instanceof Error ? cause.message : bt("저장 기록을 내려받지 못했어요.", "Could not download the saved record.")); }
  };
  const restore = () => void run(async () => {
    if (!preview) return;
    const { value, scope, guard } = preview;
    guard.assertCurrent();
    await scope.onRestore(value, scope.revision, scope.documentIdentity);
    if (!mounted.current || current.current.actorId !== scope.actorId || current.current.documentId !== scope.documentId) return;
    setPreview(null); setCandidates([]); setOpened(false); setNextKey(null);
    setNotice(bt("현재 작업과 양쪽 저장 원본을 보존하고 선택한 원고를 복원했어요.", "Restored the selected artwork while preserving the current work and both stored originals."));
  });

  return <section aria-label={bt("보존된 원고 복원", "Restore preserved artwork")}
    className="mt-3 min-w-0 rounded-xl border border-line bg-panel p-3 text-xs text-fg [word-break:keep-all]">
    <button type="button" className={props.buttonClass} disabled={props.disabled || busy} onClick={() => list()}>
      {bt("보존된 원고 확인", "Review preserved artwork")}</button>
    {opened ? <div className="mt-3 space-y-2">
      {candidates.length === 0 ? <p>{bt("이 계정·문서에 보존된 다른 원고가 없어요.", "There are no other preserved documents in this account and document scope.")}</p> : null}
      {candidates.map((candidate) => <div key={candidate.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-line p-2">
        <span className="min-w-0 flex-1 break-words">{candidate.label}</span>
        <button type="button" className={props.buttonClass} disabled={props.disabled || busy} onClick={() => inspect(candidate)}>
          {bt("원고 미리보기", "Preview artwork")}</button>
        <button type="button" className={props.buttonClass} disabled={props.disabled || busy} onClick={() => downloadRecord(candidate)}>
          {bt("저장 기록 JSON", "Saved record JSON")}</button>
      </div>)}
      {nextKey ? <button type="button" className={props.buttonClass} disabled={props.disabled || busy} onClick={() => list(nextKey)}>
        {bt("더 확인", "Load more")}</button> : null}
    </div> : null}
    {preview ? <div role="region" aria-label={bt("복원할 원고 확인", "Review artwork to restore")} className="mt-3 space-y-2">
      <p className="break-words">{preview.value.document.title} · {preview.value.document.canvasWidth}×{preview.value.document.canvasHeight}px · {preview.value.document.layers.length}{bt("개 레이어", " layers")}</p>
      <p>{preview.value.document.characters.length}{bt("개 캐릭터", " characters")} · {Object.keys(preview.value.document.layerRecipes ?? {}).length}{bt("개 레시피", " recipes")}</p>
      <p>{bt("현재 편집을 먼저 보존한 뒤 선택한 원고를 열어요. 기존 저장 원본도 그대로 남겨요.", "The current edits are preserved before opening the selected artwork. Existing stored originals are also kept.")}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={props.buttonClass} disabled={props.disabled || busy} onClick={restore}>{bt("원본을 보존하고 복원", "Preserve originals and restore")}</button>
        <button type="button" className={props.buttonClass} disabled={busy} onClick={() => setPreview(null)}>{bt("취소", "Cancel")}</button>
      </div>
    </div> : null}
    {busy ? <p role="status" className="mt-2">{bt("보존된 원고를 확인하고 있어요…", "Inspecting preserved artwork…")}</p> : null}
    {notice ? <p role="status" className="mt-2">{notice}</p> : null}
    {error ? <p role="alert" className="mt-2">{error}</p> : null}
  </section>;
}
