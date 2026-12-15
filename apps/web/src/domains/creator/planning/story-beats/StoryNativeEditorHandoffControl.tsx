import { useEffect, useRef, useState } from "react";
import Link from "@/shared/navigation/router-link";
import { useT } from "@/shared/lib/i18n";
import type { PlotrDocumentState } from "./story-beat-types";
import { storyDocumentContentKey } from "./story-document-validation";
import { prepareStoryNativeHandoff } from "./story-native-editor-handoff";

export function StoryNativeEditorHandoffControl({ document, href, disabled = false }: { document: PlotrDocumentState; href: string; disabled?: boolean }) {
  const t = useT();
  const current = useRef(document);
  current.current = document;
  const operation = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ href: string; fingerprint: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => { operation.current?.abort(); }, []);
  async function prepare() {
    if (busy || disabled) return;
    const controller = new AbortController();
    operation.current = controller;
    const source = current.current;
    const fingerprint = storyDocumentContentKey(source);
    setBusy(true); setError(null); setResult(null);
    try {
      const target = await prepareStoryNativeHandoff(source, href, controller.signal);
      if (controller.signal.aborted) return;
      if (storyDocumentContentKey(current.current) !== fingerprint) throw new Error("인계 저장 중 콘티가 바뀌었어요. 최신 콘티로 다시 준비해 주세요.");
      setResult({ href: target, fingerprint });
    } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : t("story.handoff.failed", "원본을 준비하지 못했어요.")); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  const cls = "inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50";
  return <div className="flex min-w-0 flex-wrap items-center gap-2">
    <button type="button" className={cls} disabled={disabled || busy || !document.cuts.length} onClick={() => { void prepare(); }}>{busy ? t("story.handoff.preparing", "원본 인계 저장 중…") : t("story.handoff.prepare", "2D 원고에 원본 넘기기")}</button>
    {result && result.fingerprint === storyDocumentContentKey(document) ? <Link className={cls} href={result.href}>{t("story.handoff.open", "원본을 받을 2D 편집기 열기")}</Link> : null}
    {error ? <p role="alert" className="w-full text-xs text-fg">{error}</p> : null}
  </div>;
}
