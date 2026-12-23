import { AlertTriangle, Check, CheckCircle2, Code2, KeyRound, ShieldCheck, Workflow } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import { EngineeringCodeBlock } from "./EngineeringCodeBlock";
import { EngineeringCompanionDevicesSection } from "./EngineeringCompanionDevicesSection";
import { COMPANION_DEVICE_MANUALS } from "./engineering-companion-devices-guide";
import type { EngineeringCodeLanguage } from "./engineering-atlas-types";
import { EngineeringAdoptionGuideSection } from "./EngineeringAdoptionGuideSection";
import { downloadEngineeringGuidesCsv } from "./engineering-guides-csv";
import type { EngineeringGuide, EngineeringStatus } from "./engineering-story-content";
import {
  useEngineeringPlaybookData,
  usePublishedEngineeringGuides,
} from "./engineering-technology-hooks";
import { EngineeringFold } from "./EngineeringFold";
import { EngineeringStatusBar } from "./EngineeringStatusBar";
import { csvItem } from "./engineering-page-menu";
import { countByStatus } from "./engineering-status-counts";
import {
  EngineeringKeySummary,
  EngineeringLongformLayout,
  EngineeringMetaChip,
  type EngineeringTocGroup,
} from "./EngineeringLongform";
import {
  EngineeringPageFrame,
  EngineeringPageIntro,
  EngineeringStatusBadge,
  EngineeringStatusMark,
} from "./EngineeringStoryUi";
import { useEngineeringLocale } from "./use-engineering-locale";

import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringGuidesPage", ko, en);

const BODY_ID = "engineering-guides-body";

function guideCodeLanguage(code: string): EngineeringCodeLanguage {
  return /(?:^|\n)\s*(?:type|interface|const|let|function|export)\s/u.test(code) ? "ts" : "text";
}

type GuideFilter = "all" | EngineeringStatus;

const GUIDE_STATUSES: readonly EngineeringStatus[] = ["live", "configured", "experimental", "documented"];

function parseGuideFilter(raw: string | null): GuideFilter {
  if (!raw) return "all";
  return (GUIDE_STATUSES as readonly string[]).includes(raw) ? (raw as GuideFilter) : "all";
}

function GuideArticle({ guide }: { readonly guide: EngineeringGuide }) {
  useBilingualI18nRevision();
  return (
    <EngineeringFold
      as="article"
      nested
      id={guide.id}
      titleId={`${guide.id}-title`}
      level={3}
      title={bi(guide.title.ko, guide.title.en)}
      badge={<EngineeringStatusMark status={guide.status} />}
    >
      <EngineeringStatusBadge status={guide.status} />
      <p className="mt-3 max-w-4xl text-sm leading-7 text-fg-2">{bi(guide.summary.ko, guide.summary.en)}</p>
      <p className="mt-3 flex items-start gap-2 text-sm leading-7 text-fg-2">
        <CheckCircle2 size={16} className="mt-1.5 shrink-0 text-good" aria-hidden="true" />
        <span><strong className="mr-1 text-fg">{bi("완성 결과", "Outcome")}</strong>{bi(guide.outcome.ko, guide.outcome.en)}</span>
      </p>
        <div className="mt-5 grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
          <section aria-labelledby={`${guide.id}-steps-title`}>
            <h4 id={`${guide.id}-steps-title`} className="text-sm font-bold text-fg">{bi("구현 순서", "Implementation sequence")} <span className="tabular-nums text-fg-3">{guide.steps.length}</span></h4>
            <ol className="mt-3 grid gap-2.5">
              {guide.steps.map((step, index) => (
                <li key={step.ko} className="flex items-start gap-3">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent">{index + 1}</span>
                  <span className="pt-1 text-xs leading-6 text-fg-2">{bi(step.ko, step.en)}</span>
                </li>
              ))}
            </ol>
          </section>
          <section aria-labelledby={`${guide.id}-checklist-title`}>
            <h4 id={`${guide.id}-checklist-title`} className="text-sm font-bold text-fg">{bi("완료 체크", "Completion checks")} <span className="tabular-nums text-fg-3">{guide.checklist.length}</span></h4>
            <ul className="mt-3 grid gap-2.5">
              {guide.checklist.map((item) => (
                <li key={item.ko} className="flex items-start gap-3">
                  <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border border-good/35 bg-good/12 text-good">
                    <Check size={13} aria-hidden="true" />
                  </span>
                  <span className="text-xs leading-6 text-fg-2">{bi(item.ko, item.en)}</span>
                </li>
              ))}
            </ul>
            {guide.code ? (
              <EngineeringCodeBlock
                className="mt-4"
                code={guide.code}
                language={guideCodeLanguage(guide.code)}
                title={bi("구조 예시", "Structure example")}
              />
            ) : null}
          </section>
        </div>
    </EngineeringFold>
  );
}

export function EngineeringGuidesPage() {
  useBilingualI18nRevision();
  const locale = useEngineeringLocale();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filter, setFilter] = useState<GuideFilter>(() => parseGuideFilter(searchParams.get("status")));

  const updateFilter = (nextFilter: GuideFilter) => {
    setFilter(nextFilter);
    const next = new URLSearchParams(searchParams);
    if (nextFilter === "all") next.delete("status");
    else next.set("status", nextFilter);
    setSearchParams(next, { replace: true });
  };

  const allGuides = usePublishedEngineeringGuides();
  const { reuseBlueprints } = useEngineeringPlaybookData();
  const guides: readonly EngineeringGuide[] = filter === "all"
    ? allGuides
    : allGuides.filter((guide) => guide.status === filter);

  useDocumentTitle(
    bi("ToonStudio 기술 적용 가이드 · 다른 서비스에 옮기기", "ToonStudio implementation guides · Adopting the patterns elsewhere"),
  );

  const tocGroups: readonly EngineeringTocGroup[] = [
    { id: "start", items: [{ id: "blueprints", label: bi("시작 전: 재사용 청사진", "Before you start: reuse blueprints") }] },
    {
      id: "guides",
      label: formatI18nTemplate(String(bi("가이드 {value0}개", "{value0} guides")), { value0: guides.length }),
      items: guides.map((guide, index) => ({
        id: guide.id,
        label: bi(guide.title.ko, guide.title.en),
        marker: String(index + 1).padStart(2, "0"),
      })),
    },
    {
      id: "companion-devices-group",
      items: [{ id: "companion-devices", label: bi("보조 기기 연결", "Companion devices") }],
    },
    { id: "boundaries-group", items: [{ id: "boundaries", label: bi("적용할 때 지킬 경계", "Boundaries to keep") }] },
  ];

  return (
    <EngineeringPageFrame pageId="guides" more={[csvItem(() => downloadEngineeringGuidesCsv(guides, locale))]}>
      <EngineeringPageIntro
        pageId="guides"
        title={bi("다른 서비스에 옮길 수 있는 단계로 정리했습니다.", "Steps another service can actually adopt.")}
        description={bi(
          "먼저 재사용 청사진으로 첫 경계와 첫 완료 기준을 정합니다. 그다음 가이드마다 완성 결과, 구현 순서, 완료 체크를 차례로 따라 합니다.",
          "Start with a reuse blueprint to pick the first boundary and milestone, then follow each guide from outcome to steps to completion checks.",
        )}
        aside={(
          <EngineeringKeySummary
            points={[
              bi("가져가야 하는 것은 패키지가 아니라 경계입니다. 입력과 출력, 권위, 실패, 대체 경로를 그대로 두면 기술이 바뀌어도 계약은 지켜집니다.", "Reuse boundaries, not packages: keep inputs, outputs, authority, failure and fallback and the contract survives technology changes."),
              bi("재사용 청사진 여섯 가지 가운데 서비스 유형에 맞는 것을 골라 첫 경계와 첫 완료, 장애 훈련을 정합니다.", "Pick the first boundary, milestone and failure drill for your product type from six blueprints."),
              bi("상태 필터로 운영 중인 가이드만 골라 볼 수 있고, 각 가이드는 펼쳐서 구현 순서와 완료 체크를 봅니다.", "Filter to live guides only, and expand each guide for its steps and completion checks."),
              bi("예제에는 비밀값이나 실제 계정을 넣지 않고, 공급자 정책과 라이선스는 적용할 때 다시 확인합니다.", "Examples contain no secrets or real accounts; recheck provider policies and licenses at adoption time."),
            ]}
            meta={(
              <>
                <EngineeringMetaChip>{formatI18nTemplate(String(bi("청사진 {value0}", "{value0} blueprints")), { value0: reuseBlueprints.length })}</EngineeringMetaChip>
                <EngineeringMetaChip>{formatI18nTemplate(String(bi("가이드 {value0}", "{value0} guides")), { value0: allGuides.length })}</EngineeringMetaChip>
                <EngineeringMetaChip>{formatI18nTemplate(String(bi("보조 디바이스 {value0}대", "{value0} companion devices")), { value0: COMPANION_DEVICE_MANUALS.length })}</EngineeringMetaChip>
              </>
            )}
          />
        )}
      />

      <EngineeringStatusBar
        className="mt-6"
        label={bi("가이드 상태 필터", "Guide status filters")}
        statuses={GUIDE_STATUSES}
        counts={countByStatus(allGuides)}
        value={filter}
        onSelect={updateFilter}
      />

      <EngineeringLongformLayout groups={tocGroups} bodyId={BODY_ID} tocLabel={bi("적용 가이드 목차", "Implementation guide contents")}>
        <div className="grid gap-3">
          <EngineeringFold id="blueprints" titleId="guides-blueprints-title" title={bi("재사용 청사진", "Reuse blueprints")} badge={reuseBlueprints.length} icon={Workflow}>
            <p className="text-sm leading-7 text-fg-2">
              {bi("서비스 유형별로 첫 경계, 첫 완료, 장애 훈련을 정합니다.", "Set the first boundary, milestone and failure drill for each product type.")}
            </p>
            {reuseBlueprints.map((blueprint) => (
              <EngineeringFold
                key={blueprint.id}
                as="article"
                nested
                id={`blueprint-${blueprint.id}`}
                titleId={`blueprint-${blueprint.id}-title`}
                level={3}
                title={bi(blueprint.title.ko, blueprint.title.en)}
              >
                <p className="text-sm leading-7 text-fg-2">{bi(blueprint.useWhen.ko, blueprint.useWhen.en)}</p>
                <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2 leading-6">
                  {([
                    [bi("첫 경계", "First boundary"), blueprint.firstBoundary],
                    [bi("첫 완료", "First milestone"), blueprint.firstMilestone],
                    [bi("장애 훈련", "Failure drill"), blueprint.failureDrill],
                    [bi("완료 증거", "Done evidence"), blueprint.doneEvidence],
                  ] as const).map(([term, value]) => (
                    <div key={term}>
                      <dt className="font-bold text-accent">{term}</dt>
                      <dd className="mt-1 text-fg-2">{bi(value.ko, value.en)}</dd>
                    </div>
                  ))}
                </dl>
              </EngineeringFold>
            ))}
          </EngineeringFold>

          <EngineeringAdoptionGuideSection locale={locale === "en" ? "en" : "ko"} />

          <EngineeringFold
            id="capability-guides"
            titleId="guides-list-title"
            title={bi("기능별 가이드", "Guides by capability")}
            badge={guides.length}
            icon={Code2}
            open={filter !== "all"}
          >
            <p className="text-xs text-fg-3" role="status">
              {formatI18nTemplate(String(bi("{value0}개 / 전체 {value1}개 가이드", "{value0} of {value1} guides")), { value0: guides.length, value1: allGuides.length })}
            </p>
            {guides.length === 0 ? (
              <p className="py-8 text-center text-sm font-bold text-fg-2">{bi("이 상태의 가이드가 없어요", "No guides have this status")}</p>
            ) : (
              guides.map((guide) => <GuideArticle key={guide.id} guide={guide} />)
            )}
          </EngineeringFold>

          <EngineeringCompanionDevicesSection />

          <EngineeringFold id="boundaries" titleId="guides-boundaries-title" title={bi("지킬 경계", "Boundaries to keep")} badge={3} icon={ShieldCheck} bodyClassName="grid gap-6 lg:grid-cols-3">
            <article>
              <AlertTriangle size={22} className="text-warn" aria-hidden="true" />
              <h3 className="mt-3 text-base font-bold text-fg">{bi("Toss 인증을 단순 유료 제외로 설명하지 않습니다.", "Toss authentication is not reduced to a pricing decision.")}</h3>
              <p className="mt-3 text-sm leading-7 text-fg-2">
                {bi("현재 허용 공급자는 Google, Apple, Kakao, Naver와 GitHub입니다. Toss는 일반 웹 OAuth 어댑터와 적용 범위, 심사, 보안 운영 조건이 달라 지금 제품 범위에서 뺐습니다. 가격만을 이유로 들지 않습니다.", "The current allowlist is Google, Apple, Kakao, Naver and GitHub. Toss remains outside the present scope because product, review and security operations differ from a general web OAuth adapter; price alone is not presented as the reason.")}
              </p>
            </article>
            <article>
              <ShieldCheck size={22} className="text-accent" aria-hidden="true" />
              <h3 className="mt-3 text-base font-bold text-fg">{bi("Testifly는 CI를 대신하지 않습니다.", "Testifly does not replace CI.")}</h3>
              <p className="mt-3 text-sm leading-7 text-fg-2">
                {bi("Vitest와 Playwright, 성능과 보안, 라이선스 검사가 병합 판단의 정본입니다. Testifly를 연결할 때는 기능 카탈로그와 수동 피드백을 이해하기 쉽게 보여 주는 선택형 포털로만 씁니다.", "Vitest, Playwright, performance, security and license checks remain authoritative for merge decisions. When connected, Testifly is only an optional portal for understandable feature catalogues and manual feedback.")}
              </p>
            </article>
            <article>
              <KeyRound size={22} className="text-accent" aria-hidden="true" />
              <h3 className="mt-3 text-base font-bold text-fg">{bi("공개 예제에는 비밀값을 넣지 않습니다.", "Public examples never contain secrets.")}</h3>
              <p className="mt-3 text-sm leading-7 text-fg-2">
                {bi("실제 client secret, API key, 내부 endpoint, 사용자 식별자와 운영 계정 정보는 환경 비밀 저장소에만 보관합니다. 발표 자료에는 변수 이름, 책임 경계와 실패 처리만 남깁니다.", "Real client secrets, API keys, private endpoints, user identifiers and operations accounts stay in environment secret stores. Presentation material contains only variable names, responsibility boundaries and failure handling.")}
              </p>
              <Link
                href="/about/technology/licenses"
                className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-bold text-accent hover:underline"
              >
                {bi("라이선스와 권리 점검", "Review licenses and rights")}
              </Link>
            </article>
          </EngineeringFold>
        </div>
      </EngineeringLongformLayout>
    </EngineeringPageFrame>
  );
}
