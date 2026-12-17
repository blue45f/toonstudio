/* eslint-disable react-refresh/only-export-components -- 분리된 서브섹션 컴포넌트와 정적 옵션 상수를 함께 소유한다 */
import {
  Bell,
  Briefcase,
  Check,
  Crown,
  Gauge,
  Globe,
  KeyRound,
  PlugZap,
  Search,
  Wand2,
  ArrowRight,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { settingsRevealGroupForEntry } from "./settings-surface-tiers";

import { SiteLinkCard } from "@/domains/legal/public/site-link-card";
import { AdvancedSection } from "@/shared/components/layout/AdvancedSection";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("SettingsPage", ko, en);

/** 설정 화면 위쪽의 관련 설정 바로가기 — 카드 문법을 한곳에서 맞추기 위한 데이터. */
export const RELATED_SETTINGS: ReadonlyArray<{
  readonly href: string;
  readonly icon: LucideIcon;
  readonly title: readonly [string, string];
  readonly description: readonly [string, string];
}> = [
  {
    href: "/membership",
    icon: Crown,
    title: ["멤버십과 포인트, 용량 정책", "Membership, points & storage"],
    description: ["내 등급의 저장공간·업로드 한도와 활동 포인트 적립 기준 확인", "Review storage, upload limits and activity-point rules for your tier"],
  },
  {
    href: "/membership/usage",
    icon: Gauge,
    title: ["내 사용량 · 멤버십 알림", "My usage & membership notices"],
    description: ["실제 저장공간, 오늘 업로드량, 포인트 적립 잔여량과 한도 경고 확인", "See actual storage, today's uploads, reward limits and quota notices"],
  },
  {
    href: "/settings/ai",
    icon: Wand2,
    title: ["AI 연결과 사용 순서", "AI connections & order"],
    description: ["초보자용 빠른 연결, 자동 무료 AI와 기능별 사용 순서를 한곳에서 관리", "Quick setup, automatic free AI and per-feature order in one place"],
  },
  {
    href: "/settings/api-keys",
    icon: KeyRound,
    title: ["API 키 허브", "API key hub"],
    description: ["AI·Unsplash 키를 한곳에서 마스킹 표시로 안전하게 관리", "Manage AI and Unsplash keys in one place, always masked"],
  },
  {
    href: "/settings/integrations",
    icon: PlugZap,
    title: ["외부 시스템 연동", "External integrations"],
    description: ["저장소, 업무, 알림, 게시, 결제 연결 상태와 권한 확인", "Review storage, work, notification, publishing and payment connections"],
  },
  {
    href: "/settings/notifications",
    icon: Bell,
    title: ["알림 설정", "Notification settings"],
    description: ["알림 종류별 수신 여부와 직군 알림이 함께 적용되는 방식 확인", "Review per-type notification switches and how role notifications combine"],
  },
  {
    href: "/settings/role",
    icon: Briefcase,
    title: ["내 직군 · 작업환경", "My role & workspace"],
    description: ["직군별 빠른 실행 순서, 기본 작업공간, 알림 수준 같은 작업환경 개인화", "Role-based quick actions, default workspace and notification level personalization"],
  },
];

export type SettingsTab = "display" | "region" | "age" | "data" | "account";
export const SETTINGS_TABS: readonly SettingsTab[] = ["display", "region", "age", "data", "account"];
export const SETTINGS_TAB_PREFIX = "settings";

/** 예전 섹션 앵커(공유 링크·다른 화면의 바로가기)를 해당 탭으로 연다. */
export const SETTINGS_HASH_TABS: Readonly<Record<string, SettingsTab>> = {
  "#settings-display": "display",
  "#settings-effects": "display",
  "#settings-scale": "display",
  "#settings-voice": "display",
  "#settings-sound": "display",
  "#settings-wasm64": "display",
  "#settings-ambient": "display",
  "#settings-nextgen": "display",
  "#settings-region": "region",
  "#settings-filters": "region",
  "#settings-age": "age",
  "#settings-data": "data",
  "#settings-history": "data",
  "#settings-account-delete": "account",
  "#account-security": "account",
};

// 단일 선택 컨트롤 — radiogroup 시맨틱 + 방향키 이동(roving tabindex).
export function Choice<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(0, options.findIndex((o) => o.id === value));

  const move = (event: React.KeyboardEvent, index: number) => {
    let next = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % options.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + options.length) % options.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = options.length - 1;
    if (next < 0) return;
    event.preventDefault();
    onChange(options[next].id);
    refs.current[next]?.focus();
  };

  return (
    <div role="radiogroup" aria-label={label} className="settings-choice inline-flex max-w-full flex-wrap rounded-xl border border-line bg-card/40 p-0.5">
      {options.map((o, index) => {
        const checked = value === o.id;
        return (
          <button
            key={o.id}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={index === selectedIndex ? 0 : -1}
            onClick={() => onChange(o.id)}
            onKeyDown={(event) => move(event, index)}
            className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              checked ? "bg-accent text-on-accent" : "text-fg-2 hover:text-fg"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

// 로컬 저장 피드백 토스트 — role="status" 로 스크린리더에 알린다.
export function SavedToast({ visible, message }: { visible: boolean; message: string }) {
  if (!visible) return null;
  return (
    <div className="settings-saved-toast pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
      <p
        role="status"
        className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-panel px-4 py-2 text-sm font-semibold text-fg shadow-lg"
      >
        <Check size={16} className="shrink-0 text-good" aria-hidden />
        {message}
      </p>
    </div>
  );
}

export function Row({
  icon: Icon,
  title,
  desc,
  children,
}: {
  icon: typeof Globe;
  title: string;
  desc: string;
  children: ReactNode;
}) {
  return (
    // 설명과 조작을 한 줄에 두되, 카드 폭이 모자라면 조작을 다음 줄로 내린다(조작이 찌그러지지 않게).
    <div className="settings-row flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-line/60 py-4 last:border-0">
      <div className="flex min-w-0 flex-[1_1_14rem] items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
          <Icon size={16} />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-fg">{title}</p>
          <p className="mt-0.5 text-[0.78rem] leading-relaxed text-fg-2">{desc}</p>
        </div>
      </div>
      <div className="max-w-full shrink-0">{children}</div>
    </div>
  );
}

/**
 * 설정 검색 색인 — 이 화면의 섹션(앵커)과 다른 설정 화면을 한 목록으로 찾는다.
 * 섹션 앵커는 SETTINGS_HASH_TABS와 같은 문자열을 써야 탭 전환+스크롤이 함께 동작한다.
 */
export interface SettingsSearchEntry {
  readonly key: string;
  readonly title: readonly [string, string];
  readonly hint: readonly [string, string];
  readonly keywords: string;
  readonly anchor?: string;
  readonly href?: string;
}

export const SETTINGS_SEARCH_SECTIONS: readonly SettingsSearchEntry[] = [
  { key: "theme", title: ["디자인 테마", "Design theme"], hint: ["화면·음성 탭", "Display & voice tab"], keywords: "테마 다크모드 라이트모드 어두운 밝은 다크 라이트 디자인 색상 theme dark light appearance", anchor: "#settings-display" },
  { key: "effects", title: ["화면 연출", "Motion feel"], hint: ["화면·음성 탭", "Display & voice tab"], keywords: "연출 몰입 집중 애니메이션 vivid calm motion 효과", anchor: "#settings-effects" },
  { key: "scale", title: ["별점 척도", "Rating scale"], hint: ["화면·음성 탭", "Display & voice tab"], keywords: "별점 평점 점수 rating scale star", anchor: "#settings-scale" },
  { key: "sound", title: ["클릭·드로잉 효과음", "Click & drawing sounds"], hint: ["화면·음성 탭", "Display & voice tab"], keywords: "소리 끄기 볼륨 사운드 효과음 펜 음소거 sfx click drawing volume mute audio", anchor: "#settings-sound" },
  { key: "voice", title: ["음성 안내", "Voice guide"], hint: ["화면·음성 탭", "Display & voice tab"], keywords: "음성 나레이션 내레이션 안내 읽기 읽어주기 소리 tts voice narration", anchor: "#settings-voice" },
  { key: "wasm64", title: ["고속 캔버스 가속", "Canvas Acceleration"], hint: ["화면·음성 탭", "Display & voice tab"], keywords: "메모리64 wasm64 webgpu 가속 성능 크롬 엔진 벤치마크 memory64 performance turbo", anchor: "#settings-wasm64" },
  { key: "ambient", title: ["앰비언트 효과", "Ambient effects"], hint: ["화면·음성 탭 · 고급 설정", "Display & voice tab · Advanced"], keywords: "앰비언트 분위기 배경 ambient mood", anchor: "#settings-ambient" },
  { key: "nextgen", title: ["실험 기능", "Experimental features"], hint: ["화면·음성 탭 · 고급 설정", "Display & voice tab · Advanced"], keywords: "실험 베타 미리보기 신기능 lab experimental beta nextgen", anchor: "#settings-nextgen" },
  { key: "region", title: ["지역 · 언어", "Region & language"], hint: ["지역·필터 탭", "Region & filters tab"], keywords: "언어 지역 날짜 시간대 통화 언어팩 language locale region", anchor: "#settings-region" },
  { key: "filters", title: ["필터 기억", "Remember filters"], hint: ["지역·필터 탭", "Region & filters tab"], keywords: "필터 기억 검색 조건 정렬 filter remember", anchor: "#settings-filters" },
  { key: "age", title: ["연령 확인", "Age verification"], hint: ["연령 확인 탭", "Age verification tab"], keywords: "연령 성인 확인 age verify adult", anchor: "#settings-age" },
  { key: "data", title: ["내 데이터, 백업, 초기화", "My data, backup & reset"], hint: ["내 데이터 탭", "My data tab"], keywords: "백업 내보내기 가져오기 기록 서재 복원 다운로드 data backup export import library restore csv json", anchor: "#settings-data" },
  { key: "history", title: ["기록 정리와 초기화", "History cleanup & reset"], hint: ["내 데이터 탭", "My data tab"], keywords: "검색 기록 삭제 최근 본 작품 초기화 지우기 방문 열람 서재 clear history searches recent delete reset", anchor: "#settings-history" },
  { key: "profile", title: ["공개 프로필 편집", "Edit public profile"], hint: ["내 정보", "My account"], keywords: "닉네임 이름 사진 아바타 자기소개 직무 profile avatar name bio photo", href: "/me?tab=profile" },
  { key: "account", title: ["계정 보안 · 연동 계정", "Account security & linked accounts"], hint: ["계정 탭", "Account tab"], keywords: "계정 보안 연동 병합 로그인 account security linked merge", anchor: "#account-security" },
  { key: "deletion", title: ["계정 탈퇴 안내", "Account deletion information"], hint: ["계정 탭", "Account tab"], keywords: "회원 탈퇴 계정 삭제 해지 account closure remove delete", anchor: "#settings-account-delete" },
  { key: "web-plan", title: ["웹 구독과 API 요금 안내", "Web subscriptions and API pricing"], hint: ["외부 연동", "Integrations"], keywords: "웹 구독 요금제 AI 요금 비용 차이 usage billing plan subscription web api fees", href: "/settings/integrations?view=guide" },
];

export const RELATED_SEARCH_KEYWORDS: Readonly<Record<string, string>> = {
  "/membership": "멤버십 요금제 구독 플랜 membership plan billing",
  "/membership/usage": "사용량 한도 크레딧 usage limits quota",
  "/settings/ai": "AI 모델 제공자 생성 ai model provider",
  "/settings/api-keys": "API 키 발급 api key token",
  "/settings/integrations": "연동 통합 외부 integration connect",
  "/settings/notifications": "알림 푸시 수신 끄기 켜기 종 notification alerts bell",
  "/settings/role": "직군 직업 역할 작업환경 개인화 알림 수준 role job workspace personalization",
};

function settingsText(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{Z}\s]+/gu, " ").trim();
}

const SETTINGS_QUERY_STOPWORDS = new Set([
  "바꾸기", "변경", "설정", "켜기", "끄기", "하기", "어디", "어떻게",
  "change", "setting", "settings", "turn", "on", "off",
]);

export function matchesSettingsQuery(entry: SettingsSearchEntry, query: string): boolean {
  const text = settingsText(`${entry.title[0]} ${entry.title[1]} ${entry.keywords}`);
  const compact = text.replaceAll(" ", "");
  const allWords = settingsText(query).split(" ").filter(Boolean);
  const words = allWords.filter((word) => !SETTINGS_QUERY_STOPWORDS.has(word));
  const effective = words.length > 0 ? words : allWords;
  return effective.length > 0 && effective.every((word) => text.includes(word) || compact.includes(word));
}

function settingsMatchRank(entry: SettingsSearchEntry, query: string): number {
  const phrase = settingsText(query).replaceAll(" ", "");
  const titles = entry.title.map((title) => settingsText(title).replaceAll(" ", ""));
  if (titles.some((title) => title === phrase)) return 0;
  if (titles.some((title) => title.startsWith(phrase))) return 1;
  if (titles.some((title) => title.includes(phrase))) return 2;
  return 3;
}

export function SettingsSearchAndRelatedPanel({
  settingsQuery: controlledQuery,
  setSettingsQuery: setControlledQuery,
  searchResults: controlledResults,
  advancedOpen,
  toggleAdvancedGroup,
  openAnchor,
}: {
  readonly settingsQuery?: string;
  readonly setSettingsQuery?: (next: string) => void;
  readonly searchResults?: readonly SettingsSearchEntry[];
  readonly advancedOpen: readonly string[];
  readonly toggleAdvancedGroup: (groupId: string) => void;
  readonly openAnchor: (anchor: string) => void;
}) {
  const [internalQuery, setInternalQuery] = useState("");
  const settingsQuery = controlledQuery ?? internalQuery;
  const setSettingsQuery = setControlledQuery ?? setInternalQuery;
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const composing = useRef(false);
  const computedResults = useMemo<readonly SettingsSearchEntry[]>(() => {
    const query = settingsQuery.trim();
    if (!query) return [];
    const pageEntries: SettingsSearchEntry[] = RELATED_SETTINGS.map((item) => ({
      key: `page:${item.href}`,
      title: item.title,
      hint: ["다른 설정 화면", "Other settings page"],
      keywords: RELATED_SEARCH_KEYWORDS[item.href] ?? "",
      href: item.href,
    }));
    return [...SETTINGS_SEARCH_SECTIONS, ...pageEntries]
      .filter((entry) => matchesSettingsQuery(entry, query))
      .sort((a, b) => settingsMatchRank(a, query) - settingsMatchRank(b, query));
  }, [settingsQuery]);
  const searchResults = controlledResults ?? computedResults;
  const searching = Boolean(settingsQuery.trim());
  const clearQuery = () => {
    setSettingsQuery("");
    inputRef.current?.focus({ preventScroll: true });
  };
  const openSection = (entry: SettingsSearchEntry) => {
    const revealGroup = settingsRevealGroupForEntry(entry.key);
    if (revealGroup && !advancedOpen.includes(revealGroup)) toggleAdvancedGroup(revealGroup);
    if (entry.anchor) openAnchor(entry.anchor);
    setSettingsQuery("");
  };
  const onSearchKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === "Escape" && settingsQuery.length) {
      event.preventDefault();
      event.stopPropagation();
      clearQuery();
      return;
    }
    const links = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-settings-hit]") ?? []);
    if (!links.length) return;
    const fromField = event.target === inputRef.current;
    if (fromField && event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) links[0]?.click();
      return;
    }
    const index = event.target instanceof HTMLElement ? links.indexOf(event.target) : -1;
    if (!fromField && index < 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = event.key === "ArrowDown" ? index + 1 : fromField ? links.length - 1 : index - 1;
      (links[next] ?? inputRef.current)?.focus();
    } else if (!fromField && (event.key === "Home" || event.key === "End")) {
      event.preventDefault();
      links[event.key === "Home" ? 0 : links.length - 1]?.focus();
    }
  };

  return (
    <>
      <div className="settings-finder">
        <label htmlFor="settings-search" className="sr-only">{bi("설정 검색", "Search settings")}</label>
        <div className="settings-finder-field">
          <Search size={18} aria-hidden="true" />
          <input
            ref={inputRef}
            id="settings-search"
            type="search"
            autoComplete="off"
            enterKeyHint="search"
            value={settingsQuery}
            aria-describedby="settings-search-help"
            aria-controls={searching && searchResults.length ? "settings-search-results" : undefined}
            onChange={(event) => setSettingsQuery(event.target.value)}
            onCompositionStart={() => { composing.current = true; }}
            onCompositionEnd={() => { composing.current = false; }}
            onKeyDown={onSearchKey}
            placeholder={bi("설정 검색 · 알림, 테마, 백업", "Search settings, alerts, theme, backups")}
          />
          {settingsQuery.length > 0 && (
            <button type="button" aria-label={bi("설정 검색어 지우기", "Clear settings search")}
              className="min-h-12 min-w-12" onClick={clearQuery}>
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </div>
        <span className="sr-only" id="settings-search-help">
          {bi("위아래 방향키로 결과를 고르고 Enter로 이동해요. Esc로 검색어를 지워요.",
            "Choose a result with the arrow keys, press Enter to open it or Escape to clear.")}
        </span>
        <p aria-live="polite" aria-atomic="true" className={searching ? "settings-finder-count" : "sr-only"}>
          {searching ? searchResults.length
            ? bi(`검색 결과 ${searchResults.length}개`, `Results: ${searchResults.length}`)
            : bi("찾는 설정이 없어요. 다른 단어로 검색해 보세요.", "No matching settings. Try another word.")
            : null}
        </p>
        {searching && searchResults.length > 0 && (
          <ul ref={listRef} id="settings-search-results" aria-label={bi("설정 검색 결과", "Settings search results")}>
            {searchResults.map((entry) => {
              const body = <>
                <span>{bi(...entry.title)}</span>
                <span>{bi(...entry.hint)}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </>;
              return (
                <li key={entry.key}>
                  {entry.href ? (
                    <Link to={entry.href} data-settings-hit={entry.key} onKeyDown={onSearchKey}>{body}</Link>
                  ) : (
                    <button type="button" data-settings-hit={entry.key} onKeyDown={onSearchKey}
                      onClick={() => openSection(entry)}>{body}</button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {!searching && (
        <nav className="settings-fast-links" aria-label={bi("자주 찾는 설정", "Common settings")}>
          <Link to="/me?tab=profile">{bi("프로필 편집", "Edit profile")}</Link>
          <Link to="/settings/ai">{bi("AI 연결", "AI connections")}</Link>
          <Link to="/settings/notifications">{bi("알림", "Notifications")}</Link>
          <Link to="/settings/role">{bi("작업환경", "Workspace")}</Link>
        </nav>
      )}
      {/* 다른 설정 화면(멤버십·AI·API 키·연동·알림·직군)은 고급 구역(AdvancedSection panel 프리셋)으로
          접어 두어 이 화면의 설정 탭이 첫 화면에 보이게 한다. keepMounted라 접힌 상태에서도
          링크가 DOM에 남아 검색·안내 동선이 그대로 이어진다. */}
      <AdvancedSection
        preset="panel"
        keepMounted
        data-related-settings=""
        className="settings-related"
        title={
          <>
            {bi("다른 설정 화면", "More settings pages")}
            <span aria-hidden="true" className="settings-related-count">{String(RELATED_SETTINGS.length).padStart(2, "0")}</span>
          </>
        }
        description={bi(
          "멤버십 · 사용량 · API 키 · 외부 연동",
          "Membership, usage, API keys and integrations",
        )}
      >
        <nav aria-label={bi("관련 설정", "Related settings")} className="grid gap-2 border-t border-line p-3 sm:grid-cols-2">
          {RELATED_SETTINGS.map((item) => (
            <SiteLinkCard
              key={item.href}
              layout="compact"
              href={item.href}
              icon={item.icon}
              title={bi(...item.title)}
              description={bi(...item.description)}
            />
          ))}
        </nav>
      </AdvancedSection>
    </>
  );
}

// 하이드레이션 직후 1회 초기화(localStorage 선호값 반영). effect 의존성 가드.
export function useStateOnceHydrated(hydrated: boolean, fn: () => void) {
  const done = useRef(false);
  useEffect(() => {
    if (hydrated && !done.current) {
      done.current = true;
      fn();
    }
  }, [hydrated, fn]);
}
