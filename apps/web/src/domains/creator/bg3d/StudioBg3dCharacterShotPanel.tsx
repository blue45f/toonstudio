import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useStudioBg3dProSuiteRuntime } from "./studio-bg3d-pro-suite-runtime-context";
import { StudioBg3dProductionMultiPassExporterPanel } from "./StudioBg3dProductionMultiPassExporterPanel";

const buttonClass = "min-h-11 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold hover:bg-raised disabled:opacity-50";

/** 컷과 출력은 편집기의 정본 명령을 공유한다. 패널 전용 컷 목록을 만들지 않는다. */
export function StudioBg3dCharacterShotPanel({ disabled = false }: { readonly disabled?: boolean }) {
  const bt = useBilingual("studio-character-shots");
  const runtime = useStudioBg3dProSuiteRuntime();
  const [error, setError] = useState("");
  if (!runtime) return <p role="status" className="rounded-xl border border-line bg-card p-3 text-fg-3">{bt("3D 장면을 열면 현재 구도를 컷으로 저장하고 실제 렌더 패스를 내보낼 수 있습니다.", "Open a 3D scene to save shots and export rendered passes.")}</p>;

  const locked = disabled || runtime.disabled || Boolean(runtime.productionBatch?.isRendering);
  const command = (action: () => void) => {
    if (locked) return;
    setError("");
    try { action(); }
    catch { setError(bt("장면 명령을 실행하지 못했습니다. 현재 장면 상태를 확인해 주세요.", "The scene command failed. Check the current scene state.")); }
  };
  const shots = runtime.productionShots;
  const batch = runtime.productionBatch ? {
    ...runtime.productionBatch,
    startExport: async () => {
      if (locked || !runtime.productionBatch) return;
      setError("");
      try { await runtime.productionBatch.startExport(); }
      catch { setError(bt("출력을 완료하지 못했습니다. 컷과 설정은 유지됩니다. 복구 상태를 확인한 뒤 다시 시도하세요.", "Export failed. Shots and settings are preserved. Check recovery status and retry.")); }
    },
  } : null;
  const frames = [
    { ratio: 9 / 16, ko: "세로 9:16", en: "Portrait 9:16" },
    { ratio: 1, ko: "정사각 1:1", en: "Square 1:1" },
    { ratio: 16 / 9, ko: "가로 16:9", en: "Landscape 16:9" },
    { ratio: null, ko: "뷰포트 비율", en: "Viewport ratio" },
  ] as const;

  return <section aria-label={bt("장면 컷과 출력", "Scene shots and export")} className="flex flex-col gap-3 text-xs text-fg [word-break:keep-all]">
    <p className="text-fg-3">{bt("현재 장면의 카메라·조명·출력 설정을 컷으로 저장합니다. 컷 목록과 실행 취소는 3D 장면에서 함께 관리됩니다.", "Save the current camera, lighting and output settings as a shot. The 3D scene manages the shot list and undo history.")}</p>
    {runtime.onSetCaptureAspectRatio && <fieldset><legend className="mb-1 font-semibold">{bt("출력 프레임", "Output frame")}</legend><div className="grid grid-cols-2 gap-1">{frames.map((frame) => <button key={frame.en} type="button" disabled={locked} className={buttonClass} aria-pressed={(runtime.captureAspectRatio ?? null) === frame.ratio} onClick={() => command(() => runtime.onSetCaptureAspectRatio?.(frame.ratio))}>{bt(frame.ko, frame.en)}</button>)}</div></fieldset>}
    <button type="button" disabled={locked} className={`${buttonClass} border-accent text-accent`} onClick={() => command(runtime.onCaptureCurrentShot)}>{bt("현재 구도를 컷으로 저장", "Save current view as a shot")}</button>
    {shots.length === 0 ? <p className="rounded-lg bg-raised p-3 text-fg-3">{bt("저장한 컷이 없습니다. 구도를 맞춘 뒤 첫 컷을 저장하세요.", "No shots saved. Frame the scene and save the first shot.")}</p> : <ol className="flex flex-col gap-2">
      {shots.map((shot, index) => <li key={shot.id} className="rounded-lg border border-line bg-card p-2">
        <div className="mb-2 flex items-center gap-2"><span className="tabular-nums text-accent">{index + 1}</span><span className="min-w-0 flex-1 break-words font-semibold">{shot.name}</span></div>
        <div className="flex flex-wrap gap-1">
          <button type="button" className={buttonClass} disabled={locked} onClick={() => command(() => runtime.onApplyProductionShot(shot.id))} aria-label={bt(`${shot.name} 컷 적용`, `Apply shot ${shot.name}`)}>{bt("구도 적용", "Apply shot")}</button>
          <button type="button" className={buttonClass} disabled={locked || index === 0} onClick={() => command(() => runtime.onMoveProductionShot(shot.id, index - 1))} aria-label={bt(`${shot.name} 위로 이동`, `Move ${shot.name} up`)}>{bt("위로", "Up")}</button>
          <button type="button" className={buttonClass} disabled={locked || index === shots.length - 1} onClick={() => command(() => runtime.onMoveProductionShot(shot.id, index + 1))} aria-label={bt(`${shot.name} 아래로 이동`, `Move ${shot.name} down`)}>{bt("아래로", "Down")}</button>
          <button type="button" className={buttonClass} disabled={locked} onClick={() => command(() => runtime.onRemoveProductionShot(shot.id))} aria-label={bt(`${shot.name} 컷 삭제`, `Delete shot ${shot.name}`)}>{bt("삭제", "Delete")}</button>
        </div>
      </li>)}
    </ol>}
    {runtime.onUseCurrentFrameAsAiReference && <button type="button" disabled={locked || runtime.aiReferenceBusy || runtime.aiReferenceDisabled} className={buttonClass} onClick={() => command(() => runtime.onUseCurrentFrameAsAiReference?.())}>{runtime.aiReferenceBusy ? bt("참조 이미지 준비 중…", "Preparing reference…") : bt("현재 프레임을 AI 참조로 보내기", "Send current frame as AI reference")}</button>}
    {error && <p role="alert" className="rounded-lg bg-raised p-2">{error}</p>}
    {batch ? <StudioBg3dProductionMultiPassExporterPanel disabled={disabled || runtime.disabled} shots={shots} batch={batch} /> : <p role="status" className="text-fg-3">{bt("현재 장면에 출력 런타임이 연결되지 않았습니다. PSD/PNG 다운로드를 시작할 수 없습니다.", "An export runtime is not connected. PSD/PNG downloads are unavailable.")}</p>}
  </section>;
}
