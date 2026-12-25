import { translateCurrentStaticSourceText, translateBilingualValueForActiveLocale, useBilingualI18nRevision, formatI18nTemplate, getActiveI18nLocale } from "@/shared/lib/i18n-bilingual-copy";
import { AlertTriangle, Boxes, CheckCircle2, FileCheck2, FileText, Layers3, PackageCheck, Scale, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import type { LocalizedText } from "./engineering-story-content";
import { useEngineeringLicenseGroups } from "./engineering-technology-hooks";
import { EngineeringPageFrame, EngineeringPageIntro } from "./EngineeringStoryUi";
import { EngineeringFold } from "./EngineeringFold";
import { EngineeringSearchField } from "./EngineeringSearchField";
import { EngineeringSegmentBar } from "./EngineeringSegmentBar";
import { EngineeringKeySummary, EngineeringMetaChip } from "./EngineeringLongform";
import { csvItem } from "./engineering-page-menu";
import { EngineeringLicenseInventory } from "./EngineeringLicenseInventory";
import {
  ENGINEERING_LIBRARY_LICENSES,
  ENGINEERING_LIBRARY_LICENSE_REVIEWED_AT,
  ENGINEERING_MODEL_ASSET_LICENSES,
} from "./engineering-license-inventory";
import { downloadEngineeringLicensesCsv } from "./engineering-licenses-csv";
import { useEngineeringLocale } from "./use-engineering-locale";
import { SitePageArt } from "../public/site-page-art";

import { useDocumentTitle } from "@/shared/seo/use-document-title";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringLicensesPage", ko, en);

/** 띠에 이름을 올릴 라이선스. 나머지는 "그 밖"으로 묶는다. */
const MAIN_LICENSES = [
  { id: "MIT", tone: "good" },
  { id: "Apache-2.0", tone: "accent" },
  { id: "MPL-2.0", tone: "warn" },
] as const;
type MainLicense = (typeof MAIN_LICENSES)[number]["id"];

const MAIN_LICENSE_IDS: ReadonlySet<string> = new Set(MAIN_LICENSES.map((item) => item.id));

const RIGHTS_LAYERS: readonly {
  readonly title: LocalizedText;
  readonly examples: readonly LocalizedText[];
  readonly rule: LocalizedText;
}[] = [
  {
    title: { ko: "실행 코드", en: "Runtime code" },
    examples: [
      { ko: "npm 패키지", en: "npm packages" },
      { ko: "웹어셈블리(WASM)", en: "WASM" },
      { ko: "서버 라이브러리", en: "server libraries" },
    ],
    rule: {
      ko: "설치된 버전의 실제 메타데이터와 배포 번들 포함 여부를 함께 확인합니다.",
      en: "Review the installed version's metadata together with whether it ships in the distribution bundle.",
    },
  },
  {
    title: { ko: "폰트와 시각 자산", en: "Fonts and visual assets" },
    examples: [
      { ko: "폰트", en: "fonts" },
      { ko: "아이콘", en: "icons" },
      { ko: "이미지", en: "images" },
      { ko: "브러시 프리셋", en: "brush presets" },
      { ko: "3D 모델", en: "3D models" },
    ],
    rule: {
      ko: "코드 라이선스와 따로, 출처와 저작자 표시, 변경과 재배포, 상업 이용 범위를 기록합니다.",
      en: "Track source, attribution, modification, redistribution and commercial-use scope separately from code licenses.",
    },
  },
  {
    title: { ko: "외부 서비스", en: "External services" },
    examples: [
      { ko: "소셜 로그인(OAuth)", en: "OAuth" },
      { ko: "클라우드 저장소", en: "cloud storage" },
      { ko: "AI API", en: "AI APIs" },
      { ko: "미디어 제공처", en: "media providers" },
    ],
    rule: {
      ko: "SDK 라이선스뿐 아니라 API 약관, 사용자 데이터 전송, 브랜딩과 심사 조건을 검토합니다.",
      en: "Review API terms, user-data transfer, branding and approval conditions in addition to SDK licensing.",
    },
  },
  {
    title: { ko: "AI 모델과 생성 결과", en: "AI models and generated output" },
    examples: [
      { ko: "모델 가중치", en: "model weights" },
      { ko: "참고 입력 자료", en: "input references" },
      { ko: "생성 이미지", en: "generated image" },
      { ko: "생성 사운드", en: "generated sound" },
    ],
    rule: {
      ko: "모델 사용권, 입력 권리, 공급자 약관과 출력 사용 범위를 각각 보존합니다.",
      en: "Preserve model rights, input rights, provider terms and output usage scope as separate records.",
    },
  },
] as const;

const REVIEW_PIPELINE: readonly LocalizedText[] = [
  {
    ko: "의존성 잠금 파일(lockfile)과 실제 설치 정보에서 라이브러리와 라이선스를 수집합니다.",
    en: "Collect dependencies and licenses from the lockfile and installed package metadata.",
  },
  {
    ko: "런타임, 개발 전용, 선택 기능, 외부 자산을 서로 다른 목록으로 나눕니다.",
    en: "Separate runtime, development-only, optional and external-asset inventories.",
  },
  {
    ko: "금지, 검토 필요, 고지 필요 규칙으로 자동 분류하고, 예외는 사람이 검토합니다.",
    en: "Classify prohibited, review-required and notice-required cases automatically, then review exceptions manually.",
  },
  {
    ko: "빌드에서 THIRD_PARTY_NOTICES를 생성하고 저장소 결과와 차이가 있으면 CI를 실패시킵니다.",
    en: "Generate THIRD_PARTY_NOTICES during build and fail CI when the checked result differs.",
  },
  {
    ko: "출시 전에 상업 소재와 AI 모델, 공급자 약관의 검토일과 책임자를 갱신합니다.",
    en: "Before release, refresh review dates and ownership for commercial assets, AI models and provider terms.",
  },
] as const;

const OPEN_SOURCE_ROLES: readonly {
  readonly role: LocalizedText;
  readonly examples: readonly string[];
  readonly boundary: LocalizedText;
}[] = [
  {
    role: { ko: "웹 애플리케이션", en: "Web application" },
    examples: ["React", "TypeScript", "Vite", "Tailwind CSS", "Lucide"],
    boundary: {
      ko: "화면과 디자인 언어를 구성하지만 프로젝트 데이터의 영속 권위는 소유하지 않습니다.",
      en: "Builds the interface and visual language, but does not own durable project authority.",
    },
  },
  {
    role: { ko: "2D·3D 제작", en: "2D and 3D creation" },
    examples: ["CanvasKit / Skia", "Three.js", "Babylon.js", "perfect-freehand", "Yjs"],
    boundary: {
      ko: "각 엔진은 입력, 렌더링, 협업 등 맡은 역할만 소유하고 최종 문서 저장(commit)은 하나의 경로로 수렴합니다.",
      en: "Each engine owns only its input, rendering or collaboration role, while final document commit converges on one path.",
    },
  },
  {
    role: { ko: "검증과 전달", en: "Verification and delivery" },
    examples: ["Vitest", "Playwright", "Remotion", "ESLint"],
    boundary: {
      ko: "테스트와 영상, 규칙 자동화를 맡고, 실제 기능 상태를 대신 주장하지 않습니다.",
      en: "Automates tests, films and rules without substituting for verified product state.",
    },
  },
] as const;

export function EngineeringLicensesPage() {
  useBilingualI18nRevision();
  const locale = useEngineeringLocale();
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");

  const updateQuery = (value: string) => {
    setQuery(value);
    const next = new URLSearchParams(searchParams);
    if (value.trim()) next.set("q", value.trim());
    else next.delete("q");
    setSearchParams(next, { replace: true });
  };

  const licenseGroups = useEngineeringLicenseGroups();
  const normalizedQuery = query.trim().toLocaleLowerCase(getActiveI18nLocale());
  const visibleGroups = normalizedQuery
    ? licenseGroups.filter((group) =>
        [group.title.ko, group.title.en, ...group.examples]
          .join(" ")
          .toLocaleLowerCase(getActiveI18nLocale())
          .includes(normalizedQuery))
    : licenseGroups;

  const selectedLicense: MainLicense | "all" = MAIN_LICENSES.find((item) => item.id.toLowerCase() === query.trim().toLowerCase())?.id ?? "all";
  const otherCount = ENGINEERING_LIBRARY_LICENSES.filter((item) => !MAIN_LICENSE_IDS.has(item.license)).length;

  useDocumentTitle(
    bi("ToonStudio 오픈소스와 라이선스 · 코드부터 생성 결과까지", "ToonStudio open source and licensing · From code to generated output"),
  );

  return (
    <EngineeringPageFrame pageId="licenses" more={[csvItem(() => downloadEngineeringLicensesCsv(ENGINEERING_LIBRARY_LICENSES, locale))]}>
      <div className="[word-break:keep-all]">
      <EngineeringPageIntro
        pageId="licenses"
        title={
          bi("라이선스는 패키지 이름이 아니라 배포 방식과 자산의 권리까지 함께 봅니다.", "Licensing is reviewed with distribution and asset rights, not package names alone.")
        }
        description={
          bi("실행 코드·자산·외부 서비스·AI 모델의 권리를 계층별로 관리합니다.", "Runtime code, assets, external services and AI models are managed as separate rights layers.")
        }
        aside={(
          <>
            <p className="m-0 leading-relaxed text-fg-2">
              {bi("ToonStudio는 실행 코드, 개발 도구, 폰트와 이미지, 브러시, 3D 소재, 외부 API, AI 모델과 생성 결과를 서로 다른 권리 계층으로 관리합니다. 이 페이지는 법률 자문을 대신하지 않으며, 실제로 배포할 때의 버전과 약관을 다시 확인합니다.", "ToonStudio tracks runtime code, development tools, fonts, images, brushes, 3D assets, external APIs, AI models and generated output as separate rights layers. This page is not legal advice; versions and terms are rechecked at distribution time.")}
            </p>
            <div className="flex items-start gap-3">
              <PackageCheck size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
              <div className="grid gap-1">
                <strong className="text-xs font-bold text-fg">
                  {bi("고지 생성과 라이선스 자동 검사(audit)를 CI에 포함", "Notice generation and license audit run in CI")}
                </strong>
                <p className="m-0 text-xs leading-6 text-fg-3">
                  {bi("자동 수집 결과는 출발점이며, 자산과 외부 약관은 사람이 검토한 기록을 함께 유지합니다.", "Automated inventory is the starting point; human review records are retained for assets and external terms.")}
                </p>
              </div>
            </div>
            <EngineeringKeySummary
              points={[
                bi("권리는 코드 하나로 판단하지 않습니다. 실행 코드, 폰트와 시각 자산, 외부 서비스, AI 모델과 생성 결과를 나눠 각 층의 규칙으로 봅니다.", "Rights are never judged by code alone: runtime code, fonts and visual assets, external services, and AI models and generated output are reviewed under separate layer rules."),
                bi("라이브러리 현황은 설치 메타데이터에서 자동 수집하고 사람이 검토한 기록과 함께 유지합니다. 자동 수집은 출발점이고 판단은 검토 기록에 남습니다.", "The library inventory is collected automatically from installed metadata and kept with human review records. Automation is the starting point; judgment stays in the review record."),
                bi("종류별 표는 빠른 분류 기준일 뿐입니다. 정확한 의무는 설치한 버전의 원문과 배포 방식으로 다시 확인합니다.", "The family table is a triage guide only. Exact obligations are rechecked against the installed version's original text and the distribution model."),
              ]}
              meta={(
                <>
                  <EngineeringMetaChip>{bi("모델 파일", "Model files")} {ENGINEERING_MODEL_ASSET_LICENSES.length}</EngineeringMetaChip>
                  <EngineeringMetaChip>{bi("검토일", "Reviewed")} {ENGINEERING_LIBRARY_LICENSE_REVIEWED_AT}</EngineeringMetaChip>
                </>
              )}
            />
          </>
        )}
      />

      <EngineeringSegmentBar
        className="mt-6"
        label={bi("라이브러리의 라이선스 구성", "Licenses across libraries")}
        value={selectedLicense}
        onSelect={(next) => updateQuery(next === "all" ? "" : next)}
        segments={MAIN_LICENSES.map((item) => ({
          ...item,
          label: item.id,
          count: ENGINEERING_LIBRARY_LICENSES.filter((library) => library.license === item.id).length,
        }))}
        rest={{ label: bi("그 밖", "Other"), count: otherCount }}
      />
      <EngineeringSearchField
        id="engineering-license-search"
        className="mt-3"
        label={bi("라이선스 이름 검색", "Search by license name")}
        value={query}
        onChange={updateQuery}
      />

      <div className="mt-6 grid gap-3">
        <EngineeringFold id="license-families" titleId="license-groups-title" title={bi("라이선스 종류", "License families")} badge={visibleGroups.length} icon={Scale} open={normalizedQuery !== ""}>
          <p className="text-sm leading-7 text-fg-2">
            {bi("아래 내용은 빠른 분류 기준입니다. 정확한 의무는 설치한 버전의 원문과 수정, 결합, 배포 방식, 관할 법률에 따라 검토합니다.", "These are triage rules. Exact obligations depend on the installed version's text, modification, combination and distribution model, and applicable law.")}
          </p>
          <p className="mt-2 text-xs text-fg-3 tabular-nums" role="status">
            {formatI18nTemplate(String(bi("{value0}개 / 전체 {value1}개 종류", "{value0} of {value1} families")), { value0: visibleGroups.length, value1: licenseGroups.length })}
          </p>
          {visibleGroups.length > 0 ? (
            <div className="mt-4 divide-y divide-line border-t border-line">
              {visibleGroups.map((group) => (
                <article
                  key={group.id}
                  id={`license-${group.id}`}
                  aria-labelledby={`license-${group.id}-title`}
                  className="grid scroll-mt-32 gap-3 py-4 first:pt-4 last:pb-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 id={`license-${group.id}-title`} className="m-0 text-base font-bold text-fg">
                      {bi(group.title.ko, group.title.en)}
                    </h3>
                    <span className="shrink-0 text-xs font-bold tabular-nums text-fg-3">{group.examples.length}</span>
                  </div>
                  <div>
                    <span className="block text-xs font-bold tracking-[0.025em] text-fg-3">{bi("예시", "Examples")}</span>
                    <p className="mt-1 text-xs leading-6 text-fg-2">{group.examples.join(" · ")}</p>
                  </div>
                  <div>
                    <span className="block text-xs font-bold tracking-[0.025em] text-fg-3">{bi("기본 의무", "Baseline obligation")}</span>
                    <p className="mt-1 flex items-start gap-2 text-xs leading-6 text-fg-2">
                      <CheckCircle2 size={14} className="mt-1 shrink-0 text-good" aria-hidden="true" />
                      <span>{bi((group.obligation).ko, (group.obligation).en)}</span>
                    </p>
                  </div>
                  <div>
                    <span className="block text-xs font-bold tracking-[0.025em] text-fg-3">{bi("주의", "Caution")}</span>
                    <p className="mt-1 flex items-start gap-2 text-xs leading-6 text-fg-2">
                      <AlertTriangle size={14} className="mt-1 shrink-0 text-accent" aria-hidden="true" />
                      <span>{bi((group.caution).ko, (group.caution).en)}</span>
                    </p>
                  </div>
                </article>
              ))}
            </div>
          ) : null}
          {visibleGroups.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="text-sm font-bold text-fg">{bi("검색과 일치하는 라이선스 종류가 없습니다.", "No license family matches the search.")}</p>
              <p className="mx-auto mt-2 max-w-md text-xs leading-6 text-fg-3">
                {bi("이름 일부만 입력하거나 다른 표기로 찾으면 나올 수 있습니다. 검색을 비우면 전체 종류를 다시 볼 수 있습니다.", "Try part of the name or another spelling. Clear the search to see every family again.")}
              </p>
              <button
                type="button"
                onClick={() => updateQuery("")}
                className="mt-5 inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-sm font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {bi("검색 초기화", "Reset search")}
              </button>
            </div>
          ) : null}
        </EngineeringFold>

        <EngineeringLicenseInventory externalQuery={query} onClearExternalQuery={() => updateQuery("")} />

        <EngineeringFold id="license-roles" titleId="open-source-map-title" title={bi("역할 지도", "Role map")} badge={OPEN_SOURCE_ROLES.length} icon={Boxes} bodyClassName="grid gap-6 lg:grid-cols-3">
          {OPEN_SOURCE_ROLES.map((item) => (
            <article key={item.role.en}>
              <Boxes size={21} className="text-accent" aria-hidden="true" />
              <h3 className="mt-2 text-base font-bold text-fg">{bi((item.role).ko, (item.role).en)}</h3>
              <div className="mt-4 flex flex-wrap gap-2">
                {item.examples.map((example) => (
                  <span key={example} className="rounded-full border border-line bg-panel px-3 py-1.5 font-display text-xs font-bold text-fg-2">
                    {example}
                  </span>
                ))}
              </div>
              <p className="mt-3 text-xs leading-6 text-fg-2">
                {bi((item.boundary).ko, (item.boundary).en)}
              </p>
            </article>
          ))}
        </EngineeringFold>

        <EngineeringFold id="rights-layers" titleId="rights-layers-title" title={bi("권리 계층", "Rights layers")} badge={RIGHTS_LAYERS.length} icon={Layers3} bodyClassName="grid gap-6 md:grid-cols-2">
          {RIGHTS_LAYERS.map((layer, index) => (
            <article key={layer.title.en}>
              <div className="flex items-start gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-2xl border border-accent/25 bg-accent-soft font-display text-xs font-bold text-accent tabular-nums">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div>
                  <h3 className="text-base font-bold text-fg">{bi((layer.title).ko, (layer.title).en)}</h3>
                  <p className="mt-3 text-sm leading-7 text-fg-2">{bi((layer.rule).ko, (layer.rule).en)}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {layer.examples.map((example) => (
                  <span key={example.en} className="rounded-lg bg-raised px-2.5 py-1.5 font-display text-xs font-semibold text-fg-3">
                    {bi(example.ko, example.en)}
                  </span>
                ))}
              </div>
            </article>
          ))}
        </EngineeringFold>

        <EngineeringFold id="license-pipeline" titleId="license-pipeline-title" title={bi("고지와 검토", "Notices and review")} badge={REVIEW_PIPELINE.length} icon={FileCheck2}>
          <div className="grid gap-8 lg:grid-cols-[0.95fr_1.05fr]">
            <div className="space-y-6">
              <ol className="m-0 space-y-3 pl-0">
                {REVIEW_PIPELINE.map((step, index) => (
                  <li key={step.en} className="flex gap-3 text-sm leading-7 text-fg-2">
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft font-display text-xs font-bold text-accent tabular-nums">
                      {index + 1}
                    </span>
                    <span>{bi((step).ko, (step).en)}</span>
                  </li>
                ))}
              </ol>
              <SitePageArt
                kind="rights"
                caption={bi("원고와 사용 권리 확인서를 함께 점검하는 모습 · 브랜드 콘셉트 아트", "Reviewing manuscripts together with their rights notices · Brand concept art")}
              />
            </div>

            <div className="grid content-start gap-7">
              <article>
                <FileText size={21} className="text-accent" aria-hidden="true" />
                <h3 className="mt-2 text-base font-bold text-fg">{translateCurrentStaticSourceText("domains.legal.technology.EngineeringLicensesPage", "en", "THIRD_PARTY_NOTICES.generated.md")}</h3>
                <p className="mt-3 text-sm leading-7 text-fg-2">
                  {bi("빌드 후 배포물에 포함되는 제3자 코드 고지를 생성합니다. 생성 결과가 현재 의존성과 달라지면 자동 검사(audit)가 실패해 고지 누락을 조기에 드러냅니다.", "The build generates third-party code notices for distribution. License audit exposes missing updates when the generated result diverges from current dependencies.")}
                </p>
                <code className="mt-5 block overflow-x-auto rounded-2xl border border-line bg-panel p-4 font-mono text-xs leading-6 text-fg">
                  pnpm audit:licenses{"\n"}pnpm build
                </code>
              </article>

              <article>
                <Scale size={21} className="text-accent" aria-hidden="true" />
                <h3 className="mt-2 text-base font-bold text-fg">
                  {bi("Remotion은 일반적인 자유 이용 허용형(permissive) 패키지로 단정하지 않습니다.", "Remotion is not assumed to be an ordinary permissive package.")}
                </h3>
                <p className="mt-3 text-sm leading-7 text-fg-2">
                  {bi("조직 규모, 제작 방식과 자동 렌더 사용량에 따라 적용 조건이 달라질 수 있으므로 영상 제작 또는 렌더 인프라 변경 시 공식 라이선스 정책을 다시 확인합니다.", "Applicable terms can depend on organization size, production mode and automated rendering volume, so the official policy is rechecked when authoring or render infrastructure changes.")}
                </p>
                <a
                  href="https://www.remotion.dev/docs/licensing"
                  target="_blank"
                  rel="noreferrer"
                  className="mt-5 inline-flex min-h-11 items-center rounded-xl border border-line-strong bg-panel px-4 py-2 text-xs font-bold text-fg-2 hover:border-accent/40 hover:text-accent"
                >
                  {bi("Remotion 공식 라이선스 확인", "Review Remotion licensing")}
                </a>
              </article>

              <article>
                <ShieldCheck size={21} className="text-accent" aria-hidden="true" />
                <h3 className="mt-2 text-base font-bold text-fg">
                  {bi("출시 전 반드시 사람이 확인할 항목", "Human review required before release")}
                </h3>
                <ul className="mt-4 space-y-2 text-sm leading-7 text-fg-2">
                  {[
                    bi("WASM·정적 링크와 소스 공개 의무형(copyleft) 결합 방식", "WASM, static linking and copyleft combination"),
                    bi("상업용 폰트, 이미지, 브러시, 3D, 사운드의 프로젝트별 사용권", "Project-specific rights for commercial fonts, images, brushes, 3D and sound"),
                    bi("AI 모델·API 약관, 입력 권리와 생성 결과의 배포 범위", "AI model/API terms, input rights and generated-output distribution"),
                    bi("외부 서비스의 로고와 브랜딩, 심사, 데이터 보존 조건", "External-service logo, branding, review and data-retention conditions"),
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckCircle2 size={14} className="mt-1.5 shrink-0 text-accent" aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </article>
            </div>
          </div>
        </EngineeringFold>

        <EngineeringFold titleId="license-legal-title" title={bi("법적 유의사항", "Legal notice")} icon={ShieldCheck}>
          <p className="text-xs leading-6 text-fg-2">
            {bi("이 페이지의 예시는 기술 교육용 분류이며 법률 의견이 아닙니다. 실제로 출시할 때는 라이선스 원문과 계약, 배포 국가, 조직 정책에 따라 담당자나 법률 전문가가 검토합니다.", "Examples are engineering education categories, not legal opinions. A real release is reviewed against original license text, contracts, distribution jurisdictions and organizational policy by accountable owners or legal counsel.")}
          </p>
        </EngineeringFold>
      </div>
      </div>
    </EngineeringPageFrame>
  );
}
