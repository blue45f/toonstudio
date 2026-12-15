import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useI18n, useT } from "@/shared/lib/i18n";

/** 초기 사전만 자식 마운트를 기다린다. 이후 언어 변경 중에도 취소와 편집을 유지한다. */
export function StoryProductionLocaleBoundary({ children }: { readonly children: ReactNode }) {
  const lang = useI18n((state) => state.lang), t = useT();
  const [opened, setOpened] = useState(false), [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ lang: "", loaded: false, failed: false });
  const active = useRef<{ cancelled: boolean } | null>(null);
  useLayoutEffect(() => {
    const generation = { cancelled: false }; active.current = generation; setState({ lang, loaded: false, failed: false });
    void import("@/shared/lib/i18n-asset-loader").then(async ({ loadAppI18nLocale }) => {
      if (active.current !== generation || generation.cancelled) return;
      const fallback = await loadAppI18nLocale("en");
      if (active.current !== generation || generation.cancelled) return;
      const report = lang === "en" || fallback.state === "failed" ? fallback : await loadAppI18nLocale(lang);
      if (active.current !== generation || generation.cancelled) return;
      const failed = report.state === "failed";
      // unavailable은 앱 로더가 명시한 en → ko 폴백이다. ko/en 정본은 빌드에 포함된다.
      if (!failed) setOpened(true);
      setState({ lang, loaded: !failed, failed });
    }).catch(() => { if (active.current === generation && !generation.cancelled) setState({ lang, loaded: false, failed: true }); });
    return () => { generation.cancelled = true; if (active.current === generation) active.current = null; };
  }, [lang, attempt]);
  const ready = state.lang === lang && state.loaded;
  return <div className="min-w-0" aria-busy={!ready && !(state.lang === lang && state.failed)}>
    {!ready && (state.failed && state.lang === lang ? <button type="button" className="min-h-11 min-w-11 rounded border border-line px-3 text-xs text-fg" onClick={() => setAttempt((value) => value + 1)}>{t("common.retry.short")}</button> : <p role="status" className="text-sm text-fg-2">{t("common.loading")}</p>)}
    <div>{opened ? children : null}</div>
  </div>;
}
