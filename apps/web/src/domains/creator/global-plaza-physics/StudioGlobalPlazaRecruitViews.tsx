import { ArrowUpRight, Compass, FileSignature, Globe2, Handshake } from "lucide-react";
import { useState, type FormEvent } from "react";

import {
  validateCollaborationInput,
  type CollaborationInput,
  type CollaborationRole,
} from "../../../../../../packages/core/src/collaboration";
import { collaborationClient } from "@/platform/collaboration-client";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n-core";

import {
  PLAZA_GUILD_ZONES,
  formatPlazaCurrency,
  type DivisionOsCutSliceHandoffPayload,
  type OutsourcingQuestPost,
  type PlazaCurrencyCode,
  type PlazaFreelancerAvatar,
  type PlazaGuildZoneId,
  type RateNegotiationResult,
} from "./mmorpg-global-outsourcing-plaza";

/** 인계 데이터를 화면 언어로 보인다: 한국어면 *En 키를, 그 밖이면 *Ko 키와 한글 이름 키를 뺀다. */
function localizedPayloadJson(payload: DivisionOsCutSliceHandoffPayload, isKo: boolean): string {
  return JSON.stringify(
    payload,
    (key: string, value: unknown) => {
      if (isKo ? key.endsWith("En") : key.endsWith("Ko") || key === "contractorName") return undefined;
      return value;
    },
    2,
  );
}

function mapGuildToCollaborationRole(guildZoneId: PlazaGuildZoneId): CollaborationRole {
  switch (guildZoneId) {
    case "lineart-storyboard":
      return "ink";
    case "color-post":
      return "color";
    case "bg3d-modeling":
      return "background";
    case "global-lettering-sea":
      return "lettering";
    default:
      return "other";
  }
}

export interface OutsourcingQuestHandoffViewProps {
  readonly episodeId: string;
  readonly selectedFreelancer: PlazaFreelancerAvatar;
  readonly quests: readonly OutsourcingQuestPost[];
  readonly targetCurrency: PlazaCurrencyCode;
  readonly negotiationResult: RateNegotiationResult | null;
  readonly handoffPayload: DivisionOsCutSliceHandoffPayload | null;
  readonly onNegotiate: (proposedRateKrw: number, cutCount: number) => void;
  readonly onPublishQuest: (input: {
    readonly titleKo: string;
    readonly guildZoneId: PlazaGuildZoneId;
    readonly cutRangeStart: number;
    readonly cutRangeEnd: number;
    readonly budgetPerCutKrw: number;
    readonly targetCurrency: PlazaCurrencyCode;
  }) => void;
  readonly onHandoffQuestToDivisionOs: (quest: OutsourcingQuestPost) => void;
}

export function OutsourcingQuestHandoffView({
  episodeId,
  selectedFreelancer,
  quests,
  targetCurrency,
  negotiationResult,
  handoffPayload,
  onNegotiate,
  onPublishQuest,
  onHandoffQuestToDivisionOs,
}: OutsourcingQuestHandoffViewProps) {
  const bt = useBilingual("StudioGlobalPlazaRecruitViews");
  const isKo = useI18n((state) => state.lang) === "ko";
  const freelancerName = bt(selectedFreelancer.displayName, selectedFreelancer.displayNameEn);
  const perCut = bt("컷", "cut");
  const [proposedRateKrw, setProposedRateKrw] = useState(selectedFreelancer.ratePerCutKrw);
  const [negCutCount, setNegCutCount] = useState(20);
  const [questTitle, setQuestTitle] = useState(() =>
    bt(`${episodeId} 1~20컷 글로벌 선화·채색 긴급 파티`, `${episodeId} cuts 1–20 · line art & color (urgent)`),
  );
  const [questGuild, setQuestGuild] = useState<PlazaGuildZoneId>(selectedFreelancer.guildZoneId);
  const [cutStart, setCutStart] = useState(1);
  const [cutEnd, setCutEnd] = useState(20);
  const [budgetPerCut, setBudgetPerCut] = useState(selectedFreelancer.ratePerCutKrw);
  const [syncFormalBoard, setSyncFormalBoard] = useState(false);
  const [formalPostId, setFormalPostId] = useState<string | null>(null);
  const [formalBoardNotice, setFormalBoardNotice] = useState<string | null>(null);

  const handlePublish = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onPublishQuest({
      titleKo: questTitle,
      guildZoneId: questGuild,
      cutRangeStart: cutStart,
      cutRangeEnd: cutEnd,
      budgetPerCutKrw: budgetPerCut,
      targetCurrency,
    });

    if (!syncFormalBoard) return;

    const cleanTitle =
      questTitle.trim().length >= 5
        ? questTitle.trim().slice(0, 100)
        : `${bt("[외주 모집]", "[Outsourcing]")} ${questTitle.trim()}`.slice(0, 100);
    const rate = Math.max(5000, Math.round(budgetPerCut));
    const rateText = rate.toLocaleString(isKo ? "ko-KR" : "en-US");
    const candidate: CollaborationInput = {
      type: "commission",
      role: mapGuildToCollaborationRole(questGuild),
      title: cleanTitle,
      payType: "paid",
      workMode: "remote",
      details: {
        description: bt(
          `가상 스튜디오 글로벌 외주 광장에서 발행한 ${episodeId} (${cutStart}~${cutEnd}컷) 작업 의뢰예요. 희망 컷당 단가는 ${rateText}원 기준이며 포트폴리오 확인 후 바로 인계를 진행해요.`,
          `Work request for ${episodeId} (cuts ${cutStart}–${cutEnd}) from the virtual studio plaza. Target rate is ₩${rateText} per cut. We hand off right after checking your portfolio.`,
        ),
        deliverables: bt(
          `${cutStart}~${cutEnd}컷 원고 파일 (.clip / .psd 레이어 분리 납품)`,
          `Pages for cuts ${cutStart}–${cutEnd} (.clip / .psd with separate layers)`,
        ),
        terms: bt(
          "상업 연재 원고 활용 · Zero-Leak 워터마크 및 수정 횟수 사전 합의",
          "For a commercial series · watermark and revision count agreed up front",
        ),
        compensation: bt(`컷당 ${rateText}원 기준 · 검수 완료 후 정산`, `₩${rateText} per cut · paid after review`),
        budgetMin: rate,
        budgetMax: null,
        budgetUnit: "cut",
        deadline: "",
        location: "",
        genre: "",
        tools: ["Clip Studio Paint"],
        portfolioUrl: "",
      },
    };
    const checked = validateCollaborationInput(candidate);
    try {
      const created = await collaborationClient.create(checked.value ?? candidate);
      if (created?.id) {
        setFormalPostId(created.id);
        setFormalBoardNotice(bt("구인·의뢰 게시판에 실제 공고로 올렸어요.", "Posted as a real listing on the board."));
      }
    } catch {
      setFormalBoardNotice(
        bt(
          "예시 목록에만 들어갔어요. 게시판에 올리지 못했어요. 로그인한 뒤 다시 올려 주세요.",
          "Added to the example list only. Couldn't post to the board. Sign in and try again.",
        ),
      );
    }
  };

  return (
    <div className="space-y-4" data-testid="gpp-quest-handoff-view">
      <div className="grid gap-3 lg:grid-cols-2">
        {/* 1:1 단가 협상 데스크 */}
        <section className="gpp-card space-y-3" aria-label={bt("1대1 단가 협상 데스크", "One-on-one rate talk")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg">
              <Handshake className="size-4 text-accent" aria-hidden="true" />
              <span>
                {bt("1:1 단가 협상", "Rate talk")} · {freelancerName}
              </span>
            </h3>
            <span className="gpp-pill" data-tone="good">
              {bt(selectedFreelancer.trust.portfolioBadgeKo, selectedFreelancer.trust.portfolioBadgeEn)} ·{" "}
              {bt("납기", "on time")} {selectedFreelancer.trust.onTimeDeliveryRatePct}%
            </span>
          </div>

          <p className="text-xs text-fg-2">
            {bt("희망가", "Asking")} {formatPlazaCurrency(selectedFreelancer.ratePerCutKrw, "KRW")}/{perCut} ·{" "}
            {bt(selectedFreelancer.countryNameKo, selectedFreelancer.countryNameEn)} ·{" "}
            {selectedFreelancer.presenceKind === "live-online" ? bt("바로 답함", "Replies now") : bt("나중에 답함", "Replies later")}
          </p>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-fg">
              <span className="text-fg-2">{bt("제안 컷당 단가 (KRW)", "Your rate per cut (KRW)")}</span>
              <input
                type="number"
                step={500}
                min={5000}
                value={proposedRateKrw}
                data-testid="gpp-neg-rate-input"
                onChange={(event) => setProposedRateKrw(Number(event.target.value) || 5000)}
                className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs text-fg gpp-num"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-fg">
              <span className="text-fg-2">{bt("협의 컷 수", "Cuts")}</span>
              <input
                type="number"
                min={1}
                max={100}
                value={negCutCount}
                data-testid="gpp-neg-cuts-input"
                onChange={(event) => setNegCutCount(Math.max(1, Number(event.target.value) || 1))}
                className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs text-fg gpp-num"
              />
            </label>
          </div>

          <button
            type="button"
            className="gpp-btn w-full"
            data-variant="primary"
            data-testid="gpp-submit-negotiation-btn"
            onClick={() => onNegotiate(proposedRateKrw, negCutCount)}
          >
            <Compass className="size-4" aria-hidden="true" />
            <span>{bt("에스크로 조건 포함 1:1 단가 제안 보내기", "Send a rate offer (with escrow)")}</span>
          </button>

          {negotiationResult ? (
            <div
              className="rounded-lg border border-line bg-canvas p-2.5 text-xs"
              role="status"
              data-testid="gpp-negotiation-result"
            >
              <p className="font-bold text-fg">
                {negotiationResult.accepted ? bt("합의 완료", "Agreed") : bt("절충안 도착", "Counter-offer")}:{" "}
                {bt(negotiationResult.replyKo, negotiationResult.replyEn)}
              </p>
              <p className="gpp-num mt-0.5 text-fg-2">
                {bt("총 예상 계약액", "Estimated total")} {formatPlazaCurrency(negotiationResult.totalBudgetKrw, "KRW")} (
                {bt("30/40/30 에스크로 보호", "30/40/30 escrow")})
              </p>
            </div>
          ) : null}
        </section>

        {/* 외주 요청 만들기(예시 목록) + 고를 때만 실제 게시판 공고 */}
        <section className="gpp-card space-y-3" aria-label={bt("외주 요청 만들기", "Create an outsourcing request")}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg">
              <Globe2 className="size-4 text-good" aria-hidden="true" />
              <span>{bt("외주 요청 만들기", "Create an outsourcing request")}</span>
            </h3>
          </div>

          <form className="space-y-2.5" onSubmit={(event) => void handlePublish(event)}>
            <label className="flex flex-col gap-1 text-xs font-semibold text-fg">
              <span className="text-fg-2">{bt("퀘스트 공고 제목", "Request title")}</span>
              <input
                type="text"
                value={questTitle}
                data-testid="gpp-quest-title-input"
                onChange={(event) => setQuestTitle(event.target.value)}
                className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs text-fg"
              />
            </label>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <label className="flex flex-col gap-1 text-xs font-semibold text-fg sm:col-span-2">
                <span className="text-fg-2">{bt("길드 존", "Field")}</span>
                <select
                  value={questGuild}
                  onChange={(event) => setQuestGuild(event.target.value as PlazaGuildZoneId)}
                  className="min-h-11 rounded-lg border border-line bg-canvas px-2 text-xs text-fg"
                >
                  {PLAZA_GUILD_ZONES.map((zone) => (
                    <option key={zone.id} value={zone.id}>
                      {bt(zone.nameKo, zone.nameEn)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-fg">
                <span className="text-fg-2">{bt("시작 컷", "First cut")}</span>
                <input
                  type="number"
                  min={1}
                  value={cutStart}
                  onChange={(event) => setCutStart(Math.max(1, Number(event.target.value) || 1))}
                  className="min-h-11 rounded-lg border border-line bg-canvas px-2 text-xs text-fg gpp-num"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-fg">
                <span className="text-fg-2">{bt("종료 컷", "Last cut")}</span>
                <input
                  type="number"
                  min={cutStart}
                  value={cutEnd}
                  onChange={(event) => setCutEnd(Math.max(cutStart, Number(event.target.value) || cutStart))}
                  className="min-h-11 rounded-lg border border-line bg-canvas px-2 text-xs text-fg gpp-num"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1 text-xs font-semibold text-fg">
              <span className="text-fg-2">
                {bt("컷당 예산 (KRW) · 지급 통화", "Budget per cut (KRW) · pay in")} {targetCurrency}
              </span>
              <input
                type="number"
                step={500}
                min={5000}
                value={budgetPerCut}
                onChange={(event) => setBudgetPerCut(Math.max(5000, Number(event.target.value) || 5000))}
                className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs text-fg gpp-num"
              />
            </label>

            <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-canvas px-3 text-xs font-semibold text-fg">
              <input
                type="checkbox"
                data-testid="gpp-sync-formal-board-checkbox"
                checked={syncFormalBoard}
                onChange={(event) => setSyncFormalBoard(event.target.checked)}
                className="size-4"
              />
              <span>{bt("구인·의뢰 게시판에 실제 공고로도 올리기 (로그인 필요)", "Also post a real listing on the board (sign-in required)")}</span>
            </label>

            <button
              type="submit"
              className="gpp-btn w-full"
              data-variant="good"
              data-testid="gpp-publish-quest-btn"
            >
              <span>
                {syncFormalBoard
                  ? bt("예시 목록과 게시판에 올리기", "Add to examples and post to the board")
                  : bt("예시 목록에 올리기", "Add to example list")}
              </span>
            </button>

            {formalBoardNotice ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-canvas p-2 text-xs text-fg-2">
                <span>{formalBoardNotice}</span>
                {formalPostId ? (
                  <a href={`/collaborate/${formalPostId}`} className="gpp-btn">
                    <span>{bt("올린 공고 열기", "Open the listing")}</span>
                    <ArrowUpRight className="size-3.5 text-accent" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            ) : null}
          </form>
        </section>
      </div>

      {/* 상시 비동기 외주 퀘스트 보드 & 분업 OS Cut-Slice 계약 인계 */}
      <section className="gpp-card space-y-3" aria-label={bt("활성 외주 퀘스트 및 분업 OS 인계", "Example requests and cut handoff")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg">
            <FileSignature className="size-4 text-accent" aria-hidden="true" />
            <span>
              {bt(
                `상시 외주 퀘스트 보드 (${quests.length}건) · 분업 OS Cut-Slice 즉시 인계`,
                `Example requests (${quests.length}) · cut handoff`,
              )}
            </span>
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <a href="/team/recruiting?panel=rooms" className="gpp-chip-btn">
              <span>{bt("채용 면접·회의실 열기", "Open interview rooms")}</span>
              <ArrowUpRight className="size-3.5 text-accent" aria-hidden="true" />
            </a>
            <span className="gpp-pill" data-tone="good">
              {bt("Zero-Leak 워터마크 + 3단계 에스크로 필수", "Zero-Leak watermark + 3-step escrow required")}
            </span>
          </div>
        </div>

        <div className="grid gap-2.5 md:grid-cols-2">
          {quests.map((quest) => (
            <article
              key={quest.questId}
              className="flex flex-col justify-between gap-2 rounded-xl border border-line bg-canvas p-3 text-xs"
              data-testid={`gpp-quest-card-${quest.questId}`}
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-fg">{bt(quest.titleKo, quest.titleEn)}</span>
                  <span
                    className="gpp-pill"
                    data-tone={quest.status === "handed-off" ? "good" : "accent"}
                  >
                    {quest.status === "handed-off" ? bt("Cut-Slice 인계 완료", "Handed off") : bt("모집 중", "Open")}
                  </span>
                </div>
                <p className="gpp-num text-fg-2">
                  {bt(
                    `${quest.cutRangeStart}~${quest.cutRangeEnd}컷 (${quest.cutCount}컷)`,
                    `Cuts ${quest.cutRangeStart}–${quest.cutRangeEnd} (${quest.cutCount})`,
                  )}{" "}
                  · {formatPlazaCurrency(quest.budgetPerCutKrw, "KRW")}/{perCut} · {bt("통화", "Currency")}{" "}
                  {quest.targetCurrency}
                </p>
                <p className="text-fg-2">{bt(quest.trustGuardrailSummaryKo, quest.trustGuardrailSummaryEn)}</p>
              </div>
              <button
                type="button"
                className="gpp-btn w-full"
                data-variant="primary"
                data-testid={`gpp-handoff-btn-${quest.questId}`}
                onClick={() => onHandoffQuestToDivisionOs(quest)}
              >
                <span>
                  {bt(
                    `${selectedFreelancer.displayName}님과 분업 OS Cut-Slice 계약 인계`,
                    `Hand off these cuts to ${selectedFreelancer.displayNameEn}`,
                  )}
                </span>
              </button>
            </article>
          ))}
        </div>

        {handoffPayload ? (
          <div className="space-y-2 rounded-xl border border-accent bg-panel p-3 text-xs" data-testid="gpp-cut-slice-handoff-box">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-fg">
                {bt("분업 OS Cut-Slice 계약 인계 페이로드 생성 완료", "Handoff data ready")} ({handoffPayload.sliceId})
              </p>
              <span className="gpp-pill" data-tone="good">
                {bt("폴더", "Folder")} {handoffPayload.divisionRoleFolder} ·{" "}
                {bt("Zero-Leak 워터마크 활성", "Zero-Leak watermark on")}
              </span>
            </div>
            <pre className="gpp-code-box gpp-num">{localizedPayloadJson(handoffPayload, isKo)}</pre>
          </div>
        ) : null}
      </section>
    </div>
  );
}
