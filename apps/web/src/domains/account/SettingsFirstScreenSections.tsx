import { ArrowRight, Bell, Briefcase, ChevronDown, ShieldCheck, Wand2 } from "lucide-react";
import { Link } from "react-router-dom";

import { RELATED_SETTINGS } from "./SettingsPageSubSections";

import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import {
  setStudioUiExperienceLevel,
  useStudioUiExperienceLevel,
  type StudioUiExperienceLevel,
} from "@/shared/lib/studio-ui-experience-level";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("SettingsPage", ko, en);

const CREATOR_QUICK_SETTINGS = [
  {
    to: "/settings/notifications",
    icon: Bell,
    ko: "알림",
    en: "Alerts",
    descKo: "댓글·협업·검수 소식만 골라 받아요",
    descEn: "Pick comment, collab, and review alerts",
  },
  {
    to: "/settings/ai",
    icon: Wand2,
    ko: "AI 연결",
    en: "AI",
    descKo: "OpenRouter 키 · ZDR · 동의 전 차단",
    descEn: "OpenRouter BYOK · ZDR, consent-gated",
  },
  {
    to: "/settings/role",
    icon: Briefcase,
    ko: "내 직군·작업환경",
    en: "Role & workspace",
    descKo: "맡은 공정에 맞춰 기본 배치를 골라요",
    descEn: "Match layout to your role and stage",
  },
] as const;

const DISCLOSURE_SUMMARY_CLASS =
  "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-1 py-2 text-sm font-semibold text-fg transition-[color] duration-150 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] [&::-webkit-details-marker]:hidden";

const DENSITY_OPTIONS: readonly {
  readonly id: StudioUiExperienceLevel;
  readonly ko: string;
  readonly en: string;
}[] = [
  { id: "simple", ko: "간편", en: "Simple" },
  { id: "expert", ko: "전문가", en: "Expert" },
];

/** 전 페이지 표시 밀도 단일 스위치 + 3개 핵심 설정 카드(settings-creator-quick-links 계약 유지). */
export function SettingsQuickCards() {
  const { level, isExpert } = useStudioUiExperienceLevel();
  return (
    <div className="mb-4 space-y-3 [word-break:keep-all]" data-ui-experience={level}>
      <section
        aria-label={bi("전 페이지 표시 밀도", "Display density across pages")}
        data-testid="settings-ui-experience-section"
        className="flex flex-col gap-3 rounded-2xl border border-line bg-card px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0 space-y-1">
          <p className="m-0 text-sm font-semibold text-fg">
            {bi("표시 밀도", "Display density")}
          </p>
          <p className="m-0 text-xs leading-relaxed text-fg-2">
            {isExpert
              ? bi(
                  "보조 메타와 고급 도구 구역까지 바로 펼쳐서 보여 줘요. 권리·요금·AI 안전 고지는 항상 유지돼요.",
                  "Expands secondary metadata and advanced tool sections. Rights, pricing, and AI safety notices stay visible.",
                )
              : bi(
                  "핵심 항목만 먼저 보여 줘요. 권리·요금·AI 안전 고지는 두 모드 모두 유지돼요.",
                  "Shows essential items first. Rights, pricing, and AI safety notices stay visible in both modes.",
                )}
          </p>
        </div>
        <div
          role="group"
          aria-label={bi("표시 밀도 선택", "Choose display density")}
          data-testid="settings-ui-experience-toggle"
          className="inline-flex shrink-0 items-center gap-1 self-start rounded-xl bg-raised p-1 sm:self-center"
        >
          {DENSITY_OPTIONS.map((option) => {
            const active = level === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                data-testid={`settings-ui-experience-${option.id}`}
                onClick={() => setStudioUiExperienceLevel(option.id)}
                className={`inline-flex min-h-11 min-w-20 items-center justify-center rounded-lg px-4 text-sm font-semibold transition-[background-color,color,transform] duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] ${
                  active
                    ? "bg-accent text-on-accent"
                    : "bg-transparent text-fg hover:bg-card"
                }`}
              >
                {bi(option.ko, option.en)}
              </button>
            );
          })}
        </div>
      </section>

      <nav
        aria-label={bi("자주 쓰는 창작 설정 바로가기", "Quick creator settings")}
        data-testid="settings-creator-quick-links"
        className="[word-break:keep-all]"
      >
        <p className="mb-2 text-xs font-semibold text-fg-2 [word-break:keep-all]">
          {bi("자주 쓰는 창작 설정 바로가기", "Quick creator settings")}
        </p>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {CREATOR_QUICK_SETTINGS.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className="flex min-h-11 flex-col justify-between gap-1 rounded-2xl border border-line bg-card px-4 py-3 text-fg no-underline transition-[border-color,transform] duration-150 hover:-translate-y-0.5 hover:border-accent active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
              >
                <span className="flex items-center justify-between gap-2 text-sm font-semibold text-fg">
                  <span className="inline-flex items-center gap-1.5">
                    <Icon size={15} aria-hidden="true" className="shrink-0 text-accent" />
                    <span>{bi(item.ko, item.en)}</span>
                  </span>
                  <ArrowRight size={14} aria-hidden="true" className="shrink-0 text-fg-2" />
                </span>
                <span className="text-xs leading-relaxed text-fg-2">
                  {bi(item.descKo, item.descEn)}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

/** OpenRouter BYOK fail-closed 개인정보 보호 고지 및 관련 설정 화면 접힘 영역. */
export function SettingsAiPrivacyDisclosure() {
  return (
    <details
      data-testid="settings-ai-privacy-disclosure"
      className="group mt-5 border-t border-line pt-2 [word-break:keep-all]"
    >
      <summary className={DISCLOSURE_SUMMARY_CLASS}>
        <span className="inline-flex items-center gap-2">
          <ShieldCheck size={15} aria-hidden="true" className="shrink-0 text-accent" />
          <span>{bi("AI 연결 · OpenRouter 개인정보 보호 원칙", "AI & OpenRouter privacy guardrails")}</span>
        </span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="space-y-3 pb-3 pt-2 text-xs leading-relaxed text-fg-2">
        <p className="m-0">
          {bi(
            "OpenRouter 개인 키(BYOK)는 ZDR·학습 거부(data_collection: deny)·저장 안 함(store: false)·자동 우회 차단(allow_fallbacks: false) 원칙을 지키며, 직접 확인·동의하기 전에는 외부로 보내지 않아요.",
            "OpenRouter BYOK stays fail-closed with ZDR, data_collection: deny, store: false, and allow_fallbacks: false. Nothing is sent before manual user confirmation.",
          )}
        </p>
        <p className="m-0">
          {bi(
            "베타 기간에는 실결제 없이 무료(₩0)로 기본 스튜디오를 쓸 수 있어요. 외부 AI 키 연결은 원할 때만 직접 켜세요.",
            "Core studio features remain ₩0 during beta with no checkout, and external AI keys stay strictly opt-in.",
          )}
        </p>
        <Link
          to="/settings/ai"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised px-3.5 text-xs font-semibold text-fg no-underline transition-[background-color,color,transform] duration-150 hover:bg-accent-soft hover:text-accent active:scale-[0.98] motion-reduce:transition-none [word-break:keep-all]"
        >
          <span>{bi("AI 연결 설정으로 이동", "Open AI connection settings")}</span>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
    </details>
  );
}

/** 나머지 계정·연동·멤버십 설정 링크는 하단 접힌 단일 깊이 <details>에 둔다. */
export function SettingsRelatedLinksDisclosure() {
  return (
    <details
      data-testid="settings-related-links-disclosure"
      className="group mt-6 border-t border-line pt-2 [word-break:keep-all]"
    >
      <summary className={DISCLOSURE_SUMMARY_CLASS}>
        <span className="inline-flex items-center gap-2">
          <span>{bi("더 많은 설정 화면", "More settings pages")}</span>
          <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">
            {RELATED_SETTINGS.length}
          </span>
        </span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="flex flex-wrap gap-2 pb-3 pt-2">
        {RELATED_SETTINGS.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              to={item.href}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised px-3.5 text-xs font-semibold text-fg no-underline transition-[background-color,color,transform] duration-150 hover:bg-accent-soft hover:text-accent active:scale-[0.98] motion-reduce:transition-none [word-break:keep-all]"
            >
              <Icon size={14} aria-hidden="true" className="shrink-0 text-accent" />
              <span>{bi(...item.label)}</span>
            </Link>
          );
        })}
      </div>
    </details>
  );
}
