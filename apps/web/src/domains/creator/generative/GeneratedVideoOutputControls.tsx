import { useId } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { generatedVideoOutputFrame, type GeneratedVideoOutputSettings } from "./generated-video-output";

const FIELD = "min-h-11 min-w-11 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
export interface GeneratedVideoOutputControlsProps {
  readonly value: GeneratedVideoOutputSettings;
  readonly disabled?: boolean;
  readonly onChange: (value: GeneratedVideoOutputSettings) => void;
}

export function GeneratedVideoOutputControls({ value, disabled = false, onChange }: GeneratedVideoOutputControlsProps) {
  const bt = useBilingual("studio.generative.outputControls"); const id = useId();
  const frame = generatedVideoOutputFrame(value); const compatible = value.mode === "compatibility";
  return <fieldset data-testid="generated-video-output-controls" disabled={disabled} className="min-w-0 space-y-3 rounded-2xl border border-line bg-card p-3 text-fg [word-break:keep-all] sm:p-4">
    <legend className="px-1 text-base font-bold">{bt("최종 영상 크기", "Final video size")}</legend>
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <label htmlFor={`${id}-ratio`} className="min-w-0 space-y-1 text-sm"><span>{bt("출력 화면 비율", "Output aspect ratio")}</span><select id={`${id}-ratio`} className={FIELD} value={compatible ? "compatibility" : value.aspectRatio} onChange={(event) => {
        const next = event.target.value;
        if (next === "compatibility") onChange({ mode: "compatibility" });
        else if (next === "16:9" || next === "9:16" || next === "1:1") onChange({ mode: "preset", aspectRatio: next, resolution: value.mode === "preset" ? value.resolution : "720p" });
      }}><option value="16:9">{bt("가로 16:9", "Landscape 16:9")}</option><option value="9:16">{bt("세로 9:16", "Portrait 9:16")}</option><option value="1:1">{bt("정사각형 1:1", "Square 1:1")}</option><option value="compatibility">{bt("기존 832×480 유지", "Keep existing 832×480")}</option></select></label>
      <label htmlFor={`${id}-resolution`} className="min-w-0 space-y-1 text-sm"><span>{bt("출력 해상도", "Output resolution")}</span><select id={`${id}-resolution`} className={FIELD} value={compatible ? "compatibility" : value.resolution} disabled={disabled || compatible} onChange={(event) => {
        const resolution = event.target.value;
        if (value.mode === "preset" && (resolution === "720p" || resolution === "1080p")) onChange({ ...value, resolution });
      }}>{compatible && <option value="compatibility">{bt("기존 높이 480px", "Existing 480px height")}</option>}<option value="720p">720p</option><option value="1080p">1080p</option></select></label>
    </div>
    <p data-testid="generated-video-output-size" className="text-sm font-semibold tabular-nums">{frame.width}×{frame.height} · 24fps</p>
    <p className="text-sm leading-6 text-fg-2">{bt("미리보기와 출력은 같은 비율로 원본 전체를 맞추고 남는 영역에 여백을 둡니다. 낮은 해상도의 원본을 크게 출력해도 원본의 세부 묘사가 늘어나지는 않아요.", "Preview and export fit the whole source into the same aspect ratio with letterboxing. Enlarging a lower-resolution source does not add detail.")}</p>
    <p className="text-sm leading-6 text-fg-2">{bt("선택한 크기의 인코더 지원은 내보낼 때 확인합니다. 출력 파일은 최대 256MiB, 앱이 관리하는 프레임·미디어 버퍼는 최대 1GiB입니다. 지원이나 용량이 부족하면 크기·오디오를 자동 변경하지 않고 중단해요.", "Encoder support for the selected size is checked on export. Files are limited to 256 MiB and app-managed frame/media buffers to 1 GiB. Unsupported settings or exhausted budgets stop export without changing size or audio automatically.")}</p>
  </fieldset>;
}
