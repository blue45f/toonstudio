import { useEffect } from "react";

import { useI18n } from "@/shared/lib/i18n";

/** 경로 정책은 지연 로드한다. 로딩 중 경로나 언어가 바뀌면 지난 화면의 태그를 쓰지 않는다. */
export function useRouteSeoPolicy(pathname: string): void {
  const lang = useI18n(state => state.lang);
  useEffect(() => {
    let current = true;
    void import("./route-seo-policy-entry")
      .then(({ applyRouteSeoPolicy }) => {
        if (current) applyRouteSeoPolicy(pathname, lang);
      })
      .catch(() => {
        if (current) console.warn("현재 페이지의 대표 주소와 검색 노출 설정을 적용하지 못했어요.");
      });
    return () => { current = false; };
  }, [pathname, lang]);
}
