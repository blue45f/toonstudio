import { Download, Headphones, Play, X } from "lucide-react";
import { useState } from "react";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6,
} from "@/shared/audio/studio-craft-visual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { useI18n } from "@/shared/lib/i18n";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const MCP_ARTWORK_IDS = new Set([
  "craft-mcp-automation-loom",
  "craft-cmyk-print-bleed",
]);

const MCP_CRAFT_ARTWORKS = GEMINI_ULTRA_STUDIO_CRAFT_8.filter((art) =>
  MCP_ARTWORK_IDS.has(art.id),
);

const MCP_AUDIO_GUIDE = NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6.find(
  (guide) => guide.id === "guide-mcp-print-preflight",
);

/**
 * `/studio/mcp` 상단 MCP 자동화 시각 히어로와 클릭 마운트 오디오 가이드 스트립.
 * `guide-mcp-print-preflight.mp3`는 사용자가 청음 버튼을 누른 뒤에만 마운트한다.
 */
export function McpAutomationVisualStrip() {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const [audioOpen, setAudioOpen] = useState(false);

  const guideTitle = MCP_AUDIO_GUIDE
    ? ko
      ? MCP_AUDIO_GUIDE.titleKo
      : MCP_AUDIO_GUIDE.titleEn
    : t("49종 MCP 자동화·멀티디바이스·단행본 PDF", "49 MCP Tools, Multi-Device & Print PDF");

  return (
    <AtelierPageVisualHero
      testId="mcp-automation-visual-strip"
      imageSrc="/brand/atelier-page-heroes/mcp-automation-relay-atelier-hero.webp"
      jewelIconSrc="/brand/toonstudio-premium-icons/mcp.webp"
      imageAlt={t(
        "MCP 49종 표준 툴과 로컬 CLI 파이프라인이 원고 공정을 자동 연결하는 작업실 원화",
        "Studio workbench illustration showing 49 MCP tools and CLI automating production steps",
      )}
      eyebrow={t("JSON-RPC 2.0 · ₩0 무과금 가드", "JSON-RPC 2.0 · $0 Billing Guard")}
      title={t(
        "49종 MCP 툴과 CLI로 반복 제작을 자동 연결",
        "Automate repetitive studio steps with 49 MCP tools and CLI",
      )}
      subtitle={t(
        "회차 분할, 식자 검증, Rights BOM과 단행본 PDF 검수를 한 번의 명령으로 이어 실행해요.",
        "Chain episode slicing, lettering checks, Rights BOM, and print PDF preflight in one command.",
      )}
      chips={[
        { label: t("표준 툴", "MCP Tools"), value: t("49종", "49") },
        { label: t("오디오 브리핑", "Audio Guide"), value: "2:00 · -16 LUFS" },
        { label: t("상태 격리", "State File"), value: "--state-file" },
      ]}
      actions={
        MCP_AUDIO_GUIDE ? (
          <div className="flex w-full flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="mcp-audio-guide-toggle"
              aria-pressed={audioOpen}
              onClick={() => setAudioOpen((prev) => !prev)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] ${FOCUS_RING} ${
                audioOpen
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line-strong bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
              }`}
            >
              {audioOpen ? (
                <X size={14} aria-hidden="true" className="shrink-0" />
              ) : (
                <Play size={14} aria-hidden="true" className="shrink-0" />
              )}
              <span>
                {audioOpen
                  ? t("MCP 오디오 닫기", "Close MCP audio")
                  : t("MCP·단행본 PDF 오디오 듣기 (2:00)", "Listen to MCP & print PDF guide (2:00)")}
              </span>
            </button>

            <a
              href={MCP_AUDIO_GUIDE.src}
              download={`${MCP_AUDIO_GUIDE.id}.mp3`}
              aria-label={`${guideTitle} ${t("MP3 다운로드", "Download MP3")}`}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:border-accent hover:text-fg motion-reduce:transition-none ${FOCUS_RING}`}
            >
              <Download size={14} aria-hidden="true" className="shrink-0" />
              <span>MP3</span>
            </a>

            {audioOpen ? (
              <div
                data-testid="mcp-audio-guide-player"
                className="basis-full rounded-xl border border-accent bg-panel p-2.5"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-fg-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
                    <Headphones size={14} aria-hidden="true" className="shrink-0 text-accent" />
                    <span className="truncate">{guideTitle}</span>
                  </span>
                  <span className="shrink-0 font-mono text-fg-3 tabular-nums">
                    {MCP_AUDIO_GUIDE.lufsTarget} LUFS
                  </span>
                </div>
                <audio
                  controls
                  preload="none"
                  src={MCP_AUDIO_GUIDE.src}
                  aria-label={guideTitle}
                  className="w-full"
                >
                  <track
                    kind="captions"
                    src={MCP_AUDIO_GUIDE.captionsSrc}
                    srcLang="ko"
                    label={t("한국어 자막", "Korean captions")}
                    default
                  />
                </audio>
              </div>
            ) : null}
          </div>
        ) : null
      }
      disclosureLabel={t(
        "MCP 자동화 베틀 · 인쇄 프리플라이트 원화 보기",
        "View MCP automation loom & print preflight artwork",
      )}
      disclosureCount={MCP_CRAFT_ARTWORKS.length + 1}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {MCP_CRAFT_ARTWORKS.map((art) => {
          const title = ko ? art.titleKo : art.titleEn;
          const tag = ko ? art.tagKo : art.tagEn;
          const caption = ko ? art.captionKo : art.captionEn;
          return (
            <figure
              key={art.id}
              className="m-0 flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card"
            >
              <img
                src={art.src}
                alt={title}
                width={art.width}
                height={art.height}
                loading="lazy"
                decoding="async"
                className="aspect-video w-full object-cover"
              />
              <figcaption className="flex flex-1 flex-col gap-1 p-2.5 [word-break:keep-all]">
                <span className="inline-flex w-fit rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                  {tag}
                </span>
                <strong className="text-xs font-semibold text-fg">{title}</strong>
                <span className="text-xs leading-relaxed text-fg-2">{caption}</span>
              </figcaption>
            </figure>
          );
        })}
      </div>
      <JewelStudioMediaDock heroId="mcp-automation-relay-atelier" ko={ko} />
    </AtelierPageVisualHero>
  );
}
