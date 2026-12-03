import { Navigate, useLocation, useParams } from "react-router-dom";

/** 옛 스튜디오 입구의 작업 조건, 앵커, 탐색 상태를 정본 주소로 전달한다. */
export function StudioEntryRedirect({ pathname }: { readonly pathname: string }) {
  const { search, hash, state } = useLocation();
  return <Navigate to={{ pathname, search, hash }} state={state} replace />;
}

export function LegacyCanvasRedirect() {
  return <StudioEntryRedirect pathname="/studio/canvas" />;
}

export function LegacyManualArticleRedirect() {
  const { articleId } = useParams<{ articleId?: string }>();
  const { search, hash, state } = useLocation();
  const pathname = articleId
    ? `/studio/manual/${encodeURIComponent(articleId)}`
    : "/studio/manual";
  return <Navigate to={{ pathname, search, hash }} state={state} replace />;
}

export function PwaDrawAppRedirect() {
  const { search, hash, state } = useLocation();
  const params = new URLSearchParams(search);
  if (!params.has("drawingShell")) params.set("drawingShell", "app");
  if (!params.has("uiMode")) params.set("uiMode", "focus");
  if (!params.has("startTool")) params.set("startTool", "draw");
  if (!params.has("source")) params.set("source", "pwa");
  return <Navigate to={{ pathname: "/studio", search: `?${params.toString()}`, hash }} state={state} replace />;
}
