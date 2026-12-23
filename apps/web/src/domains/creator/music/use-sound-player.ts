import { useCallback, useEffect, useRef, useState } from "react";

const FULL_VOLUME = 1;
/** 말소리가 또렷하게 들리도록 9dB 낮춘 크기. */
const DUCKED_VOLUME = 0.35;

function startAudio(audio: HTMLAudioElement | null, onBlocked: () => void) {
  if (!audio) return;
  try {
    const started = audio.play() as Promise<void> | undefined;
    started?.catch(onBlocked);
  } catch {
    onBlocked();
  }
}

/** 한 번에 한 소리만 재생한다. 처음 누르기 전에는 audio 요소도 만들지 않는다. */
export function useSoundPlayer(key: string) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [opened, setOpened] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [ducked, setDucked] = useState(false);
  const wanted = useRef(false);
  const volume = ducked ? DUCKED_VOLUME : FULL_VOLUME;

  useEffect(() => {
    if (audio.current) audio.current.volume = volume;
  }, [key, opened, volume]);

  // 고른 소리가 바뀌면 새 요소를 이어서 재생한다.
  useEffect(() => {
    if (opened && wanted.current) startAudio(audio.current, () => setPlaying(false));
  }, [key, opened]);

  const play = useCallback(() => {
    wanted.current = true;
    setOpened(true);
    setPlaying(true);
    startAudio(audio.current, () => setPlaying(false));
  }, []);

  const pause = useCallback(() => {
    wanted.current = false;
    setPlaying(false);
    try { audio.current?.pause(); } catch { /* 재생기가 없는 환경에서는 멈출 소리도 없다. */ }
  }, []);

  const close = useCallback(() => {
    pause();
    setOpened(false);
  }, [pause]);

  return { audio, opened, playing, setPlaying, ducked, setDucked, volume, play, pause, close };
}
