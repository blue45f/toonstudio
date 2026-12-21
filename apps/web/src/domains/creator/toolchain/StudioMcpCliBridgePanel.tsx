import { Activity, ArrowUpRight, Check, Copy, Play, Terminal } from "lucide-react";
import { useMemo, useState } from "react";

import {
  studioEcosystemClient,
  type StudioSkillRouteResultView,
} from "@/platform/studio-ecosystem-client";
import { useStudioEcosystemStream } from "@/platform/use-studio-ecosystem-stream";
import Link from "@/shared/navigation/router-link";

import { STUDIO_ECOSYSTEM_COMMAND_IDS } from "./studio-ecosystem-commands";

export interface StudioMcpCliBridgePanelProps {
  readonly showGuideLink?: boolean;
}

interface McpToolCatalogEntry {
  readonly name: string;
  readonly groupKo: string;
  readonly descriptionKo: string;
  readonly sampleArgsJson: string;
}

interface SkillRouterPresetEntry {
  readonly id: string;
  readonly labelKo: string;
  readonly argsJson: string;
}

const SKILL_ROUTER_PRESETS: readonly SkillRouterPresetEntry[] = Object.freeze([
  {
    id: "ime-jamo",
    labelKo: "한영·자모 복합 오타",
    argsJson:
      '{"query":"웹툰 ㅈ듀헤ㅕ 브러쉬 컴퓨트 쉐이더 최적화하고 플래이라이트 접근성 검증","topK":3,"files":"apps/web/src/brush.wgsl","includePlan":true}',
  },
  {
    id: "choseong-shorthand",
    labelKo: "초성·창업 약어",
    argsJson:
      '{"query":"ㅇㅊㅍ 사계서 재무모델 작성하고 ㅍㄹㅌㄷㄷ 타이포그래피 다듬기","topK":3,"includePlan":true}',
  },
  {
    id: "glued-negation",
    labelKo: "무공백 부정 교열",
    argsJson: '{"query":"한국어원고 윤문말고맞춤법오탈자점검해줘","topK":3,"includePlan":true}',
  },
  {
    id: "fullstack-dag",
    labelKo: "4단계 풀스택 DAG",
    argsJson:
      '{"query":"수파배이스드리쥴스키마 설계하고 클튜 브러시 필압 구현하고 ㅂㅇㅂㅋㄷ 슬롭 정돈하고 ㅍㄹㅇㄹㅇㅌ 접근성 검증","topK":4,"includePlan":true}',
  },
  {
    id: "contrastive-wave",
    labelKo: "방향성 전환·이중 오타",
    argsJson:
      '{"query":"Prisma 대신 Drizzle 스키마 설계하고 ㅈ듀혀 브러시와 오프라인 OPFS 동기화 구현하고 ㅍㄹㅇㄹㅇㅌ 접근성 검증","topK":4,"includePlan":true}',
  },
  {
    id: "stacktrace-multineg",
    labelKo: "스택트레이스·다중 제외",
    argsJson:
      '{"query":"PostgresError: 42P01 에러 해결하고 drop Prisma and Firebase in favor of Drizzle이랑 PostgreSQL로 스키마 설계 뒤 Playwright으로 접근성 검증","topK":3,"includePlan":true}',
  },
  {
    id: "slash-inline-scopedneg",
    labelKo: "슬래시·인라인 경로·범위 부정",
    argsJson:
      '{"query":"/unslop 대시보드 간격 다듬고 3D 블렌더 모델링 말고 crates/brush-engine/src/lib.rs 메모리 레이아웃 최적화","topK":3,"includePlan":true}',
  },
  {
    id: "code-ast-deferral",
    labelKo: "코드 AST·시점 보류 게이트",
    argsJson:
      '{"query":"배포랑 플레이라이트 테스트는 나중에 하고 export const episodes = pgTable(\'episodes\', { id: uuid(\'id\').defaultRandom().primaryKey() }); 무중단 마이그레이션 점검","topK":3,"includePlan":true}',
  },
  {
    id: "git-diff-defect-guard",
    labelKo: "Git Diff 패치·무결점 가드",
    argsJson:
      '{"query":"diff --git a/server/db/schema.ts b/server/db/schema.ts\\n--- a/server/db/schema.ts\\n+++ b/server/db/schema.ts\\n@@ -1,2 +1,2 @@\\n-import { PrismaClient } from \'@prisma/client\';\\n+export const episodes = pgTable(\'episodes\', { id: uuid(\'id\').defaultRandom().primaryKey() });\\n메모리 누수나 데드락 없이 마이그레이션과 플레이라이트 검증","topK":3,"includePlan":true}',
  },
  {
    id: "multiturn-dedup-fence",
    labelKo: "멀티턴 후속·중복 제외",
    argsJson:
      '{"query":"```mermaid\\nC4Container\\n```\\n거기에 아키텍처 다이어그램이랑 오프라인 PWA 동기화 그리고 플레이라이트 접근성 검증 붙여줘","priorQuery":"수파베이스 드리즐 스키마 마이그레이션 설계","alreadyLoadedSkills":["user:postgres-drizzle-migrations"],"topK":3,"includePlan":true}',
  },
  {
    id: "retention-cli-isolation",
    labelKo: "보존 범위·CLI·파일 격리",
    argsJson:
      '{"query":"Prisma 스키마는 그대로 두고 npx playwright test --project=chromium 접근성 검증과 WebGPU 브러시 셰이더 최적화","files":"apps/web/src/gpu/brush.wgsl,e2e/studio.spec.ts","topK":3,"includePlan":true}',
  },
]);

const MCP_TOOL_CATALOG: readonly McpToolCatalogEntry[] = Object.freeze([
  {
    name: "studio.canvas.create",
    groupKo: "드로잉·캔버스",
    descriptionKo: "새 웹툰 캔버스(세로 스크롤/컷) 문서를 초기화해요.",
    sampleArgsJson: '{"title":"1화 오프닝 컷","width":800,"height":1280}',
  },
  {
    name: "studio.canvas.draw_stroke",
    groupKo: "드로잉·캔버스",
    descriptionKo: "지정 브러시, 색상, 좌표 경로로 스트로크를 캔버스에 그려요.",
    sampleArgsJson: '{"brush":"g-pen","color":"#111827","width":4,"points":[[80,120],[420,360]]}',
  },
  {
    name: "studio.canvas.add_speech_balloon",
    groupKo: "드로잉·캔버스",
    descriptionKo: "웹툰 컷 좌표에 말풍선과 대사를 배치해요.",
    sampleArgsJson: '{"text":"지금 바로 시작하자","x":400,"y":200}',
  },
  {
    name: "studio.canvas.apply_scene_fx",
    groupKo: "장면 연출·VFX",
    descriptionKo: "임팩트 프레임, 벚꽃, 마법진, 글리치 등 특수효과 레이어를 적용해요.",
    sampleArgsJson: '{"presetId":"impact-frame-burst","intensity":85,"blendMode":"screen"}',
  },
  {
    name: "studio.canvas.export_svg",
    groupKo: "드로잉·캔버스",
    descriptionKo: "현재 작업 중인 캔버스를 SVG 파일 또는 마크업으로 내보내요.",
    sampleArgsJson: '{"outFile":"/tmp/toonstudio-cut-01.svg"}',
  },
  {
    name: "studio.modeler.compile_cut",
    groupKo: "모델러·이미지 생성",
    descriptionKo: "웹툰 화풍, 카메라 샷, 조명 설정을 4패스 이미지 생성 프롬프트로 바꿔요.",
    sampleArgsJson: '{"artStyle":"hunter-action","cameraShot":"low-angle-hero","background":"노을 지는 옥상"}',
  },
  {
    name: "studio.ip.evaluate_readiness",
    groupKo: "IP 확장",
    descriptionKo: "연재 회차와 권리 BOM 상태를 기준으로 2차 IP 확장 준비도를 진단해요.",
    sampleArgsJson: '{"workTitle":"서울 게이트 브레이커","publishedEpisodes":48,"hasCleanRightsBom":true}',
  },
  {
    name: "studio.plaza.create_party",
    groupKo: "구인 광장",
    descriptionKo: "28개 세분화 직군 중에서 골라 구인 광장에 모집을 올려요.",
    sampleArgsJson: '{"title":"긴급 선화 대타 모집","roleCode":"001.003","budgetPerCutKrw":18000}',
  },
  {
    name: "studio.cafe.create_post",
    groupKo: "카페·커뮤니티",
    descriptionKo: "작품, 팀, 스튜디오, 프로젝트별 카페에 게시글과 첨부 이미지를 등록해요.",
    sampleArgsJson: '{"scope":"studio","title":"이번 주 레퍼런스 공유","imageCount":3}',
  },
  {
    name: "studio.rbac.assign_role",
    groupKo: "보안 RBAC",
    descriptionKo: "멤버의 보안 역할을 변경하고 감사 로그를 기록해요.",
    sampleArgsJson: '{"actorUserId":"u-owner","targetUserId":"u-line","roleId":"lead_artist"}',
  },
  {
    name: "studio.support.triage",
    groupKo: "AI 고객센터",
    descriptionKo: "문의 문장을 자동 분류하고 즉시 자가진단·상담원 연결 여부를 판정해요.",
    sampleArgsJson: '{"message":"OPFS 원고 저장 복구 방법을 알려주세요"}',
  },
  {
    name: "studio.skills.route",
    groupKo: "스킬 라우터 · DAG",
    descriptionKo:
      "멀티턴 후속 문맥 계승·로드 스킬 중복 제외·대조 보존 게이트·CLI 명령·19종 코드/인프라 AST·코드 펜스·Unified Git Diff 패치를 분석해 증분 직교 스킬과 파일 격리 서브에이전트 워커 패킷 DAG를 서브밀리초로 합성해요.",
    sampleArgsJson: SKILL_ROUTER_PRESETS[0].argsJson,
  },
]);

const MCP_CLIENT_CONFIG = JSON.stringify(
  {
    mcpServers: {
      toonstudio: {
        command: "node",
        args: ["tools/toonstudio-mcp/server.mjs", "--state-file", ".cache/toonstudio-mcp-state.json"],
        env: {
          TOONSTUDIO_ZERO_BILL_GUARD: "1",
        },
      },
    },
  },
  null,
  2,
);

export function StudioMcpCliBridgePanel({ showGuideLink = false }: StudioMcpCliBridgePanelProps = {}) {
  const [selectedName, setSelectedName] = useState<string>(MCP_TOOL_CATALOG[0].name);
  const [argsText, setArgsText] = useState<string>(MCP_TOOL_CATALOG[0].sampleArgsJson);
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [runOutput, setRunOutput] = useState<string | null>(null);
  const [skillRoutePreview, setSkillRoutePreview] = useState<StudioSkillRouteResultView | null>(null);
  const [running, setRunning] = useState(false);
  const stream = useStudioEcosystemStream(true);

  const selectedTool = useMemo(
    () => MCP_TOOL_CATALOG.find((t) => t.name === selectedName) ?? MCP_TOOL_CATALOG[0],
    [selectedName],
  );

  const recoveredTokens = useMemo(() => {
    if (!skillRoutePreview) return [];
    const seen = new Set<string>();
    if (skillRoutePreview.sessionCarryoverUsed) seen.add("세션 문맥 연속");
    if (skillRoutePreview.phaseLock === "readonly-audit") seen.add("위상 잠금 읽기전용 감사");
    else if (skillRoutePreview.phaseLock === "architecture-only") seen.add("위상 잠금 설계 전용");
    for (const dd of skillRoutePreview.dedupedLoadedSkills ?? []) seen.add(`활성 제외 ${dd}`);
    for (const pn of skillRoutePreview.pinnedSkills ?? []) seen.add(`핀 /${pn}`);
    for (const fl of skillRoutePreview.fencedLangsDetected ?? []) seen.add(`코드 펜스 ${fl}`);
    for (const df of skillRoutePreview.diffFilesDetected ?? []) seen.add(`Diff 경로 ${df}`);
    for (const fp of skillRoutePreview.inlineFilesDetected ?? []) seen.add(`경로 ${fp}`);
    for (const gf of skillRoutePreview.gitFilesDetected ?? []) seen.add(`Git 변경 ${gf}`);
    for (const cu of skillRoutePreview.cliUrlSignalsDetected ?? []) seen.add(`CLI·문서 ${cu}`);
    for (const cs of skillRoutePreview.codeSignaturesDetected ?? []) seen.add(`코드 AST ${cs}`);
    for (const dg of skillRoutePreview.diagnosticsDetected ?? []) seen.add(`진단 ${dg}`);
    for (const ng of skillRoutePreview.negatedTargets ?? []) seen.add(`제외됨 ${ng}`);
    for (const sk of skillRoutePreview.skills) {
      for (const im of sk.imeRecovered ?? []) seen.add(`초성·한영 ${im}`);
      for (const fz of sk.fuzzyRecovered ?? []) seen.add(`자모·오타 ${fz}`);
    }
    return Array.from(seen);
  }, [skillRoutePreview]);

  const cliCommand = `pnpm run studio:cli -- call ${selectedTool.name} --state-file .cache/toonstudio-mcp-state.json --json '${argsText}'`;

  const handleSelectTool = (tool: McpToolCatalogEntry) => {
    setSelectedName(tool.name);
    setArgsText(tool.sampleArgsJson);
    setCopiedTarget(null);
    setRunOutput(null);
    setSkillRoutePreview(null);
  };

  const handleRunTest = async () => {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(argsText) as Record<string, unknown>;
    } catch {
      setSkillRoutePreview(null);
      setRunOutput(JSON.stringify({ ok: false, error: "유효한 JSON 인자가 아니에요." }, null, 2));
      return;
    }
    setRunning(true);
    try {
      let result: unknown;
      if (selectedTool.name === "studio.modeler.compile_cut") {
        setSkillRoutePreview(null);
        result = await studioEcosystemClient.compileModelerCut({
          artStyle: String(parsed.artStyle ?? "hunter-action"),
          cameraShot: String(parsed.cameraShot ?? "low-angle-hero"),
          lighting: String(parsed.lighting ?? "golden-hour-rim"),
          backgroundPrompt: String(parsed.background ?? parsed.backgroundPrompt ?? "노을 지는 옥상"),
        });
      } else if (selectedTool.name === "studio.ip.evaluate_readiness") {
        setSkillRoutePreview(null);
        result = await studioEcosystemClient.evaluateIpReadiness({
          workTitle: String(parsed.workTitle ?? "서울 게이트 브레이커"),
          publishedEpisodes: Number(parsed.publishedEpisodes ?? 48),
          hasCleanRightsBom: Boolean(parsed.hasCleanRightsBom ?? true),
        });
      } else if (selectedTool.name === "studio.plaza.create_party") {
        setSkillRoutePreview(null);
        result = await studioEcosystemClient.createPlazaParty({
          title: String(parsed.title ?? "긴급 선화 대타 모집"),
          studioName: String(parsed.studioName ?? "MCP 자동화 스튜디오"),
          genre: String(parsed.genre ?? "modern-fantasy"),
          roleCode: String(parsed.roleCode ?? "001.003"),
          budgetPerCutKrw: Number(parsed.budgetPerCutKrw ?? 18000),
        });
      } else if (selectedTool.name === "studio.support.triage") {
        setSkillRoutePreview(null);
        result = await studioEcosystemClient.triageSupport(String(parsed.message ?? ""));
      } else if (selectedTool.name === "studio.skills.route") {
        const loadedArg = Array.isArray(parsed.alreadyLoadedSkills)
          ? parsed.alreadyLoadedSkills.map((item) => String(item))
          : parsed.alreadyLoadedSkills !== undefined
            ? String(parsed.alreadyLoadedSkills)
            : undefined;
        const routed = await studioEcosystemClient.routeSkills({
          query: String(parsed.query ?? ""),
          ...(parsed.priorQuery !== undefined ? { priorQuery: String(parsed.priorQuery) } : {}),
          ...(loadedArg !== undefined ? { alreadyLoadedSkills: loadedArg } : {}),
          ...(parsed.topK !== undefined ? { topK: Number(parsed.topK) } : {}),
          ...(parsed.files !== undefined ? { files: String(parsed.files) } : {}),
          ...(parsed.includeVirtual !== undefined ? { includeVirtual: Boolean(parsed.includeVirtual) } : {}),
          ...(parsed.includePlan !== undefined ? { includePlan: Boolean(parsed.includePlan) } : {}),
          ...(parsed.capsule !== undefined ? { capsule: Boolean(parsed.capsule) } : {}),
        });
        setSkillRoutePreview(routed);
        result = routed;
      } else {
        setSkillRoutePreview(null);
        result = {
          mode: "local-dry-run",
          tool: selectedTool.name,
          args: parsed,
          note: "캔버스·로컬 MCP 툴은 CLI 또는 MCP 서버에서 직접 실행돼요.",
        };
      }
      setRunOutput(JSON.stringify({ ok: true, tool: selectedTool.name, result }, null, 2));
    } catch (error) {
      setSkillRoutePreview(null);
      const reason =
        error instanceof Error && error.message.trim().length > 0
          ? error.message.trim()
          : "API 서버에 연결하지 못했어요.";
      setRunOutput(
        JSON.stringify(
          {
            ok: false,
            mode: "offline-preview",
            tool: selectedTool.name,
            args: parsed,
            error: reason,
            note: "실시간 API 호출에 실패해 오프라인 인자 미리보기만 표시해요. 로컬 CLI 또는 MCP 서버에서 직접 실행해 주세요.",
          },
          null,
          2,
        ),
      );
    } finally {
      setRunning(false);
    }
  };

  const handleCopy = async (target: string, text: string) => {
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      // 클립보드 API가 제한된 테스트/비보안 컨텍스트에서도 상태 피드백을 유지한다.
    }
    setCopiedTarget(target);
  };

  return (
    <section
      className="flex min-w-0 flex-col gap-4 rounded-xl border border-line bg-panel p-4 text-fg [overflow-wrap:break-word] [word-break:keep-all] sm:p-5"
      aria-label="ToonStudio MCP 및 CLI 통합 제어 브릿지"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Terminal className="size-4 shrink-0 text-fg-2" strokeWidth={1.5} aria-hidden="true" />
          <h3 className="text-sm font-medium leading-[1.4] tracking-[-0.01em] text-fg">
            MCP · CLI 통합 자동화 브릿지
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-raised/70 px-2.5 py-1 text-xs tabular-nums text-fg-2">
            <Activity className="size-3.5 shrink-0 text-fg-3" strokeWidth={1.5} aria-hidden="true" />
            JSON-RPC 2.0 · 49종 MCP (대표 {MCP_TOOL_CATALOG.length}종 테스트) · {STUDIO_ECOSYSTEM_COMMAND_IDS.length}개 커맨드 ·{" "}
            {stream.status === "connected" ? "실시간 연결" : "로컬"}
          </span>
          {showGuideLink && (
            <Link
              href="/studio/mcp"
              className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-raised/70 px-3 text-xs font-medium text-accent transition-colors duration-150 hover:bg-raised"
            >
              연동 안내 보기
              <ArrowUpRight className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            </Link>
          )}
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        {/* 모바일에서는 12개 툴 목록을 가로 스냅 레일로 배치해 세로 스크롤을 줄인다. */}
        <div
          className="flex snap-x gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] lg:flex-col lg:overflow-visible lg:pb-0"
          role="listbox"
          aria-label="MCP/CLI 툴 목록"
        >
          {MCP_TOOL_CATALOG.map((tool) => {
            const active = tool.name === selectedTool.name;
            return (
              <button
                key={tool.name}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => handleSelectTool(tool)}
                className={`min-h-12 w-56 shrink-0 snap-start rounded-lg px-3 py-2 text-left text-xs transition-colors duration-150 lg:min-h-11 lg:w-auto ${
                  active
                    ? "bg-accent-soft/75 font-medium text-fg ring-1 ring-inset ring-accent"
                    : "bg-raised/65 text-fg-2 hover:bg-raised hover:text-fg"
                }`}
              >
                <div className="truncate font-mono text-xs">{tool.name}</div>
                <div className="mt-0.5 text-xs text-fg-3">{tool.groupKo}</div>
              </button>
            );
          })}
        </div>

        <div className="flex min-w-0 flex-col gap-3 rounded-lg bg-card/90 p-3.5 text-xs sm:p-4">
          <div className="min-w-0">
            <p className="truncate font-mono text-xs font-medium text-fg">{selectedTool.name}</p>
            <p className="mt-1 leading-[1.55] text-fg-2">{selectedTool.descriptionKo}</p>
          </div>

          {selectedTool.name === "studio.skills.route" && (
            <div
              data-testid="skill-router-presets"
              className="flex flex-wrap items-center gap-1.5"
              aria-label="스킬 라우터 시나리오 프리셋"
            >
              {SKILL_ROUTER_PRESETS.map((preset) => {
                const isSelected = argsText === preset.argsJson;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setArgsText(preset.argsJson);
                      setCopiedTarget(null);
                    }}
                    className={`inline-flex min-h-11 items-center rounded-lg px-2.5 py-1 text-xs transition-colors duration-150 ${
                      isSelected
                        ? "bg-accent-soft/80 font-medium text-fg ring-1 ring-inset ring-accent"
                        : "bg-raised/70 text-fg-2 hover:bg-raised hover:text-fg"
                    }`}
                  >
                    {preset.labelKo}
                  </button>
                );
              })}
            </div>
          )}

          <label className="flex flex-col gap-1 text-fg-2">
            <span>인자 JSON</span>
            <textarea
              rows={2}
              value={argsText}
              onChange={(e) => setArgsText(e.target.value)}
              spellCheck={false}
              className="rounded-lg border border-line bg-panel px-3 py-2 font-mono text-xs text-fg [word-break:normal]"
            />
          </label>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={running}
              onClick={() => {
                void handleRunTest();
              }}
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-medium text-on-accent transition-opacity duration-150 hover:opacity-90 disabled:opacity-50 sm:w-auto sm:self-start"
            >
              <Play className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              {running ? "실행 중…" : "브라우저 즉시 실행 테스트"}
            </button>

            {selectedTool.name === "studio.skills.route" && skillRoutePreview && (
              <div
                data-testid="skill-router-dag-preview"
                className="flex flex-col gap-2.5 rounded-lg border border-line bg-panel/90 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-fg">{skillRoutePreview.engine}</span>
                  <div className="flex flex-wrap items-center gap-1.5 tabular-nums text-fg-2">
                    <span className="rounded bg-raised/80 px-2 py-0.5 font-mono">
                      {skillRoutePreview.routeUs} µs
                    </span>
                    <span className="rounded bg-raised/80 px-2 py-0.5">
                      팀 커버리지{" "}
                      {skillRoutePreview.collectiveCoveragePct ??
                        skillRoutePreview.skills[0]?.facetCoveragePct ??
                        0}
                      %
                    </span>
                    {skillRoutePreview.activationBundle && (
                      <span className="rounded bg-raised/80 px-2 py-0.5">
                        {skillRoutePreview.activationBundle.parallelWaves}웨이브 · 동시{" "}
                        {skillRoutePreview.activationBundle.maxConcurrency}
                        {skillRoutePreview.activationBundle.parallelSpeedup &&
                        skillRoutePreview.activationBundle.parallelSpeedup > 1
                          ? ` · 가속 ${skillRoutePreview.activationBundle.parallelSpeedup}x`
                          : ""}
                      </span>
                    )}
                    {skillRoutePreview.activationBundle?.workPackets &&
                      skillRoutePreview.activationBundle.workPackets.length > 0 && (
                        <span className="rounded bg-raised/80 px-2 py-0.5">
                          워커 패킷 {skillRoutePreview.activationBundle.workPackets.length}개
                        </span>
                      )}
                    <span className="rounded bg-raised/80 px-2 py-0.5">
                      {skillRoutePreview.totalMatched}개 직교 스킬
                    </span>
                    {skillRoutePreview.activationBundle?.batchDirective && (
                      <button
                        type="button"
                        onClick={() => {
                          void handleCopy(
                            "bundle",
                            skillRoutePreview.activationBundle?.batchDirective ?? "",
                          );
                        }}
                        className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-accent-soft/80 px-2.5 py-1 text-xs font-medium text-fg transition-colors duration-150 hover:bg-accent-soft"
                      >
                        {copiedTarget === "bundle" ? "번들 복사됨" : "번들 일괄 복사"}
                      </button>
                    )}
                  </div>
                </div>

                {(recoveredTokens.length > 0 ||
                  (skillRoutePreview.uncoveredFacets && skillRoutePreview.uncoveredFacets.length > 0)) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {recoveredTokens.map((chip) => (
                      <span
                        key={chip}
                        className="rounded bg-accent-soft/70 px-2 py-0.5 font-mono text-xs text-fg"
                      >
                        {chip}
                      </span>
                    ))}
                    {skillRoutePreview.uncoveredFacets && skillRoutePreview.uncoveredFacets.length > 0 && (
                      <span className="rounded bg-raised px-2 py-0.5 text-xs text-fg-3">
                        미커버 패싯: {skillRoutePreview.uncoveredFacets.join(" · ")}
                      </span>
                    )}
                  </div>
                )}

                {skillRoutePreview.executionPlan && skillRoutePreview.executionPlan.length > 0 ? (
                  <ol className="grid gap-1.5 sm:grid-cols-2">
                    {skillRoutePreview.executionPlan.map((step) => {
                      const copyKey = `step-${step.step}`;
                      const laneId = step.laneId ?? `W${step.step}`;
                      const pkt = skillRoutePreview.activationBundle?.workPackets?.find(
                        (item) => item.laneId === laneId,
                      );
                      const isoLabel =
                        pkt?.isolationMode === "disjoint-files"
                          ? "파일 분리"
                          : pkt?.isolationMode === "cow-worktree"
                            ? "CoW 워크트리"
                            : pkt?.isolationMode === "readonly-shared"
                              ? "읽기전용 공유"
                              : null;
                      const laneTag = step.laneId
                        ? `${step.laneId}${step.executionMode === "parallel" ? " · 병렬" : ""}`
                        : null;
                      const depTag =
                        step.dependsOnSteps && step.dependsOnSteps.length > 0
                          ? `선행 ${step.dependsOnSteps.map((d) => `#${d}`).join(", ")}`
                          : null;
                      return (
                        <li
                          key={`${step.step}-${step.skill}`}
                          className="flex min-w-0 flex-col gap-1 rounded-md bg-raised/60 px-2.5 py-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5 tabular-nums">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="text-xs font-medium text-accent">{step.phaseKo}</span>
                              {laneTag && (
                                <span className="rounded bg-panel/85 px-1.5 py-0.5 font-mono text-xs text-fg-2">
                                  {laneTag}
                                </span>
                              )}
                              {isoLabel && (
                                <span className="rounded bg-accent-soft/65 px-1.5 py-0.5 text-xs text-fg">
                                  {isoLabel}
                                </span>
                              )}
                              {depTag && (
                                <span className="font-mono text-xs text-fg-3">{depTag}</span>
                              )}
                            </div>
                            <span className="font-mono text-xs text-fg-3">신뢰도 {step.confidence}%</span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-mono text-xs font-medium text-fg">
                              {step.skill}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                void handleCopy(copyKey, step.activation);
                              }}
                              className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg bg-panel/80 px-2.5 text-xs text-fg-2 transition-colors duration-150 hover:bg-panel hover:text-fg"
                            >
                              {copiedTarget === copyKey ? "지시문 복사됨" : "활성 복사"}
                            </button>
                          </div>
                          {step.targetFacets.length > 0 && (
                            <div className="truncate text-xs text-fg-2">
                              패싯: {step.targetFacets.join(" · ")}
                            </div>
                          )}
                          {pkt?.scopedFiles && pkt.scopedFiles.length > 0 && (
                            <div className="truncate font-mono text-xs text-fg-2">
                              담당 파일: {pkt.scopedFiles.join(" · ")}
                            </div>
                          )}
                          {step.gateCheckKo && (
                            <div className="truncate text-xs text-fg-3">
                              게이트: {step.gateCheckKo}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <ul className="grid gap-1.5 sm:grid-cols-2">
                    {skillRoutePreview.skills.map((sk) => (
                      <li
                        key={sk.folder}
                        className="flex min-w-0 flex-col gap-0.5 rounded-md bg-raised/60 px-2.5 py-2"
                      >
                        <div className="flex items-center justify-between gap-2 tabular-nums">
                          <span className="truncate font-mono text-xs font-medium text-fg">
                            {sk.name}
                          </span>
                          <span className="font-mono text-xs text-fg-3">{sk.confidence}%</span>
                        </div>
                        <div className="truncate text-xs text-fg-2">
                          패싯: {sk.matchedFacets.join(" · ")}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {runOutput && (
              <pre
                role="status"
                className="max-h-40 max-w-full overflow-auto rounded-lg bg-panel/80 p-2.5 font-mono text-xs text-fg [word-break:normal]"
              >
                {runOutput}
              </pre>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-fg-2">CLI 실행 명령</span>
              <button
                type="button"
                onClick={() => {
                  void handleCopy("cli", cliCommand);
                }}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-raised/70 px-3 text-xs text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg"
              >
                {copiedTarget === "cli" ? (
                  <Check className="size-3.5 text-good" strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Copy className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                )}
                {copiedTarget === "cli" ? "CLI 명령 복사됨" : "CLI 명령 복사"}
              </button>
            </div>
            <pre className="max-w-full overflow-x-auto rounded-lg bg-panel/80 p-2.5 font-mono text-xs text-fg [word-break:normal]">
              {cliCommand}
            </pre>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-fg-2">MCP 클라이언트 설정 (`mcpServers`)</span>
              <button
                type="button"
                onClick={() => {
                  void handleCopy("mcp", MCP_CLIENT_CONFIG);
                }}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-raised/70 px-3 text-xs text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg"
              >
                {copiedTarget === "mcp" ? (
                  <Check className="size-3.5 text-good" strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Copy className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                )}
                {copiedTarget === "mcp" ? "MCP 설정 복사됨" : "MCP 설정 복사"}
              </button>
            </div>
            <pre className="max-w-full overflow-x-auto rounded-lg bg-panel/80 p-2.5 font-mono text-xs text-fg-2 [word-break:normal]">
              {MCP_CLIENT_CONFIG}
            </pre>
          </div>

          {stream.events.length > 0 && (
            <div className="flex flex-col gap-1 border-t border-line pt-2.5">
              <span className="font-medium text-fg-2">실시간 생태계 SSE 이벤트 ({stream.events.length}건)</span>
              <ul className="space-y-1 font-mono text-xs text-fg-3 [word-break:normal]">
                {stream.events.slice(0, 5).map((evt) => (
                  <li key={evt.id} className="truncate">
                    [{evt.type}] {JSON.stringify(evt.payload)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
