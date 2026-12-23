import { useEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioSavedBrush } from "./studio-brush-library";
import type { CustomPatternTipMode } from "./studio-custom-pattern-tip-registrar";
import type { StudioPatternSelectionRequest } from "./studio-selection-brush";

interface Props extends StudioPatternSelectionRequest {
  color: string;
  onApply: (brush: StudioSavedBrush) => void;
  onAnnounce: (message: string) => void;
}

export function StudioSelectionBrushControl(props: Props) {
  const t = useBilingual("studio.selectionBrush");
  const [name, setName] = useState("");
  const [mode, setMode] = useState<CustomPatternTipMode>("stamp");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => request.current?.abort();
  }, [props.element, props.selection, props.readableSrc, props.canvasWidth, props.canvasHeight]);

  async function register() {
    if (request.current || !name.trim()) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setBusy(true);
    try {
      const { readStudioPatternSelection, createStudioSelectionBrush, saveStudioPatternSelectionBrush } = await import("./studio-selection-brush");
      const source = await readStudioPatternSelection(props, controller.signal);
      controller.signal.throwIfAborted();
      const brush = createStudioSelectionBrush(source, name.trim(), mode, props.color);
      const { stored, authority } = await saveStudioPatternSelectionBrush(brush, controller.signal);
      if (controller.signal.aborted) return;
      props.onApply(stored);
      props.onAnnounce(authority === "sqlite"
        ? t("내 브러시에 저장하고 적용했어요.", "Saved to My Brushes and applied.")
        : t("이번 세션에 브러시를 적용했어요. 보관하려면 내 브러시에서 내보내세요.", "Brush applied for this session. Export it from My Brushes to keep it."));
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : t("브러시 팁을 저장하지 못했어요.", "Could not save the brush tip."));
      }
    } finally {
      request.current = null;
      setBusy(false);
    }
  }

  return (
    <details className="my-2 rounded-lg border border-line p-2 text-sm">
      <summary className="cursor-pointer font-semibold">{t("선택한 그림으로 브러시 만들기", "Make a brush from selection")}</summary>
      <div className="mt-2 grid gap-2">
        <label className="grid gap-1">
          {t("브러시 이름", "Brush name")}
          <input className="rounded border border-line bg-card px-2 py-1" value={name} maxLength={100}
            onChange={(event) => setName(event.target.value)} disabled={busy} />
        </label>
        <label className="grid gap-1">
          {t("브러시 형태", "Brush shape")}
          <select value={mode} className="rounded border border-line bg-card px-2 py-1" disabled={busy}
            onChange={(event) => setMode(event.target.value === "ribbon" ? "ribbon" : "stamp")}>
            <option value="stamp">{t("도장", "Stamp")}</option>
            <option value="ribbon">{t("리본", "Ribbon")}</option>
          </select>
        </label>
        <button type="button" className="min-h-11 rounded bg-accent px-3 text-on-accent"
          onClick={() => void register()} disabled={busy || !name.trim()}>
          {busy ? t("저장 중…", "Saving…") : t("내 브러시에 저장하고 그리기", "Save to My Brushes and draw")}
        </button>
        {error && <p role="alert" className="text-danger">{error}</p>}
      </div>
    </details>
  );
}
