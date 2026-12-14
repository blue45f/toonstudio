/**
 * `toonstudio ai-credits` 사람 판독용 포매터 및 도움말 모듈.
 *
 * 보안 불변식:
 * - 포맷 출력에는 마스킹된 상태(`<SET>` / `<MISSING>`)만 포함하며 시크릿 원문은 절대 출력하지 않는다.
 */

export const AI_CREDITS_HELP = `사용법:
  toonstudio ai-credits [--offline] [--local-env] [--json]

설명:
  ToonStudio의 3단계 크레딧 소진 워터폴(1단계 사용자 API 키 → 2단계 고품질 무료·크레딧 캐스케이드 및 에이전트 CLI →
  1·2단계 크레딧 소진 후 3단계 로컬 AI·로컬 GPU 폴백)과 Google 구독·API의 로컬 설정을 점검합니다.
  계정 로그인·무료 잔액·제공 혜택은 별도 확인이 필요하며 이 명령은 생성 요청이나 과금 차단을 수행하지 않습니다.
  보안을 위해 비밀값 원문은 절대 출력하지 않으며 모든 키는 <SET> 또는 <MISSING>으로만 표시합니다.

옵션:
  --offline    로컬 루프백 HTTP 점검(Ollama · ComfyUI · GPU 브리지)을 건너뜀
  --local-env  현재 폴더의 .env.infrastructure.local 키 존재 여부만 마스킹(<SET>/<MISSING>) 병합
  --json       기계 판독용 JSON 출력
  -h, --help   이 도움말 표시
`;

/**
 * 3단계 크레딧 워터폴 상태에 따른 권장 다음 단계 안내 목록을 생성한다.
 * @param {{
 *   anthropicWorkspaceHeader: { ready: boolean };
 *   tier1: { ready: boolean };
 *   tier2: { ready: boolean };
 *   tier3: { gpuBridgeServer: { reachable: boolean }; ollama: { reachable: boolean } };
 *   offline: boolean;
 * }} params
 */
export function buildCreditCascadeNextStepsKo({
  anthropicWorkspaceHeader,
  tier1,
  tier2,
  tier3,
  offline,
}) {
  const nextStepsKo = [];
  if (!anthropicWorkspaceHeader.ready) {
    nextStepsKo.push(
      "Anthropic 조직 범위 키(sk-ant-usr-*)를 사용 중입니다. ANTHROPIC_WORKSPACE_ID 환경변수를 설정해 anthropic-workspace-id 헤더를 활성화하세요.",
    );
  }
  if (!tier1.ready && !tier2.ready) {
    nextStepsKo.push(
      "1·2단계 API 연결 설정이 없습니다. GEMINI_API_KEY 또는 STUDIO_AI_FREE_GEMINI_API_KEY 설정은 API 연결 준비입니다. 실행 전 실제 프로젝트의 요금·무료 한도·잔액을 계정에서 별도로 확인하세요.",
    );
  }
  if (!tier3.gpuBridgeServer.reachable) {
    nextStepsKo.push(
      "1·2단계 무료 크레딧 소진 후 ₩0 로컬 GPU 폴백을 대비하려면 `toonstudio gpu-pair --serve`로 루프백 브리지를 켜 두세요.",
    );
  }
  if (!tier3.ollama.reachable && !offline) {
    nextStepsKo.push(
      "로컬 LLM 폴백을 사용하려면 `ollama serve` 실행 후 `ollama pull qwen2.5:7b`로 모델을 준비하세요.",
    );
  }
  if (nextStepsKo.length === 0) {
    nextStepsKo.push("3단계 크레딧 소진 워터폴(1단계 키 → 2단계 무료·크레딧 캐스케이드 → 소진 후 3단계 로컬 GPU)이 정상 구성되었습니다.");
  }
  return nextStepsKo;
}

/**
 * 3단계 크레딧 워터폴 핵심 지표를 한 줄 요약 문자열로 조합한다.
 * @param {{
 *   tier1: { configuredCount: number };
 *   tier2: { configuredCascadeCount: number; installedAgentCliCount: number };
 *   tier3: { ready: boolean; status: string };
 *   tier1SpecCount: number;
 *   tier2SpecCount: number;
 *   agentCliSpecCount: number;
 * }} params
 */
export function formatCreditCascadeSummaryKo({
  tier1,
  tier2,
  tier3,
  tier1SpecCount,
  tier2SpecCount,
  agentCliSpecCount,
}) {
  return [
    `1단계 키 ${tier1.configuredCount}/${tier1SpecCount}`,
    `2단계 캐스케이드 ${tier2.configuredCascadeCount}/${tier2SpecCount}`,
    `에이전트 CLI ${tier2.installedAgentCliCount}/${agentCliSpecCount}`,
    `3단계 로컬 폴백(1·2단계 소진 후 활성): ${tier3.ready ? "즉시 가능" : tier3.status === "standby" ? "대기" : "미구성"}`,
  ].join(" · ");
}

/**
 * 3단계 크레딧 소진 워터폴 진단 결과를 읽기 쉬운 한국어 텍스트로 포맷한다.
 * @param {ReturnType<typeof import("./ai-credits.mjs").buildCliCreditCascadeReport>} report
 */
export function formatCliCreditCascadeReport(report) {
  const { tier1, tier2, tier3 } = report.tiers;
  const activeTierLabel = report.activeRecommendedTier
    ? `${report.activeRecommendedTier}단계 (${report.activeRecommendedTierId})`
    : "미구성 (키 또는 로컬 런타임 설정 필요)";

  const lines = [
    "ToonStudio 3단계 AI 크레딧 소진 워터폴 진단 (비밀값 마스킹: <SET>/<MISSING>)",
    `  활성 권장 단계: ${activeTierLabel}`,
    `  ${report.waterfallPolicyNoteKo}`,
    "",
    `[1단계] ${tier1.titleKo.replace(/^1단계:\s*/u, "")}`,
    ...tier1.keyChecks.map((item) => `  • ${item.envVar}: ${item.status} (${item.provider})`),
    `  • Anthropic 워크스페이스 헤더(anthropic-workspace-id): ${tier1.anthropicWorkspaceHeader.workspaceIdStatus} — ${tier1.anthropicWorkspaceHeader.noteKo}`,
    "",
    `[2단계] ${tier2.titleKo.replace(/^2단계:\s*/u, "")}`,
    "  무료·크레딧 캐스케이드 순서:",
    ...tier2.cascadeOrder.map((slot) => {
      if (slot.subProviders) {
        const subs = slot.subProviders.map((sub) => `${sub.provider}:${sub.status}`).join(", ");
        return `    ${slot.rank}. ${slot.provider}: ${slot.status} [${subs}]`;
      }
      const noteSuffix = slot.noteKo ? ` — ${slot.noteKo}` : "";
      return `    ${slot.rank}. ${slot.provider}: ${slot.status}${noteSuffix}`;
    }),
    "  설치된 에이전트 CLI:",
    ...Object.values(tier2.agentClis).map(
      (cli) => `    • ${cli.command} (${cli.labelKo}): ${cli.status} (${cli.availabilityLabelKo})`,
    ),
    "  연계 크리에이티브 워크플로:",
    `    • Meshy (${tier2.workflows.meshy.envVar}): ${tier2.workflows.meshy.status} — ${tier2.workflows.meshy.noteKo}`,
    ...(tier2.workflows.tripoStudio
      ? [
          `    • Tripo Studio (${tier2.workflows.tripoStudio.openApiWallet.envVar} ${tier2.workflows.tripoStudio.openApiWallet.status} · 웹 OAuth MCP ${tier2.workflows.tripoStudio.studioOAuthWallet.mcpUrl}): ${tier2.workflows.tripoStudio.noteKo}`,
        ]
      : []),
    `    • Google Flow: ${tier2.workflows.googleFlow.status} — ${tier2.workflows.googleFlow.noteKo}`,
    "",
    `[3단계] ${tier3.titleKo.replace(/^3단계:\s*/u, "")}`,
    `  ※ ${tier3.activationRuleKo}`,
    `  • 로컬 GPU: ${tier3.gpu.hintKo}`,
    `  • Ollama (${tier3.ollama.endpoint}): CLI ${tier3.ollama.cliStatus} · 상태 ${tier3.ollama.status}${tier3.ollama.modelNames.length > 0 ? ` · 모델 ${tier3.ollama.modelNames.slice(0, 5).join(", ")}` : ""}`,
    `  • ComfyUI (${tier3.comfyui.endpoint}): ${tier3.comfyui.status}`,
    `  • GPU 브리지 (${tier3.gpuBridgeServer.endpoint}): ${tier3.gpuBridgeServer.status} (실행: ${tier3.gpuBridgeServer.startCommand})`,
    ...formatGoogleAiProPerksLines(report.googleAiProPerks),
    "",
    "권장 다음 단계:",
    ...report.nextStepsKo.map((step, idx) => `  ${idx + 1}. ${step}`),
  ];

  return `${lines.join("\n")}\n`;
}

function formatGoogleAiProPerksLines(perks) {
  if (!perks) return [];
  const {
    localInfraEnv,
    googleFlow,
    antigravity,
    aiStudioAndCloud,
    googleDriveBackup,
    creativePerks,
    expiryPriorityOrder,
    expiryPrioritySummaryKo,
  } = perks;
  const localEnvLine = localInfraEnv.included
    ? `  • 로컬 ${localInfraEnv.filename} 마스킹 병합: 활성 (감지 키 ${localInfraEnv.detectedKeyCount}개 · 원문 비공개)`
    : `  • 로컬 ${localInfraEnv.filename} 마스킹 병합: 비활성 (--local-env 옵션으로 활성화)`;
  return [
    "",
    "[Google AI 구독 · 계정별 혜택 점검]",
    localEnvLine,
    `  • Google Flow: gflow CLI 설치 ${googleFlow.gflowCliStatus} · 계정·영상 잔액·이미지 한도 미확인 (확인: ${googleFlow.activityUrl})`,
    `    └ ${googleFlow.noteKo}`,
    `  • Antigravity 구독 기본 할당: agy CLI 설치 ${antigravity.cliStatus} · 계정·기본 할당·초과 사용 설정 미확인`,
    `    └ ${antigravity.noteKo}`,
    `  • Gemini Developer API: gemini-api CLI 설치 ${aiStudioAndCloud.geminiApiCliStatus} · GEMINI_API_KEY ${aiStudioAndCloud.envStatus.GEMINI_API_KEY} · ONPOD_API_ENV_GEMINI_TTS_API_KEY ${aiStudioAndCloud.envStatus.ONPOD_API_ENV_GEMINI_TTS_API_KEY} · 계정·무료 잔액 미확인`,
    `  • Google Cloud: gcloud CLI 설치 ${aiStudioAndCloud.gcloudCliStatus} · ADC 인증·무료 잔액 미확인`,
    `    └ ${aiStudioAndCloud.noteKo}`,
    `  • Google Drive 개인 클라우드 백업 (OAuth · 32B 키): ${googleDriveBackup.status}${googleDriveBackup.reason ? ` (${googleDriveBackup.reason})` : ""}`,
    `    └ ${googleDriveBackup.noteKo}`,
    `  • ${creativePerks.notebookLmPlus.labelKo}: ${creativePerks.notebookLmPlus.noteKo}`,
    `  • ${creativePerks.whisk.labelKo} (${creativePerks.whisk.url}): ${creativePerks.whisk.noteKo}`,
    `  • 소멸 방지 소진 순서: ${expiryPrioritySummaryKo}`,
    ...expiryPriorityOrder.map(
      (item) => `    ${item.rank}. [${item.readinessScope === "local-installation" ? item.configured ? "설치 확인" : "미설치" : "혜택 미확인"}] ${item.cycleKo} — ${item.providersKo}`,
    ),
  ];
}
