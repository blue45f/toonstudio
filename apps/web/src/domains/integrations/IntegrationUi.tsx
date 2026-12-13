import { ArrowRight, CheckCircle2, ChevronDown, CircleAlert, Upload } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";

import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { Container } from "@/shared/components/section";
import { LoadingState } from "@/shared/components/LoadingState";
import type { WorkflowVisual } from "@/shared/components/site-experience/workflow-illustration";
import { SitePageArt } from "@/domains/legal/public/site-page-art";

import {
  formatIntegrationCapability,
  formatProviderStatus,
} from "./integration-platform-copy";
import { categoryKeys, modeKeys, useIntegrationCopy } from "./integration-center-i18n";
import type { IntegrationProviderStatus } from "./integration-platform-types";

const NAVIGATION = [
  ["/settings/integrations", "서비스 연결", "Service connections"],
  ["/automation", "자동화", "Automation"],
  ["/publish", "게시 정보 파일", "Publication details"],
  ["/developers", "개발자", "Developers"],
] as const;

export function IntegrationPage({
  eyebrow,
  title,
  description,
  children,
  wide = true,
  art,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
  wide?: boolean;
  /** 헤더 오른쪽 콘셉트 아트. 페이지 성격에 맞는 페이지만 넘긴다. */
  art?: { kind: WorkflowVisual; caption: string };
}) {
  const location = useLocation();
  const bt = useBilingual("IntegrationPage");
  return (
    <Container size={wide ? "wide" : "prose"} className="py-4 sm:py-7">
      <header className="mb-7" data-site-page-header-size="default">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <p className="eyebrow text-accent">{eyebrow}</p>
            <h1 className="mt-2 text-[length:var(--site-task-heading-size)] font-bold leading-[1.2] tracking-[-0.025em] text-fg">{title}</h1>
            <p className="mt-3 max-w-3xl text-pretty text-sm leading-7 text-fg-2 sm:text-base">
              {description}
            </p>
          </div>
          {art ? (
            <div className="hidden w-full max-w-40 shrink-0 lg:block">
              <SitePageArt kind={art.kind} caption={art.caption} />
            </div>
          ) : null}
        </div>
      </header>
      <details className="mb-4 rounded-xl border border-line bg-panel px-3">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold text-fg-2">{bt("다른 연동 도구", "Other integration tools")}</summary>
      <nav className="grid grid-cols-2 gap-2 pb-3 sm:flex sm:flex-wrap" aria-label={bt("외부 연동", "External integrations")}>
        {NAVIGATION.map(([href, label, english]) => {
          const active = location.pathname === href;
          return (
            <Link
              key={href}
              to={href}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-11 min-w-0 items-center rounded-xl border px-3 py-2 text-sm font-semibold transition [overflow-wrap:anywhere] ${active ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg-2 hover:text-fg"}`}
            >
              {bt(label, english)}
            </Link>
          );
        })}
      </nav>
      </details>
      {children}
    </Container>
  );
}

export function ProviderCard({ provider }: { provider: IntegrationProviderStatus }) {
  const text = useIntegrationCopy();
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const Icon = provider.status === "manual" ? Upload : provider.status === "ready" ? CheckCircle2 : CircleAlert;
  const mode = modeKeys[provider.connectionMode.toLowerCase()];
  const path = provider.existingPath;
  return (
    <article className="integration-service">
      <div className="integration-service-head">
        <span>{text(categoryKeys[provider.category])}</span>
        <h2>{provider.name}</h2>
      </div>
      <p>{provider.summary}</p>
      <span className="integration-service-state" data-state={provider.status}>
        <Icon size={16} aria-hidden /> {formatProviderStatus(provider.status, ko)}
      </span>
      <div className="integration-service-links">
        {path && path.startsWith("/") && !path.startsWith("//") && !path.includes("\\") && (
          <Link to={path}>
            {text("openService")} <span className="sr-only"> ({provider.name})</span>
            <ArrowRight size={15} aria-hidden />
          </Link>
        )}
        <details>
          <summary>
            {text("details")} <span className="sr-only"> ({provider.name})</span>
            <ChevronDown size={16} aria-hidden />
          </summary>
          <div className="integration-service-info">
            <strong>{mode ? text(mode) : provider.connectionMode}</strong>
            <p>{provider.statusReason}</p>
            <ul>
              {provider.capabilities.map((capability) => (
                <li key={capability}>{ko ? formatIntegrationCapability(capability) : capability.replaceAll(".", " ")}</li>
              ))}
            </ul>
          </div>
        </details>
      </div>
    </article>
  );
}

export function IntegrationLoading({ message = "연동 상태를 확인하고 있어요." }: { message?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-line bg-card p-6 text-sm text-fg-2" aria-busy="true">
      <LoadingState variant="pulse" label={message} />
      <span>{message}</span>
    </div>
  );
}

export function IntegrationError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const text = useIntegrationCopy();
  return (
    <div className="rounded-2xl border border-danger/40 bg-danger/5 p-6" role="alert">
      <p className="text-sm text-danger">{message}</p>
      <button type="button" className="mt-4 inline-flex min-h-11 items-center rounded-xl border border-line px-3 py-2 text-sm font-semibold" onClick={onRetry}>
        {text("errorRetry")}
      </button>
    </div>
  );
}
