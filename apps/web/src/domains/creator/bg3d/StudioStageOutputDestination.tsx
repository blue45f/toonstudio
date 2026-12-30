"use no memo";

import { STUDIO_CANVAS_MAX_HEIGHT } from "@toonstudio/contracts/studio-authoring-geometry";
import { CopyPlus, PanelsTopLeft } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { normalizeStudioBg3dCaptureAspectRatio } from "../contracts/studio-bg3d-output-settings";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { studioBg3dTargetCut } from "./studio-bg3d-target-cut";

type CutTools = typeof import("./studio-bg3d-cut-targets");

// 원고의 브러시·말풍선 경계 계산은 복사 가능한 원고에서 적용 탭을 열 때만 필요하다.
function useCutTools(enabled: boolean) {
  const [tools, setTools] = useState<CutTools | "failed" | null>(null);
  useEffect(() => {
    if (!enabled || tools !== null) return;
    let active = true;
    void import("./studio-bg3d-cut-targets").then(
      module => { if (active) setTools(module); },
      () => { if (active) setTools("failed"); },
    );
    return () => { active = false; };
  }, [enabled, tools]);
  return {
    tools: tools === "failed" ? null : tools,
    loading: enabled && tools === null,
    failed: enabled && tools === "failed",
    retry: () => setTools(null),
  };
}

function castChanged(h: StudioBg3dEditorHostBag, original?: readonly string[]) {
  if (h.sharedStageMutationKind === "unlink" || h.sharedStageMutationKind === "relink") return true;
  if (!original) return false;
  const captured = h.sharedCharacterCaptureElementIds ?? [];
  return captured.length !== original.length || original.some(id => !captured.includes(id))
    || (h.sharedStageMutationKind === "connect" && !original.length);
}

/** 작업실이 열린 동안 선택을 보존한다. 대상이나 권한이 바뀌어도 원본 적용으로 되돌리지 않는다. */
export function useStudioStageOutputDestination(
  h: StudioBg3dEditorHostBag, finish: boolean, busy: boolean, changeAspect: (ratio: number | null) => void,
) {
  const bt = useBilingual("StudioStageOutputDestination");
  const id = useId();
  const copy = h.cutCopy;
  const source = h.copySource;
  const eligible = h.operation === "update" && h.cutTeamDocument === false && !h.cutWorkId
    && !h.frozenCut && !h.magicLayerEnabled && !h.sceneBaseDocument?.output?.sixPassLt
    && !h.sceneBaseDocument?.pinnedVersionedCut && h.sharedStageMaterializationKind !== "detached-editable-composite";
  const page = eligible && (finish || copy) ? source?.page : undefined;
  const bundleId = source?.bundleId;
  const { tools, loading, failed, retry } = useCutTools(Boolean(page && bundleId));
  const choices = useMemo(() => tools && page && bundleId
    ? tools.listStudioBg3dCutTargets({ page, bundleId }) : null, [tools, page, bundleId]);
  const changedCast = eligible && Boolean(source) && castChanged(h, choices?.actors);
  const targets = choices?.targets ?? [];
  const target = copy && targets.find(entry => entry.frame.id === copy.frameId);
  const bounds = target ? studioBg3dTargetCut(target.frame) : undefined;
  const stale = !!copy && (changedCast || !choices || copy.source.page !== page || copy.source.bundleId !== bundleId
    || (copy.frameId !== null && !target) || !h.insertCutCopy);
  const wantsNext = copy?.frameId === null && !stale;
  const previewWidth = h.ltCaptureSizePreview?.width ?? h.ltExportAspectRatio ?? h.ltCaptureSafeFrame?.aspectRatio;
  const previewHeight = h.ltCaptureSizePreview?.height ?? 1;
  const next = useMemo(() => {
    if (!tools || !wantsNext || !page || !choices || !previewWidth) return;
    return tools.measureStudioBg3dNextPanel(page, choices.anchor, previewWidth, previewHeight);
  }, [tools, wantsNext, page, choices, previewWidth, previewHeight]);
  const limit = next && next.canvasH > STUDIO_CANVAS_MAX_HEIGHT;
  const blocked = loading || stale || next === null || !!limit;
  const value = stale ? "stale" : !copy ? "current" : copy.frameId === null ? "next" : "frame:" + copy.frameId;
  const label = stale ? bt("넣을 컷을 다시 선택", "Choose a panel")
    : !copy ? undefined : target ? bt(target.number + "번째 컷에 추가", "Add to panel " + target.number)
      : bt("다음 컷에 추가", "Add next panel");
  const ratio = bounds ? bounds.width / bounds.height : null;
  const canFit = ratio !== null && normalizeStudioBg3dCaptureAspectRatio(ratio) === ratio;
  const crop = ratio !== null && (!h.ltExportAspectRatio || Math.abs(h.ltExportAspectRatio - ratio) > 0.001);
  // 화면 맞춤(null)이나 다른 프리셋을 골라도 복제 대상에서만 미리 본다.
  function setAspect(ratio: number | null) {
    if (busy || stale || h.cutCopy !== copy) return;
    if (!copy) { changeAspect(ratio); return; }
    h.setCutCopy({ ...copy, previewAspectRatio: ratio });
  }
  function choose(value: string) {
    if (busy || !h.setCutCopy || h.cutCopy !== copy) return;
    if (value === "current") { h.setCutCopy(null); return; }
    if (!choices || !source || castChanged(h, choices.actors)) return;
    const match = targets.find(entry => "frame:" + entry.frame.id === value);
    if (value === "next" || match) h.setCutCopy({ source, frameId: match?.frame.id ?? null });
  }
  const control = finish && (loading || failed) ? (
    <div className="mx-3 mt-3 space-y-2 rounded-xl border border-line bg-card p-3 text-xs leading-relaxed text-fg [word-break:keep-all]">
      {failed ? <>
        <p role="alert">{bt("장면을 넣을 컷 목록을 불러오지 못했어요.",
          "Couldn't load the destination panels.")}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} className={"min-h-11 rounded-lg border border-line px-3 " + STUDIO_FOCUS_RING}
            onClick={retry}>{bt("컷 다시 확인", "Retry checking panels")}</button>
          {copy && <button type="button" disabled={busy} className={"min-h-11 rounded-lg border border-line px-3 " + STUDIO_FOCUS_RING}
            onClick={() => choose("current")}>{bt("현재 컷 선택", "Choose current panel")}</button>}
        </div>
      </> : <p role="status">{bt("장면을 넣을 컷을 확인하고 있어요.", "Checking destination panels…")}</p>}
    </div>
  ) : finish && (choices || copy || changedCast) ? (
    <div className="mx-3 mt-3 space-y-2 rounded-xl border border-line bg-card p-3 text-xs leading-relaxed text-fg [word-break:keep-all]">
      <label htmlFor={id} className="flex items-center gap-1.5 font-semibold">
        {copy ? <CopyPlus size={16} aria-hidden /> : <PanelsTopLeft size={16} aria-hidden />}
        {bt("장면을 넣을 곳", "Scene destination")}
      </label>
      <select id={id} disabled={busy || (changedCast && !copy)} value={value} onChange={event => choose(event.target.value)}
        aria-label={bt("장면을 넣을 곳", "Scene destination")} aria-describedby={id + "-hint"}
        className={"min-h-11 w-full min-w-0 max-w-full rounded-lg border border-line bg-panel px-2 text-sm font-semibold text-fg " + STUDIO_FOCUS_RING}>
        {stale && <option disabled value="stale">{bt("다시 선택해 주세요", "Choose again")}</option>}
        <option value="current">{bt("현재 컷에 다시 적용", "Update current panel")}</option>
        {choices && <option value="next" disabled={changedCast}>{bt("다음 컷 만들기", "Create next panel")}</option>}
        {targets.map(({ frame, number, width, height }) =>
          <option key={frame.id} disabled={changedCast} value={"frame:" + frame.id}>{bt(number + "번째 컷", "Panel " + number)} · {width} × {height}</option>)}
      </select>
      <p id={id + "-hint"} role="status" className="text-fg-2">
        {changedCast ? bt("원고 인물 연결이 바뀌었어요. 복제하려면 연결을 되돌리거나 현재 컷에 먼저 적용한 뒤 다시 열어 주세요.",
          "The linked cast changed. Restore the links or update this panel and reopen it before copying.")
          : stale ? bt("원고나 출력 설정이 바뀌었어요. 넣을 컷을 다시 골라 주세요.", "The page or output changed. Choose a panel again.")
            : !copy ? bt("원래 컷을 남기려면 다음 컷이나 빈 컷을 고르세요.", "Choose a new or empty panel to keep the original.")
              : limit ? bt("원고 높이 한도(" + STUDIO_CANVAS_MAX_HEIGHT + "px)를 넘어요. 빈 컷을 고르거나 더 가로로 긴 비율을 골라 주세요.",
                "This panel would exceed the page height limit of " + STUDIO_CANVAS_MAX_HEIGHT + "px. Choose an empty panel or a wider ratio.")
                : next === null ? bt("새 컷을 넣을 자리를 찾지 못했어요. 원고의 컷 경계를 확인해 주세요.", "Check the panel boundaries before adding another panel.")
                  : !target ? <>{bt("원래 컷 아래에 지금 구도로 새 컷을 만들어요.", "Add a panel below the original with this framing.")}
                    {next && <span className="ml-1 inline-block font-medium tabular-nums">{next.width} × {Math.round(next.height)} px</span>}</>
                : crop ? bt("원래 컷은 그대로예요. 빈 컷을 채울 때 넘치는 가장자리는 잘려요.", "The original stays intact. Edges outside the empty panel are cropped.")
                  : bt("원래 컷은 두고 고른 컷 안에 장면을 채워요.", "Keep the original and fill the selected panel.")}
        {copy && !blocked && !!choices?.actors.length && (
          <span className="mt-1.5 block border-t border-line pt-1.5">
            {bt("연결한 인물은 원본을 공유하고 배치는 컷마다 저장해요.", "Linked characters share their source with separate placement per panel.")}
          </span>
        )}
      </p>
      {crop && canFit && !stale && (
        <button type="button" disabled={busy} className={"min-h-11 w-full rounded-lg border border-line bg-raised px-2 font-semibold text-fg " + STUDIO_FOCUS_RING}
          onClick={() => setAspect(ratio)}>
          {bt("고른 컷 비율로 미리 보기", "Preview at panel ratio")}
        </button>
      )}
    </div>
  ) : null;
  return { control, label, blocked, stale, bounds: stale || !canFit ? undefined : bounds, setAspect,
    add: copy ? () => {
      if (busy || blocked || h.cutCopy !== copy || castChanged(h, choices?.actors)) return;
      void h.insertCutCopy?.(copy);
    } : undefined };
}
