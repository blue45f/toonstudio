import { ArrowRight, CheckCircle2, ChevronDown, CircleAlert, Upload } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { useI18n } from "@/shared/lib/i18n";
import { Container } from "@/shared/components/section";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { LoadingState } from "@/shared/components/LoadingState";
import type { WorkflowVisual } from "@/shared/components/site-experience/workflow-illustration";
import { SitePageArt } from "@/domains/legal/public/site-page-art";

import {
  formatIntegrationCapability,
  formatProviderStatus,
} from "./integration-platform-copy";
import { IntegrationSceneHead, type IntegrationSceneHeadProps } from "./IntegrationSceneHead";
import { categoryKeys, modeKeys, useIntegrationCopy } from "./integration-center-i18n";
import type { IntegrationProviderStatus } from "./integration-platform-types";

export function IntegrationPage({
  description, children, wide = true, art, ...head
}: Omit<IntegrationSceneHeadProps, "children"> & {
  /** 이 화면이 하는 일. 그림 귀퉁이의 소개 단추 안에 들어간다. */
  readonly description: string;
  readonly children: ReactNode;
  readonly wide?: boolean;
  /** 소개 칸에 함께 넣는 콘셉트 그림. */
  readonly art?: { kind: WorkflowVisual; caption: string };
}) {
  return (
    <Container size={wide ? "wide" : "prose"} className="py-4 sm:py-7">
      <IntegrationSceneHead {...head} />
      <PageExtra>
        <p>{description}</p>
        {art ? <SitePageArt kind={art.kind} caption={art.caption} /> : null}
      </PageExtra>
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
