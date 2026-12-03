import { KeyRound, RefreshCw, Search, SearchX, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { TaskScreenNavigation } from "@/shared/components/task-screen-navigation";
import { useTaskScreen } from "@/shared/components/use-task-screen";
import { useI18n } from "@/shared/lib/i18n";

import {
  IntegrationError,
  IntegrationLoading,
  IntegrationPage,
  ProviderCard,
} from "./IntegrationUi";
import { INTEGRATION_CATEGORY_LABELS } from "./integration-platform-copy";
import { IntegrationRuntimeWorkbench } from "./IntegrationRuntimeWorkbench";
import { IpfsContentAddressPanel } from "./IpfsContentAddressPanel";
import type {
  IntegrationCategory,
  IntegrationProviderStatusKind,
} from "./integration-platform-types";
import { useIntegrationCatalog } from "./use-integration-catalog";

const ALL = "all" as const;
type CategoryFilter = IntegrationCategory | typeof ALL;
type StatusFilter = IntegrationProviderStatusKind | typeof ALL;

export function IntegrationCenterPage() {
  const lang = useI18n((state) => state.lang);
  const ko = lang.startsWith("ko");
  const { activeScreen } = useTaskScreen({ ids: ["providers", "runtime", "content", "guide"], defaultScreen: "providers" });
  const { catalog, error, loading, refresh } = useIntegrationCatalog();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryFilter>(ALL);
  const [status, setStatus] = useState<StatusFilter>(ALL);

  const visibleProviders = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return (catalog?.providers ?? []).filter((provider) => {
      if (category !== ALL && provider.category !== category) return false;
      if (status !== ALL && provider.status !== status) return false;
      if (!normalized) return true;
      return [provider.name, provider.summary, provider.id, ...provider.capabilities]
        .join(" ")
        .toLocaleLowerCase()
        .includes(normalized);
    });
  }, [catalog, category, query, status]);

  const counters = useMemo(() => {
    const providers = catalog?.providers ?? [];
    return {
      total: providers.length,
      ready: providers.filter((provider) => provider.status === "ready").length,
      manual: providers.filter((provider) => provider.status === "manual").length,
      pending: providers.filter((provider) => !provider.executable).length,
    };
  }, [catalog]);

  return (
    <IntegrationPage
      eyebrow={ko ? "설정 · 외부 시스템" : "Settings · external systems"}
      title={ko ? "통합 연동 센터" : "Integration center"}
      description={ko
        ? "저장소, 업무, 커뮤니케이션, 제작, 게시, 권리, 결제 공급자를 한곳에서 확인해요. 계정만 연결된 상태와 실제로 실행할 수 있는 상태를 나눠서 보여 줘요."
        : "Review storage, work, communication, creation, publishing, trust and commerce providers in one place. Connected and executable states stay distinct."}
      art={{ kind: "collaborate", caption: ko ? "에디터·로컬 모델 연동 아틀리에 일러스트" : "Editor and local model integration illustration" }}
    >
      <TaskScreenNavigation label={ko ? "연동 작업 선택" : "Integration tasks"} activeScreen={activeScreen} defaultScreen="providers" items={[
        { id: "providers", label: ko ? "서비스 찾기" : "Find a service" },
        { id: "runtime", label: ko ? "실행 상태" : "Runtime" },
        { id: "content", label: ko ? "콘텐츠 주소" : "Content addresses" },
        { id: "guide", label: ko ? "연결 안내" : "Connection guide" },
      ]} />
      <div hidden={activeScreen !== "guide"}>
      <Link
        to="/settings/api-keys"
        className="mb-6 flex items-center justify-between gap-4 rounded-2xl border border-accent/30 bg-gradient-to-br from-accent-soft via-panel to-raised p-5 transition-colors hover:border-accent/60"
      >
        <span className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent text-on-accent">
            <KeyRound size={20} aria-hidden />
          </span>
          <span>
            <span className="block font-bold text-fg">
              {ko ? "API 키 허브: 내 키를 한곳에서 관리" : "API key hub — manage my keys in one place"}
            </span>
            <span className="mt-1 block text-sm text-fg-2">
              {ko
                ? "키는 일부만 표시돼요. 연결 상태를 확인하고 필요한 서비스만 연결하세요."
                : "Keys are partially hidden. Review connection status and connect the services you need."}
            </span>
          </span>
        </span>
        <span className="shrink-0 rounded-xl bg-accent px-4 py-2 text-sm font-bold text-on-accent">
          {ko ? "열기" : "Open"}
        </span>
      </Link>
      <section className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label={ko ? "연동 상태 요약" : "Integration summary"}>
        {[
          [ko ? "전체 공급자" : "Providers", counters.total],
          [ko ? "즉시 사용 가능" : "Ready", counters.ready],
          [ko ? "수동 완주" : "Manual handoff", counters.manual],
          [ko ? "설정·승인 대기" : "Pending", counters.pending],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-2xl border border-line bg-card p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-fg-3">{label}</p>
            <p className="mt-2 text-3xl font-bold text-fg">{value}</p>
          </div>
        ))}
      </section>

      <section className="mb-6 rounded-2xl border border-line bg-panel/50 p-4">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
            <ShieldCheck size={18} aria-hidden />
          </span>
          <div>
            <h2 className="font-bold text-fg">{ko ? "안전한 연동 원칙" : "Safe integration policy"}</h2>
            <p className="mt-1 text-sm leading-6 text-fg-2">
              {ko
                ? "공식 OAuth·API·서명 Webhook만 사용하고, 외부 서비스 비밀번호 저장과 비공식 브라우저 자동화는 제공하지 않아요. 키가 없거나 승인이 끝나지 않은 공급자는 실행하지 않아요."
                : "Only official OAuth, APIs and signed webhooks are used. Password storage and unofficial browser automation are excluded, and inactive providers never execute."}
            </p>
          </div>
        </div>
      </section>
      </div>
      <div hidden={activeScreen !== "providers"}>
      <section className="mb-7 grid gap-3 rounded-2xl border border-line bg-card p-4 lg:grid-cols-[1fr_14rem_14rem_auto]">
        <label className="relative block">
          <span className="sr-only">{ko ? "연동 검색" : "Search integrations"}</span>
          <Search className="pointer-events-none absolute left-3 top-3 text-fg-3" size={17} aria-hidden />
          <input
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder={ko ? "이름·기능·공급자 검색" : "Search name or capability"}
            className="min-h-11 w-full rounded-xl border border-line bg-canvas pl-10 pr-3 text-base text-fg"
          />
        </label>
        <select
          value={category}
          onChange={(event) => setCategory(event.currentTarget.value as CategoryFilter)}
          className="min-h-11 rounded-xl border border-line bg-canvas px-3 text-sm text-fg"
          aria-label={ko ? "분류" : "Category"}
        >
          <option value={ALL}>{ko ? "모든 분류" : "All categories"}</option>
          {catalog?.categories.map((item) => (
            <option key={item} value={item}>{INTEGRATION_CATEGORY_LABELS[item]}</option>
          ))}
        </select>
        <select
          value={status}
          onChange={(event) => setStatus(event.currentTarget.value as StatusFilter)}
          className="min-h-11 rounded-xl border border-line bg-canvas px-3 text-sm text-fg"
          aria-label={ko ? "상태" : "Status"}
        >
          <option value={ALL}>{ko ? "모든 상태" : "All states"}</option>
          <option value="ready">{ko ? "사용 가능" : "Ready"}</option>
          <option value="manual">{ko ? "수동 완주" : "Manual"}</option>
          <option value="configuration-required">{ko ? "설정 필요" : "Configuration required"}</option>
          <option value="approval-required">{ko ? "승인 필요" : "Approval required"}</option>
        </select>
        <button
          type="button"
          onClick={refresh}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 text-sm font-semibold text-fg-2 hover:text-fg"
        >
          <RefreshCw size={16} aria-hidden /> {ko ? "새로고침" : "Refresh"}
        </button>
      </section>

      {loading ? <IntegrationLoading /> : null}
      {error ? <IntegrationError message={error} onRetry={refresh} /> : null}
      {catalog && visibleProviders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-card px-6 py-12 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-full bg-raised text-fg-3">
            <SearchX size={22} aria-hidden />
          </span>
          <p className="mt-4 text-base font-bold text-fg">
            {ko ? "조건에 맞는 연동이 없어요." : "No integrations match the filters."}
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-fg-2">
            {ko
              ? "검색어와 분류·상태 필터를 초기화하면 전체 연동을 볼 수 있어요."
              : "Clear the search and the category/status filters to see every integration."}
          </p>
          <button
            type="button"
            onClick={() => { setQuery(""); setCategory(ALL); setStatus(ALL); }}
            className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-accent px-5 text-sm font-bold text-on-accent"
          >
            {ko ? "필터 초기화" : "Reset filters"}
          </button>
        </div>
      ) : null}
      {catalog && visibleProviders.length > 0 ? (
        <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label={ko ? "외부 연동 목록" : "External integrations"}>
          {visibleProviders.map((provider) => (
            <ProviderCard key={provider.id} provider={provider} />
          ))}
        </section>
      ) : null}

      </div>
      <section hidden={activeScreen !== "runtime"} aria-label={ko ? "연동 실행 상태" : "Integration runtime"}><IntegrationRuntimeWorkbench /></section>
      <section hidden={activeScreen !== "content"} aria-label={ko ? "콘텐츠 주소 도구" : "Content address tools"}><IpfsContentAddressPanel /></section>
    </IntegrationPage>
  );
}
