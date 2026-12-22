import { Download, Film, FolderOpen, ListChecks, Play, X } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  ATELIER_DOMAIN_PAGE_HEROES_24,
  FLOW_ATELIER_VIDEO_CLIPS_10,
} from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { LazyContractReviewChecklist } from "@/shared/components/contract-review/LazyContractReviewChecklist";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { LearnSceneHead } from "./LearnSceneHead";
import {
  buildContractChecklistSummaryCsv,
  downloadContractChecklistCsv,
  parseContractClauseParam,
  parseContractRsRatioParam,
  type ContractClauseFocus,
  type ContractRsSplitRatio,
} from "./learning-contract-checklist-csv";

const CONTRACT_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["contract-checklist"];
const CONTRACT_REEL = FLOW_ATELIER_VIDEO_CLIPS_10[9];

function buildCaptionVtt(title: string, note: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 00:08.000\n${title} — ${note}\n`)}`;
}

export function LearningContractChecklistPage() {
  const bt = useBilingual("LearningContractChecklistPage");
  const isEn = bt("ko", "en") === "en";
  const [searchParams, setSearchParams] = useSearchParams();
  const [clauseFocus, setClauseFocus] = useState<ContractClauseFocus>(() =>
    parseContractClauseParam(searchParams.get("clause")),
  );
  const [rsSplitRatio, setRsSplitRatio] = useState<ContractRsSplitRatio>(() =>
    parseContractRsRatioParam(searchParams.get("rs")),
  );
  const [showContractReel, setShowContractReel] = useState(false);

  const selectClauseFocus = (nextClause: ContractClauseFocus) => {
    setClauseFocus(nextClause);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextClause === "mg-recoup-net") next.delete("clause");
        else next.set("clause", nextClause);
        return next;
      },
      { replace: true },
    );
  };

  const selectRsRatio = (nextRatio: ContractRsSplitRatio) => {
    setRsSplitRatio(nextRatio);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextRatio === "70-30") next.delete("rs");
        else next.set("rs", nextRatio);
        return next;
      },
      { replace: true },
    );
  };

  const handleExportContractCsv = () => {
    const csv = buildContractChecklistSummaryCsv(clauseFocus, rsSplitRatio);
    downloadContractChecklistCsv("toonstudio-contract-checklist-summary.csv", csv);
  };

  const creatorShare = Number(rsSplitRatio.split("-")[0]);

  return (
    <section
      className="learn-page space-y-6 pb-10 text-fg"
      aria-labelledby="learn-contract-checklist-title"
      data-own-control-size=""
    >
      <LearnSceneHead
        scene="check"
        title={bt("계약 점검", "Contract check")}
        titleId="learn-contract-checklist-title"
        action={{ label: bt("점검 시작", "Start checking"), icon: ListChecks, href: "#contract-check-list" }}
        more={[
          { id: "contract-projects", label: bt("제작 프로젝트 보기", "Open production projects"), icon: FolderOpen, to: "/production/projects" },
          { id: "contract-csv", label: bt("계약 조항 요약 CSV", "Export clause CSV"), icon: Download, onSelect: handleExportContractCsv },
        ]}
      />
      <AtelierPageVisualHero
        testId="contract-checklist-visual-hero"
        imageSrc={CONTRACT_HERO.src}
        imageAlt={bt(CONTRACT_HERO.altKo, CONTRACT_HERO.altEn)}
        eyebrow={bt(CONTRACT_HERO.eyebrowKo, CONTRACT_HERO.eyebrowEn)}
        title={bt(CONTRACT_HERO.titleKo, CONTRACT_HERO.titleEn)}
        subtitle={bt(CONTRACT_HERO.subtitleKo, CONTRACT_HERO.subtitleEn)}
        chips={CONTRACT_HERO.chips.map((chip) => ({
          label: bt(chip.labelKo, chip.labelEn),
          value: bt(chip.valueKo, chip.valueEn),
        }))}
        disclosureLabel={bt("표준계약서 대조 안내 · 모션 미리보기", "Contract review guide & motion reel")}
        disclosureCount={CONTRACT_REEL ? 3 : 2}
      >
        <p className="m-0 leading-6 text-fg-2">
          {bt(
            "서명 전 내 계약서의 지체상금·2차 저작물·RS·정산·권리 반환 조항을 문체부 표준계약서와 1:1로 대조해요.",
            "Compare late-delivery, secondary IP, RS, settlement, and rights-reversion clauses against the MCST standard contract.",
          )}
        </p>
        <p className="m-0 leading-6 text-fg-2">
          {bt(
            "제작 프로젝트의 ‘계약·정산’ 화면에서도 같은 체크리스트를 쓸 수 있고, 답은 두 화면이 함께 써요.",
            "The same checklist is available in a production project's “Rights & pay” screen, and both screens share your answers.",
          )}
        </p>
        {CONTRACT_REEL ? (
          <div className="grid gap-2 border-t border-line/70 pt-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
                <Film size={14} aria-hidden="true" className="shrink-0 text-accent" />
                <span>{bt(CONTRACT_REEL.titleKo, CONTRACT_REEL.titleEn)}</span>
              </span>
              <button
                type="button"
                aria-pressed={showContractReel}
                onClick={() => setShowContractReel((prev) => !prev)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {showContractReel ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                <span>{showContractReel ? bt("미리보기 닫기", "Close reel") : bt("모션 릴 보기", "Preview reel")}</span>
              </button>
            </div>
            {showContractReel ? (
              <video
                controls
                muted
                playsInline
                preload="none"
                poster={CONTRACT_REEL.posterSrc}
                src={CONTRACT_REEL.videoSrc}
                aria-label={bt(CONTRACT_REEL.titleKo, CONTRACT_REEL.titleEn)}
                className="aspect-video w-full rounded-lg border border-line object-cover"
              >
                <track
                  kind="captions"
                  src={buildCaptionVtt(bt(CONTRACT_REEL.titleKo, CONTRACT_REEL.titleEn), CONTRACT_REEL.durationLabel)}
                  srcLang={isEn ? "en" : "ko"}
                  label={bt("자막", "Captions")}
                />
              </video>
            ) : null}
          </div>
        ) : null}
      </AtelierPageVisualHero>
      <section
        aria-label={bt("계약 조항과 수익 배분 연습", "Contract and revenue-sharing practice")}
        data-own-control-size=""
        data-testid="contract-rea-mg-rs-simulator"
        className="rounded-2xl border border-line bg-card/85 p-4"
      >
        <div className="flex h-14 overflow-hidden rounded-xl text-sm font-bold tabular-nums" role="img" aria-label={bt(`작가 ${creatorShare}%, 플랫폼 ${100 - creatorShare}%`, `Creator ${creatorShare}%, platform ${100 - creatorShare}%`)}>
          <span className="grid place-items-center bg-accent-soft text-fg" style={{ width: `${creatorShare}%` }}>{bt("작가", "Creator")} {creatorShare}</span>
          <span className="grid place-items-center bg-raised text-fg" style={{ width: `${100 - creatorShare}%` }}>{bt("플랫폼", "Platform")} {100 - creatorShare}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("핵심 계약 조항 시뮬레이션", "Contract clause simulation")}>
            {([
              ["mg-recoup-net", bt("MG 차감", "MG recoup")],
              ["secondary-ip-split", bt("2차 저작물", "Secondary IP")],
              ["hiatus-welfare", bt("휴재·권리 반환", "Hiatus & rights")],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-testid={`contract-rea-clause-${id}`}
                aria-pressed={clauseFocus === id}
                onClick={() => selectClauseFocus(id)}
                className={`inline-flex min-h-11 items-center rounded-lg border px-3.5 py-2 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${clauseFocus === id ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel text-fg-2 hover:border-accent/50"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5" role="group" aria-label={bt("RS 배분 비율", "RS split ratio")}>
            {(["70-30", "60-40", "50-50"] as const).map((ratio) => (
              <button
                key={ratio}
                type="button"
                data-testid={`contract-rea-rs-${ratio}`}
                aria-pressed={rsSplitRatio === ratio}
                onClick={() => selectRsRatio(ratio)}
                className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${rsSplitRatio === ratio ? "border-accent bg-accent/15 text-accent" : "border-line bg-panel text-fg-2 hover:border-accent/50"}`}
              >
                {ratio.replace("-", ":")}
              </button>
            ))}
          </div>
        </div>
        <p data-testid="contract-rea-mg-rs-status" aria-live="polite" className="mt-3 text-sm leading-6 text-fg-2 [word-break:keep-all]">
          {clauseFocus === "mg-recoup-net"
              ? bt(`작가:플랫폼 RS ${rsSplitRatio.replace("-", ":")} · 당월 MG 미회수분 이월 금지(비누적 차감) 권장`, `Creator:Platform RS ${rsSplitRatio.replace("-", ":")} · Non-cumulative monthly MG recoupment`)
              : clauseFocus === "secondary-ip-split"
                ? bt(`2차적 저작물(드라마·게임·굿즈) 별도 서면 합의 필수 · 작가 몫 ${rsSplitRatio.split("-")[0]}% 기준`, `Secondary IP (drama/game/merch) requires separate written agreement · Creator ${rsSplitRatio.split("-")[0]}%`)
                : bt(`50화당 유급 건강 휴재권(2~4주) 보장 · 계약 종료/해지 시 전송권 즉시 반환 (${rsSplitRatio.replace("-", ":")})`, `Paid health hiatus (2-4 wks per 50 eps) · Immediate rights reversion on termination (${rsSplitRatio.replace("-", ":")})`)}
        </p>
      </section>
      <SurfaceTelemetryAudioHud
        testId="contract-checklist-telemetry-hud"
        audioButtonTestId="contract-checklist-audio-btn"
        locale={bt("ko", "en") === "en" ? "en" : "ko"}
        title={bt("선택 RS 배분 비율 시각화", "Selected RS split visualization")}
        summaryBadge={`RS ${rsSplitRatio.replace("-", ":")}`}
        segments={[
          { id: "creator", label: bt("작가 배분", "Creator share"), value: Number(rsSplitRatio.split("-")[0] ?? 70), unit: "%", tone: "good" },
          { id: "platform", label: bt("플랫폼 배분", "Platform share"), value: Number(rsSplitRatio.split("-")[1] ?? 30), unit: "%", tone: "accent" },
          { id: "clauses", label: bt("시뮬레이션 축", "Clause tracks"), value: 3, tone: "cool" },
        ]}
      />
      <div id="contract-check-list" className="scroll-mt-24"><LazyContractReviewChecklist headingLevel={2} /></div>
    </section>
  );
}
