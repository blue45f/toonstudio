import {
  Check,
  Copy,
  Download,
  Layers,
  Link2,
  LockKeyhole,
  Radio,
  Search,
  Terminal,
  Wrench,
  Plug,
  Settings2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { Container } from "@/shared/components/section";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { McpAutomationVisualStrip } from "./McpAutomationVisualStrip";
import { StudioMcpCliBridgePanel } from "./StudioMcpCliBridgePanel";
import { ToolchainPageHeader } from "./ToolchainParts";
import {
  buildStudioMcpToolsCsv,
  downloadStudioMcpToolsCsv,
  filterMcpToolGroups,
  parseMcpClientTabParam,
  type ClientConfigTab,
  type McpToolReferenceGroup,
} from "./studio-mcp-cli-guide-csv";
import { projectIdFromSearch } from "./toolchain-links";
import { focusToolchainSetup, TOOLCHAIN_SETUP_ID } from "./toolchain-setup";

interface ClientSnippet {
  readonly id: ClientConfigTab;
  readonly labelKo: string;
  readonly fileHintKo: string;
  readonly code: string;
}

const CLIENT_SNIPPETS: readonly ClientSnippet[] = [
  {
    id: "claude",
    labelKo: "Claude Desktop",
    fileHintKo: "claude_desktop_config.json",
    code: JSON.stringify(
      {
        mcpServers: {
          toonstudio: {
            command: "node",
            args: [
              "tools/toonstudio-mcp/server.mjs",
              "--state-file",
              ".cache/toonstudio-mcp-state.json",
              "--api-url",
              "http://localhost:3000",
            ],
            env: {
              TOONSTUDIO_ZERO_BILL_GUARD: "1",
            },
          },
        },
      },
      null,
      2,
    ),
  },
  {
    id: "cursor",
    labelKo: "Cursor · Windsurf",
    fileHintKo: ".cursor/mcp.json",
    code: JSON.stringify(
      {
        mcpServers: {
          toonstudio: {
            command: "node",
            args: [
              "tools/toonstudio-mcp/server.mjs",
              "--state-file",
              ".cache/toonstudio-mcp-state.json",
            ],
            env: {
              TOONSTUDIO_ZERO_BILL_GUARD: "1",
              TOONSTUDIO_API_URL: "http://localhost:3000",
            },
          },
        },
      },
      null,
      2,
    ),
  },
  {
    id: "codex",
    labelKo: "Codex · Gemini CLI",
    fileHintKo: "터미널 STDIO 실행",
    code: [
      "# MCP STDIO 서버 직접 기동 (₩0 무과금 가드 + 로컬 영속화 + 백엔드 동기화)",
      "TOONSTUDIO_ZERO_BILL_GUARD=1 TOONSTUDIO_API_URL=http://localhost:3000 \\",
      "  pnpm run studio:mcp -- --state-file .cache/toonstudio-mcp-state.json",
    ].join("\n"),
  },
  {
    id: "cli",
    labelKo: "터미널 CLI",
    fileHintKo: "원샷 드로잉 · 파이프라인 제어",
    code: [
      "# 1. 사용 가능한 MCP/CLI 전체 49종 툴 목록·환경 진단",
      "pnpm run studio:cli -- list",
      "node tools/toonstudio-mcp/cli.mjs doctor",
      "node tools/toonstudio-mcp/cli.mjs verify-plugin tools/toonstudio-mcp/plugin.json",
      "",
      "# 2. 캔버스 생성 → 선화 스트로크 → 장면 VFX → SVG 내보내기",
      "pnpm run studio:cli -- call studio.canvas.create --state-file /tmp/ts.json --json '{\"title\":\"1화 오프닝\",\"width\":800,\"height\":1280}'",
      "pnpm run studio:cli -- call studio.canvas.draw_stroke --state-file /tmp/ts.json --json '{\"brush\":\"g-pen\",\"points\":[[80,120],[420,360]]}'",
      "pnpm run studio:cli -- call studio.canvas.apply_scene_fx --state-file /tmp/ts.json --json '{\"presetId\":\"impact-frame-burst\",\"intensity\":88}'",
      "pnpm run studio:cli -- call studio.canvas.export_svg --state-file /tmp/ts.json --json '{\"outFile\":\"/tmp/cut-01.svg\"}'",
      "",
      "# 3. 원샷 드로잉 데모 실행",
      "pnpm run studio:cli -- draw-demo",
    ].join("\n"),
  },
];

const TOOL_GROUPS: readonly McpToolReferenceGroup[] = [
  {
    domainKo: "01 기획 · 스토리 · 무과금 AI",
    count: 10,
    tools: [
      { name: "studio.skills.route", summaryKo: "작업 요청과 열린 파일 경로로 전문 스킬 1~5개를 고르는 읽기 전용 라우팅" },
      { name: "studio.creative.plan", summaryKo: "웹 제작 도구 조회와 입력·옵션 점검, 브라우저 진입 경로 안내" },
      { name: "studio.story.list_presets", summaryKo: "웹 집필 화면과 동일한 75개 도구·입력 항목·17개 출력 언어 조회" },
      { name: "studio.story.prepare_prompt", summaryKo: "집필 도구 입력 검증 및 비밀값을 가린 프롬프트 준비" },
      { name: "studio.comic.list_styles", summaryKo: "만화 제작 자체 작화 지침 23종과 17개 대사 언어 조회" },
      { name: "toonstudio_hyper_automate_episode", summaryKo: "한 줄 아이디어와 공정별 0~99% 자동화 비중으로 회차 제작 계획 산출" },
      { name: "studio.ai.list_modes", summaryKo: "14종 무과금(₩0) 웹툰 AI 창작 보조 모드 목록 조회" },
      { name: "studio.ai.free_quota_status", summaryKo: "무료 AI 공급자 90% 안전 할당량·₩0 과금 차단 상태 조회" },
      { name: "studio.ai.run_creative_assist", summaryKo: "14종 웹툰 AI 창작 보조 모드를 ₩0 Fail-Closed 가드 안에서 실행" },
      { name: "studio.modeler.compile_cut", summaryKo: "화풍·카메라·조명 기반 4패스 이미지 생성 프롬프트 컴파일" },
    ],
  },
  {
    domainKo: "02 3D 무대 · VRM · 브러시 · 소재",
    count: 7,
    tools: [
      { name: "studio.bg3d.compose_scene", summaryKo: "3D 배경 카메라 렌즈·좌표·조명·바닥 접지(Y=0) 장면 구성" },
      { name: "studio.vrm.apply_pose_expression", summaryKo: "VRM 휴머노이드 캐릭터 포즈 프리셋과 표정 블렌드셰이프 적용" },
      { name: "studio.blender.compile_npr_recipe", summaryKo: "Blender 5.3 Eevee·Freestyle·Grease Pencil 웹툰 NPR 레시피 컴파일" },
      { name: "studio.sketchup.toggle_dynamic_component", summaryKo: "SketchUp Dynamic Component 개폐·조명·가구 상태 전환" },
      { name: "toonstudio_brush_100_audit", summaryKo: "전 브러시 100점 품질 지표(필압·기울기·스페이싱·AA·지연·질감) 점검" },
      { name: "toonstudio_vrm_3d_fit_audit", summaryKo: "실측값 기준 두피 밀착·손 포즈·소켓·바닥 접지·매니폴드 점검" },
      { name: "toonstudio_search_materials", summaryKo: "3D 배경·브러시·텍스처·VRM 포즈·스크린톤 CC0 상업 라이선스 검색" },
    ],
  },
  {
    domainKo: "03 2D 드로잉 · 캔버스 · 포토샵 FX",
    count: 10,
    tools: [
      { name: "studio.canvas.create", summaryKo: "세로 스크롤·컷 규격 캔버스 초기화" },
      { name: "studio.canvas.add_layer", summaryKo: "선화·채색·효과 레이어 추가 및 불투명도 제어" },
      { name: "studio.canvas.draw_stroke", summaryKo: "브러시·색상·좌표 경로 기반 스트로크 드로잉" },
      { name: "studio.canvas.add_speech_balloon", summaryKo: "컷 좌표 기반 말풍선·대사 자동 배치" },
      { name: "studio.canvas.apply_scene_fx", summaryKo: "임팩트 프레임·벚꽃·마법진·글리치 특수효과 적용" },
      { name: "studio.canvas.export_svg", summaryKo: "현재 작업 캔버스 SVG 파일 또는 마크업 내보내기" },
      { name: "studio.photoshop.apply_layer_fx", summaryKo: "비파괴 레이어 스타일(드롭섀도·광선·베벨·스트로크·그라데이션) 적용" },
      { name: "studio.photoshop.apply_camera_raw", summaryKo: "비파괴 ACR 노출·대비·명료도·색온도·그레인 보정 스택 적용" },
      { name: "studio.photoshop.frequency_separate", summaryKo: "저주파 톤·색상과 고주파 선화·질감 주파수 분리 레이어 생성" },
      { name: "studio.photoshop.run_action_batch", summaryKo: "비파괴 액션 매크로를 여러 컷·레이어에 일괄 실행" },
    ],
  },
  {
    domainKo: "04 분업 OS · 구인 · 카페 · 대타",
    count: 9,
    tools: [
      { name: "studio.division.split_episode_cuts", summaryKo: "회차 컷을 콘티·선화·채색·3D배경·효과·식자 분업 패킷으로 분배" },
      { name: "studio.division.run_ad_qa", summaryKo: "아트 디렉터(AD) 해상도·레이어·말풍선·권리 BOM 품질 검수" },
      { name: "studio.division.lock_asset", summaryKo: "분업 중 컷·레이어·3D 에셋 충돌 방지 낙관적 잠금 관리" },
      { name: "studio.division.estimate_royalty", summaryKo: "회차 매출·MG·RS·컷당 원고료 기반 직군별 투명 정산 계산" },
      { name: "toonstudio_hiatus_sos_match", summaryKo: "결원·마감 위기 시 10분 SLA 긴급 대타 랭킹과 작화 인계 키트 생성" },
      { name: "toonstudio_global_plaza_quote", summaryKo: "글로벌 외주 6통화 단가·KST 시차 겹침·3단계 에스크로 견적 계산" },
      { name: "studio.plaza.list_roles", summaryKo: "구인 광장의 세분화 어시스턴트 직군 목록 조회" },
      { name: "studio.plaza.create_party", summaryKo: "어시·보조작가 모집 파티 개설 및 API 동기화" },
      { name: "studio.cafe.create_post", summaryKo: "작품·팀·스튜디오·프로젝트별 카페 게시글 등록" },
    ],
  },
  {
    domainKo: "05 출고 · 심의 · 현지화 · OSMU",
    count: 8,
    tools: [
      { name: "studio.localization.translate_episode", summaryKo: "캔버스 말풍선·효과음 다국어 번역·용어집·말풍선 폭 검수 변환" },
      { name: "studio.export.preflight_check", summaryKo: "출고 전 해상도·Rights BOM·레이어·무과금 AI 이력 최종 검증" },
      { name: "toonstudio_preflight_6platforms", summaryKo: "네이버·카카오·레진·리디·픽코마·WEBTOON Global 6대 규격 일괄 점검" },
      { name: "toonstudio_ai_qa_compliance_scan", summaryKo: "국가별 심의·말투 일관성·180도 시선 법칙·상업 라이선스 일괄 검수" },
      { name: "toonstudio_c2pa_provenance_pack", summaryKo: "C2PA 2.1 SHA-256 해시 체인과 타임랩스 인간 창작 증빙 생성" },
      { name: "toonstudio_osmu_adapt_ip", summaryKo: "웹소설 각색·웹드라마 OTT 피치·애니 24fps X-Sheet 변환" },
      { name: "toonstudio_bep_crossborder_tax", summaryKo: "회차별 손익분기(BEP)와 7개국 원천징수 크로스보더 정산 계산" },
      { name: "studio.ip.evaluate_readiness", summaryKo: "연재 회차·권리 BOM 기반 2차 IP 확장 준비도 진단" },
    ],
  },
  {
    domainKo: "보안 RBAC · 플러그인 · 세션 · 지원",
    count: 5,
    tools: [
      { name: "studio.rbac.check_permission", summaryKo: "역할별 최소 권한 및 원고 반출 허용 여부 검증" },
      { name: "studio.rbac.assign_role", summaryKo: "보안 역할 변경 및 감사 로그 자동 기록" },
      { name: "toonstudio_plugin_sandbox_verify", summaryKo: "플러그인·공식 스킬 매니페스트 권한·위험 조합·시크릿 유출 검증" },
      { name: "studio.session.snapshot", summaryKo: "현재 MCP 세션 전체 상태 JSON 스냅샷 반환" },
      { name: "studio.support.triage", summaryKo: "AI 고객센터 문의 자동 분류 및 상담원 연결 판정" },
    ],
  },
];

export function StudioMcpCliGuidePage() {
  const bt = useBilingual("StudioMcpCliGuidePage");
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const projectId = projectIdFromSearch(location.search);
  const [activeClient, setActiveClient] = useState<ClientConfigTab>(() =>
    parseMcpClientTabParam(searchParams.get("client")),
  );
  const [toolQuery, setToolQuery] = useState(() => searchParams.get("q") ?? "");
  const [snippetCopy, setSnippetCopy] = useState<{ id: string; ok: boolean } | null>(null);
  const [snippetCodeOpen, setSnippetCodeOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(() => searchParams.has("client"));
  // "연결하기"와 같은 곳을 여는 접기라서 한 번 연 뒤에만 자리를 차지한다.
  const [setupShown, setSetupShown] = useState(setupOpen);
  const [copiedPageLink, setCopiedPageLink] = useState(false);

  useDocumentTitle(bt("MCP · CLI 연동 안내 | ToonStudio", "MCP & CLI Integration Guide | ToonStudio"));

  const syncMcpUrl = (patch: { client?: ClientConfigTab; q?: string }) => {
    const nextClient = patch.client ?? activeClient;
    const nextQ = patch.q ?? toolQuery;
    setCopiedPageLink(false);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextClient === "claude") next.delete("client");
        else next.set("client", nextClient);
        if (!nextQ.trim()) next.delete("q");
        else next.set("q", nextQ);
        return next;
      },
      { replace: true },
    );
  };

  const currentSnippet =
    CLIENT_SNIPPETS.find((item) => item.id === activeClient) ?? CLIENT_SNIPPETS[0]!;
  const snippetCopied = snippetCopy?.id === currentSnippet.id && snippetCopy.ok;
  const snippetCopyFailed = snippetCopy?.id === currentSnippet.id && !snippetCopy.ok;
  const filteredGroups = useMemo(
    () => filterMcpToolGroups(TOOL_GROUPS, toolQuery),
    [toolQuery],
  );

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyText(text);
    setSnippetCopy({ id, ok });
  };

  const handleCopyGuideLink = async () => {
    const suffix = searchParams.toString();
    const url = `${window.location.origin}/studio/mcp${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    setCopiedPageLink(ok);
  };

  const handleExportMcpToolsCsv = () => {
    const csv = buildStudioMcpToolsCsv(filteredGroups, activeClient);
    downloadStudioMcpToolsCsv("toonstudio-mcp-tools-reference.csv", csv);
  };

  return (
    <Container
      size="wide"
      className="space-y-6 py-4 [word-break:keep-all] [overflow-wrap:break-word] sm:space-y-8 sm:py-8"
    >
      <ToolchainPageHeader
        mode="mcp"
        siblingsInMore
        projectId={projectId}
        title={bt("MCP 연동", "MCP & CLI")}
        lede={bt(
          "외부 AI 에이전트(Claude Desktop, Cursor, Codex, Gemini CLI)와 로컬 터미널에서 툰스튜디오의 드로잉, 장면 VFX, 웹툰 모델러, IP 확장, 구인 광장, 카페, RBAC 보안 기능을 표준 JSON-RPC 2.0 프로토콜로 제어할 수 있어요.",
          "Control ToonStudio drawing, scene VFX, webtoon modeler, IP expansion, recruitment plaza, cafes, and RBAC security from external AI agents and local terminals over standard JSON-RPC 2.0 MCP.",
        )}
        action={setupOpen ? undefined : { label: bt("연결하기", "Connect"), icon: Plug, onSelect: () => { setSetupShown(true); setSetupOpen(true); focusToolchainSetup(); } }}
        more={[
          { id: "copy-link", label: copiedPageLink ? bt("연동 링크 복사됨", "Copied link") : bt("연동 링크 복사", "Copy guide link"), icon: Link2, onSelect: () => { void handleCopyGuideLink(); } },
          { id: "export-csv", label: bt("MCP 툴 레퍼런스 CSV", "Export MCP tools CSV"), icon: Download, onSelect: handleExportMcpToolsCsv },
        ]}
      />

      <McpAutomationVisualStrip />
      <PageExtra>
          <section aria-labelledby="mcp-quickstart-title" className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id="mcp-quickstart-title" className="text-base font-medium leading-[1.35] tracking-[-0.015em] text-fg sm:text-lg">
                  {bt("3단계 빠른 연동", "Three-step quick start")}
                </h2>
                <p className="mt-1 text-xs leading-[1.55] text-fg-3">
                  {bt(
                    "로컬 상태 파일(--state-file)과 실시간 백엔드(--api-url)를 함께 지정하면 에이전트 작업이 웹 화면에도 즉시 반영돼요.",
                    "Combine --state-file with --api-url so agent actions persist locally and sync live to the web studio.",
                  )}
                </p>
              </div>
            </div>

            <ol className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <li className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex size-7 items-center justify-center rounded-lg bg-accent-soft text-xs font-medium tabular-nums text-accent">1</span>
                  <Terminal className="size-4 text-fg-3" strokeWidth={1.5} aria-hidden="true" />
                </div>
                <h3 className="text-sm font-medium text-fg">{bt("MCP 클라이언트 등록", "Register MCP server")}</h3>
                <p className="text-xs leading-[1.6] text-fg-2">
                  {bt(
                    "사용 중인 AI 클라이언트의 설정 파일에 tools/toonstudio-mcp/server.mjs를 STDIO 서버로 추가해요.",
                    "Add tools/toonstudio-mcp/server.mjs as a STDIO server in your AI client configuration.",
                  )}
                </p>
              </li>

              <li className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex size-7 items-center justify-center rounded-lg bg-accent-soft text-xs font-medium tabular-nums text-accent">2</span>
                  <Layers className="size-4 text-fg-3" strokeWidth={1.5} aria-hidden="true" />
                </div>
                <h3 className="text-sm font-medium text-fg">{bt("세션 영속화 · CLI 자동화", "Persist state & automate")}</h3>
                <p className="text-xs leading-[1.6] text-fg-2">
                  {bt(
                    "--state-file 옵션을 넘기면 캔버스 생성, 선화 스트로크, 말풍선, VFX, SVG 내보내기를 여러 단계에 걸쳐 이어서 실행할 수 있어요.",
                    "Pass --state-file to chain canvas creation, strokes, balloons, VFX, and SVG export across calls.",
                  )}
                </p>
              </li>

              <li className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex size-7 items-center justify-center rounded-lg bg-accent-soft text-xs font-medium tabular-nums text-accent">3</span>
                  <Radio className="size-4 text-fg-3" strokeWidth={1.5} aria-hidden="true" />
                </div>
                <h3 className="text-sm font-medium text-fg">{bt("실시간 백엔드 · SSE 동기화", "Live API & SSE sync")}</h3>
                <p className="text-xs leading-[1.6] text-fg-2">
                  {bt(
                    "--api-url을 지정하면 구인 광장 모집, 카페 게시글, RBAC 권한 변경이 NestJS API와 SSE 스트림으로 바로 전해져요.",
                    "Set --api-url to propagate recruiting plaza posts, cafe posts, and RBAC changes over the NestJS API and SSE.",
                  )}
                </p>
              </li>
            </ol>
          </section>
          <section aria-labelledby="mcp-security-title" className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-4 text-xs sm:p-5">
            <div className="flex items-center gap-2">
              <LockKeyhole className="size-4 shrink-0 text-fg-2" strokeWidth={1.5} aria-hidden="true" />
              <h2 id="mcp-security-title" className="text-sm font-medium text-fg">{bt("보안 및 RBAC 권한 가드", "Security & RBAC guardrails")}</h2>
            </div>
            <ul className="space-y-1.5 leading-[1.6] text-fg-2">
              <li>
                · <strong className="font-medium text-fg">{bt("최소 권한 원칙", "Least privilege")}</strong>:{" "}
                {bt("외부 에이전트 드로잉은 ", "External agent drawing requires ")}
                <code className="font-mono text-xs text-fg">mcp:execute_draw</code>
                {bt(" 권한이 부여된 역할에서만 허용되며, 역할 변경은 ", " and role changes require ")}
                <code className="font-mono text-xs text-fg">rbac:manage_roles</code>
                {bt(" 권한 검증과 감사 로그 기록을 거쳐요.", " verification with audit logging.")}
              </li>
              <li>
                · <strong className="font-medium text-fg">{bt("원본 비파괴 격리", "Non-destructive isolation")}</strong>:{" "}
                {bt("MCP/CLI 세션 상태는 지정된 로컬 ", "MCP/CLI session state stays isolated in your local ")}
                <code className="font-mono text-xs text-fg">--state-file</code>
                {bt("에 분리 저장되어 브라우저 OPFS 원고 원본을 덮어쓰지 않아요.", " so browser OPFS manuscripts are never overwritten.")}
              </li>
            </ul>
          </section>
      </PageExtra>

      <ol className="grid grid-cols-3 gap-2 text-center" aria-label={bt("연동 순서", "Setup order")}>
        {([
          [Terminal, bt("등록", "Register")],
          [Layers, bt("저장", "Save")],
          [Radio, bt("동기화", "Sync")],
        ] as const).map(([Icon, label], index) => (
          <li key={label} className="relative flex flex-col items-center gap-2 text-sm font-semibold text-fg">
            {index > 0 ? <span className="absolute -left-1/2 top-7 h-px w-full bg-line-strong" aria-hidden="true" /> : null}
            <span className="relative grid size-14 place-items-center rounded-full border border-line-strong bg-panel text-accent"><Icon className="size-6" strokeWidth={1.75} aria-hidden="true" /></span>
            {label}
          </li>
        ))}
      </ol>

      <div className="grid gap-3">
        {setupShown ? <SiteDisclosure id={TOOLCHAIN_SETUP_ID} title={bt("직접 설정", "Manual setup")} icon={Settings2} open={setupOpen} onToggle={setSetupOpen}>
      <section aria-labelledby="mcp-client-config-title" className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="mcp-client-config-title" className="sr-only">
              {bt("클라이언트별 설정 스니펫", "Client configuration snippets")}
            </h2>
          </div>

          <div
            role="tablist"
            aria-label={bt("연동 클라이언트 선택", "Choose integration client")}
            className="flex snap-x gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible sm:pb-0"
          >
            {CLIENT_SNIPPETS.map((item) => {
              const selected = item.id === activeClient;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    setActiveClient(item.id);
                    setSnippetCopy(null);
                    syncMcpUrl({ client: item.id });
                  }}
                  className={`min-h-11 shrink-0 cursor-pointer snap-start rounded-lg px-3 text-xs transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    selected
                      ? "bg-accent-soft font-medium text-accent ring-1 ring-inset ring-accent"
                      : "bg-raised/70 text-fg-2 hover:bg-raised hover:text-fg"
                  }`}
                >
                  {item.labelKo}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <p className="m-0 min-w-0 break-words font-mono text-xs text-fg-3">{currentSnippet.fileHintKo}</p>
            <button
              type="button"
              onClick={() => {
                void handleCopy(currentSnippet.id, currentSnippet.code);
              }}
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent transition-opacity duration-150 hover:opacity-90 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {snippetCopied ? (
                <Check className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Copy className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
              )}
              {snippetCopied ? bt("복사됨", "Copied") : bt("설정 복사", "Copy setup")}
            </button>
          </div>
          {snippetCopyFailed ? (
            <p role="status" className="text-xs text-fg-2">
              {bt("복사하지 못했어요. 아래 설정을 선택해 직접 복사해 주세요.", "Could not copy. Select and copy the setup text below.")}
            </p>
          ) : null}
          <div>
            <button
              type="button"
              aria-expanded={snippetCodeOpen || snippetCopyFailed}
              aria-controls="mcp-client-snippet-code"
              onClick={() => setSnippetCodeOpen((prev) => !prev)}
              className="inline-flex min-h-11 cursor-pointer items-center rounded-lg px-1 text-sm font-semibold text-fg-2 transition-colors duration-150 hover:text-fg motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {bt("설정 내용", "View setup")}
            </button>
            <pre
              id="mcp-client-snippet-code"
              hidden={!(snippetCodeOpen || snippetCopyFailed)}
              className="max-h-64 max-w-full select-text overflow-auto rounded-lg bg-canvas/75 p-3 font-mono text-xs leading-[1.6] text-fg [word-break:normal]"
            >
              <code>{currentSnippet.code}</code>
            </pre>
          </div>
        </div>
      </section>
        </SiteDisclosure> : null}
        <SiteDisclosure title={bt("명령 시험", "Try a command")} icon={Terminal}>
          <StudioMcpCliBridgePanel />
        </SiteDisclosure>
        <SiteDisclosure title={bt("도구 목록", "Tool list")} icon={Wrench} badge={<span className="text-sm tabular-nums text-fg-2">49</span>} defaultOpen={Boolean(toolQuery)}>
          <section aria-labelledby="mcp-tool-reference-title" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 id="mcp-tool-reference-title" className="text-base font-medium leading-[1.35] tracking-[-0.015em] text-fg sm:text-lg">
                  {bt("제공 MCP 툴 전체 레퍼런스 (49종)", "Complete MCP tool reference (49 tools)")}
                </h2>
                <span className="text-xs tabular-nums text-fg-3">
                  {bt(
                    "JSON-RPC 2.0 · stdio · CLI 호환 · AI 14모드 · Resources 4 · Prompts 4",
                    "JSON-RPC 2.0 · stdio · CLI compatible · 14 AI modes · 4 Resources · 4 Prompts",
                  )}
                </span>
              </div>
              <label className="relative flex min-w-56 items-center">
                <Search size={15} className="pointer-events-none absolute left-3 text-fg-3" aria-hidden="true" />
                <input
                  type="search"
                  value={toolQuery}
                  onChange={(event) => {
                    const nextVal = event.target.value;
                    setToolQuery(nextVal);
                    syncMcpUrl({ q: nextVal });
                  }}
                  aria-label={bt("MCP 툴 이름·기능 검색", "Search MCP tool name or summary")}
                  placeholder={bt("MCP 툴 이름·기능 검색", "Search MCP tool name or summary")}
                  className="min-h-11 w-full rounded-xl border border-line bg-panel pl-9 pr-3 text-xs text-fg outline-none focus:border-accent"
                />
              </label>
            </div>

            {filteredGroups.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                {filteredGroups.map((group) => (
                  <article key={group.domainKo} className="flex flex-col gap-2.5 rounded-xl border border-line bg-panel p-4">
                    <header className="flex items-center justify-between gap-2 border-b border-line pb-2">
                      <h3 className="text-sm font-medium text-fg">{group.domainKo}</h3>
                      <span className="rounded-md bg-card px-2 py-0.5 text-xs tabular-nums text-fg-3">{bt(`${group.tools.length}개`, `${group.tools.length}`)}</span>
                    </header>
                    <ul className="space-y-2 text-xs">
                      {group.tools.map((tool) => (
                        <li key={tool.name} className="rounded-lg bg-raised/65 p-2.5">
                          <p className="font-mono text-xs font-medium text-fg [word-break:normal]">{tool.name}</p>
                          <p className="mt-1 leading-[1.5] text-fg-2">{tool.summaryKo}</p>
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-line bg-panel p-6 text-center text-xs text-fg-2">
                <p>{bt("검색어와 일치하는 MCP 툴이 없어요.", "No MCP tools match your search.")}</p>
                <button
                  type="button"
                  onClick={() => {
                    setToolQuery("");
                    syncMcpUrl({ q: "" });
                  }}
                  className="mt-3 inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-line bg-card px-3 font-semibold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none"
                >
                  {bt("전체 49종 다시 보기", "Show all 49 tools")}
                </button>
              </div>
            )}
          </section>
        </SiteDisclosure>
      </div>
    </Container>
  );
}
