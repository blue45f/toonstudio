import { useFx } from "@toonstudio/core/fx";
import { useEffect, useRef } from "react";

import {
  attachPageTactileFeedback,
  createTactileAudioSynthesizer,
  type TactileAudioSynthesizer,
} from "@/shared/lib/tactile-touch-audio/touch-drag-physics";

/** 공개 셸의 촉각 피드백은 설정 UI의 표시 여부와 관계없이 유지한다. */
export function PublicTactileRuntime() {
  const { audio } = useFx();
  const soundOn = audio.sfxEnabled && !audio.muted;
  const synthesizer = useRef<TactileAudioSynthesizer | null>(null);

  useEffect(() => {
    const synth = createTactileAudioSynthesizer({ enabled: false });
    synthesizer.current = synth;
    const detach = attachPageTactileFeedback({ synthesizer: synth, hapticsEnabled: true });
    return () => {
      detach();
      synth.dispose();
      synthesizer.current = null;
    };
  }, []);

  useEffect(() => {
    synthesizer.current?.setEnabled(soundOn);
  }, [soundOn]);

  return null;
}
