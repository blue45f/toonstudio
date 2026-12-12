import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useI18n, useT } from "@/shared/lib/i18n";

/** 앱 정본 사전의 최초 준비만 기다린다. 언어 변경으로 진행 중인 작업을 해제하지 않는다. */
export function CreatorMediaLocaleBoundary({ children }: { readonly children: ReactNode }) {
  const lang = useI18n((state) => state.lang);
  const t = useT();
  const [opened, setOpened] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState({ lang: "", loaded: false, failed: false });
  const active = useRef<{ cancelled: boolean } | null>(null);

  useLayoutEffect(() => {
    const generation = { cancelled: false };
    active.current = generation;
    setStatus({ lang, loaded: false, failed: false });
    const current = () => active.current === generation && !generation.cancelled;
    void import("@/shared/lib/i18n-asset-loader").then(async ({ loadAppI18nLocale }) => {
      if (!current()) return;
      const english = await loadAppI18nLocale("en");
      if (!current()) return;
      const report = lang === "en" || english.state === "failed" ? english : await loadAppI18nLocale(lang);
      if (!current()) return;
      const failed = report.state === "failed";
      // unavailable은 앱 로더가 정한 en → ko 폴백이다. 정본 ko/en은 생성된 builtin에 포함된다.
      if (!failed) setOpened(true);
      setStatus({ lang, loaded: !failed, failed });
    }).catch(() => {
      if (current()) setStatus({ lang, loaded: false, failed: true });
    });
    // 로더의 요청은 다른 앱 화면과 공유하므로 취소하지 않고 이 세대의 반영만 막는다.
    return () => {
      generation.cancelled = true;
      if (active.current === generation) active.current = null;
    };
  }, [lang, attempt]);

  const ready = status.lang === lang && status.loaded;
  const failed = status.lang === lang && status.failed;
  return <div className="min-w-0" aria-busy={!ready && !failed}>
    {!ready && (failed ? <button type="button"
      className="min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
      onClick={() => setAttempt((value) => value + 1)}>{t("common.retry.short")}</button>
      : <p role="status" className="text-sm text-fg-2">{t("common.loading")}</p>)}
    <div>{opened ? children : null}</div>
  </div>;
}
