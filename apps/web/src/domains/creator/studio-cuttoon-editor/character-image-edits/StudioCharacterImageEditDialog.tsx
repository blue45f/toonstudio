import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";

import { getAuthSessionRevision } from "@/domains/auth/public/session/auth-session-state";
import { getAuthUserId, useSession } from "@/domains/auth/public/session/auth-session-store";
import { getUserAiSnapshot, useUserAi } from "@/shared/ai/user-ai-store";
import { USER_AI_SETTINGS_HREF } from "@/shared/ai/user-ai-types";
import { translateBilingualPair, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { studioPersonalImageRoutes } from "../../ai/studio-ai-personal-image-route";
import { STUDIO_Z_CLASS } from "../../workspace/z-index";
import { useStudioModalSheet } from "../../workspace/useStudioModalSheet";
import {
  characterImageEditPrompt, isCharacterImageEditCurrent, planCharacterImageEdit,
  type CharacterImageEditBasis, type CharacterImageEditHost,
} from "./character-image-edit-plan";
import type { CharacterImageEditResult } from "./character-image-edit-runtime";
import type { CharacterImageEditSource } from "./character-image-edit-frame";

const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

export interface StudioCharacterImageEditDialogProps {
  readonly host: CharacterImageEditHost;
  readonly basis: CharacterImageEditBasis;
  readonly onClose: () => void;
}

/** 결과 생성과 원고 적용을 나누어, 실제 그림을 확인하기 전에는 원고를 수정하지 않는다. */
export function StudioCharacterImageEditDialog({ host, basis, onClose }: StudioCharacterImageEditDialogProps) {
  const bt = useBilingual("studio.characterImageEdit");
  const { configuration, revision } = useUserAi();
  useSession();
  const route = studioPersonalImageRoutes(configuration)[0];
  const titleId = useId();
  const descriptionId = useId();
  const rootRef = useRef<HTMLElement>(document.body);
  const dialogRef = useRef<HTMLElement>(null);
  const currentHost = useRef(host);
  const alive = useRef(true);
  const operation = useRef<AbortController | null>(null);
  const sequence = useRef(0);
  const [source, setSource] = useState<CharacterImageEditSource | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CharacterImageEditResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useLayoutEffect(() => { currentHost.current = host; });
  const valid = isCharacterImageEditCurrent(basis, host, getAuthSessionRevision(), revision)
    && getAuthUserId() === host.studioAuthUserId;
  useLayoutEffect(() => { if (!valid) operation.current?.abort(); }, [valid]);
  useStudioModalSheet({ activeKey: titleId, dialogRef, rootRef, onDismiss: onClose });

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; sequence.current += 1; operation.current?.abort(); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setSource(null); setSourceError(null);
    void (async () => {
      try {
        const runtime = await import("./character-image-edit-runtime");
        const prepared = await runtime.prepareCharacterImageSource(basis.src, controller.signal);
        if (!controller.signal.aborted && alive.current) setSource(prepared);
      } catch (cause) {
        if (!controller.signal.aborted && alive.current) setSourceError(cause instanceof Error ? cause.message : translateBilingualPair("studio.characterImageEdit", "원본 그림을 읽지 못했어요.", "The source image could not be read."));
      }
    })();
    return () => controller.abort();
  }, [basis.src, loadAttempt]);

  function current(): boolean {
    const latest = currentHost.current;
    return alive.current && getAuthUserId() === latest.studioAuthUserId
      && isCharacterImageEditCurrent(basis, latest, getAuthSessionRevision(), getUserAiSnapshot().revision);
  }

  async function generate() {
    if (operation.current || !source || !route || !current()) return;
    const controller = new AbortController();
    operation.current = controller;
    const requestId = ++sequence.current;
    const settings = { ...route };
    setBusy(true); setError(null); setNotice(null); setResult(null);
    const active = () => current() && !controller.signal.aborted && requestId === sequence.current;
    try {
      const runtime = await import("./character-image-edit-runtime");
      if (!active()) return;
      const candidate = await runtime.runCharacterImageEdit(settings, source, basis.requested, controller.signal);
      if (active()) setResult(candidate);
    } catch (cause) {
      if (active()) setError(cause instanceof Error ? cause.message : bt("캐릭터 수정을 완료하지 못했어요. 다시 시도해 주세요.", "The character edit failed. Try again."));
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        if (alive.current) setBusy(false);
      }
    }
  }

  function cancel() {
    sequence.current += 1;
    operation.current?.abort(); operation.current = null;
    setBusy(false);
    setNotice(bt("생성을 중지했어요. 원본은 그대로예요.", "Generation stopped. The original is unchanged."));
  }

  function apply() {
    if (!result || !current() || operation.current) return;
    const latest = currentHost.current;
    const plan = planCharacterImageEdit(basis, latest, result, getAuthSessionRevision(), getUserAiSnapshot().revision);
    if (!plan.ok) {
      setError(bt("원본이나 편집 상태가 바뀌어 적용하지 않았어요. 다시 선택해 주세요.", "The source or editing state changed. Select the image again."));
      return;
    }
    if (!latest.commit(plan.elements, undefined, latest.currentPageId)) {
      setError(bt("원고에 적용하지 못했어요. 저장·잠금 상태를 확인한 뒤 다시 적용해 주세요.", "The edit could not be applied. Check saving and locks, then try again."));
      return;
    }
    latest.resetPixelSelectionHistoryState(basis.image.id, null);
    onClose();
  }

  return createPortal(<div className={cn("fixed inset-0 flex items-center justify-center bg-scrim/55 p-3", STUDIO_Z_CLASS.modal)}>
    <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId}
      className="max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl min-w-0 space-y-4 overflow-y-auto overscroll-contain rounded-2xl border border-line bg-panel p-4 text-fg shadow-xl [word-break:keep-all]" tabIndex={-1}>
      <header className="flex min-w-0 items-center justify-between gap-3">
        <h2 id={titleId} className="text-base font-semibold">{bt("캐릭터 그림 수정", "Edit character image")}</h2>
        <button type="button" className={BUTTON} onClick={onClose}>{bt("닫기", "Close")}</button>
      </header>
      <p id={descriptionId} className="text-sm leading-6 text-fg-2">{bt("수정 결과를 확인한 뒤 적용하세요. 원본은 숨김 백업 레이어로 남고, 되돌리기 한 번으로 복원할 수 있어요.", "Review the edit before applying it. The original stays in a hidden backup layer, and one undo restores it.")}</p>
      {!valid ? <p role="alert" className="rounded-xl border border-line bg-card p-3 text-sm text-fg">{bt("계정·작품·원본 또는 AI 설정이 바뀌었어요. 닫은 뒤 현재 그림에서 다시 시작해 주세요.", "The account, project, source or AI settings changed. Close this dialog and start again from the current image.")}</p> : null}
      {sourceError ? <div role="alert" className="space-y-2"><p className="text-sm text-fg">{sourceError}</p><button type="button" className={BUTTON} disabled={!valid || busy} onClick={() => setLoadAttempt((value) => value + 1)}>{bt("원본 다시 읽기", "Reload source")}</button></div> : null}
      {!source && !sourceError ? <p role="status" className="text-sm text-fg-2">{bt("원본 그림을 확인하고 있어요…", "Checking the source image…")}</p> : null}
      {source ? <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <figure className="min-w-0 space-y-2"><figcaption className="text-sm font-semibold">{bt("원본", "Original")}</figcaption>
          <img src={source.dataUrl} alt={bt("수정 전 캐릭터 그림", "Character image before editing")} className="h-48 w-full rounded-xl border border-line bg-card object-contain sm:h-64" /></figure>
        <figure className="min-w-0 space-y-2"><figcaption className="text-sm font-semibold">{bt("수정 미리보기", "Edit preview")}</figcaption>
          {result ? <img src={result.dataUrl} alt={bt("캐릭터 수정 결과", "Edited character image")} className="h-48 w-full rounded-xl border border-line bg-card object-contain sm:h-64" />
            : <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-line bg-card p-4 text-center text-sm text-fg-2 sm:h-64" role="status">{busy ? bt("그림을 수정하고 있어요…", "Editing the image…") : bt("미리보기를 생성해 결과를 확인하세요.", "Generate a preview to review the result.")}</div>}
        </figure>
      </div> : null}
      {result?.fittedFrom ? <p role="status" className="rounded-xl border border-line bg-card p-3 text-sm leading-6 text-fg-2">
        {bt("AI가 다른 비율로 그려서, 받은 그림 전체를 원본 크기에 맞추고 투명 여백을 남겼어요. 그림을 자르거나 비율을 변형하지 않았으며 이 미리보기 그대로 적용돼요.", "The AI returned a different aspect ratio. The full result is fitted inside the original frame with transparent padding. It is not cropped or stretched, and this preview is what will be applied.")}
        {" "}{result.fittedFrom.width}×{result.fittedFrom.height} → {result.width}×{result.height}px
      </p> : null}
      <details><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">{bt("수정 지시 보기", "View edit instructions")}</summary>
        <p className="whitespace-pre-wrap text-xs leading-6 text-fg-2 [overflow-wrap:anywhere]">{characterImageEditPrompt(basis.requested)}</p></details>
      {route ? <p className="text-xs leading-6 text-fg-2">{bt("원본 이미지를 선택한 이미지 AI 연결로 보냅니다.", "The source image is sent to your selected image AI connection.")} {route.label}{" "}<Link to={USER_AI_SETTINGS_HREF} className={BUTTON}>{bt("AI 연결 바꾸기", "Change AI connection")}</Link></p>
        : <p className="text-sm leading-6 text-fg-2">{bt("이미지 편집을 지원하는 AI 연결을 먼저 선택해 주세요.", "First select an AI connection that supports image editing.")} <Link to={USER_AI_SETTINGS_HREF} className={BUTTON}>{bt("AI 연결 설정", "AI connection settings")}</Link></p>}
      {error ? <p role="alert" className="rounded-xl border border-line bg-card p-3 text-sm text-fg">{error}</p> : null}
      {notice ? <p role="status" className="text-sm text-fg-2">{notice}</p> : null}
      <footer className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} disabled={busy || !source || !route || !valid} onClick={() => { void generate(); }}>{result ? bt("다시 생성", "Generate again") : bt("수정 미리보기 생성", "Generate edit preview")}</button>
        {busy ? <button type="button" className={BUTTON} onClick={cancel}>{bt("생성 중지", "Stop generation")}</button> : null}
        <button type="button" className={cn(BUTTON, "border-accent bg-accent text-on-accent hover:opacity-90")} disabled={!result || busy || !valid} onClick={apply}>{bt("원본 보관하고 적용", "Keep original and apply")}</button>
        {result ? <button type="button" className={BUTTON} onClick={onClose}>{bt("결과 버리기", "Discard result")}</button> : null}
      </footer>
    </section>
  </div>, document.body);
}
