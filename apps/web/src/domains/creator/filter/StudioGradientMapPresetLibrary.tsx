import { useEffect, useRef, useState } from "react";

import type { GradientMap } from "../studio-gradient-map";
import type { GradientLibrarySnapshot } from "./studio-gradient-map-library";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const INPUT_CLASS = "min-h-9 min-w-0 rounded border border-line bg-card px-2 text-xs text-fg";

export function StudioGradientMapPresetLibrary({ value, onChange }: { value: GradientMap; onChange: (map: GradientMap) => void }) {
  const bt = useBilingual("StudioGradientMapPanel");
  const [name, setName] = useState("");
  const [snapshot, setSnapshot] = useState<GradientLibrarySnapshot | null>(null);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "read-error" | "write-error">("idle");
  const generation = useRef<symbol | null>(null);

  async function refresh() {
    const request = Symbol();
    generation.current = request;
    try {
      const { gradientPresetLibrary } = await import("./studio-gradient-map-library");
      const result = await gradientPresetLibrary.list();
      if (request === generation.current) {
        setSnapshot(result);
        setStatus("idle");
      }
    } catch {
      if (request === generation.current) setStatus("read-error");
    }
  }

  useEffect(() => {
    void refresh();
    return () => { generation.current = null; };
  }, []);

  async function save() {
    const request = Symbol();
    generation.current = request;
    setStatus("saving");
    try {
      const { gradientPresetLibrary } = await import("./studio-gradient-map-library");
      const result = await gradientPresetLibrary.save(name, value);
      if (request === generation.current) {
        setSnapshot(result);
        setStatus("saved");
      }
    } catch {
      if (request === generation.current) setStatus("write-error");
    }
  }

  return <div className="space-y-2">
    {snapshot?.authority === "memory-session" && <p role="status" className="text-xs">
      {bt("이 탭에서만 프리셋을 사용할 수 있습니다. 탭을 닫으면 사라집니다.", "Presets are available only in this tab and are lost when it closes.")}
    </p>}
    <div className="flex flex-wrap gap-1">
      <input className={INPUT_CLASS + " flex-1"} maxLength={80} value={name}
        aria-label={bt("프리셋 이름", "Preset name")} placeholder={bt("프리셋 이름", "Preset name")}
        onChange={(e) => { setName(e.target.value); if (status === "saved") setStatus("idle"); }} />
      <button type="button" disabled={!name.trim() || status === "saving"} className={buttonClass({ size: "sm", variant: "quiet" })}
        onClick={() => void save()}>{bt("프리셋 저장", "Save preset")}</button>
    </div>
    {status === "saved" && <p role="status" className="text-xs">{snapshot?.authority === "sqlite"
      ? bt("이 기기에 저장했습니다.", "Saved on this device.") : bt("현재 세션에 저장했습니다.", "Saved for this session.")}</p>}
    {status === "write-error" && <p role="alert" className="text-xs">{bt("프리셋을 저장할 수 없습니다.", "Could not save the preset.")}</p>}
    {status === "read-error" && <p role="alert" className="text-xs">{bt("프리셋을 읽을 수 없습니다.", "Could not read the presets.")}
      <button type="button" onClick={() => void refresh()} className={buttonClass({ size: "sm", variant: "quiet" })}>{bt("다시 시도", "Retry")}</button></p>}
    <select aria-label={bt("저장한 프리셋", "Saved presets")} className={INPUT_CLASS + " w-full"} value=""
      disabled={status === "saving"} onFocus={() => void refresh()} onChange={(e) => {
        const preset = snapshot?.items.find((item) => item.name === e.target.value);
        if (preset) { onChange(preset.map); setStatus("idle"); }
      }}>
      <option value="">{bt("저장한 프리셋 불러오기", "Load a saved preset")}</option>
      {snapshot?.items.map((preset) => <option key={preset.name} value={preset.name}>{preset.name}</option>)}
    </select>
  </div>;
}
