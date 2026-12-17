/**
 * 직군별 8단계 웹툰 제작 워크플로우 및 마일스톤 진척률 시뮬레이터 데이터.
 */

export interface RoleLocalizedText {
  readonly ko: string;
  readonly en: string;
}

export type WorkflowRoleId = "solo" | "story" | "art" | "bg3d" | "lettering" | "pd";

export type ProductionStageId =
  | "plan"
  | "script"
  | "storyboard"
  | "art3d"
  | "collab"
  | "reviewBom"
  | "lettering"
  | "delivery";

export type MilestoneStageStatus = "pending" | "in_progress" | "approved";

export interface ProductionStageSpec {
  readonly id: ProductionStageId;
  readonly order: number;
  readonly shortName: RoleLocalizedText;
  readonly name: RoleLocalizedText;
  readonly handoffInput: RoleLocalizedText;
  readonly handoffOutput: RoleLocalizedText;
  readonly recommendedTools: readonly {
    readonly label: RoleLocalizedText;
    readonly href: string;
  }[];
  readonly bottleneckHint: RoleLocalizedText;
}

export interface WorkflowRoleSpec {
  readonly id: WorkflowRoleId;
  readonly label: RoleLocalizedText;
  readonly summary: RoleLocalizedText;
  readonly activeStages: readonly ProductionStageId[];
  readonly handoffChecklist: readonly [RoleLocalizedText, RoleLocalizedText, RoleLocalizedText];
}

const t = (ko: string, en: string): RoleLocalizedText => ({ ko, en });

export const PRODUCTION_WORKFLOW_STAGES: readonly ProductionStageSpec[] = [
  {
    id: "plan",
    order: 1,
    shortName: t("기획", "Plan"),
    name: t("기획 · 세계관 설계", "Planning & Worldbuilding"),
    handoffInput: t("작품 로그라인 · 연재 목표", "Logline & serialization goals"),
    handoffOutput: t("세계관 시트 · 인물 관계도 · 회차 개요", "World sheet, cast map & episode outline"),
    recommendedTools: [
      { label: t("스토리 연구실", "Story Lab"), href: "/story-lab" },
      { label: t("창작 리서치 데스크", "Research Desk"), href: "/research" },
    ],
    bottleneckHint: t(
      "기획 단계가 비어 있으면 이후 대본·배경 톤이 흔들립니다. 스토리 연구실에서 인물 목표와 회차 핵심 갈등 3줄부터 확정하세요.",
      "Without a locked premise, script and art direction drift. Lock cast goals and 3-line episode tension in Story Lab first.",
    ),
  },
  {
    id: "script",
    order: 2,
    shortName: t("대본", "Script"),
    name: t("대본 · 대사 초안", "Script & Dialogue"),
    handoffInput: t("회차 개요 · 장면별 감정선", "Episode outline & scene beats"),
    handoffOutput: t("장면별 대사표 · 효과음 큐시트", "Scene dialogue sheet & SFX cues"),
    recommendedTools: [
      { label: t("스토리 연구실", "Story Lab"), href: "/story-lab" },
      { label: t("로컬 Ollama AI 보조", "Local Ollama AI"), href: "/integrations" },
    ],
    bottleneckHint: t(
      "대사가 길어지면 말풍선 식자 단계에서 컷이 막힙니다. 대본 단계에서 한 컷당 대사 길이를 미리 다듬으세요.",
      "Overlong lines clog lettering later. Tighten dialogue length per panel during the script stage.",
    ),
  },
  {
    id: "storyboard",
    order: 3,
    shortName: t("콘티", "Board"),
    name: t("콘티 · 컷 리듬 설계", "Storyboard & Pacing"),
    handoffInput: t("확정 대본 · 감정 호흡", "Locked script & emotional beats"),
    handoffOutput: t("세로 스크롤 컷 트리 · 카메라 앵글 메모", "Vertical scroll cut tree & camera notes"),
    recommendedTools: [
      { label: t("스튜디오 작업실", "Studio Workspace"), href: "/studio" },
      { label: t("제작 과정 안내", "Workflow Guide"), href: "/about/workflow" },
    ],
    bottleneckHint: t(
      "콘티 확정이 늦어지면 선화와 3D 배경이 동시에 멈춥니다. 연출 카메라 구도만 먼저 고정해 작화·3D가 병렬로 출발하게 하세요.",
      "Late storyboards stall lineart and 3D simultaneously. Lock camera framing early so art and 3D can run in parallel.",
    ),
  },
  {
    id: "art3d",
    order: 4,
    shortName: t("작화·3D", "Art & 3D"),
    name: t("작화 · 3D 배경 · 채색", "Drawing, 3D Sets & Color"),
    handoffInput: t("확정 콘티 · 3D 컷 구도 메모", "Locked storyboard & 3D shot notes"),
    handoffOutput: t("선화 · 5패스 3D 배경 · 채색 통합 레이어", "Lineart, 5-pass 3D sets & colored layers"),
    recommendedTools: [
      { label: t("3D 배경", "3D backgrounds"), href: "/studio/bg3d" },
      { label: t("3D 포즈 도구", "3D Poser"), href: "/studio/poser" },
    ],
    bottleneckHint: t(
      "작화·3D는 주간 마감에서 가장 큰 시간을 차지합니다. 14종 연출 카메라 프리셋과 수밀 3D 히어로 에셋으로 반복 배경 작화를 줄이세요.",
      "Art & 3D consume the largest weekly budget. Reuse the 14 camera presets and watertight 3D hero sets to cut repetitive drafting.",
    ),
  },
  {
    id: "collab",
    order: 5,
    shortName: t("협업·소싱", "Collab Plaza"),
    name: t("협업 · 인력 소싱 광장", "Collab & Talent Sourcing"),
    handoffInput: t("회차별 분업 태스크 · 마감 버퍼", "Episode split tasks & buffer target"),
    handoffOutput: t("선화/채색/배경 담당자 배정 · 최소권한 초대", "Assigned assistants & least-privilege invites"),
    recommendedTools: [
      { label: t("구인·의뢰 광장", "Collaboration Board"), href: "/collaborate" },
      { label: t("팀 인재·권한 관리", "Team Recruiting"), href: "/team/recruiting" },
    ],
    bottleneckHint: t(
      "D-14 버퍼가 꺾이기 전에 채색·배경 보조 인력을 미리 배정해야 합니다. 담당 회차만 열어 안전하게 협업을 시작하세요.",
      "Assign coloring or background support before the D-14 buffer slips, using episode-scoped permissions.",
    ),
  },
  {
    id: "reviewBom",
    order: 6,
    shortName: t("검수·BOM", "Review · BOM"),
    name: t("고정 핀 검수 · Rights BOM", "Pinned Review & Rights BOM"),
    handoffInput: t("통합 원고 레이어 · 사용 소재 목록", "Merged layers & used asset list"),
    handoffOutput: t("검수 핀 해결 로그 · 상업 권리 통과 명세", "Resolved review pins & cleared Rights BOM"),
    recommendedTools: [
      { label: t("고정 검수 보드", "Pinned Review"), href: "/production/pinned-review" },
      { label: t("라이선스·권리 기준", "Licenses & Rights"), href: "/about/technology/licenses" },
    ],
    bottleneckHint: t(
      "상업 라이선스 미확인 폰트나 3D 소재를 납품 직전에 발견하면 회차 전체가 밀립니다. Rights BOM 검수를 검수·연재 협업 단계에서 미리 통과시키세요.",
      "Catching unlicensed fonts or 3D models at release delays the whole episode. Clear the Rights BOM gate at stage 6.",
    ),
  },
  {
    id: "lettering",
    order: 7,
    shortName: t("식자·현지화", "Lettering"),
    name: t("식자 · 말풍선 · 다국어 현지화", "Lettering & Localization"),
    handoffInput: t("검수 통과 원고 · 확정 대본", "Approved art & locked dialogue"),
    handoffOutput: t("한/영 말풍선 레이어 · 효과음 텍스트 분리본", "Bilingual speech layers & isolated SFX text"),
    recommendedTools: [
      { label: t("폰트 레터링 매처", "Font Matcher"), href: "/research/fonts" },
      { label: t("스튜디오 작업실", "Studio Workspace"), href: "/studio" },
    ],
    bottleneckHint: t(
      "대사 레이어를 래스터화하면 해외 현지화 때 배경을 다시 그려야 합니다. 말풍선·효과음은 편집 가능한 텍스트 레이어로 유지하세요.",
      "Flattening dialogue forces redraws during localization. Keep speech bubbles and SFX as editable text layers.",
    ),
  },
  {
    id: "delivery",
    order: 8,
    shortName: t("납품·운영", "Delivery"),
    name: t("SHA-256 납품 · 연재 운영", "SHA-256 Delivery & Ops"),
    handoffInput: t("최종 원고 · Rights BOM 통과 증적", "Final episode & cleared Rights BOM"),
    handoffOutput: t("플랫폼 규격 슬라이스 · SHA-256 무결성 봉인", "Platform slices & SHA-256 integrity seal"),
    recommendedTools: [
      { label: t("제작 프로젝트 보드", "Production Projects"), href: "/production/projects" },
      { label: t("연재·발행 데스크", "Publishing Desk"), href: "/publish" },
    ],
    bottleneckHint: t(
      "최종 내보내기 후 SHA-256 해시와 회차 컷 누락 여부를 한 번 더 확인해 연재 업로드 사고를 막으세요.",
      "Verify the SHA-256 digest and panel slice count after export to prevent missing-cut publication incidents.",
    ),
  },
] as const;

export const WORKFLOW_ROLES: readonly WorkflowRoleSpec[] = [
  {
    id: "solo",
    label: t("1인 작가", "Solo Creator"),
    summary: t(
      "기획부터 납품까지, 정본 5단계 안의 세부 공정 8개를 혼자 이끌되, 반복 배경·권리 검수·일정 관리를 자동화 도구로 압축합니다.",
      "Leads all 8 stages end-to-end while compressing repetitive 3D sets, Rights BOM checks, and scheduling.",
    ),
    activeStages: ["plan", "script", "storyboard", "art3d", "collab", "reviewBom", "lettering", "delivery"],
    handoffChecklist: [
      t("OPFS 로컬 우선 저장으로 오프라인에서도 1차 원고 유실 차단", "Local OPFS saves protect primary work offline"),
      t("수밀 3D 히어로 에셋·5패스 툰 셰이더로 배경 작화 시간 절감", "Watertight 3D hero sets & 5-pass NPR cut background time"),
      t("출하 전 Rights BOM과 SHA-256 해시로 혼자서도 납품 전 점검 마감", "Pre-export Rights BOM & SHA-256 seal solo deliveries"),
    ],
  },
  {
    id: "story",
    label: t("글·콘티", "Writer · Board"),
    summary: t(
      "세계관 기획·대본·콘티 리듬을 확정하고, 작화·식자 팀이 헷갈리지 않도록 장면 의도와 대사를 단일 트리에 남깁니다.",
      "Owns worldbuilding, scripts, and storyboard rhythm inside a single project tree shared with art and lettering.",
    ),
    activeStages: ["plan", "script", "storyboard", "reviewBom"],
    handoffChecklist: [
      t("스토리 연구실의 인물·장면 목표를 콘티 컷 노트로 바로 인계", "Carry Story Lab cast and beat notes straight into storyboard panels"),
      t("로컬 Ollama AI(전송 0B)로 미공개 대사·전개 대안 안전 탐색", "Explore draft dialogue locally via Ollama with zero external egress"),
      t("6단계 고정 핀 검수에서 연출 의도·대사 호흡 최종 확인", "Confirm narrative intent and pacing during stage-6 pinned review"),
    ],
  },
  {
    id: "art",
    label: t("선화·채색", "Line · Color"),
    summary: t(
      "확정 콘티와 3D 배경 레이어 위에서 캐릭터 선화·채색을 완성하고, 고정 핀 피드백에 맞춰 즉시 수정합니다.",
      "Completes character lineart and coloring over locked storyboards and 3D passes, resolving pinned reviews directly.",
    ),
    activeStages: ["storyboard", "art3d", "collab", "reviewBom"],
    handoffChecklist: [
      t("Dirty-Tile WebGPU/Canvas2D 캔버스에서 지체 없는 펜 필압 작화", "Draw responsively with pressure/tilt on the dirty-tile canvas"),
      t("3D 배경의 선화·셀 음영 레이어를 받아 캐릭터 톤을 즉시 맞춤", "Match character palette against separated 3D ink and cel layers"),
      t("수정 요청을 좌표 핀에서 직접 확인해 메신저 파일 왕복 제거", "Resolve coordinate-pinned comments without chat file ping-pong"),
    ],
  },
  {
    id: "bg3d",
    label: t("3D 배경", "3D Background"),
    summary: t(
      "콘티 카메라 메모에 맞춰 수밀 3D 공간과 VRM 인체 비율을 배치하고, 5패스 툰 셰이더로 2D 선화·음영을 추출합니다.",
      "Stages watertight 3D spaces and VRM proportions per camera notes, exporting 5-pass toon ink and shadow passes.",
    ),
    activeStages: ["storyboard", "art3d", "collab", "reviewBom"],
    handoffChecklist: [
      t("비다양체 0 수밀 에셋과 14종 웹툰 연출 카메라 프리셋 활용", "Use manifold-0 hero assets and 14 webtoon camera presets"),
      t("외부 .skp 가져오기 시 256 MiB 브라우저 가드로 안정성 유지", "Stay within the 256 MiB .skp browser guard for stability"),
      t("사용한 3D 모델·텍스처 출처를 Rights BOM에 자동 연결", "Attach every 3D asset and texture provenance to Rights BOM"),
    ],
  },
  {
    id: "lettering",
    label: t("식자·현지화", "Lettering · L10n"),
    summary: t(
      "검수 통과 원고에 상업 라이선스 폰트·말풍선·효과음을 얹고, 다국어 번역본을 비파괴 레이어로 분리 관리합니다.",
      "Places commercially cleared fonts, speech bubbles, and SFX onto approved panels with non-destructive locale layers.",
    ),
    activeStages: ["script", "reviewBom", "lettering", "delivery"],
    handoffChecklist: [
      t("2단계 대본 원문과 7단계 말풍선 레이어를 연결해 오탈자 감소", "Sync stage-2 script text with stage-7 speech layers to cut typos"),
      t("Rights BOM으로 상업 연재 허용 폰트만 사용했는지 출하 전 검증", "Verify commercial font clearance via Rights BOM before export"),
      t("텍스트 레이어 분리 유지로 글로벌 현지화 재작업 비용 절감", "Keep editable text layers separated for clean global localization"),
    ],
  },
  {
    id: "pd",
    label: t("PD·운영", "PD · Ops"),
    summary: t(
      "회차별 세부 공정 진척률과 D-14 마감 버퍼를 모니터링하고, 인력 소싱·권리 검수·SHA-256 납품까지 연재 리스크를 통제합니다.",
      "Monitors sub-step progress and the D-14 buffer, coordinating staffing, Rights BOM clearance, and SHA-256 delivery.",
    ),
    activeStages: ["plan", "collab", "reviewBom", "delivery"],
    handoffChecklist: [
      t("D-14 조기 경보 구간에서 지체 단계를 확인하고 보조 인력 재배치", "Spot stalled stages at D-14 and rebalance assistant capacity"),
      t("담당 회차 최소권한 초대와 Rights BOM 통과 여부 일괄 점검", "Audit episode-scoped invites and Rights BOM clearance status"),
      t("SHA-256 납품 패키지로 플랫폼 업로드 무결성 증적 보관", "Archive SHA-256 package digests as platform delivery proof"),
    ],
  },
] as const;

export const INITIAL_STAGE_STATUSES: Readonly<Record<ProductionStageId, MilestoneStageStatus>> = {
  plan: "approved",
  script: "approved",
  storyboard: "approved",
  art3d: "in_progress",
  collab: "in_progress",
  reviewBom: "pending",
  lettering: "pending",
  delivery: "pending",
};

export function cycleMilestoneStatus(current: MilestoneStageStatus): MilestoneStageStatus {
  if (current === "pending") return "in_progress";
  if (current === "in_progress") return "approved";
  return "pending";
}

export function calculateEpisodeReadiness(
  statuses: Readonly<Record<ProductionStageId, MilestoneStageStatus>>,
): { readonly percent: number; readonly approvedCount: number; readonly inProgressCount: number } {
  let score = 0;
  let approvedCount = 0;
  let inProgressCount = 0;
  for (const stage of PRODUCTION_WORKFLOW_STAGES) {
    const status = statuses[stage.id];
    if (status === "approved") {
      score += 1;
      approvedCount += 1;
    } else if (status === "in_progress") {
      score += 0.5;
      inProgressCount += 1;
    }
  }
  const percent = Math.round((score / PRODUCTION_WORKFLOW_STAGES.length) * 100);
  return { percent, approvedCount, inProgressCount };
}

export function findNextBottleneckStage(
  statuses: Readonly<Record<ProductionStageId, MilestoneStageStatus>>,
  activeRoleStages: readonly ProductionStageId[],
): ProductionStageSpec | null {
  const activeSet = new Set(activeRoleStages);
  const roleUnfinished = PRODUCTION_WORKFLOW_STAGES.find(
    (stage) => activeSet.has(stage.id) && statuses[stage.id] !== "approved",
  );
  if (roleUnfinished) return roleUnfinished;
  return PRODUCTION_WORKFLOW_STAGES.find((stage) => statuses[stage.id] !== "approved") ?? null;
}
