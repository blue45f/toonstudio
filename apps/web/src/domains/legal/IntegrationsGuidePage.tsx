import {
  ArrowRight,
  Blocks,
  Boxes,
  Check,
  Copy,
  Cpu,
  FileCheck2,
  Plug,
  ShieldCheck,
  Terminal,
  Watch,
} from "lucide-react";
import { useCallback, useId, useState, type KeyboardEvent } from "react";

import { PageShell } from "@/shared/components/layout/PageShell";
import { PageMotionExplainerBanner } from "@/shared/components/PageMotionExplainerBanner";
import { useI18n } from "@/shared/lib/i18n";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

import {
  AGENT_SKILL_SNIPPET,
  CLI_QUICKSTART_SNIPPET,
  HOME_GPU_OFFLOAD_STEPS,
  INTEGRATION_GUIDE_TABS,
  INTEGRATION_HERO_KPIS,
  INTEGRATION_RELATED_LINKS,
  MCP_3D_BRIDGE_STEPS,
  MCP_CLIENT_SNIPPETS,
  OLLAMA_LOCAL_AI_SNIPPET,
  PLUGIN_FORMAT_SPECS,
  RIGHTS_BOM_SAMPLE_SNIPPET,
  type BilingualCopy,
  type IntegrationGuideTabId,
  type IntegrationMaturity,
  type IntegrationSnippet,
  type McpClientSnippetId,
} from "./integrations-guide-data";
import { IntegrationsTopologyDiagram } from "./IntegrationsTopologyDiagram";
import "./integrations-guide.css";

function MaturityBadge({ maturity, ko }: { readonly maturity: IntegrationMaturity; readonly ko: boolean }) {
  const label = maturity === "current"
    ? (ko ? "현재 지원" : "Live now")
    : (ko ? "베타 확장 예정" : "Beta target");
  return (
    <span className="ig-badge" data-maturity={maturity}>
      {label}
    </span>
  );
}

interface CopyableSnippetCardProps {
  readonly snippet: IntegrationSnippet;
  readonly ko: boolean;
  readonly copiedId: string | null;
  readonly onCopy: (id: string, text: string) => void;
}

function CopyableSnippetCard({ snippet, ko, copiedId, onCopy }: CopyableSnippetCardProps) {
  const copied = copiedId === snippet.id;
  const pick = (text: BilingualCopy) => (ko ? text.ko : text.en);
  return (
    <div className="ig-code-box">
      <div className="ig-code-header">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-semibold text-fg-2 [word-break:normal]">
            {pick(snippet.fileHint)}
          </span>
          <MaturityBadge maturity={snippet.maturity} ko={ko} />
        </div>
        <button
          type="button"
          className="ig-copy-btn"
          data-copied={copied ? "true" : "false"}
          data-testid={`copy-snippet-${snippet.id}`}
          onClick={() => onCopy(snippet.id, snippet.code)}
        >
          {copied ? (
            <Check size={15} strokeWidth={2} aria-hidden="true" />
          ) : (
            <Copy size={15} strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>{copied ? (ko ? "복사됨" : "Copied") : (ko ? "복사" : "Copy")}</span>
        </button>
      </div>
      <pre className="ig-code-pre font-mono">
        <code>{snippet.code}</code>
      </pre>
      <p className="border-t border-line/70 bg-card px-4 py-2.5 text-xs leading-5 text-fg-2">
        {pick(snippet.note)}
      </p>
    </div>
  );
}

export function IntegrationsGuidePage() {
  const lang = useI18n((state) => state.lang);
  const ko = lang !== "en";
  const pick = (copy: BilingualCopy) => (ko ? copy.ko : copy.en);

  const [activeTab, setActiveTab] = useState<IntegrationGuideTabId>("mcp");
  const [activeMcpClient, setActiveMcpClient] = useState<McpClientSnippetId>("claude-desktop");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const tabBaseId = useId();

  useDocumentTitle(
    ko
      ? "MCP · CLI · 스킬 · 로컬 GPU 연동 안내 — ToonStudio"
      : "MCP, CLI, Skills & Local GPU Integrations — ToonStudio",
  );
  useMetaDescription(
    ko
      ? "Claude Desktop·Cursor·Antigravity MCP 연동, 공식 toonstudio-creator 에이전트 스킬, CLI, 내 PC 유휴 GPU·Ollama 로컬 AI, 스마트워치·보조 기기, PSD·CLIP·GLB·VRM 규격을 안내합니다."
      : "Connect Claude Desktop, Cursor and Antigravity via MCP, install toonstudio-creator Agent Skills, run local CLI and Ollama GPU workflows, pair devices/watch, and inspect file roundtrip specs.",
  );

  const handleCopy = useCallback((id: string, text: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedId(id);
  }, []);

  const handleTabKeyDown = useCallback((event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = INTEGRATION_GUIDE_TABS.length;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % count;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + count) % count;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = count - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const target = INTEGRATION_GUIDE_TABS[nextIndex];
    if (!target) return;
    setActiveTab(target.id);
    const el = document.getElementById(`${tabBaseId}-tab-${target.id}`);
    el?.focus();
  }, [tabBaseId]);

  const activeSnippet =
    MCP_CLIENT_SNIPPETS.find((item) => item.clientId === activeMcpClient) ?? MCP_CLIENT_SNIPPETS[0];

  return (
    <PageShell surfaceKind="explanation" className="ig-page space-y-8 pb-16">
      {/* Hero */}
      <header className="ig-hero space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="ig-badge" data-maturity="current">
            <Plug size={13} strokeWidth={1.9} aria-hidden="true" />
            {ko ? "현재 로컬 STDIO MCP · 스킬 · CLI · Ollama · 파일 왕복 지원" : "Local STDIO MCP, Agent Skill, CLI, Ollama & roundtrip live"}
          </span>
          <span className="ig-badge" data-maturity="beta">
            {ko ? "글로벌 npx · 원격 클라우드 MCP · P2P 홈 GPU 베타 확장 예정" : "Global npx, cloud MCP & P2P home GPU upcoming beta"}
          </span>
        </div>

        <div className="max-w-3xl space-y-3">
          <h1 className="font-display text-2xl font-black tracking-tight text-fg [text-wrap:balance] sm:text-4xl">
            {ko
              ? "MCP · CLI · 스킬 · 로컬 GPU 연동 안내"
              : "MCP, CLI, Skills & Local GPU Integrations"}
          </h1>
          <p className="text-sm leading-7 text-fg-2 sm:text-base">
            {ko
              ? "AI 에이전트(Claude Desktop·Cursor·Antigravity) MCP 설정과 공식 에이전트 스킬(toonstudio-creator), 로컬 CLI, 내 PC 남는 GPU·Ollama ₩0 로컬 AI, 스마트워치·보조 기기 페어링, PSD·CLIP·GLB·VRM 파일 왕복까지 현재 동작 범위와 베타 로드맵을 정직하게 구분해 안내합니다."
              : "Configure AI agents (Claude Desktop, Cursor, Antigravity), scaffold the official toonstudio-creator Agent Skill, run local CLI and $0 Ollama GPU runtimes, pair companion devices/watch, and inspect PSD/CLIP/GLB/VRM roundtrips—clearly separating live flows from upcoming beta targets."}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label={ko ? "연동 핵심 지표" : "Integration overview metrics"}>
          {INTEGRATION_HERO_KPIS.map((kpi) => (
            <article key={kpi.id} className="ig-card ig-kpi" data-domain={kpi.domain}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-2xl font-black tabular-nums text-fg">
                  {pick(kpi.value)}
                </span>
                <MaturityBadge maturity={kpi.maturity} ko={ko} />
              </div>
              <p className="mt-2 text-sm font-bold text-fg">{pick(kpi.label)}</p>
              <p className="mt-0.5 text-xs text-fg-3">{pick(kpi.hint)}</p>
            </article>
          ))}
        </div>
      </header>

      <PageMotionExplainerBanner
        id="integrations-motion-guide"
        locale={ko ? "ko" : "en"}
        domain="3d"
        heading={
          ko
            ? "외부 AI 클라이언트·로컬 GPU·파일 왕복을 3단계로 연결하세요"
            : "Connect AI clients, local GPU, and file roundtrips in 3 steps"
        }
        summary={
          ko
            ? "복잡한 환경 설정을 외우지 않아도 클라이언트별 MCP 스니펫 복사, 내 PC Ollama 연결, PSD·GLB 왕복 규격을 한 화면에서 순서대로 따라갈 수 있습니다."
            : "Copy client-ready MCP snippets, pair your local PC Ollama runtime, and inspect PSD/GLB roundtrip rules from one structured screen."
        }
        steps={
          ko
            ? [
                {
                  id: "mcp-copy",
                  label: "MCP 스니펫 복사",
                  detail: "Claude Desktop·Cursor·Antigravity용 격리 MCP 설정을 한 번에 복사합니다.",
                  previewTimeSec: 0,
                },
                {
                  id: "local-gpu",
                  label: "로컬 GPU·스킬",
                  detail: "내 PC 유휴 GPU와 Ollama로 추가 과금 없이 보조 작업을 돌립니다.",
                  previewTimeSec: 1.4,
                },
                {
                  id: "roundtrip",
                  label: "PSD·GLB 왕복",
                  detail: "원본 레이어와 라이선스 출처(Rights BOM)를 지킨 채 외부 툴과 주고받습니다.",
                  previewTimeSec: 2.8,
                },
              ]
            : [
                {
                  id: "mcp-copy",
                  label: "Copy MCP config",
                  detail: "Copy isolated STDIO MCP snippets for Claude Desktop, Cursor, or Antigravity.",
                  previewTimeSec: 0,
                },
                {
                  id: "local-gpu",
                  label: "Local GPU & skill",
                  detail: "Run local Ollama inference and official Agent Skills on your idle PC GPU.",
                  previewTimeSec: 1.4,
                },
                {
                  id: "roundtrip",
                  label: "PSD & GLB roundtrip",
                  detail: "Exchange layered PSD, CLIP, GLB, and VRM files while preserving Rights BOM.",
                  previewTimeSec: 2.8,
                },
              ]
        }
        cta={{
          label: ko ? "연동 설정 탭으로 내려가기" : "Jump to integration tabs",
          href: "#integrations-tabs-heading",
        }}
        videoSrc="/brand/page-guides/integrations-mcp.mp4"
        posterSrc="/brand/atelier-editorial/pipeline-three-stage-transform.webp"
        posterAlt={
          ko
            ? "MCP·CLI·로컬 GPU 연동 흐름을 보여 주는 4초 안내 영상"
            : "4-second visual guide showing MCP, CLI, and local GPU setup flow"
        }
      />

      {/* Live status feedback for screen readers & visual toast pill */}
      <div
        role="status"
        aria-live="polite"
        className={copiedId ? "flex items-center gap-2 rounded-xl border border-good/40 bg-card px-4 py-2.5 text-xs font-semibold text-good" : "sr-only"}
      >
        {copiedId ? (
          <>
            <Check size={14} strokeWidth={2} aria-hidden="true" />
            <span>
              {ko
                ? "스니펫을 클립보드에 복사했습니다. 실제 API 토큰은 로컬 환경변수에서만 주입해 주세요."
                : "Snippet copied to clipboard. Inject your actual API token via local environment variables only."}
            </span>
          </>
        ) : null}
      </div>

      {/* Interactive Category Tabs */}
      <section aria-labelledby="integrations-tabs-heading" className="space-y-5">
        <h2 id="integrations-tabs-heading" className="sr-only">
          {ko ? "연동 방식 선택" : "Choose integration guide"}
        </h2>

        <IntegrationsTopologyDiagram
          activeTab={activeTab}
          ko={ko}
          onSelectTab={setActiveTab}
        />

        <div
          role="tablist"
          aria-label={ko ? "연동 안내 카테고리" : "Integration guide categories"}
          className="ig-tablist"
        >
          {INTEGRATION_GUIDE_TABS.map((tab, index) => {
            const selected = activeTab === tab.id;
            const Icon = tab.id === "mcp"
              ? Boxes
              : tab.id === "cli"
                ? Terminal
                : tab.id === "local-gpu"
                  ? Cpu
                  : Blocks;
            return (
              <button
                key={tab.id}
                id={`${tabBaseId}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`${tabBaseId}-panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                className="ig-tab"
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
              >
                <span className="inline-flex items-center gap-2 text-sm font-bold text-fg">
                  <Icon size={16} strokeWidth={1.75} className="shrink-0 text-accent" aria-hidden="true" />
                  {pick(tab.label)}
                </span>
                <span className="text-xs text-fg-3">{pick(tab.caption)}</span>
              </button>
            );
          })}
        </div>

        {/* Panel 1: MCP 연동 */}
        {activeTab === "mcp" ? (
          <div
            id={`${tabBaseId}-panel-mcp`}
            role="tabpanel"
            aria-labelledby={`${tabBaseId}-tab-mcp`}
            className="space-y-6"
          >
            <article className="ig-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-lg font-bold text-fg">
                    {ko ? "1. AI 클라이언트별 MCP 설정 붙여넣기" : "1. Paste MCP config for your AI client"}
                  </h3>
                  <p className="text-sm text-fg-2">
                    {ko
                      ? "사용 중인 클라이언트를 고른 뒤 설정을 복사하세요. 원고 원본(OPFS)을 건드리지 않는 격리 상태 파일로 실행됩니다."
                      : "Pick your client and copy the config snippet. It runs against an isolated state file without overwriting browser OPFS manuscripts."}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2" role="group" aria-label={ko ? "MCP 클라이언트 선택" : "Select MCP client"}>
                  {MCP_CLIENT_SNIPPETS.map((item) => {
                    const pressed = item.clientId === activeMcpClient;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={pressed}
                        className="ig-pill"
                        onClick={() => setActiveMcpClient(item.clientId ?? "claude-desktop")}
                      >
                        {pick(item.label)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <CopyableSnippetCard
                snippet={activeSnippet}
                ko={ko}
                copiedId={copiedId}
                onCopy={handleCopy}
              />
            </article>

            <article className="ig-card p-5 sm:p-6 space-y-4">
              <div className="space-y-1">
                <h3 className="text-lg font-bold text-fg">
                  {ko ? "2. Blender 5.3 · Tripo · Meshy 3D 에셋 브리지 흐름" : "2. Blender 5.3, Tripo & Meshy 3D asset bridge"}
                </h3>
                <p className="text-sm text-fg-2">
                  {ko
                    ? "생성형 3D 초안을 Blender 5.3으로 실측 정리하고 매니폴드 검수를 통과한 GLB·VRM만 스튜디오로 반입하는 표준 경로입니다."
                    : "The standard pipeline for cleaning AI 3D blockouts in Blender 5.3 and passing manifold checks before studio intake."}
                </p>
              </div>

              <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                {MCP_3D_BRIDGE_STEPS.map((step) => (
                  <li key={step.step} className="ig-card ig-card--lift flex flex-col gap-2.5 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex size-7 items-center justify-center rounded-lg bg-accent-soft font-mono text-xs font-bold tabular-nums text-accent">
                        {step.step}
                      </span>
                      <MaturityBadge maturity={step.maturity} ko={ko} />
                    </div>
                    <h4 className="text-sm font-bold text-fg">{pick(step.title)}</h4>
                    <p className="text-xs leading-5 text-fg-2">{pick(step.body)}</p>
                    <span className="mt-auto border-t border-line/60 pt-2 text-[11px] font-semibold text-fg-3">
                      {pick(step.detail)}
                    </span>
                  </li>
                ))}
              </ol>
            </article>
          </div>
        ) : null}

        {/* Panel 2: 스킬 & 유저 CLI */}
        {activeTab === "cli" ? (
          <div
            id={`${tabBaseId}-panel-cli`}
            role="tabpanel"
            aria-labelledby={`${tabBaseId}-tab-cli`}
            className="grid gap-6 lg:grid-cols-2"
          >
            <article className="ig-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-fg">
                  {ko ? "1. ToonStudio 공식 에이전트 스킬 (toonstudio-creator)" : "1. Official ToonStudio Agent Skill (toonstudio-creator)"}
                </h3>
                <MaturityBadge maturity="current" ko={ko} />
              </div>
              <p className="text-sm leading-6 text-fg-2">
                {ko
                  ? "Claude Code, Cursor, Codex, Antigravity에 `init-skill` 한 줄로 웹툰 5단계 공정 규칙과 Rights BOM 검증 가이드를 설치합니다."
                  : "Install the 5-stage webtoon production playbook and Rights BOM guardrails into Claude Code, Cursor, Codex or Antigravity with one `init-skill` command."}
              </p>
              <CopyableSnippetCard
                snippet={AGENT_SKILL_SNIPPET}
                ko={ko}
                copiedId={copiedId}
                onCopy={handleCopy}
              />
            </article>

            <article className="ig-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-fg">
                  {ko ? "2. 유저 · 개발자용 CLI 빠른 시작" : "2. User & developer CLI quick start"}
                </h3>
                <MaturityBadge maturity="current" ko={ko} />
              </div>
              <p className="text-sm leading-6 text-fg-2">
                {ko
                  ? "현재 로컬 저장소에서 `pnpm run studio:cli`로 드로잉·VFX·SVG 배치 작업을 즉시 실행합니다. 글로벌 `npx toonstudio` 패키지는 베타 배포를 준비 중입니다."
                  : "Run batch canvas, VFX and SVG export locally today with `pnpm run studio:cli`. Standalone global `npx toonstudio` distribution is queued for public beta."}
              </p>
              <CopyableSnippetCard
                snippet={CLI_QUICKSTART_SNIPPET}
                ko={ko}
                copiedId={copiedId}
                onCopy={handleCopy}
              />
            </article>
          </div>
        ) : null}

        {/* Panel 3: 내 PC 유휴 GPU · 로컬 AI · 보조 기기 */}
        {activeTab === "local-gpu" ? (
          <div
            id={`${tabBaseId}-panel-local-gpu`}
            role="tabpanel"
            aria-labelledby={`${tabBaseId}-tab-local-gpu`}
            className="space-y-6"
          >
            <article className="ig-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-lg font-bold text-fg">
                    {ko ? "내 PC 남는 GPU · 로컬 AI · 보조 기기 4단계 구성" : "4-stage local GPU, Ollama AI & companion device stack"}
                  </h3>
                  <p className="text-sm text-fg-2">
                    {ko
                      ? "서버 과금과 원고 외부 유출 걱정 없이, 지금 당장 쓸 수 있는 로컬 기능(1~3단계)과 베타 로드맵(4단계)을 구분했습니다."
                      : "Keep zero cloud inference bills and protect confidential scripts—separating live local flows (steps 1–3) from the upcoming home P2P GPU roadmap (step 4)."}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    href="/devices"
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-bold text-on-accent hover:opacity-90"
                  >
                    {ko ? "보조 기기 허브 (/devices)" : "Device hub (/devices)"}
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                  <Link
                    href="/watch"
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong bg-card px-4 py-2 text-sm font-semibold text-fg-2 hover:text-fg"
                  >
                    <Watch size={15} aria-hidden="true" />
                    {ko ? "스마트워치 (/watch)" : "Smartwatch (/watch)"}
                  </Link>
                </div>
              </div>

              <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                {HOME_GPU_OFFLOAD_STEPS.map((step) => (
                  <li key={step.step} className="ig-card ig-card--lift flex flex-col gap-2.5 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex size-7 items-center justify-center rounded-lg bg-accent-soft font-mono text-xs font-bold tabular-nums text-accent">
                        {step.step}
                      </span>
                      <MaturityBadge maturity={step.maturity} ko={ko} />
                    </div>
                    <h4 className="text-sm font-bold text-fg">{pick(step.title)}</h4>
                    <p className="text-xs leading-5 text-fg-2">{pick(step.body)}</p>
                    <span className="mt-auto border-t border-line/60 pt-2 text-[11px] font-semibold text-fg-3">
                      {pick(step.detail)}
                    </span>
                  </li>
                ))}
              </ol>
            </article>

            <article className="ig-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-fg">
                  {ko ? "Ollama 로컬 AI 즉시 연결 스니펫 (외부 전송 0바이트)" : "Connect local Ollama AI (zero external egress)"}
                </h3>
                <MaturityBadge maturity="current" ko={ko} />
              </div>
              <CopyableSnippetCard
                snippet={OLLAMA_LOCAL_AI_SNIPPET}
                ko={ko}
                copiedId={copiedId}
                onCopy={handleCopy}
              />
            </article>
          </div>
        ) : null}

        {/* Panel 4: 플러그인 & 파일 왕복 */}
        {activeTab === "plugins" ? (
          <div
            id={`${tabBaseId}-panel-plugins`}
            role="tabpanel"
            aria-labelledby={`${tabBaseId}-tab-plugins`}
            className="space-y-6"
          >
            <article className="space-y-3">
              <div>
                <h3 className="text-lg font-bold text-fg">
                  {ko ? "PSD · CLIP · GLB · VRM · SKP 파일 왕복 규격" : "PSD, CLIP, GLB, VRM & SKP roundtrip matrix"}
                </h3>
                <p className="mt-1 text-sm text-fg-2">
                  {ko
                    ? "기존 작업 도구의 파일을 가져오고 다시 내보낼 때 보존되는 요소와 출하 전 권리 검수 범위를 정리했습니다."
                    : "Supported fidelity when importing and exporting standard production files, paired with Rights BOM verification."}
                </p>
              </div>

              <div className="ig-scroll-table">
                <table className="ig-table">
                  <caption className="sr-only">
                    {ko ? "파일 형식별 입출력 규격 및 Rights BOM 검수 표" : "Roundtrip format fidelity and Rights BOM verification table"}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">{ko ? "형식 / 확장" : "Format / Extension"}</th>
                      <th scope="col">{ko ? "지원 방향" : "Direction"}</th>
                      <th scope="col">{ko ? "보존 범위 · 엔진" : "Fidelity & engine"}</th>
                      <th scope="col">{ko ? "권리 · 품질 검수" : "Rights & QC gate"}</th>
                      <th scope="col">{ko ? "상태" : "Status"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PLUGIN_FORMAT_SPECS.map((row) => (
                      <tr key={row.id}>
                        <th scope="row" className="font-bold text-fg">{pick(row.format)}</th>
                        <td className="text-fg-2">{pick(row.direction)}</td>
                        <td className="text-fg-2">{pick(row.fidelity)}</td>
                        <td className="text-fg-2">{pick(row.rightsGate)}</td>
                        <td>
                          <MaturityBadge maturity={row.maturity} ko={ko} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>

            <article className="ig-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileCheck2 size={18} strokeWidth={1.75} className="text-accent" aria-hidden="true" />
                  <h3 className="text-base font-bold text-fg">
                    {ko ? "출하 전 에셋 검수 (Rights BOM) 흐름" : "Pre-export asset audit (Rights BOM)"}
                  </h3>
                </div>
                <MaturityBadge maturity="current" ko={ko} />
              </div>
              <CopyableSnippetCard
                snippet={RIGHTS_BOM_SAMPLE_SNIPPET}
                ko={ko}
                copiedId={copiedId}
                onCopy={handleCopy}
              />
            </article>
          </div>
        ) : null}
      </section>

      {/* Related Destinations */}
      <section aria-labelledby="integrations-links-heading" className="space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck size={18} strokeWidth={1.75} className="text-accent" aria-hidden="true" />
          <h2 id="integrations-links-heading" className="text-lg font-bold text-fg">
            {ko ? "바로 이어서 설정 · 확인하기" : "Continue directly in ToonStudio"}
          </h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {INTEGRATION_RELATED_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="ig-card ig-card--lift flex min-h-11 flex-col justify-between gap-3 p-4"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-fg">{pick(item.label)}</span>
                  <ArrowRight size={15} className="shrink-0 text-accent" aria-hidden="true" />
                </div>
                <p className="text-xs leading-5 text-fg-2">{pick(item.caption)}</p>
              </div>
              <MaturityBadge maturity={item.maturity} ko={ko} />
            </Link>
          ))}
        </div>
      </section>
    </PageShell>
  );
}
