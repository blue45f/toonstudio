import { useId, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_BG3D_LT_BUILT_IN_PRESETS } from "./studio-bg3d-lt-presets";
import type { StudioBg3dOutputStyleCommand, StudioBg3dOutputStylePorts } from "./studio-bg3d-output-style-ports";
import type { StudioBg3dTonePattern } from "./studio-bg3d-scene-document";

const CONTROL = "min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 disabled:cursor-not-allowed";
const PRESET_EN: Readonly<Record<string, string>> = {
  "storyboard-background": "Storyboard background", "clean-architecture-lineart": "Clean architecture lines",
  "monochrome-manga": "Monochrome comic", "rough-pen": "Rough pen", "color-webtoon-underdrawing": "Color comic background",
};
const PATTERNS: readonly { readonly id: StudioBg3dTonePattern; readonly ko: string; readonly en: string }[] = [
  { id: "dot", ko: "도트", en: "Dots" }, { id: "line", ko: "빗금", en: "Lines" },
  { id: "crosshatch", ko: "교차선", en: "Crosshatch" }, { id: "noise", ko: "모래", en: "Grain" },
];

export function StudioBg3dOutputStylePanel({ ports, disabled = false, toneOnly = false }: {
  readonly ports?: StudioBg3dOutputStylePorts;
  readonly disabled?: boolean;
  readonly toneOnly?: boolean;
}) {
  const copy = useBilingual("Bg3dOutputStyle");
  const id = useId();
  const [notice, setNotice] = useState<string | null>(null);
  const [transferText, setTransferText] = useState("");
  const locked = disabled || !ports?.available;
  const apply = (command: StudioBg3dOutputStyleCommand) => {
    setNotice(!locked && ports?.apply(command)
      ? copy("현재 컷의 출력 설정을 저장했어요.", "Output settings saved to the current shot.")
      : copy("출력 설정을 적용하지 못했어요. 값과 현재 작업 상태를 확인하세요.", "Could not apply the output settings. Check the values and current operation."));
  };
  const copySettings = async () => {
    const text = !locked ? ports?.copy() : null;
    if (!text) { setNotice(copy("설정을 읽지 못했어요.", "Could not read the settings.")); return; }
    setTransferText(text);
    try {
      await navigator.clipboard.writeText(text);
      setNotice(copy("선·톤 설정을 복사했어요.", "Line and tone settings copied."));
    } catch {
      setNotice(copy("아래 설정 텍스트를 선택해 복사하세요.", "Select and copy the settings text below."));
    }
  };
  const line = ports?.line;
  const tone = ports?.tone;
  return (
    <section className="min-w-0 space-y-3 p-3 text-xs text-fg [word-break:keep-all]" aria-label={copy("선과 톤 출력 설정", "Line and tone output settings")}>
      <h3 className="text-sm font-semibold">{toneOnly ? copy("스크린톤 출력", "Screentone output") : copy("선·톤 출력 스타일", "Line and tone output style")}</h3>
      <p className="leading-relaxed text-fg-2">{copy("설정은 현재 컷에 저장되며 PNG·PSD의 선·톤 출력에 반영돼요.", "Settings are saved to the current shot and used by the line and tone PNG/PSD output.")}</p>
      {!ports?.available ? <p role="status" className="text-fg-2">{copy("편집 가능한 3D 배경 장면을 열고 진행 중인 작업을 마치세요.", "Open an editable 3D background scene and finish the current operation.")}</p> : null}
      {!toneOnly ? <div className="grid grid-cols-2 gap-2">
        {STUDIO_BG3D_LT_BUILT_IN_PRESETS.map((preset) => <button key={preset.id} type="button" disabled={locked}
          className={CONTROL} onClick={() => apply({ kind: "preset", id: preset.id })}>
          {copy(preset.name, PRESET_EN[preset.id] ?? preset.name)}
        </button>)}
      </div> : null}
      <fieldset disabled={locked} className="space-y-3">
        <label className="block space-y-1 font-semibold" htmlFor={`${id}-tone-mode`}>
          <span>{copy("톤 출력", "Tone output")}</span>
          <select id={`${id}-tone-mode`} className={`${CONTROL} w-full`} value={tone?.mode ?? "none"}
            onChange={(event) => {
              const mode = event.target.value;
              if (mode === "none" || mode === "flat" || mode === "cel" || mode === "screentone") {
                apply({ kind: "tone", patch: { mode, type: mode === "screentone" ? "pattern" : tone?.type === "pattern" ? "color" : tone?.type ?? "color" } });
              }
            }}>
            <option value="none">{copy("사용 안 함", "Off")}</option><option value="flat">{copy("평면 톤", "Flat tone")}</option>
            <option value="cel">{copy("셀 음영", "Cel shading")}</option><option value="screentone">{copy("스크린톤", "Screentone")}</option>
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="min-w-0 space-y-1" htmlFor={`${id}-tone-type`}>
            <span>{copy("톤 종류", "Tone type")}</span>
            <select id={`${id}-tone-type`} className={`${CONTROL} w-full`} value={tone?.type ?? "color"}
              onChange={(event) => { const type = event.target.value;
                if (type === "color" || type === "grayscale" || type === "pattern") apply({ kind: "tone", patch: { type } }); }}>
              <option value="color">{copy("컬러", "Color")}</option><option value="grayscale">{copy("회색조", "Grayscale")}</option>
              <option value="pattern">{copy("패턴", "Pattern")}</option>
            </select>
          </label>
          <label className="min-w-0 space-y-1" htmlFor={`${id}-pattern`}>
            <span>{copy("패턴", "Pattern")}</span>
            <select id={`${id}-pattern`} className={`${CONTROL} w-full`} value={tone?.pattern ?? "dot"}
              onChange={(event) => { const pattern = PATTERNS.find(({ id: key }) => key === event.target.value)?.id;
                if (pattern) apply({ kind: "tone", patch: { pattern, mode: "screentone", type: "pattern" } }); }}>
              {PATTERNS.map((pattern) => <option key={pattern.id} value={pattern.id}>{copy(pattern.ko, pattern.en)}</option>)}
            </select>
          </label>
        </div>
        {([
          { key: "frequency", label: copy("패턴 빈도", "Pattern frequency"), min: 1, max: 200, step: 1, value: tone?.frequency ?? 60 },
          { key: "angleDegrees", label: copy("패턴 각도", "Pattern angle"), min: -180, max: 180, step: 1, value: tone?.angleDegrees ?? 45 },
          { key: "levels", label: copy("톤 단계", "Tone levels"), min: 2, max: 8, step: 1, value: tone?.levels ?? 4 },
          { key: "opacity", label: copy("톤 불투명도", "Tone opacity"), min: 0, max: 1, step: 0.05, value: tone?.opacity ?? 1 },
        ] as const).map((control) => <label className="block" key={control.key}>
          <span className="flex justify-between gap-2">{control.label}<span className="tabular-nums">{control.value}</span></span>
          <input className="min-h-11 w-full accent-accent" type="range" min={control.min} max={control.max} step={control.step}
            value={control.value} aria-label={control.label} onChange={(event) => apply({ kind: "tone", patch: { [control.key]: Number(event.target.value) } })} />
        </label>)}
        {!toneOnly ? <>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={line?.enabled ?? false} className="size-4 accent-accent"
            onChange={(event) => apply({ kind: "line", patch: { enabled: event.target.checked } })} />{copy("선화 출력", "Line output")}</label>
          <label className="flex min-h-11 items-center justify-between gap-2">{copy("선 색", "Line color")}
            <input type="color" className={`${CONTROL} w-16 px-1`} value={line?.color ?? "#111111"}
              onChange={(event) => apply({ kind: "line", patch: { color: event.target.value } })} />
          </label>
          <label className="block">{copy("선 두께", "Line width")} · {line?.widthPx ?? 1} px
            <input className="min-h-11 w-full accent-accent" type="range" min={0.25} max={8} step={0.25} value={line?.widthPx ?? 1}
              onChange={(event) => apply({ kind: "line", patch: { widthPx: Number(event.target.value) } })} />
          </label>
        </> : null}
      </fieldset>
      <details className="rounded-lg border border-line p-2">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold">{copy("설정 복사·붙여넣기", "Copy and paste settings")}</summary>
        <textarea className="mt-2 min-h-24 w-full rounded-lg border border-line bg-panel p-2 font-mono text-xs" value={transferText}
          aria-label={copy("선·톤 설정 텍스트", "Line and tone settings text")} maxLength={65_536}
          onChange={(event) => setTransferText(event.target.value)} />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" className={CONTROL} disabled={locked} onClick={() => { void copySettings(); }}>{copy("설정 복사", "Copy settings")}</button>
          <button type="button" className={CONTROL} disabled={locked || !transferText.trim()} onClick={() => apply({ kind: "paste", payload: transferText })}>{copy("설정 붙여넣기", "Paste settings")}</button>
        </div>
      </details>
      {notice ? <p role="status" className="leading-relaxed text-fg-2">{notice}</p> : null}
    </section>
  );
}
