import { useLocation, useNavigate } from "react-router-dom";

type ViewKey = "todoView" | "todoList" | "episodeView" | "episodeFocus";

/** 보기만 바꿔도 기존 쿼리와 해시, 뒤로 가기의 원래 위치를 유지한다. */
export function useProductionWorkFocus() {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  function change(patch: Partial<Record<ViewKey, string | null>>) {
    const next = new URLSearchParams(location.search);
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    void navigate(
      { pathname: location.pathname, search: next.toString(), hash: location.hash },
      { replace: true, state: location.state, preventScrollReset: true },
    );
  }
  return { params, change };
}
