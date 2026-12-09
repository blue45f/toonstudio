import { useEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { drawLipSyncFrame, lipSyncFrameUsesAi, loadLipSyncSprites, type LipSyncSprites } from "./lip-sync-renderer";
import { lipSyncOutputSize, sampleLipSyncViseme, type LipSyncMouthImages, type LipSyncMouthPlacement, type LipSyncPlan, type LipSyncRaster } from "./lip-sync-model";

export function LipSyncPreview({ base, mouths, plan, placement, time }: {
  readonly base: LipSyncRaster | null; readonly mouths: LipSyncMouthImages; readonly plan: LipSyncPlan | null;
  readonly placement: LipSyncMouthPlacement; readonly time: number;
}) {
  const bt = useBilingual("studio.lipSync.preview"); const canvas = useRef<HTMLCanvasElement>(null);
  const [loaded, setLoaded] = useState<{ base: LipSyncRaster; mouths: LipSyncMouthImages; sprites: LipSyncSprites } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController(); setError(null);
    if (!base || !mouths.closed || !mouths.open) { setLoaded(null); return; }
    void loadLipSyncSprites(base, mouths, controller.signal).then((sprites) => { if (!controller.signal.aborted) setLoaded({ base, mouths, sprites }); }, (cause) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : bt("미리보기를 만들지 못했어요.", "Could not create a preview.")); });
    return () => controller.abort();
  }, [base, mouths, bt]);
  const sprites = loaded?.base === base && loaded.mouths === mouths ? loaded.sprites : null;
  useEffect(() => {
    const element = canvas.current; if (!element || !base || !plan || !sprites) return;
    try { const size = lipSyncOutputSize(base); element.width = size.width; element.height = size.height;
      const context = element.getContext("2d"); if (!context) throw new Error(bt("미리보기 캔버스를 사용할 수 없어요.", "The preview canvas is unavailable."));
      drawLipSyncFrame(context, size, sprites, plan, placement, time); setError(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : bt("미리보기에 실패했어요.", "Preview failed.")); }
  }, [base, plan, sprites, placement, time, bt]);
  return <div className="grid min-w-0 gap-2 rounded-xl border border-line bg-panel p-3 [word-break:keep-all]">
    {base && plan && sprites ? <canvas ref={canvas} aria-label={bt("원본 이미지 위에 실제 입모양을 합성한 립싱크 미리보기", "Lip sync preview compositing actual mouth images over the original artwork")} role="img" className="mx-auto h-auto max-h-96 max-w-full object-contain" />
      : base ? <img src={base.dataUrl} alt={bt("립싱크 기준 원본 이미지", "Original base image for lip sync")} className="mx-auto max-h-96 max-w-full object-contain" /> : <p className="text-sm text-fg-2">{bt("기준 이미지와 오디오, 닫힌 입·열린 입 PNG를 첨부하면 미리보기가 열려요.", "Attach a base image, audio, and closed/open mouth PNGs to see the preview.")}</p>}
    {sprites && plan && lipSyncFrameUsesAi(sprites, plan, time) && <p className="text-sm text-fg-2">{bt("AI GENERATED는 사용한 그림의 알려진 생성 이력입니다. 입모양은 이 기기의 음성 분석으로 합성합니다.", "AI GENERATED identifies the known generated artwork. Mouth movement is composited using audio analysis on this device.")}</p>}
    {plan && <p className="text-xs text-fg-2">{bt(`현재 입모양: ${sampleLipSyncViseme(plan, time)} · ${time.toFixed(2)}초`, `Current viseme: ${sampleLipSyncViseme(plan, time)} · ${time.toFixed(2)} s`)}</p>}
    {error && <p role="alert" className="text-sm text-fg">{error}</p>}
  </div>;
}
