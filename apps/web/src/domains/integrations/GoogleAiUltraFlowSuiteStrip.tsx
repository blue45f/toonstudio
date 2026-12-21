import { ChevronDown, Download, Film, Headphones, Layers, Mic2, Play, Radio, SlidersHorizontal, Volume2, X } from "lucide-react";
import { useState } from "react";
import { Link, useInRouterContext } from "react-router-dom";

import {
  FLOW_FOCUS_RADIO_8, FLOW_MUSIC_SUITE_TOTALS, FLOW_STEM_PACKS_4, FLOW_STEM_ROLE_META,
  FLOW_STEM_ROLES, FLOW_STINGERS_12, FLOW_VOCAL_OST_12, type FlowStemRole,
} from "@/shared/audio/flow-music-suite-catalog";
import { GOOGLE_ULTRA_MEDIA_PACK_TOTALS, NOTEBOOKLM_AUDIO_GUIDES_6 } from "@/shared/audio/google-ultra-media-packs";
import { useI18n } from "@/shared/lib/i18n";

type SuitePackId = "vocal" | "stems" | "stingers" | "radio" | "guides";

interface SuiteAudioItem {
  readonly id: string; readonly key: string; readonly src: string; readonly filename: string;
  readonly label: string; readonly badge: string; readonly title: string; readonly meta: string;
  readonly captionsSrc: string; readonly captionsLang: string; readonly captionsLabel: string;
  readonly isStem?: boolean; readonly summary?: string; readonly highlights?: readonly string[];
}

const EMPTY_CAPTIONS_VTT = "data:text/vtt;charset=utf-8,WEBVTT";
const TOTAL_AUDIO_TRACKS =
  FLOW_MUSIC_SUITE_TOTALS.vocalOst + FLOW_MUSIC_SUITE_TOTALS.stemTracks +
  FLOW_MUSIC_SUITE_TOTALS.stingersAndAmbience + FLOW_MUSIC_SUITE_TOTALS.focusRadio;

const PACK_TABS: readonly { id: SuitePackId; ko: string; en: string; count: number; icon: typeof Mic2 }[] = [
  { id: "vocal", ko: "보컬 OST", en: "Vocal OST", count: FLOW_MUSIC_SUITE_TOTALS.vocalOst, icon: Mic2 },
  { id: "stems", ko: "4스템 팩", en: "4-Stem Packs", count: FLOW_MUSIC_SUITE_TOTALS.stemPacks, icon: SlidersHorizontal },
  { id: "stingers", ko: "징글·환경음", en: "Stingers & Ambience", count: FLOW_MUSIC_SUITE_TOTALS.stingersAndAmbience, icon: Volume2 },
  { id: "radio", ko: "포커스 라디오", en: "Focus Radio", count: FLOW_MUSIC_SUITE_TOTALS.focusRadio, icon: Radio },
  { id: "guides", ko: "오디오 가이드", en: "Audio Guides", count: GOOGLE_ULTRA_MEDIA_PACK_TOTALS.audioGuides, icon: Headphones },
];

const ULTRA_DEEP_LINKS: readonly { id: string; to: string; ko: string; en: string; icon: typeof Film }[] = [
  { id: "hooks", to: "/showcase/promo", ko: `9:16 훅 ${GOOGLE_ULTRA_MEDIA_PACK_TOTALS.socialHooks}편`, en: `${GOOGLE_ULTRA_MEDIA_PACK_TOTALS.socialHooks} Vertical Hooks`, icon: Film },
  { id: "guides", to: "/learn?view=today#learn-audio-guides", ko: `오디오 가이드 ${GOOGLE_ULTRA_MEDIA_PACK_TOTALS.audioGuides}편`, en: `${GOOGLE_ULTRA_MEDIA_PACK_TOTALS.audioGuides} Audio Guides`, icon: Headphones },
  { id: "screentones", to: "/research/materials", ko: `스크린톤 ${GOOGLE_ULTRA_MEDIA_PACK_TOTALS.screentoneSwatches}종`, en: `${GOOGLE_ULTRA_MEDIA_PACK_TOTALS.screentoneSwatches} Screentones`, icon: Layers },
];

const BTN_BASE =
  "inline-flex min-h-11 min-w-0 items-center gap-1.5 [word-break:keep-all] tabular-nums transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const LINK_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg [word-break:keep-all] tabular-nums transition-[background-color,border-color,color,transform] duration-150 hover:border-accent/60 hover:text-accent active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const SUMMARY_CLASS =
  "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [word-break:keep-all] [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function formatDuration(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function listSuiteItems(packId: SuitePackId, stemRole: FlowStemRole, ko: boolean): readonly SuiteAudioItem[] {
  const defaultCaptions = { captionsSrc: EMPTY_CAPTIONS_VTT, captionsLang: ko ? "ko" : "en", captionsLabel: ko ? "자막" : "Captions" };
  if (packId === "vocal") {
    return FLOW_VOCAL_OST_12.map((tr) => {
      const label = ko ? tr.labelKo : tr.labelEn;
      return {
        ...defaultCaptions, id: tr.id, key: `vocal:${tr.id}`, src: tr.src, filename: `${tr.id}.mp3`,
        label, badge: tr.langTag, title: label, meta: `${tr.langTag} · ${tr.bpm} BPM · ${tr.durationSec}s · ${tr.lufsTarget} LUFS`,
      };
    });
  }
  if (packId === "stems") {
    const roleMeta = FLOW_STEM_ROLE_META[stemRole];
    const roleLabel = ko ? roleMeta.labelKo : roleMeta.labelEn;
    const duck = roleMeta.duckWithDialogue ? ` · ${roleMeta.dialogueDuckDb} dB` : "";
    return FLOW_STEM_PACKS_4.map((pack) => {
      const label = ko ? pack.labelKo : pack.labelEn;
      return {
        ...defaultCaptions, id: pack.id, key: `stems:${pack.id}`, src: pack.stems[stemRole], filename: `${pack.id}-${stemRole}.mp3`,
        label, badge: `${pack.bpm} BPM`, title: `${label} · ${roleLabel}`, meta: `${pack.bpm} BPM · ${pack.durationSec}s${duck}`, isStem: true,
      };
    });
  }
  if (packId === "stingers") {
    return FLOW_STINGERS_12.map((item) => {
      const label = ko ? item.labelKo : item.labelEn;
      const kind = item.kind === "stinger" ? (ko ? "징글" : "Stinger") : (ko ? "환경음" : "Ambience");
      return {
        ...defaultCaptions, id: item.id, key: `stingers:${item.id}`, src: item.src, filename: `${item.id}.mp3`,
        label, badge: `${item.durationSec}s`, title: label, meta: `${kind} · ${item.durationSec}s · ${item.lufsTarget} LUFS`,
      };
    });
  }
  if (packId === "guides") {
    return NOTEBOOKLM_AUDIO_GUIDES_6.map((guide) => {
      const label = ko ? guide.titleKo : guide.titleEn;
      const badge = ko ? guide.badgeKo : guide.badgeEn;
      const duration = formatDuration(guide.durationSec);
      return {
        id: guide.id, key: `guides:${guide.id}`, src: guide.src, filename: `${guide.id}.mp3`,
        label, badge: duration, title: label, meta: `${badge} · ${duration} · NotebookLM ULTRA`,
        captionsSrc: guide.captionsSrc, captionsLang: "ko", captionsLabel: ko ? "한국어 자막" : "Korean captions",
        summary: ko ? guide.summaryKo : guide.summaryEn, highlights: ko ? guide.highlightsKo : guide.highlightsEn,
      };
    });
  }
  return FLOW_FOCUS_RADIO_8.map((tr) => {
    const label = ko ? tr.labelKo : tr.labelEn;
    const task = ko ? tr.taskKo : tr.taskEn;
    return {
      ...defaultCaptions, id: tr.id, key: `radio:${tr.id}`, src: tr.src, filename: `${tr.id}.mp3`,
      label, badge: task, title: label, meta: `${task} · ${tr.bpm} BPM · ${tr.durationSec}s · ${tr.lufsTarget} LUFS`,
    };
  });
}

/** Flow Music · NotebookLM 오디오 가이드 5팩 클릭 전용 미리듣기 스트립 (`img`/`iframe`/`fetch`/스토리지 쓰기 없음). */
export function GoogleAiUltraFlowSuiteStrip() {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const inRouter = useInRouterContext();
  const [packId, setPackId] = useState<SuitePackId>("vocal");
  const [stemRole, setStemRole] = useState<FlowStemRole>("lead");
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const items = listSuiteItems(packId, stemRole, ko);
  const active = activeKey ? items.find((item) => item.key === activeKey) ?? null : null;
  const veoLabel = t(`Veo 16:9 MV ${FLOW_MUSIC_SUITE_TOTALS.veoMusicVideos}편`, `${FLOW_MUSIC_SUITE_TOTALS.veoMusicVideos} Veo 16:9 MVs`);

  return (
    <div data-testid="ultra-flow-suite-strip" className="grid gap-3 border-t border-line pt-3.5 [word-break:keep-all]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="m-0 text-xs font-bold text-fg">{t("Flow Music · 오디오 가이드 5팩", "Flow Music & Audio Guide 5-Pack")}</h3>
          <span className="rounded-full bg-accent-soft px-2.5 py-0.5 font-mono text-[11px] font-semibold text-accent tabular-nums">
            {t(
              `음원 ${TOTAL_AUDIO_TRACKS} · 가이드 ${GOOGLE_ULTRA_MEDIA_PACK_TOTALS.audioGuides} · Veo MV ${FLOW_MUSIC_SUITE_TOTALS.veoMusicVideos}`,
              `${TOTAL_AUDIO_TRACKS} Audio · ${GOOGLE_ULTRA_MEDIA_PACK_TOTALS.audioGuides} Guides · ${FLOW_MUSIC_SUITE_TOTALS.veoMusicVideos} Veo MV`,
            )}
          </span>
        </div>
        {inRouter ? (
          <Link to="/showcase/promo" data-testid="ultra-flow-suite-veo-link" className={LINK_CLASS}><Film size={14} aria-hidden="true" /><span>{veoLabel}</span></Link>
        ) : (
          <a href="/showcase/promo" data-testid="ultra-flow-suite-veo-link" className={LINK_CLASS}><Film size={14} aria-hidden="true" /><span>{veoLabel}</span></a>
        )}
      </div>

      <div role="group" aria-label={t("오디오 팩 5종 선택", "Select 5 audio packs")} className="flex flex-wrap gap-1.5">
        {PACK_TABS.map(({ id, ko: labelKo, en: labelEn, count, icon: Icon }) => {
          const selected = packId === id;
          return (
            <button key={id} type="button" data-testid={`ultra-flow-suite-pill-${id}`} aria-pressed={selected} onClick={() => { setPackId(id); setActiveKey(null); }}
              className={`${BTN_BASE} min-w-11 justify-center rounded-xl border px-3 py-1.5 text-xs font-semibold ${selected ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent/60 hover:bg-raised"}`}>
              <Icon size={14} aria-hidden="true" /><span>{t(labelKo, labelEn)}</span>
              <span className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${selected ? "border border-on-accent/30 text-on-accent" : "bg-panel text-accent"}`}>{count}</span>
            </button>
          );
        })}
      </div>

      <div data-testid={`ultra-flow-suite-items-${packId}`} className="flex flex-wrap gap-1.5">
        {items.map((item) => {
          const isSelected = active?.key === item.key;
          return (
            <button key={item.key} type="button" data-testid={`ultra-flow-suite-item-${item.id}`} aria-pressed={isSelected} onClick={() => setActiveKey((prev) => (prev === item.key ? null : item.key))}
              className={`${BTN_BASE} rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium ${isSelected ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg hover:border-accent/60 hover:bg-raised"}`}>
              <Play size={12} aria-hidden="true" className="shrink-0" /><span>{item.label}</span><span className="shrink-0 font-mono text-[11px] text-fg-2 tabular-nums">{item.badge}</span>
            </button>
          );
        })}
      </div>

      {active && (
        <div data-testid="ultra-flow-suite-player" className="grid gap-2.5 rounded-xl border border-accent/50 bg-card p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-xs font-bold text-fg">{active.title}</strong>
              <span className="rounded-md border border-line bg-panel px-2 py-0.5 font-mono text-[11px] font-semibold text-accent tabular-nums">{active.meta}</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <a href={active.src} download={active.filename} data-testid="ultra-flow-suite-download" className={`${LINK_CLASS} min-w-0`}><Download size={13} aria-hidden="true" /><span>MP3</span></a>
              <button type="button" data-testid="ultra-flow-suite-close" aria-label={t("미리듣기 닫기", "Close preview")} onClick={() => setActiveKey(null)}
                className={`${BTN_BASE} justify-center rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg hover:border-accent/60 hover:bg-raised`}>
                <X size={13} aria-hidden="true" /><span>{t("닫기", "Close")}</span>
              </button>
            </div>
          </div>
          {active.isStem && (
            <div role="group" aria-label={t("4스템 트랙 전환", "Switch 4-stem track")} className="flex flex-wrap gap-1.5">
              {FLOW_STEM_ROLES.map((role) => {
                const roleMeta = FLOW_STEM_ROLE_META[role];
                const isRole = stemRole === role;
                return (
                  <button key={role} type="button" data-testid={`ultra-flow-suite-stem-${role}`} aria-pressed={isRole} onClick={() => setStemRole(role)}
                    className={`${BTN_BASE} rounded-lg border px-2.5 py-1.5 text-xs font-medium ${isRole ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg hover:border-accent/60"}`}>
                    <span>{t(roleMeta.labelKo, roleMeta.labelEn)}</span>
                    {roleMeta.duckWithDialogue && <span className="font-mono text-[11px] tabular-nums">{`${roleMeta.dialogueDuckDb}dB`}</span>}
                  </button>
                );
              })}
            </div>
          )}
          <audio key={active.src} data-testid="ultra-flow-suite-audio" controls preload="none" src={active.src}
            aria-label={t(`${active.title} 오디오 미리듣기`, `Preview ${active.title} audio`)} className="w-full">
            <track kind="captions" src={active.captionsSrc} srcLang={active.captionsLang} label={active.captionsLabel} />
          </audio>
          {active.summary && (
            <details className="group rounded-xl border border-line bg-panel/40 px-2.5">
              <summary className={SUMMARY_CLASS}>
                <span>{t("요약 · 핵심 포인트", "Summary & key points")}</span>
                <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <div className="space-y-2 pb-2.5">
                <p className="m-0 text-xs leading-relaxed text-fg-2">{active.summary}</p>
                {active.highlights && (
                  <div className="flex flex-wrap gap-1.5">
                    {active.highlights.map((chip) => (
                      <span key={chip} className="rounded-md border border-line bg-card px-2 py-0.5 text-[11px] font-medium text-fg tabular-nums">{chip}</span>
                    ))}
                  </div>
                )}
              </div>
            </details>
          )}
        </div>
      )}

      <div data-testid="ultra-flow-suite-deeplinks" role="group" aria-label={t("ULTRA 미디어 바로가기", "ULTRA media quick links")} className="flex flex-wrap gap-1.5 border-t border-line/60 pt-2.5">
        {ULTRA_DEEP_LINKS.map(({ id, to, ko: labelKo, en: labelEn, icon: Icon }) =>
          inRouter ? (
            <Link key={id} to={to} data-testid={`ultra-flow-suite-link-${id}`} className={LINK_CLASS}><Icon size={14} aria-hidden="true" /><span>{t(labelKo, labelEn)}</span></Link>
          ) : (
            <a key={id} href={to} data-testid={`ultra-flow-suite-link-${id}`} className={LINK_CLASS}><Icon size={14} aria-hidden="true" /><span>{t(labelKo, labelEn)}</span></a>
          ),
        )}
      </div>
    </div>
  );
}
