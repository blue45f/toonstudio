import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useI18n, useT } from "@/shared/lib/i18n";
import { STORY_COLOR_BUTTON } from "./story-color-control-styles";

/** 첫 사전이 준비된 뒤 작업실을 연다. 이후 언어 변경은 진행 중인 작업을 유지한다. */
export function StoryColorLocaleBoundary({ children }: { readonly children: ReactNode }) {
  const lang = useI18n(state => state.lang), t = useT();
  const [opened, setOpened] = useState(false);
  const [attempt, setAttempt] = useState(0), [state, setState] = useState<{ lang: string; loaded: boolean; failed: boolean }>({ lang: "", loaded: false, failed: false });
  const active = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const controller = new AbortController(); active.current = controller; setState({ lang, loaded: false, failed: false });
    void import("../../localization/studio-i18n-priority-loader").then(async ({ loadStudioI18nNamespaces }) => {
      if (controller.signal.aborted) return;
      // 비영어 첫 진입과 언어 전환 중 끝나는 작업에도 정본 fallback을 제공한다.
      const fallback = await loadStudioI18nNamespaces(["imageAdjustments"], { locale: "en", signal: controller.signal });
      if (active.current !== controller || controller.signal.aborted) return;
      const report = lang === "en" || fallback.failedNamespaces.length > 0 ? fallback : await loadStudioI18nNamespaces(["imageAdjustments"], { locale: lang, signal: controller.signal });
      if (active.current !== controller || controller.signal.aborted) return;
      const failed = report.failedNamespaces.length > 0;
      if (!failed) setOpened(true);
      setState({ lang, loaded: !failed, failed });
    }).catch(() => { if (active.current === controller && !controller.signal.aborted) setState({ lang, loaded: false, failed: true }); });
    return () => { controller.abort(); if (active.current === controller) active.current = null; };
  }, [lang, attempt]);
  const ready = state.lang === lang && state.loaded;
  return <div className="min-w-0" aria-busy={!ready && !(state.lang === lang && state.failed)}>
    {!ready && (state.failed && state.lang === lang ? <button type="button" className={STORY_COLOR_BUTTON} onClick={() => setAttempt(value => value + 1)}>{t("common.retry.short")}</button> : <p role="status" className="text-sm text-fg-2">{t("common.loading")}</p>)}
    <div>{opened ? children : null}</div>
  </div>;
}
