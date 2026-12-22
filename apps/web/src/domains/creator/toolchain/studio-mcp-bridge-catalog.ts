export interface McpToolCatalogEntry {
  readonly name: string;
  readonly groupKo: string;
  readonly descriptionKo: string;
  readonly sampleArgsJson: string;
}

export interface SkillRouterPresetEntry {
  readonly id: string;
  readonly labelKo: string;
  readonly argsJson: string;
}

export const ENVELOPE_FORMAT_CHIP_KO: Readonly<Record<string, string>> = Object.freeze({
  "json-task": "봉투 JSON 이슈",
  "yaml-ticket": "봉투 YAML 티켓",
  "xml-prompt": "봉투 XML 프롬프트",
  "markdown-checklist": "봉투 체크리스트",
  "chat-transcript": "봉투 대화록",
  "sarif-finding": "봉투 SARIF 보안",
  "http-exchange": "봉투 HTTP 전문",
  "ci-test-report": "봉투 CI 테스트",
  "jsonl-log-stream": "봉투 NDJSON 로그",
  "github-actions-log": "봉투 GitHub Actions",
  "otel-trace-json": "봉투 OTel 트레이스",
  "playwright-report-json": "봉투 Playwright JSON",
  "gitlab-ci-log": "봉투 GitLab CI",
  "vitest-jest-json": "봉투 Vitest·Jest JSON",
  "cargo-rustc-json": "봉투 Cargo·Rustc",
  "eslint-biome-json": "봉투 ESLint·Biome",
  "tsc-compiler-log": "봉투 TSC 컴파일러",
  "pytest-console-log": "봉투 Pytest 로그",
  "ruff-mypy-pyright-log": "봉투 Ruff·Pyright",
  "go-test-golangci-log": "봉투 Go·GolangCI",
  "apple-crash-ips-log": "봉투 Apple 크래시",
  "gradle-maven-build-log": "봉투 Gradle·Maven",
  "dependency-vuln-audit-json": "봉투 의존성 감사",
  "xcodebuild-swift-diag-log": "봉투 Xcode·Swift",
  "lighthouse-webvitals-json": "봉투 Lighthouse",
  "docker-buildkit-compose-log": "봉투 Docker BuildKit",
  "sentry-crashlytics-event-json": "봉투 Sentry·Crashlytics",
  "kubernetes-kubectl-events-log": "봉투 Kubernetes",
  "terraform-iac-plan-log": "봉투 Terraform IaC",
});

export const SKILL_ROUTER_PRESETS: readonly SkillRouterPresetEntry[] = Object.freeze([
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
  {
    id: "checklist-transcript-mergegate",
    labelKo: "체크리스트·대화록·병합 게이트",
    argsJson:
      '{"query":"- [x] PostgreSQL Drizzle 스키마 마이그레이션 완료\\n- [ ] 웹툰 WebGPU 브러시 엔진과 오프라인 OPFS 동기화 구현\\n- [ ] 플레이라이트 접근성 검증","files":"apps/web/src/core/runtime-bridge.ts,e2e/studio.spec.ts","topK":3,"includePlan":true}',
  },
  {
    id: "json-envelope-verified-packets",
    labelKo: "JSON 이슈 봉투·충돌 위험도",
    argsJson: JSON.stringify({
      query: JSON.stringify({
        title: "수파베이스 드리즐 스키마 설계 (파이어베이스는 참고만) 및 플레이라이트 접근성 검증",
        files: ["drizzle/0009.sql", "e2e/studio.spec.ts"],
        loadedSkills: ["webgpu-wgsl-compute-shaders"],
      }),
      topK: 3,
      includePlan: true,
    }),
  },
  {
    id: "yaml-xml-ready-lanes-rollback",
    labelKo: "YAML·XML 봉투·즉시 디스패치",
    argsJson: JSON.stringify({
      query:
        "<assistant_response>블렌더 예시</assistant_response>\n<task>WebGPU WGSL 컴퓨트 셰이더 구현하고 오프라인 PWA 동기화 구현해줘</task>\n<files>apps/web/src/gpu/brush.wgsl, apps/web/src/storage/opfs-sync.ts</files>\n<exclude>blender</exclude>",
      topK: 2,
      includePlan: true,
    }),
  },
  {
    id: "sarif-handoff-budget",
    labelKo: "SARIF 보안·아티팩트·예산 캡",
    argsJson: JSON.stringify({
      query: JSON.stringify({
        version: "2.1.0",
        runs: [
          {
            tool: { driver: { name: "Semgrep" } },
            results: [
              {
                ruleId: "semgrep.rule.creator.sql-injection",
                message: { text: "Semgrep rule creator vulnerability detected" },
                locations: [
                  { physicalLocation: { artifactLocation: { uri: "file://apps/api/src/auth.ts" } } },
                ],
              },
            ],
          },
        ],
      }),
      topK: 2,
      maxContextTokens: 1600,
      includePlan: true,
    }),
  },
  {
    id: "ci-report-ndjson-cpm",
    labelKo: "CI 리포트·NDJSON·임계 경로",
    argsJson: JSON.stringify({
      query:
        '<testsuite name="studio-ci" tests="2" failures="1"><testcase name="Prisma client smoke" /><testcase name="Studio Cut Accessibility Audit" file="e2e/studio-cut.spec.ts"><failure message="Playwright axe-core WCAG accessibility color-contrast violation on mobile viewport" /></testcase></testsuite>',
      topK: 2,
      includePlan: true,
    }),
  },
  {
    id: "gha-otel-agent-cap",
    labelKo: "GitHub Actions·OTel·에이전트 상한",
    argsJson: JSON.stringify({
      query:
        "::notice file=packages/db/prisma.ts::Prisma legacy smoke pass\n::error file=e2e/studio-cut.spec.ts,line=42::Playwright axe-core WCAG accessibility color-contrast violation on mobile viewport",
      topK: 2,
      maxParallelAgents: 2,
      includePlan: true,
    }),
  },
  {
    id: "playwright-json-gitlab-lpt",
    labelKo: "Playwright JSON·GitLab·LPT 워커",
    argsJson: JSON.stringify({
      query: JSON.stringify({
        config: { version: "1.50.0" },
        suites: [
          {
            title: "Studio E2E",
            specs: [
              {
                title: "Prisma legacy smoke",
                ok: true,
                tests: [{ status: "expected", results: [{ status: "passed" }] }],
              },
              {
                title: "Studio Cut Mobile WCAG Audit",
                ok: false,
                file: "e2e/mobile-cut.spec.ts",
                tests: [
                  {
                    status: "unexpected",
                    results: [
                      {
                        status: "failed",
                        error: {
                          message:
                            "Playwright axe-core WCAG accessibility color-contrast violation",
                        },
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      }),
      topK: 3,
      maxParallelAgents: 2,
      includePlan: true,
    }),
  },
  {
    id: "vitest-cargo-amdahl-bottleneck",
    labelKo: "Vitest·Cargo JSON·병목 레인",
    argsJson: JSON.stringify({
      query: JSON.stringify({
        numTotalTests: 2,
        numFailedTests: 1,
        success: false,
        testResults: [
          {
            name: "/workspace/apps/web/src/StudioPanel.test.tsx",
            status: "failed",
            assertionResults: [
              { title: "Prisma client smoke", status: "passed", failureMessages: [] },
              {
                title: "StudioPanel Hydration SSR",
                status: "failed",
                failureMessages: [
                  "Hydration failed because the server rendered HTML didn't match the client",
                ],
              },
            ],
          },
        ],
      }),
      topK: 3,
      maxParallelAgents: 2,
      includePlan: true,
    }),
  },
  {
    id: "eslint-tsc-skew-barriers",
    labelKo: "ESLint·TSC·부하 불균형",
    argsJson: JSON.stringify({
      query: JSON.stringify([
        {
          filePath: "/workspace/packages/db/prisma-helper.ts",
          messages: [],
          errorCount: 0,
          warningCount: 0,
        },
        {
          filePath: "/workspace/apps/web/src/StudioToolbar.tsx",
          messages: [
            {
              ruleId: "jsx-a11y/aria-props",
              severity: 2,
              message:
                "Playwright axe-core WCAG accessibility aria-label color-contrast violation",
            },
          ],
          errorCount: 1,
          warningCount: 0,
        },
      ]),
      topK: 3,
      maxParallelAgents: 2,
      includePlan: true,
    }),
  },
  {
    id: "pytest-pyright-realized-speedup",
    labelKo: "Pytest·Pyright·실측 가속",
    argsJson: JSON.stringify({
      query: [
        "============================= test session starts ==============================",
        "PASSED tests/test_prisma_legacy.py::test_ok",
        "FAILED pipelines/scrna_qc.py::test_scrna_anndata_qc - ValueError: sc.pp.calculate_qc_metrics(adata) pct_counts_mt failed on ad.read_h5ad('pbmc.h5ad')",
        "========================= 1 failed, 1 passed in 0.91s ==========================",
      ].join("\n"),
      topK: 3,
      maxParallelAgents: 2,
      includePlan: true,
    }),
  },
  {
    id: "go-ips-dag-ceiling-relief",
    labelKo: "Go·iOS 크래시·이론 상한",
    argsJson: JSON.stringify({
      query: [
        '{"Time":"2026-12-21T12:00:00Z","Action":"run","Package":"chain/x/staking/keeper","Test":"TestKeeperConsensusIBC"}',
        '{"Time":"2026-12-21T12:00:01Z","Action":"output","Package":"chain/x/staking/keeper","Test":"TestKeeperConsensusIBC","Output":"    x/staking/keeper/msg_server.go:88: sdk.UnwrapSDKContext(goCtx) keeper.Keeper sdk.Context Cosmos SDK consensus halt IBC\\n"}',
        '{"Time":"2026-12-21T12:00:01Z","Action":"fail","Package":"chain/x/staking/keeper","Test":"TestKeeperConsensusIBC"}',
      ].join("\n"),
      topK: 3,
      maxParallelAgents: 2,
      includePlan: true,
    }),
  },
  {
    id: "gradle-audit-optimal-agents",
    labelKo: "Gradle·감사·최적 워커",
    argsJson: JSON.stringify({
      query: [
        "> Task :core:prisma-sync:compileKotlin UP-TO-DATE",
        "> Task :app:compileReleaseKotlin FAILED",
        "e: /workspace/android/app/src/main/kotlin/studio/ReaderComposeScreen.kt:42:9 Unresolved reference: rememberSaveable in Jetpack Compose recomposition scope",
        "FAILURE: Build failed with an exception.",
      ].join("\n"),
      topK: 3,
      maxParallelAgents: 2,
      includePlan: true,
    }),
  },
  {
    id: "xcode-lighthouse-marginal-gain",
    labelKo: "Xcode·Lighthouse·한계이득",
    argsJson: JSON.stringify({
      query: [
        "Test Case '-[PrismaLegacyBridgeTests testPrismaSmoke]' passed (0.011 seconds).",
        "/Users/dev/StudioApp/Sources/FeedCardView.swift:48:17: error: @Observable NavigationStack .glassEffect() matchedGeometryEffect invalid SwiftUI modifier chain",
        "** BUILD FAILED **",
      ].join("\n"),
      topK: 3,
      maxParallelAgents: 2,
      includePlan: true,
    }),
  },
  {
    id: "docker-sentry-ceiling-gap",
    labelKo: "Docker·Sentry·상한격차",
    argsJson: JSON.stringify({
      query: [
        "#4 [prisma-check 1/1] RUN npx prisma --version",
        "#4 CACHED",
        "#7 [web-builder 3/4] RUN pnpm --filter web build",
        "#7 1.18s apps/web/src/gpu/brush-pipeline.ts:19:5 - error: GPUDeviceLostInfo device.lost recovery handler missing in WebGPU pipeline",
        "#7 ERROR: process \"/bin/sh -c pnpm --filter web build\" did not complete successfully: exit code: 1",
        "ERROR: failed to solve: process \"/bin/sh -c pnpm --filter web build\" did not complete successfully: exit code: 1",
      ].join("\n"),
      topK: 3,
      maxParallelAgents: 2,
      includePlan: true,
    }),
  },
  {
    id: "k8s-tf-saved-idle",
    labelKo: "K8s·Terraform·절감슬롯",
    argsJson: JSON.stringify({
      query: [
        "NAME                          READY   STATUS             RESTARTS   AGE",
        "studio-prisma-0               1/1     Running            0          4d",
        "studio-sync-worker-7c9f8d-2k  0/1     CrashLoopBackOff   5          9m",
        "Events:",
        "  Warning  BackOff  12s  kubelet  SQLite WASM OPFS offline durability lock failure in apps/web/src/storage/opfs-sync.ts",
      ].join("\n"),
      topK: 3,
      maxParallelAgents: 2,
      includePlan: true,
    }),
  },
]);

export const MCP_TOOL_CATALOG: readonly McpToolCatalogEntry[] = Object.freeze([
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
      "29종 구조화 봉투(Kubernetes·Terraform IaC·Docker BuildKit·Sentry/Crashlytics·Xcode·Swift·Lighthouse·Gradle·Maven·의존성 감사·Go Test/GolangCI·Apple .ips·Pytest·Ruff/Pyright·ESLint/Biome·TSC·Vitest·Cargo·Playwright·GitLab CI·GitHub Actions·OTel·JUnit/TAP·NDJSON·SARIF·HTTP·JSON·YAML·XML 등)·링펜스 및 선셋 어댑터 게이트·80종 코드 AST·54종 런타임 진단을 분석해 증분 직교 스킬과 실측 절감초·유휴 슬롯초·상한 격차초·병목 점유율 LPT 워커 패킷 DAG를 서브밀리초로 합성해요.",
    sampleArgsJson: SKILL_ROUTER_PRESETS[0].argsJson,
  },
]);

export const MCP_CLIENT_CONFIG = JSON.stringify(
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
