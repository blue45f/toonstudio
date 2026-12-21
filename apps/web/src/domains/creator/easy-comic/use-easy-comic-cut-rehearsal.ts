import { useEffect, useState } from "react";

import { playSfx } from "@/shared/fx";

import type { EasyComicPanel } from "./easy-comic-catalog";

export function useEasyComicCutRehearsal(
  panels: readonly EasyComicPanel[],
  selectedIndex: number,
  onFallbackNotice: (message: string) => void,
) {
  const [rehearsing, setRehearsing] = useState(false);
  const [rehearsalPulse, setRehearsalPulse] = useState(0);

  useEffect(() => () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const toggleCutRehearsal = () => {
    setRehearsalPulse((prev) => prev + 1);
    playSfx("confirm", 0.32);
    if (typeof window === "undefined" || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
      setRehearsing((prev) => !prev);
      onFallbackNotice(`${selectedIndex + 1}번 컷 리허설 사운드를 재생했어요.`);
      return;
    }
    if (rehearsing) {
      window.speechSynthesis.cancel();
      setRehearsing(false);
      return;
    }
    window.speechSynthesis.cancel();
    const script = panels
      .map((item, idx) => `${idx + 1}컷. ${item.sfxText ? `${item.sfxText}. ` : ""}${item.bubble.text || item.caption}`)
      .join(" ");
    const utterance = new SpeechSynthesisUtterance(script);
    utterance.lang = "ko-KR";
    utterance.rate = 1.04;
    utterance.onend = () => setRehearsing(false);
    utterance.onerror = () => setRehearsing(false);
    setRehearsing(true);
    window.speechSynthesis.speak(utterance);
  };

  return { rehearsing, rehearsalPulse, toggleCutRehearsal };
}
