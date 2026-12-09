import { useEffect, useRef, useSyncExternalStore } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { renderPromoCloudVoiceTimeline } from "./promo-cloud-voice";
import { promoCloudVoiceRequestMatchesProject, type PromoCloudVoiceGenerationRequest } from "./promo-cloud-voice-request";
import { promoCloudVoiceRecoverySession, type PromoCloudVoiceRecoverySession } from "./promo-cloud-voice-recovery-session";
import { importPromoAudio } from "./promo-import";
import type { PromoProject } from "./promo-model";

interface RecoveryOptions {
  readonly getProject: () => PromoProject;
  readonly onApply: (voiceover: NonNullable<PromoProject["voiceover"]>) => void;
  readonly start: (cacheOnly: boolean) => AbortController | null;
  readonly finish: (controller: AbortController) => void;
  readonly onError: (reason: unknown, signal: AbortSignal) => void;
  readonly onMessage: (message: string) => void;
  readonly onProgress: (progress: number) => void;
  readonly session?: PromoCloudVoiceRecoverySession;
}

export function usePromoCloudVoiceRecovery(options: RecoveryOptions) {
  const bt = useBilingual("PromoCloudVoiceRecovery");
  const session = options.session ?? promoCloudVoiceRecoverySession;
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const ownedOperation = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; ownedOperation.current?.abort(); };
  }, []);
  const run = async (request: PromoCloudVoiceGenerationRequest, cacheOnly = false) => {
    if (session.getSnapshot().running) return;
    const controller = options.start(cacheOnly);
    if (!controller) return;
    if (!session.begin(controller)) { controller.abort(); options.finish(controller); return; }
    ownedOperation.current = controller;
    const sourceProject = options.getProject();
    try {
      if (!promoCloudVoiceRequestMatchesProject(request, sourceProject)) {
        throw new Error(bt("대사 설정이 바뀌었어요. 현재 대사로 다시 시도해 주세요.", "The dialogue settings changed. Try again with the current dialogue."));
      }
      const result = await renderPromoCloudVoiceTimeline(request, {
        cache: session.cache,
        cacheOnly,
        signal: controller.signal,
        onOriginal: session.refresh,
        onProgress: (completed, total) => {
          if (mounted.current && !controller.signal.aborted) options.onProgress(total > 0 ? completed / total : 0);
        },
      });
      if (controller.signal.aborted) throw new DOMException("Cancelled", "AbortError");
      if (!mounted.current) return;
      if (result.status === "needs_timing") {
        options.onMessage(bt("음성 원본을 보관했어요. 실제 길이를 확인해 대사 시간을 조정한 뒤 보관한 음성을 적용해 주세요.", "The original audio is retained. Check its actual duration, adjust the dialogue timing, then apply the retained audio."));
        return;
      }
      const file = new File([result.blob], `toonstudio-${result.provider}-voice.wav`, { type: "audio/wav" });
      const voice = await importPromoAudio(file, controller.signal);
      if (controller.signal.aborted) throw new DOMException("Cancelled", "AbortError");
      if (!mounted.current) return;
      if (options.getProject() !== sourceProject || !promoCloudVoiceRequestMatchesProject(request, options.getProject())) {
        options.onMessage(bt("프로젝트가 바뀌어 음성을 적용하지 않았어요. 보관 목록에서 현재 대사에 다시 적용해 주세요.", "The project changed, so the audio was not applied. Apply the retained originals to the current dialogue when ready."));
        return;
      }
      options.onApply({ ...voice, volume: 0.9, startSec: 0, generation: result.generation });
      options.onMessage(formatI18nTemplate(
        bt("{provider} 음성을 자르지 않고 내레이션 트랙에 적용했어요. 보관 원본은 새로고침 전에 내려받아 주세요.", "Applied the full {provider} audio to the narration track. Download the retained originals before refreshing."),
        { provider: result.provider === "gemini" ? "Gemini" : "Deepgram" },
      ));
    } catch (reason) {
      if (mounted.current) options.onError(reason, controller.signal);
    } finally {
      session.finish(controller);
      if (ownedOperation.current === controller) ownedOperation.current = null;
      if (mounted.current) options.finish(controller);
    }
  };

  return { ...snapshot, run, clear: session.clear };
}
