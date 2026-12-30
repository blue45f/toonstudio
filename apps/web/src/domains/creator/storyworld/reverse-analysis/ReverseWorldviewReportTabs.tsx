import type { StoryworldProject } from "../studio-storyworld-causality";
import { SPEECH_REGISTER_LABELS } from "../../writing-polish/dialogue-voice-cadence-guard";
import {
  CLIFFHANGER_LABELS,
  EVIDENCE_BASIS_LABELS,
  type EvidenceBasis,
  type ReverseWorldviewReport,
} from "./reverse-analysis-types";
import { foreshadowPosition } from "./reverse-foreshadows";
import { ReverseRelationGraphSvg } from "./ReverseRelationGraphSvg";
import { StudioReverseContinuityGuardPanel } from "./StudioReverseContinuityGuardPanel";

export type AnalysisTabId = "relations" | "timeline" | "voice" | "directing" | "guardrail";

export function BasisBadge({ basis }: { readonly basis: EvidenceBasis }) {
  return (
    <span
      className={
        basis === "measured"
          ? "inline-flex items-center rounded border border-[var(--color-accent)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--color-fg)]"
          : "inline-flex items-center rounded border border-[var(--color-line-strong)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--color-fg-2)]"
      }
    >
      {EVIDENCE_BASIS_LABELS[basis]}
    </span>
  );
}

export function ReverseWorldviewReportTabs({
  activeTab,
  report,
  project,
}: {
  readonly activeTab: AnalysisTabId;
  readonly report: ReverseWorldviewReport;
  readonly project?: StoryworldProject;
}) {
  if (activeTab === "guardrail") {
    return <StudioReverseContinuityGuardPanel project={project} report={report} />;
  }
  if (activeTab === "relations") {
    return (
      <div className="space-y-4">
        <ReverseRelationGraphSvg characters={report.characters} relations={report.relations} />
        <div className="space-y-2">
          <h3 className="text-sm font-bold">감지된 인물 ({report.characters.length}명)</h3>
          {report.characters.length === 0 ? (
            <p className="text-sm text-[var(--color-fg-2)]">감지된 인물이 없어요.</p>
          ) : (
            <ul className="divide-y divide-[var(--color-line)]">
              {report.characters.map((character) => (
                <li className="py-2.5 text-sm" key={character.id}>
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{character.name}</strong>
                    <BasisBadge basis={character.basis} />
                    <span className="text-xs text-[var(--color-fg-2)]">
                      언급 {character.mentionCount}회 · 대사 {character.dialogueLineCount}줄 · [{character.episodeNumbers.join(", ")}화]
                    </span>
                  </div>
                  {character.evidence[0] ? (
                    <p className="mt-1 text-xs text-[var(--color-fg-2)]">
                      근거 {character.evidence[0].episodeNumber}화: “{character.evidence[0].quote}”
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
        {report.factions.length > 0 ? (
          <div className="space-y-2 border-t border-[var(--color-line)] pt-3">
            <h3 className="text-sm font-bold">세력 빈도 ({report.factions.length})</h3>
            <ul className="divide-y divide-[var(--color-line)]">
              {report.factions.map((faction) => (
                <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" key={faction.id}>
                  <span className="flex items-center gap-2"><strong>{faction.name}</strong><BasisBadge basis={faction.basis} /></span>
                  <span className="text-xs text-[var(--color-fg-2)]">{faction.count}회 · {faction.episodeNumbers.join(", ")}화</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    );
  }

  if (activeTab === "timeline") {
    return (
      <div className="space-y-4">
        <div className="space-y-2">
          <h3 className="text-sm font-bold">회차별 타임라인</h3>
          <ul className="divide-y divide-[var(--color-line)]">
            {report.timeline.map((row) => (
              <li className="py-2.5 text-sm" key={row.episodeNumber}>
                <div className="flex flex-wrap items-center gap-2">
                  <strong>{row.episodeNumber}화 · {row.episodeTitle}</strong>
                  <BasisBadge basis={row.basis} />
                </div>
                <p className="mt-1 text-xs text-[var(--color-fg-2)]">
                  시간 표지: {row.timeCues.join(", ") || "명시 없음"} · 장소: {row.locationNames.join(", ") || "미감지"}
                </p>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-2 border-t border-[var(--color-line)] pt-3">
          <h3 className="text-sm font-bold">복선·미회수 떡밥 후보 ({report.foreshadows.length})</h3>
          {report.foreshadows.length === 0 ? (
            <p className="text-sm text-[var(--color-fg-2)]">복선 키워드가 감지되지 않았어요.</p>
          ) : (
            <ul className="divide-y divide-[var(--color-line)]">
              {report.foreshadows.map((item) => (
                <li className="py-2.5 text-sm" key={item.id}>
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{item.keyword}</strong>
                    <BasisBadge basis={item.basis} />
                    <span className="text-xs text-[var(--color-fg-2)]">
                      {item.status === "open" ? "미회수 후보" : item.status === "paid" ? "회수 후보" : "순서 확인 필요"}
                      {" · "}열림 [{item.openEpisodes.join(", ") || "-"}] / 회수 [{item.payoffEpisodes.join(", ") || "-"}]
                    </span>
                  </div>
                  {item.evidence.length > 0 && (
                    <ol aria-label={`${item.keyword} 근거`} className="mt-1 space-y-1 text-sm leading-6 [overflow-wrap:anywhere]">
                      {item.evidence.map((hit, index) => (
                        <li key={`${hit.episodeNumber}-${index}`}>
                          <strong>{foreshadowPosition(hit)}</strong>{" "}“{hit.quote}”
                        </li>
                      ))}
                    </ol>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="space-y-2 border-t border-[var(--color-line)] pt-3">
          <h3 className="text-sm font-bold">설정 충돌 후보 ({report.conflicts.length})</h3>
          {report.conflicts.length === 0 ? (
            <p className="text-sm text-[var(--color-fg-2)]">눈에 띄는 설정 충돌 후보가 없어요.</p>
          ) : (
            <ul className="divide-y divide-[var(--color-line)]">
              {report.conflicts.map((conflict) => (
                <li className="py-2.5 text-sm" key={conflict.id}>
                  <div className="flex flex-wrap items-center gap-2">
                    <BasisBadge basis={conflict.basis} />
                    <span>{conflict.summary}</span>
                  </div>
                  {conflict.evidence[0] ? (
                    <p className="mt-1 text-xs text-[var(--color-fg-2)]">
                      근거 {conflict.evidence[0].episodeNumber}화: “{conflict.evidence[0].quote}”
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  }

  if (activeTab === "voice") {
    return (
      <div className="space-y-3">
        {report.voiceFingerprints.length === 0 ? (
          <p className="text-sm text-[var(--color-fg-2)]">
            화자 표기가 있는 대사를 찾지 못했어요. `이름: 대사` 형식으로 넣으면 말투 지문이 정확해져요.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--color-line)]">
            {report.voiceFingerprints.map((voice) => (
              <li className="space-y-1.5 py-3 text-sm" key={voice.characterId}>
                <div className="flex flex-wrap items-center gap-2">
                  <strong>{voice.characterName}</strong>
                  <BasisBadge basis={voice.basis} />
                  <span className="text-xs text-[var(--color-fg-2)]">
                    {voice.dominantRegister === "neutral" ? "판단 유보(중립)" : SPEECH_REGISTER_LABELS[voice.dominantRegister]}
                    {" · "}대사 {voice.lineCount}줄 · 평균 {voice.averageLengthChars}자
                  </span>
                </div>
                <p className="text-xs text-[var(--color-fg-2)]">
                  종결어미: {voice.topEndings.map((item) => `${item.term}(${item.count})`).join(", ") || "미감지"}
                  {" · "}호칭: {voice.addressTerms.map((item) => `${item.term}(${item.count})`).join(", ") || "미감지"}
                </p>
                <p className="text-xs text-[var(--color-fg-2)]">
                  특징 어휘: {voice.signatureWords.join(", ") || "미감지"}
                  {" · "}금지어 후보(추정): {voice.suggestedForbiddenWords.join(", ") || "없음"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4 text-sm">
      <div className="grid gap-3 border-b border-[var(--color-line)] pb-3 sm:grid-cols-3">
        <div>
          <span className="flex items-center gap-1.5 text-xs text-[var(--color-fg-2)]">
            회차당 평균 컷 수 <BasisBadge basis={report.directingDna.cutCountBasis} />
          </span>
          <strong className="text-lg">{report.directingDna.averageCutsPerEpisode}컷</strong>
        </div>
        <div>
          <span className="flex items-center gap-1.5 text-xs text-[var(--color-fg-2)]">
            평균 말풍선 · 문장 길이 <BasisBadge basis="measured" />
          </span>
          <strong className="text-lg">
            {report.directingDna.averageBalloonChars}자 / {report.directingDna.averageSentenceChars}자
          </strong>
        </div>
        <div>
          <span className="flex items-center gap-1.5 text-xs text-[var(--color-fg-2)]">
            대화 · 액션 · 침묵 비중 <BasisBadge basis="inferred" />
          </span>
          <strong className="text-lg">
            {Math.round(report.directingDna.dialogueRatio * 100)}% · {Math.round(report.directingDna.actionRatio * 100)}% · {Math.round(report.directingDna.silenceRatio * 100)}%
          </strong>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className="mb-1 text-sm font-bold">반복 로케이션</h3>
          <ul className="divide-y divide-[var(--color-line)]">
            {report.locations.length === 0 ? <li className="py-1.5 text-xs text-[var(--color-fg-2)]">없음</li> : report.locations.slice(0, 8).map((loc) => (
              <li className="flex items-center justify-between py-1.5 text-xs" key={loc.id}>
                <span className="flex items-center gap-1.5">{loc.name}<BasisBadge basis={loc.basis} /></span>
                <span className="text-[var(--color-fg-2)]">{loc.count}회</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-1 text-sm font-bold">반복 소품</h3>
          <ul className="divide-y divide-[var(--color-line)]">
            {report.props.length === 0 ? <li className="py-1.5 text-xs text-[var(--color-fg-2)]">없음</li> : report.props.slice(0, 8).map((prop) => (
              <li className="flex items-center justify-between py-1.5 text-xs" key={prop.id}>
                <span className="flex items-center gap-1.5">{prop.name}<BasisBadge basis={prop.basis} /></span>
                <span className="text-[var(--color-fg-2)]">{prop.count}회</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="space-y-1 border-t border-[var(--color-line)] pt-3">
        <h3 className="text-sm font-bold">엔딩·샷 태그 요약</h3>
        <p className="text-xs text-[var(--color-fg-2)]">
          샷 태그: {report.directingDna.shotTagDistribution.map((s) => `${s.tag} ${s.count}회`).join(", ") || "명시 없음"}
          {" · "}엔딩: {report.directingDna.cliffhangerDistribution.map((c) => `${CLIFFHANGER_LABELS[c.kind]} ${c.count}회`).join(", ") || "없음"}
        </p>
      </div>
      <div className="space-y-1 border-t border-[var(--color-line)] pt-3">
        <h3 className="text-sm font-bold">다음 화 콘티 프롬프트 지침</h3>
        <pre className="overflow-x-auto rounded-lg border border-[var(--color-line)] bg-[var(--color-canvas)] p-3 font-mono text-xs leading-relaxed text-[var(--color-fg)]">
          {report.directingPromptHint}
        </pre>
      </div>
    </div>
  );
}
