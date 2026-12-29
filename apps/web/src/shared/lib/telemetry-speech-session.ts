export interface TelemetrySpeechSession {
  readonly stop: () => void;
}

// speechSynthesis.cancel()은 전역이므로 실제 음성을 소유한 HUD만 정리한다.
let currentTelemetrySpeech: TelemetrySpeechSession | null = null;

export function claimTelemetrySpeech(stop: () => void): TelemetrySpeechSession {
  currentTelemetrySpeech?.stop();
  const session = { stop };
  currentTelemetrySpeech = session;
  return session;
}

export function releaseTelemetrySpeech(session: TelemetrySpeechSession | null): boolean {
  if (!session || currentTelemetrySpeech !== session) return false;
  currentTelemetrySpeech = null;
  return true;
}

export function cancelSpeechSynthesis(): void {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}
