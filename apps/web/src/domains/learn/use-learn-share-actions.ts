import { useState } from "react";
import { useLocation } from "react-router-dom";

import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";

import { downloadLearnCurriculumRoutesCsv } from "./learn-routes-csv";

/** 지금 보는 학습 주소 복사와 학습 목차 CSV. 단추가 있는 자리(⋯ 또는 아래 줄)와 무관하게 같은 동작이다. */
export function useLearnShareActions() {
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const location = useLocation();
  const route = `${location.pathname}${location.search}${location.hash}`;
  const [result, setResult] = useState<{ route: string; ok: boolean } | null>(null);

  const copy = async (path = route) => {
    const ok = await copyText(`${window.location.origin}${path}`);
    setResult({ route, ok });
    return ok;
  };

  return {
    copy,
    copied: result?.route === route && result.ok,
    failed: result?.route === route && !result.ok,
    downloadCsv: () => downloadLearnCurriculumRoutesCsv(locale),
  };
}
