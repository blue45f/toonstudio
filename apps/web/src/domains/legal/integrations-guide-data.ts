/**
 * 공개 MCP · CLI · 스킬 · 로컬 GPU · 플러그인 연동 안내 페이지(/integrations) 데이터.
 *
 * 현재 저장소에 구현된 도구(`tools/toonstudio-mcp/server.mjs`, `tools/toonstudio-mcp/cli.mjs`,
 * `tools/toonstudio-mcp/skills/toonstudio-creator/SKILL.md`, `tools/toonstudio-mcp/plugin.json`,
 * `/studio/mcp`, `/devices`, `/watch`, `/studio/ai-runtime`, `/developers`, Rights BOM)와
 * 향후 베타 확장 예정(글로벌 `npx toonstudio` 배포, 원격 Streamable HTTP MCP,
 * WebRTC E2EE P2P 홈 GPU 분산 렌더)을 엄격히 구분한다.
 * 실제 키·비밀값은 절대 넣지 않고 환경변수 자리표시자만 쓴다.
 */

export type IntegrationGuideTabId = "mcp" | "cli" | "local-gpu" | "plugins";
export type IntegrationMaturity = "current" | "beta";
export type McpClientSnippetId = "claude-desktop" | "cursor" | "antigravity";

export interface BilingualCopy {
  readonly ko: string;
  readonly en: string;
}

export interface IntegrationGuideTab {
  readonly id: IntegrationGuideTabId;
  readonly domain: "3d" | "collab" | "character" | "market";
  readonly label: BilingualCopy;
  readonly caption: BilingualCopy;
}

export interface IntegrationSnippet {
  readonly id: string;
  readonly clientId?: McpClientSnippetId;
  readonly label: BilingualCopy;
  readonly fileHint: BilingualCopy;
  readonly maturity: IntegrationMaturity;
  readonly note: BilingualCopy;
  readonly code: string;
}

export interface IntegrationBridgeStep {
  readonly step: string;
  readonly title: BilingualCopy;
  readonly body: BilingualCopy;
  readonly maturity: IntegrationMaturity;
  readonly detail: BilingualCopy;
}

export interface IntegrationFormatSpec {
  readonly id: string;
  readonly format: BilingualCopy;
  readonly direction: BilingualCopy;
  readonly fidelity: BilingualCopy;
  readonly rightsGate: BilingualCopy;
  readonly maturity: IntegrationMaturity;
}

export interface IntegrationQuickLink {
  readonly href: string;
  readonly label: BilingualCopy;
  readonly caption: BilingualCopy;
  readonly maturity: IntegrationMaturity;
}

export const INTEGRATION_GUIDE_TABS: readonly IntegrationGuideTab[] = [
  {
    id: "mcp",
    domain: "3d",
    label: { ko: "MCP 연동", en: "MCP setup" },
    caption: { ko: "Claude · Cursor · Antigravity & 3D 브리지", en: "Claude, Cursor, Antigravity & 3D bridge" },
  },
  {
    id: "cli",
    domain: "collab",
    label: { ko: "스킬 · 유저 CLI", en: "Skills & CLI" },
    caption: { ko: "toonstudio-creator 스킬 · CLI · npx 안내", en: "toonstudio-creator skill, CLI & npx" },
  },
  {
    id: "local-gpu",
    domain: "character",
    label: { ko: "내 PC GPU · 로컬 AI", en: "Home GPU & local AI" },
    caption: { ko: "Ollama ₩0 로컬 AI · 유휴 GPU · /devices · /watch", en: "Zero-cost Ollama, idle GPU, /devices & /watch" },
  },
  {
    id: "plugins",
    domain: "market",
    label: { ko: "플러그인 · 파일 왕복", en: "Plugins & roundtrip" },
    caption: { ko: "PSD · CLIP · GLB · VRM 규격과 권리 검수", en: "PSD, CLIP, GLB & VRM specs + Rights BOM" },
  },
] as const;

export const INTEGRATION_HERO_KPIS: readonly {
  readonly id: string;
  readonly value: BilingualCopy;
  readonly domain: "3d" | "collab" | "character" | "market";
  readonly label: BilingualCopy;
  readonly hint: BilingualCopy;
  readonly maturity: IntegrationMaturity;
}[] = [
  {
    id: "mcp-tools",
    value: { ko: "48종", en: "48" },
    domain: "3d",
    label: { ko: "표준 JSON-RPC 2.0 MCP 툴", en: "Standard JSON-RPC 2.0 MCP tools" },
    hint: { ko: "AI 14모드 · Resources 4 · Prompts 4 · 5단계 공정", en: "14 AI modes · 4 resources · 4 prompts · 5-stage workflow" },
    maturity: "current",
  },
  {
    id: "agent-skill",
    value: { ko: "1명령", en: "1 cmd" },
    domain: "collab",
    label: { ko: "공식 에이전트 스킬 설치", en: "Official Agent Skill scaffold" },
    hint: { ko: "toonstudio-creator SKILL.md · init-skill", en: "toonstudio-creator SKILL.md · init-skill" },
    maturity: "current",
  },
  {
    id: "local-ai",
    value: { ko: "₩0", en: "$0" },
    domain: "character",
    label: { ko: "로컬 Ollama · 기기 페어링", en: "Local Ollama & device pairing" },
    hint: { ko: "외부 전송 0B · /devices · /watch", en: "Zero-egress · /devices & /watch" },
    maturity: "current",
  },
  {
    id: "formats",
    value: { ko: "6종", en: "6" },
    domain: "market",
    label: { ko: "표준 입출력 · 에셋 검수 규격", en: "Standard roundtrip & QC formats" },
    hint: { ko: "PSD · CLIP · GLB · VRM · SKP · SVG", en: "PSD · CLIP · GLB · VRM · SKP · SVG" },
    maturity: "current",
  },
] as const;

export const MCP_CLIENT_SNIPPETS: readonly IntegrationSnippet[] = [
  {
    id: "mcp-claude-desktop",
    clientId: "claude-desktop",
    label: { ko: "Claude Desktop", en: "Claude Desktop" },
    fileHint: { ko: "~/Library/Application Support/Claude/claude_desktop_config.json", en: "claude_desktop_config.json" },
    maturity: "current",
    note: {
      ko: "로컬 작업 폴더에서 48종 표준 STDIO MCP 서버(AI 14모드 · Resources 4 · Prompts 4)를 기동해요. TOONSTUDIO_ZERO_BILL_GUARD=1로 ₩0 무과금 가드를 유지하고 원고 원본(OPFS)은 --state-file에 분리 기록해요.",
      en: "Starts the local 48-tool STDIO MCP server (14 AI modes, 4 resources, 4 prompts) with TOONSTUDIO_ZERO_BILL_GUARD=1 and isolates session state into --state-file without overwriting browser OPFS manuscripts.",
    },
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
              TOONSTUDIO_API_TOKEN: "${TOONSTUDIO_API_TOKEN}",
            },
          },
        },
      },
      null,
      2,
    ),
  },
  {
    id: "mcp-cursor",
    clientId: "cursor",
    label: { ko: "Cursor IDE", en: "Cursor IDE" },
    fileHint: { ko: ".cursor/mcp.json (프로젝트 루트)", en: ".cursor/mcp.json (workspace root)" },
    maturity: "current",
    note: {
      ko: "팀 저장소 루트에 두면 모든 팀원이 같은 48종 MCP 툴과 ₩0 무과금 가드 구성을 공유해요. 실제 토큰은 로컬 셸 환경변수에서만 주입하세요.",
      en: "Place at the workspace root so everyone shares identical 48-tool MCP and $0 Zero-Bill guard settings. Inject tokens via local shell env only.",
    },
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
              TOONSTUDIO_API_TOKEN: "${TOONSTUDIO_API_TOKEN}",
            },
          },
        },
      },
      null,
      2,
    ),
  },
  {
    id: "mcp-antigravity",
    clientId: "antigravity",
    label: { ko: "Antigravity · Gemini CLI", en: "Antigravity · Gemini CLI" },
    fileHint: { ko: "~/.gemini/antigravity/mcp_config.json", en: "~/.gemini/antigravity/mcp_config.json" },
    maturity: "current",
    note: {
      ko: "Antigravity와 Gemini CLI에서 툰스튜디오 48종 STDIO 브리지(₩0 가드 포함)와 Blender 5.3 로컬 3D 에셋 파이프라인을 나란히 연결하는 예시예요.",
      en: "Configures the 48-tool ToonStudio STDIO MCP (with $0 Zero-Bill guard) alongside the local Blender 5.3 3D asset bridge in Antigravity and Gemini CLI.",
    },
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
              TOONSTUDIO_API_TOKEN: "${TOONSTUDIO_API_TOKEN}",
            },
          },
        },
      },
      null,
      2,
    ),
  },
] as const;

export const MCP_3D_BRIDGE_STEPS: readonly IntegrationBridgeStep[] = [
  {
    step: "01",
    title: { ko: "AI 3D 초안 생성 (Tripo · Meshy)", en: "AI 3D draft (Tripo · Meshy)" },
    body: {
      ko: "소품·건축 원형을 Tripo 또는 Meshy MCP로 초안 생성한 뒤 GLB 파일로 로컬 작업 폴더에 내려받습니다.",
      en: "Generate prop or architectural blockouts via Tripo or Meshy MCP and download raw GLB drafts locally.",
    },
    maturity: "current",
    detail: { ko: "로컬 에셋 팩토리 단계", en: "Local asset factory stage" },
  },
  {
    step: "02",
    title: { ko: "Blender 5.3 정밀 정리 (blend-ai · blender-mcp)", en: "Blender 5.3 cleanup (blend-ai · blender-mcp)" },
    body: {
      ko: "로컬 Blender 5.3 소켓(9876/9877)으로 실측 미터 단위(1.0 = 1m), 바닥 Z=0 정렬, 1~2단 미세 베벨과 UV 언랩을 적용합니다.",
      en: "Normalize metric scale (1.0 = 1 m), Z=0 grounding, micro-bevels and UV unwrap over local Blender 5.3 sockets (9876/9877).",
    },
    maturity: "current",
    detail: { ko: "비매니폴드 0 · UV 여백 >= 0.015", en: "0 non-manifold · UV margin >= 0.015" },
  },
  {
    step: "03",
    title: { ko: "매니폴드 · 용량 게이트 검수", en: "Manifold & budget audit" },
    body: {
      ko: "GLB 경량화·메시 품질 분석과 4면 턴테이블 썸네일 검수를 거쳐 웹 3D 배경(/studio/bg3d)과 마켓 규격에 맞춥니다.",
      en: "Verify mesh topology, triangle budgets and multi-angle thumbnails before importing into /studio/bg3d or Market.",
    },
    maturity: "current",
    detail: { ko: "GLB · VRM 1.0 표준 반입", en: "Standard GLB & VRM 1.0 intake" },
  },
  {
    step: "04",
    title: { ko: "원격 Streamable HTTP MCP 동기화", en: "Remote Streamable HTTP MCP sync" },
    body: {
      ko: "운영자 승인 OAuth scope 기반의 원격 클라우드 MCP 엔드포인트로 웹 캔버스·3D 씬에 직접 푸시하는 흐름을 준비 중입니다.",
      en: "Operator-approved OAuth-scoped Streamable HTTP MCP push directly into live web canvases and 3D scenes.",
    },
    maturity: "beta",
    detail: { ko: "베타 확장 예정 (현재 로컬 STDIO 우선)", en: "Upcoming beta (local STDIO first)" },
  },
] as const;

export const AGENT_SKILL_SNIPPET: IntegrationSnippet = {
  id: "toonstudio-agent-skill",
  label: { ko: "ToonStudio 공식 에이전트 스킬 설치 (toonstudio-creator)", en: "Install official ToonStudio Agent Skill (toonstudio-creator)" },
  fileHint: { ko: "tools/toonstudio-mcp/skills/toonstudio-creator/SKILL.md", en: "tools/toonstudio-mcp/skills/toonstudio-creator/SKILL.md" },
  maturity: "current",
  note: {
    ko: "Claude Code, Cursor, Codex, Gemini CLI, Antigravity에 48종 표준 MCP 툴(AI 14모드·Resources 4·Prompts 4)과 웹 5단계 창작 공정(01 기획·콘티 → 02 3D·소재·리서치 → 03 작화·채색·식자 → 04 검수·연재 협업 → 05 출고·독자 발견) 및 Rights BOM 안전 규칙을 한 번에 주입해요.",
    en: "Scaffolds the official 48-tool MCP skill (14 AI modes, 4 resources, 4 prompts), the 5-stage web production workflow (01 Plan -> 02 3D & Assets -> 03 Draw & Letter -> 04 Review & Collab -> 05 Publish & Discover), and Rights BOM safety rules.",
  },
  code: [
    "# 1. Scaffold official toonstudio-creator SKILL.md into your agent skills folder",
    "node tools/toonstudio-mcp/cli.mjs init-skill ./agent-skills",
    "",
    "# 2. Verify plugin manifest & MCP config integrity",
    "node tools/toonstudio-mcp/cli.mjs verify-plugin tools/toonstudio-mcp/plugin.json",
    "node tools/toonstudio-mcp/cli.mjs doctor",
    "",
    "# 3. Print ready-to-paste client MCP config",
    "node tools/toonstudio-mcp/cli.mjs mcp-config --client cursor",
  ].join("\n"),
};

export const CLI_QUICKSTART_SNIPPET: IntegrationSnippet = {
  id: "cli-quickstart",
  label: { ko: "유저 · 개발자용 CLI 빠른 시작", en: "User & developer CLI quick start" },
  fileHint: { ko: "로컬 실행: pnpm run studio:cli · 글로벌 배포 예정: npx toonstudio", en: "Local runner: pnpm run studio:cli · Planned npm alias: npx toonstudio" },
  maturity: "current",
  note: {
    ko: "현재는 저장소 내 `pnpm run studio:cli` 및 `node tools/toonstudio-mcp/cli.mjs`로 바로 실행합니다. 별도 클론 없이 쓰는 글로벌 `npx toonstudio` 패키지는 베타 공개 배포를 준비 중입니다.",
    en: "Runs today via `pnpm run studio:cli` or `node tools/toonstudio-mcp/cli.mjs`. Standalone zero-clone `npx toonstudio` npm distribution is queued for public beta.",
  },
  code: [
    "# Live today: inspect tools and execute local canvas pipeline",
    "pnpm run studio:cli -- list",
    "pnpm run studio:cli -- call studio.canvas.create --state-file /tmp/ts.json --json '{\"title\":\"ep-01-opening\",\"width\":800,\"height\":1280}'",
    "pnpm run studio:cli -- call studio.canvas.draw_stroke --state-file /tmp/ts.json --json '{\"brush\":\"g-pen\",\"points\":[[80,120],[420,360]]}'",
    "pnpm run studio:cli -- call studio.canvas.apply_scene_fx --state-file /tmp/ts.json --json '{\"presetId\":\"impact-frame-burst\",\"intensity\":84}'",
    "pnpm run studio:cli -- call studio.canvas.export_svg --state-file /tmp/ts.json --json '{\"outFile\":\"/tmp/cut-01.svg\"}'",
    "",
    "# Upcoming beta (planned global npm CLI package):",
    "# npx toonstudio init-skill ~/.gemini/config/skills",
    "# npx toonstudio doctor",
  ].join("\n"),
};

export const OLLAMA_LOCAL_AI_SNIPPET: IntegrationSnippet = {
  id: "ollama-local-ai",
  label: { ko: "내 PC 로컬 AI (Ollama ₩0 완전 오프라인 연결)", en: "Local PC AI (Ollama $0 offline runtime)" },
  fileHint: { ko: "/studio/ai-runtime · 외부 전송 0바이트", en: "/studio/ai-runtime · zero external egress" },
  maturity: "current",
  note: {
    ko: "집 데스크톱 PC나 맥북의 남는 GPU/Apple Silicon에서 Ollama를 띄우고 `/studio/ai-runtime`에 연결하면 원고·대사 초안이 외부 서버로 나가지 않습니다.",
    en: "Run Ollama on your own desktop GPU or Apple Silicon and bind it in `/studio/ai-runtime` so confidential scripts never leave your machine.",
  },
  code: [
    "# 1. Start local Ollama with CORS allowed for ToonStudio web origin",
    "OLLAMA_ORIGINS=\"https://www.toonstudio.cloud,http://localhost:5173\" ollama serve",
    "",
    "# 2. Pull a lightweight local model for dialogue & panel beat drafting",
    "ollama pull qwen2.5:7b",
    "",
    "# 3. Verify local endpoint health before pasting into /studio/ai-runtime",
    "curl -s http://127.0.0.1:11434/api/tags | jq '.models[].name'",
  ].join("\n"),
};

export const HOME_GPU_OFFLOAD_STEPS: readonly IntegrationBridgeStep[] = [
  {
    step: "01",
    title: { ko: "브라우저 WebGPU · OPFS 로컬 정본", en: "Browser WebGPU & OPFS local authority" },
    body: {
      ko: "지금 바로 현재 PC·태블릿 브라우저 GPU로 브러시·필터·3D 선화를 ₩0 비용으로 처리하고 원본을 OPFS에 안전하게 보관합니다.",
      en: "Accelerates brushes, filters and 3D line-art on your current device GPU at $0 while keeping manuscript authority in OPFS.",
    },
    maturity: "current",
    detail: { ko: "/studio/environment 즉시 점검", en: "Check live in /studio/environment" },
  },
  {
    step: "02",
    title: { ko: "멀티 프로바이더 무료 AI 라우팅 · 로컬 Ollama", en: "Multi-provider free AI waterfall & local Ollama" },
    body: {
      ko: "Gemini 무료 한도(gemini-2.5-flash), Cloudflare Workers AI 일일 무료 Neurons, 내 PC Ollama(`/studio/ai-runtime`)와 개인 BYOK 키(Claude·OpenAI 등)를 Zero-Bill 가드로 묶어 자동 과금 없이 연결합니다.",
      en: "Routes across Gemini Free (gemini-2.5-flash), Cloudflare Workers AI daily free Neurons, self-hosted Ollama (`/studio/ai-runtime`) and user BYOK keys (Claude, OpenAI) behind a strict Zero-Bill guard with zero auto-charge.",
    },
    maturity: "current",
    detail: { ko: "/studio/ai-runtime · /settings/ai", en: "Live now in /studio/ai-runtime & /settings/ai" },
  },
  {
    step: "03",
    title: { ko: "보조 기기 · 스마트워치 크라운 페어링", en: "Companion devices & smartwatch crown" },
    body: {
      ko: "터미널 없이 `/devices`와 `/watch`에서 스마트폰 QR 팔레트, 풋 페달, MIDI 다이얼, 워치 크라운·3초 콘티 패드를 연결합니다.",
      en: "Pair phone QR palettes, foot pedals, MIDI dials and the smartwatch crown/3s thumbnail pad via `/devices` and `/watch`.",
    },
    maturity: "current",
    detail: { ko: "/devices · /watch 원클릭 체험", en: "One-click in /devices & /watch" },
  },
  {
    step: "04",
    title: { ko: "내 집 데스크톱 유휴 GPU 원격 노드 (WebRTC E2EE P2P)", en: "Home desktop idle GPU node (WebRTC E2EE P2P)" },
    body: {
      ko: "외출 중 아이패드·노트북에서 작업할 때 집에 켜 둔 본인 데스크톱 PC의 남는 GPU로 3D 베이킹·대형 렌더를 암호화 오프로드하는 목표 구조입니다.",
      en: "Planned MLS/SFrame E2EE WebRTC P2P offload from mobile/tablet directly to your own idle desktop GPU at home—no third-party workers.",
    },
    maturity: "beta",
    detail: { ko: "베타 확장 예정 · /about/technology/infrastructure", en: "Upcoming beta · /about/technology/infrastructure" },
  },
] as const;

export const PLUGIN_FORMAT_SPECS: readonly IntegrationFormatSpec[] = [
  {
    id: "psd",
    format: { ko: "PSD (Photoshop)", en: "PSD (Photoshop)" },
    direction: { ko: "가져오기 · 내보내기", en: "Import & Export" },
    fidelity: {
      ko: "ag-psd 기반 레이어 트리, 블렌드 모드, 불투명도, 텍스트 메타 보존",
      en: "Layer tree, blend modes, opacity and text metadata via ag-psd",
    },
    rightsGate: { ko: "내보내기 전 Rights BOM 라이선스 검사", en: "Pre-export Rights BOM license gate" },
    maturity: "current",
  },
  {
    id: "clip",
    format: { ko: "CLIP (Clip Studio)", en: "CLIP (Clip Studio)" },
    direction: { ko: "가져오기 (메타·래스터 추출)", en: "Import (raster & meta)" },
    fidelity: {
      ko: "SQLite 헤더 파싱으로 캔버스 치수·미리보기·레이어 구조 해석 (특수 3D 독점 노드 제외)",
      en: "Parses SQLite container for canvas bounds, preview and standard layers (proprietary 3D nodes excluded)",
    },
    rightsGate: { ko: "외부 파일 출처 태그 자동 기록", en: "Auto-records external source provenance" },
    maturity: "current",
  },
  {
    id: "glb",
    format: { ko: "GLB / glTF 2.0", en: "GLB / glTF 2.0" },
    direction: { ko: "가져오기 · 씬 배치 · 내보내기", en: "Import, stage & export" },
    fidelity: {
      ko: "PBR 재질, KTX2/Meshopt 압축, 미터 단위·바닥 Z=0/Y=0 정렬, HLR 선화 추출",
      en: "PBR materials, KTX2/Meshopt compression, metric grounding and HLR line-art extraction",
    },
    rightsGate: { ko: "상업용/개인용 권리 및 3D 출처 영수증 연동", en: "Commercial/personal scope & 3D provenance receipt" },
    maturity: "current",
  },
  {
    id: "vrm",
    format: { ko: "VRM 1.0", en: "VRM 1.0" },
    direction: { ko: "가져오기 · 포즈 · 표정 연동", en: "Import, pose & expressions" },
    fidelity: {
      ko: "@pixiv/three-vrm 기반 휴머노이드 본, IK 포즈, 표정 블렌드셰이프, 스프링 본 지원",
      en: "Humanoid bones, IK posing, facial blendshapes and spring bones via @pixiv/three-vrm",
    },
    rightsGate: { ko: "VRM 메타 라이선스(상업·재배포 범위) 자동 표시", en: "Reads VRM embedded commercial/redistribution flags" },
    maturity: "current",
  },
  {
    id: "skp",
    format: { ko: "SKP (SketchUp)", en: "SKP (SketchUp)" },
    direction: { ko: "가져오기 (로컬 변환)", en: "Import (local conversion)" },
    fidelity: {
      ko: "openskp 기반 컴포넌트 계층·카메라 시점 변환 후 3D 배경 스튜디오로 반입",
      en: "Converts component hierarchy and camera views into /studio/bg3d via openskp",
    },
    rightsGate: { ko: "배경 에셋 구매 영수증·라이선스 범위 점검", en: "Checks background asset license scope before export" },
    maturity: "current",
  },
  {
    id: "webworker-plugin",
    format: { ko: "WebWorker 샌드박스 플러그인", en: "WebWorker sandbox plugins" },
    direction: { ko: "필터 · AST 읽기 확장", en: "Filter & read-only AST plugins" },
    fidelity: {
      ko: "원본 비트맵 반출 없이 컷·말풍선 AST 조회 및 격리 WebWorker 톤 필터 실행",
      en: "Least-privilege read-only panel AST access and isolated WebWorker tone filters",
    },
    rightsGate: { ko: "HMAC 서명 웹훅 및 권한 범위(scope) 심사", en: "HMAC signed webhooks & scoped permission review" },
    maturity: "beta",
  },
] as const;

export const RIGHTS_BOM_SAMPLE_SNIPPET: IntegrationSnippet = {
  id: "rights-bom-sample",
  label: { ko: "출하 전 Rights BOM 검수 영수증 예시", en: "Pre-export Rights BOM receipt sample" },
  fileHint: { ko: "rights-bom-manifest.json (로컬 검수 출력 구조)", en: "rights-bom-manifest.json (local preflight output)" },
  maturity: "current",
  note: {
    ko: "내보내기 단계에서 원고에 포함된 3D 배경·폰트·브러시·외부 소재의 라이선스를 한 장으로 묶어 상업 연재 안전 여부를 fail-closed 방식으로 확인합니다.",
    en: "Aggregates licenses for every 3D background, font, brush and external asset in the episode to verify commercial safety fail-closed before export.",
  },
  code: JSON.stringify(
    {
      schema: "toonstudio.rights-bom.v1",
      episodeId: "ep-01-opening",
      commercialSafe: true,
      items: [
        { kind: "3d-scene", source: "alley-noon-set.glb", license: "commercial-single-seat", verified: true },
        { kind: "vrm-rig", source: "lead-character.vrm", license: "vrm-commercial-ok", verified: true },
        { kind: "font", source: "Pretendard-Bold", license: "OFL-1.1", verified: true },
      ],
    },
    null,
    2,
  ),
};

export const INTEGRATION_RELATED_LINKS: readonly IntegrationQuickLink[] = [
  {
    href: "/studio/mcp",
    label: { ko: "스튜디오 내부 MCP · CLI 제어실", en: "Studio MCP & CLI console" },
    caption: { ko: "프로젝트 연동 브리지 상태 확인과 48종 툴 · AI 14모드 · Resources 4 · Prompts 4 레퍼런스", en: "Inspect live project bridge status and all 48 tools, 14 AI modes, 4 resources & 4 prompts" },
    maturity: "current",
  },
  {
    href: "/devices",
    label: { ko: "보조 기기 · 유휴 GPU 허브", en: "Multi-device & GPU hub" },
    caption: { ko: "태블릿·QR 팔레트·풋 페달·E-Ink 및 로컬 환경 점검", en: "Pair tablets, QR palettes, foot pedals and inspect local readiness" },
    maturity: "current",
  },
  {
    href: "/watch",
    label: { ko: "스마트워치 컴패니언", en: "Smartwatch companion" },
    caption: { ko: "크라운 브러시 굵기·줌 다이얼과 3초 콘티 패드 체험", en: "Try digital crown brush/zoom dial and 3-second thumbnail pad" },
    maturity: "current",
  },
  {
    href: "/about/technology/infrastructure",
    label: { ko: "분산 · 무료 인프라 구성도", en: "Distributed & free infra blueprint" },
    caption: { ko: "Cloudflare 엣지·서울 원점·무료 AI 워터폴·홈 P2P 로드맵", en: "Edge, Seoul origin, free AI waterfall and home P2P roadmap" },
    maturity: "current",
  },
  {
    href: "/developers",
    label: { ko: "개발자 · 오픈 API 계약", en: "Developers & Open API" },
    caption: { ko: "REST 매니페스트, HMAC 웹훅 서명과 OAuth scope 확인", en: "REST manifest, HMAC webhook signing and OAuth scopes" },
    maturity: "current",
  },
  {
    href: "/studio/ai-runtime",
    label: { ko: "개인 로컬 AI 런타임 (Ollama)", en: "Personal local AI runtime" },
    caption: { ko: "내 PC에서 직접 실행하는 ₩0 오프라인 LLM 추론 서버 연결", en: "Connect your own $0 local Ollama inference endpoint" },
    maturity: "current",
  },
] as const;
