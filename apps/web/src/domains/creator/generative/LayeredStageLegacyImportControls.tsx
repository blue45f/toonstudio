import { useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../ai/studio-comic-auth-scope";
import { isStudioLocalDatabaseCommitOutcomeUnknownError } from "../workspace/local-database-commit-outcome";
import type { WorkbenchDocumentState } from "./layered-stage-canvas-engine";
import { mergeDocumentLayerRecipes, readLegacyDocumentLayerRecipes, type LayerComfyRecipeMap } from "./layered-stage-comfy-recipe-store";

interface Props {
  readonly actorId: string | null;
  readonly documentId: string;
  readonly documentIdentity: string;
  readonly revision: number;
  readonly disabled: boolean;
  readonly buttonClass: string;
  readonly embeddedRecipes?: LayerComfyRecipeMap;
  readonly onImportDocument: (document: WorkbenchDocumentState, revision: number, identity: string) => Promise<void>;
  readonly onRestoreRecipes: (recipes: LayerComfyRecipeMap) => void;
}
type Preview = {
  readonly scope: Props;
  readonly auth: ReturnType<typeof captureStudioComicAuthScope>;
} & ({ readonly kind: "document"; readonly document: WorkbenchDocumentState }
  | { readonly kind: "recipes"; readonly recipes: LayerComfyRecipeMap });

/** 이전 저장소 읽기는 사용자 동작 안에서만 시작한다. 현재 원고 적용은 별도 확인과 저장 ACK를 기다린다. */
export function LayeredStageLegacyImportControls(props: Props) {
  const bt = useBilingual("LayeredStageLegacyImportControls");
  const current = useRef(props);
  current.current = props;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const assertScope = (scope: Props, auth: Preview["auth"], allowAppliedDocument = false) => {
    const live = current.current;
    if (!mounted.current || !studioComicAuthScopeIsCurrent(auth) || live.actorId !== scope.actorId
      || live.documentId !== scope.documentId || (!allowAppliedDocument
        && (live.documentIdentity !== scope.documentIdentity || live.revision !== scope.revision))) {
      throw new Error(bt("계정이나 현재 원고가 바뀌어 가져오기를 중단했어요. 현재 작업은 보존돼요.", "The account or document changed. The current work was preserved."));
    }
  };
  const run = async (work: () => Promise<void>) => {
    if (busyRef.current || current.current.disabled) return;
    busyRef.current = true;
    setBusy(true); setError(null); setNotice(null);
    try { await work(); }
    catch (cause) {
      if (mounted.current) setError(isStudioLocalDatabaseCommitOutcomeUnknownError(cause)
        ? bt("저장 응답을 확인하지 못했어요. 현재 원고를 보관한 뒤 저장소를 다시 열어 주세요.", "The save response was lost. Export the current artwork before reopening the device store.")
        : cause && typeof cause === "object" && "name" in cause && cause.name === "QuotaExceededError"
          ? bt("저장 공간이 부족해 가져오지 못했어요. 현재 원고와 이전 원본은 보존돼요.", "There is not enough storage to import. The current artwork and earlier original are preserved.")
          : cause instanceof Error ? cause.message : bt("이전 원고를 가져오지 못했어요.", "Could not import the earlier document."));
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const read = (kind: Preview["kind"]) => void run(async () => {
    const scope = current.current;
    const auth = captureStudioComicAuthScope();
    setPreview(null);
    assertScope(scope, auth);
    if (kind === "document") {
      const { readLegacyLayeredStageDocument } = await import("./layered-stage-legacy-reader");
      assertScope(scope, auth);
      const document = await readLegacyLayeredStageDocument(scope.actorId, scope.documentId);
      assertScope(scope, auth);
      if (document) setPreview({ kind, document, scope, auth });
      else setNotice(bt("이 계정·문서 범위에 이전 기기 원고가 없어요.", "There is no earlier device document in this account and document scope."));
    } else {
      const recipes = readLegacyDocumentLayerRecipes(scope.actorId, scope.documentId);
      assertScope(scope, auth);
      if (recipes) setPreview({ kind, recipes, scope, auth });
      else setNotice(bt("이 문서의 이전 기기 레시피가 없어요.", "There are no earlier device recipes for this document."));
    }
  });
  const apply = () => void run(async () => {
    if (!preview) return;
    const { scope, auth } = preview;
    assertScope(scope, auth);
    if (preview.kind === "document") {
      await scope.onImportDocument(preview.document, scope.revision, scope.documentIdentity);
      assertScope(scope, auth, true);
    } else {
      const recipes = await mergeDocumentLayerRecipes(scope.actorId, scope.documentId, preview.recipes,
        { assertCurrent: () => assertScope(scope, auth) }, scope.embeddedRecipes);
      assertScope(scope, auth);
      current.current.onRestoreRecipes(recipes);
    }
    setPreview(null);
    setNotice(bt("이전 데이터를 확인하고 새 기기 저장소에 저장했어요. 이전 원본은 그대로 보존돼요.", "Verified and saved the earlier data to the current device store. The original is preserved."));
  });
  return (
    <section aria-label={bt("이전 기기 데이터 가져오기", "Import earlier device data")}
      className="mt-3 min-w-0 rounded-xl border border-line bg-panel p-3 text-xs text-fg [word-break:keep-all]">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={props.buttonClass} disabled={props.disabled || busy} onClick={() => read("document")}>
          {bt("이전 기기 원고 가져오기", "Import earlier device document")}</button>
        <button type="button" className={props.buttonClass} disabled={props.disabled || busy} onClick={() => read("recipes")}>
          {bt("이전 기기 레시피 가져오기", "Import earlier device recipes")}</button>
      </div>
      {preview ? <div role="region" aria-label={bt("이전 데이터 확인", "Review earlier data")} className="mt-3 space-y-2">
        <p className="min-w-0 break-words">{preview.kind === "document"
          ? `${preview.document.title} · ${preview.document.canvasWidth}×${preview.document.canvasHeight}px · ${preview.document.layers.length}${bt("개 레이어", " layers")}`
          : `${Object.keys(preview.recipes).length}${bt("개 레이어 레시피", " layer recipes")}`}</p>
        <p>{preview.kind === "document"
          ? bt("확인하면 현재 원고를 이 사본으로 교체해 저장해요. 현재 원고는 실행 취소로 되돌릴 수 있어요.", "Confirm to replace and save the current document with this copy. Undo preserves the previous document.")
          : bt("확인하면 현재 문서의 레시피에 합쳐 저장해요. 같은 레이어의 값이 다르면 양쪽 원본을 보존하고 가져오기를 멈춰요.", "Confirm to merge these recipes. Conflicting layer recipes stop the import and both originals are preserved.")}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={props.buttonClass} disabled={props.disabled || busy} onClick={apply}>
            {bt("확인 후 가져와 저장", "Confirm import and save")}</button>
          <button type="button" className={props.buttonClass} disabled={busy} onClick={() => { setPreview(null); setError(null); }}>
            {bt("취소", "Cancel")}</button>
        </div>
      </div> : null}
      {busy ? <p role="status" className="mt-2">{bt("이전 데이터를 확인하고 있어요…", "Checking earlier data…")}</p> : null}
      {notice ? <p role="status" className="mt-2">{notice}</p> : null}
      {error ? <p role="alert" className="mt-2 text-fg">{error}</p> : null}
    </section>
  );
}
