import { useCallback, useState } from "react";

import { useStudioDeferredCommandSearch } from "../workspace/useStudioDeferredCommandSearch";

/** 닫힌 모바일 시트에서도 현재 채색 세션의 기존 host port를 유지한다. */
export function useStudioAutoColorInspectorLifetime(
  isMobile: boolean,
  propsSheetOpen: boolean,
  openPropsSheet: () => void,
) {
  const commandSearch = useStudioDeferredCommandSearch(isMobile, propsSheetOpen, openPropsSheet);
  const [retained, setRetained] = useState(false);
  const onActiveChange = useCallback((active: boolean) => setRetained(active), []);
  return { commandSearch, shouldMount: !isMobile || propsSheetOpen || retained, onActiveChange };
}
