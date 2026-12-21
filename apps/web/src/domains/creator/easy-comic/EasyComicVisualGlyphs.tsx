import { useEffect, useState } from "react";

import { playSfx } from "@/shared/fx";

import type { EasyComicFormatId, EasyComicPanel } from "./easy-comic-catalog";

export function EasyComicFormatDiagramSvg({
  formatId,
  active,
}: {
  readonly formatId: EasyComicFormatId;
  readonly active: boolean;
}) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className="size-5 shrink-0">
      {formatId === "four-cut-grid" ? (
        <>
          <rect x="2" y="2" width="9" height="9" rx="1.5" fill={active ? "currentColor" : "var(--spectrum-pigment-draw)"} fillOpacity={active ? 0.9 : 0.78} />
          <rect x="13" y="2" width="9" height="9" rx="1.5" fill={active ? "currentColor" : "var(--spectrum-pigment-3d)"} fillOpacity={active ? 0.7 : 0.72} />
          <rect x="2" y="13" width="9" height="9" rx="1.5" fill={active ? "currentColor" : "var(--spectrum-pigment-character)"} fillOpacity={active ? 0.7 : 0.78} />
          <rect x="13" y="13" width="9" height="9" rx="1.5" fill={active ? "currentColor" : "var(--spectrum-pigment-market)"} fillOpacity={active ? 0.9 : 0.75} />
        </>
      ) : formatId === "vertical-scroll" ? (
        <>
          <rect x="6" y="1.5" width="12" height="5.5" rx="1.5" fill={active ? "currentColor" : "var(--spectrum-pigment-3d)"} fillOpacity={active ? 0.9 : 0.82} />
          <rect x="6" y="9" width="12" height="6" rx="1.5" fill={active ? "currentColor" : "var(--spectrum-pigment-draw)"} fillOpacity={active ? 0.72 : 0.75} />
          <rect x="6" y="17" width="12" height="5.5" rx="1.5" fill={active ? "currentColor" : "var(--spectrum-pigment-character)"} fillOpacity={active ? 0.9 : 0.78} />
        </>
      ) : formatId === "insta-square" ? (
        <>
          <rect x="3" y="3" width="18" height="18" rx="2.5" fill="none" stroke={active ? "currentColor" : "var(--spectrum-pigment-character)"} strokeWidth="2" />
          <rect x="6" y="6" width="12" height="7" rx="1.2" fill={active ? "currentColor" : "var(--spectrum-pigment-character)"} fillOpacity={active ? 0.85 : 0.65} />
          <rect x="6" y="15" width="8" height="3" rx="1" fill={active ? "currentColor" : "var(--spectrum-pigment-draw)"} fillOpacity={active ? 0.75 : 0.75} />
        </>
      ) : (
        <>
          <rect x="2.5" y="3" width="19" height="8" rx="1.8" fill={active ? "currentColor" : "var(--spectrum-pigment-market)"} fillOpacity={active ? 0.88 : 0.78} />
          <rect x="2.5" y="13" width="19" height="8" rx="1.8" fill={active ? "currentColor" : "var(--spectrum-pigment-3d)"} fillOpacity={active ? 0.68 : 0.72} />
        </>
      )}
    </svg>
  );
}

export function EasyComicBubbleStyleGlyph({ styleId }: { readonly styleId: string }) {
  if (styleId === "shout") {
    return (
      <svg viewBox="0 0 20 16" width="16" height="13" aria-hidden="true" className="shrink-0">
        <polygon points="10,1 13,4 18,2 16,7 19,11 14,12 15,15 10,13 5,15 6,12 1,11 4,7 2,2 7,4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    );
  }
  if (styleId === "thought" || styleId === "cloud") {
    return (
      <svg viewBox="0 0 20 16" width="16" height="13" aria-hidden="true" className="shrink-0">
        <path d="M6 12.5H14.5C16.4 12.5 18 11 18 9.2C18 7.5 16.7 6.1 15 6C14.4 3.8 12.4 2.3 10.1 2.3C7.9 2.3 6 3.7 5.3 5.7C3.4 6 2 7.5 2 9.3C2 11.1 3.7 12.5 6 12.5Z" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    );
  }
  if (styleId === "narration" || styleId === "box" || styleId === "square") {
    return (
      <svg viewBox="0 0 20 16" width="16" height="13" aria-hidden="true" className="shrink-0">
        <rect x="2.5" y="2.5" width="15" height="11" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    );
  }
  if (styleId === "whisper") {
    return (
      <svg viewBox="0 0 20 16" width="16" height="13" aria-hidden="true" className="shrink-0">
        <ellipse cx="10" cy="7.5" rx="7.5" ry="5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.2 1.8" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 16" width="16" height="13" aria-hidden="true" className="shrink-0">
      <path d="M10 2.2C5.6 2.2 2.2 4.6 2.2 7.6C2.2 9.4 3.4 11 5.4 12L4.4 14.5L8 12.8C8.6 12.9 9.3 13 10 13C14.4 13 17.8 10.6 17.8 7.6C17.8 4.6 14.4 2.2 10 2.2Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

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
