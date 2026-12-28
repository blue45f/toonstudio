import { Mic, MicOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import {
  probeLocalOnDeviceSpeechSupport,
  startLocalOnDeviceVoiceInput,
  type LocalVoiceSessionController,
} from "./command-palette-input-modality";

interface CommandPaletteVoiceButtonProps {
  readonly open: boolean;
  readonly language: string;
  readonly onTranscript: (transcript: string) => void;
}

/**
 * 온디바이스 로컬 Web Speech(`processLocally`)가 지원될 때만 마이크 버튼을 노출한다.
 * 클라우드 전용 음성 인식만 있거나 미지원 브라우저에서는 버튼을 완전히 숨긴다.
 */
export function CommandPaletteVoiceButton({
  open,
  language,
  onTranscript,
}: CommandPaletteVoiceButtonProps) {
  const bi = useBilingual("command-palette");
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const sessionRef = useRef<LocalVoiceSessionController | null>(null);

  useEffect(() => {
    if (!open) {
      sessionRef.current?.abort();
      sessionRef.current = null;
      setListening(false);
      return;
    }

    let alive = true;
    void probeLocalOnDeviceSpeechSupport(language).then((ready) => {
      if (alive) setSupported(ready);
    });

    return () => {
      alive = false;
      sessionRef.current?.abort();
      sessionRef.current = null;
      setListening(false);
    };
  }, [open, language]);

  if (!supported) return null;

  const toggleVoice = () => {
    if (listening) {
      sessionRef.current?.stop();
      sessionRef.current = null;
      setListening(false);
      return;
    }

    const controller = startLocalOnDeviceVoiceInput({
      locale: language,
      onTranscript: (text, isFinal) => {
        onTranscript(text);
        if (isFinal) {
          sessionRef.current = null;
          setListening(false);
        }
      },
      onError: () => {
        sessionRef.current = null;
        setListening(false);
      },
      onEnd: () => {
        sessionRef.current = null;
        setListening(false);
      },
    });

    if (!controller) {
      setSupported(false);
      setListening(false);
      return;
    }

    sessionRef.current = controller;
    setListening(true);
  };

  const label = listening
    ? bi("온디바이스 음성 입력 중지", "Stop on-device voice input")
    : bi("온디바이스 음성으로 명령 입력", "Enter command by on-device voice");

  return (
    <button
      type="button"
      data-testid="command-palette-voice-mic"
      aria-label={label}
      aria-pressed={listening}
      title={label}
      onClick={toggleVoice}
      className={cn(
        "flex size-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl transition-colors duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        listening
          ? "border border-accent/50 bg-accent-soft text-accent"
          : "text-fg-2 hover:bg-raised hover:text-fg",
      )}
    >
      {listening ? <MicOff size={16} aria-hidden="true" /> : <Mic size={16} aria-hidden="true" />}
    </button>
  );
}
