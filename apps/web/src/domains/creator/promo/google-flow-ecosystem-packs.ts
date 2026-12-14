import {
  ATELIER_ART_DIRECTION_LOCK, GOOGLE_FLOW_CLI_AUTH_COMMAND, GOOGLE_FLOW_CLI_BUDGET_POLICY_KO, GOOGLE_FLOW_CLI_CREDITS_COMMAND,
  GOOGLE_FLOW_DAILY_FREE_CREDITS, GOOGLE_FLOW_PRO_MONTHLY_CREDITS, GOOGLE_FLOW_ULTRA_MONTHLY_CREDITS, GOOGLE_FLOW_URL,
} from "./google-flow-bridge";
import {
  PROMO_ENDING_SECONDS, PROMO_STYLE_LABELS,
  type PromoProject, type PromoRatio, type PromoSeconds, type PromoStyle,
} from "./promo-model";
import type { PromoHookArchetypeId } from "./studio-promo-csv";

export const GOOGLE_WHISK_URL = "https://labs.google/fx/tools/whisk";
export const GOOGLE_WHISK_PACK_FILENAME = "toonstudio-google-whisk-pack.json";
export const GOOGLE_FLOW_MUSIC_CREDITS_PER_TRACK = 5;
export const GOOGLE_FLOW_MCP_STDIO_SNIPPET = [
  "{",
  '  "mcpServers": {',
  '    "gflow": {',
  '      "command": "gflow",',
  '      "args": ["mcp", "run"]',
  "    }",
  "  }",
  "}",
].join("\n");

export type GoogleFlowBudgetPool = "ultra-monthly" | "pro-monthly" | "free-daily";
export type GoogleFlowBudgetPresetId = "balanced-zero-waste" | "trailer-sprint" | "motion-webtoon-cuts" | "cover-style-explore";
export type GoogleFlowBudgetItemId = "veo-lite" | "omni-1-2-flash" | "4k-upscale" | "flow-cover-still" | "whisk-animate" | "flow-music-bgm";

export interface GoogleFlowBudgetUnitSpec {
  readonly id: GoogleFlowBudgetItemId; readonly unitCredits: number; readonly unitLabelKo: string; readonly unitLabelEn: string;
  readonly labelKo: string; readonly labelEn: string; readonly cliModel: string; readonly colorToken: string;
}

export const GOOGLE_FLOW_BUDGET_UNIT_SPECS: readonly GoogleFlowBudgetUnitSpec[] = [
  { id: "veo-lite", unitCredits: 5, unitLabelKo: "샷", unitLabelEn: "shots", labelKo: "Veo 3.1 Lite (5cr/6s)", labelEn: "Veo 3.1 Lite (5 cr/6s)", cliModel: "veo-lite", colorToken: "var(--color-accent)" },
  { id: "omni-1-2-flash", unitCredits: 18, unitLabelKo: "샷", unitLabelEn: "shots", labelKo: "Omni 1.2 Flash 720p (18cr/6s)", labelEn: "Omni 1.2 Flash 720p (18 cr/6s)", cliModel: "omni-1.2-flash", colorToken: "var(--color-accent-2, var(--color-accent))" },
  { id: "4k-upscale", unitCredits: 50, unitLabelKo: "편", unitLabelEn: "upscales", labelKo: "4K 영상 업스케일 (50cr·Ultra)", labelEn: "4K video upscale (50 cr·Ultra)", cliModel: "4k-upscale", colorToken: "var(--color-fg-2)" },
  { id: "flow-cover-still", unitCredits: 2, unitLabelKo: "장", unitLabelEn: "stills", labelKo: "Nano Banana Pro 표지 (일일 한도·예비 2cr)", labelEn: "Nano Banana Pro cover stills (daily quota)", cliModel: "nano-pro", colorToken: "var(--color-good)" },
  { id: "whisk-animate", unitCredits: 10, unitLabelKo: "클립", unitLabelEn: "clips", labelKo: "Whisk Animate 컷 모션", labelEn: "Whisk Animate motion clips", cliModel: "whisk-animate", colorToken: "var(--color-cool)" },
  { id: "flow-music-bgm", unitCredits: 5, unitLabelKo: "트랙", unitLabelEn: "tracks", labelKo: "Flow Music 배경음악(BGM)", labelEn: "Flow Music BGM tracks", cliModel: "flow-music", colorToken: "var(--color-warn)" },
] as const;

export interface GoogleFlowBudgetPresetSpec {
  readonly id: GoogleFlowBudgetPresetId; readonly labelKo: string; readonly labelEn: string;
  readonly summaryKo: string; readonly summaryEn: string; readonly weights: Readonly<Record<GoogleFlowBudgetItemId, number>>;
}

const DEFAULT_BUDGET_PRESET: GoogleFlowBudgetPresetSpec = {
  id: "balanced-zero-waste", labelKo: "골고루 나누기", labelEn: "Even mix",
  summaryKo: "예고편, 움직이는 컷, 표지, 배경 음악에 골고루 나눠요.",
  summaryEn: "Allocate credits across trailer shots, Whisk clips, cover stills and music.",
  weights: { "veo-lite": 32, "omni-1-2-flash": 18, "4k-upscale": 10, "flow-cover-still": 10, "whisk-animate": 20, "flow-music-bgm": 10 },
};

export const GOOGLE_FLOW_BUDGET_PRESETS: readonly GoogleFlowBudgetPresetSpec[] = [
  DEFAULT_BUDGET_PRESET,
  {
    id: "trailer-sprint", labelKo: "예고편 집중", labelEn: "Trailer sprint",
    summaryKo: "Veo 3.1 Lite(5cr/6s)와 Omni 1.2 Flash 720p(18cr/6s) 영상 샷에 비중을 집중해 신작 론칭 예고편을 빠르게 완성해요.",
    summaryEn: "Focuses credits on Veo 3.1 Lite (5 cr/6s) and Omni 1.2 Flash 720p (18 cr/6s) shots for a launch trailer sprint.",
    weights: { "veo-lite": 44, "omni-1-2-flash": 36, "4k-upscale": 10, "flow-cover-still": 4, "whisk-animate": 10, "flow-music-bgm": 6 },
  },
  {
    id: "motion-webtoon-cuts", labelKo: "모션 웹툰 컷 집중", labelEn: "Motion webtoon cuts",
    summaryKo: "Whisk Animate와 Veo 3.1 Lite(5cr/6s) 비중을 높여 주간 연재 주요 컷을 짧은 움직임 클립으로 바꿔요.",
    summaryEn: "Focuses on Whisk Animate and Veo 3.1 Lite (5 cr/6s) to turn weekly episode highlights into motion clips.",
    weights: { "veo-lite": 31, "omni-1-2-flash": 9, "4k-upscale": 8, "flow-cover-still": 8, "whisk-animate": 44, "flow-music-bgm": 8 },
  },
  {
    id: "cover-style-explore", labelKo: "표지·화풍 집중", labelEn: "Cover & style exploration",
    summaryKo: "Nano Banana Pro(일일 이미지 한도)로 표지 시안을 여러 장 비교하고 중요한 장면만 영상으로 만들 때 어울려요.",
    summaryEn: "Prioritizes Nano Banana Pro cover stills (daily quota) for rapid art direction tests before animating key cuts.",
    weights: { "veo-lite": 11, "omni-1-2-flash": 9, "4k-upscale": 6, "flow-cover-still": 50, "whisk-animate": 20, "flow-music-bgm": 10 },
  },
] as const;

export interface GoogleFlowBudgetAllocationItem extends GoogleFlowBudgetUnitSpec {
  readonly units: number; readonly allocatedCredits: number; readonly sharePct: number;
}

export interface GoogleFlowMonthlyBudgetOptions {
  readonly pool?: GoogleFlowBudgetPool; readonly presetId?: GoogleFlowBudgetPresetId; readonly totalCreditsOverride?: number;
  readonly customWeights?: Partial<Record<GoogleFlowBudgetItemId, number>>; readonly projectTitle?: string; readonly aspectRatio?: PromoRatio;
}

export interface GoogleFlowMonthlyBudgetPlan {
  readonly pool: GoogleFlowBudgetPool; readonly poolLabelKo: string; readonly poolLabelEn: string;
  readonly presetId: GoogleFlowBudgetPresetId; readonly presetLabelKo: string; readonly presetLabelEn: string;
  readonly presetSummaryKo: string; readonly presetSummaryEn: string;
  readonly totalCredits: number; readonly allocatedCredits: number; readonly remainingCredits: number; readonly utilizationPct: number;
  readonly paidOverageBlocked: true; readonly expiryPolicyNoteKo: string; readonly expiryPolicyNoteEn: string;
  readonly items: readonly GoogleFlowBudgetAllocationItem[]; readonly gflowBatchScript: string;
}

export type GoogleWhiskSlotKind = "subject" | "scene" | "style";
export interface GoogleWhiskSlot {
  readonly kind: GoogleWhiskSlotKind; readonly labelKo: string; readonly labelEn: string;
  readonly sourcePanelId: string | null; readonly hasReferenceImage: boolean;
  readonly prompt: string; readonly usageHintKo: string; readonly usageHintEn: string;
}

export interface GoogleWhiskThreeSlotPack {
  readonly version: 1; readonly targetTool: "google-whisk"; readonly whiskUrl: typeof GOOGLE_WHISK_URL;
  readonly exportFilename: typeof GOOGLE_WHISK_PACK_FILENAME; readonly generatedFromTitle: string;
  readonly aspectRatio: PromoRatio; readonly style: PromoStyle; readonly atelierArtDirectionLocked: boolean;
  readonly paidOverageBlocked: true; readonly slots: readonly [GoogleWhiskSlot, GoogleWhiskSlot, GoogleWhiskSlot];
  readonly clipboardText: string; readonly exportJson: string;
}

export interface GoogleFlowMusicArcSegment {
  readonly stage: "intro" | "climax" | "outro"; readonly labelKo: string; readonly labelEn: string;
  readonly startSec: number; readonly endSec: number; readonly energyPct: number; readonly cueKo: string; readonly cueEn: string;
}

export interface GoogleFlowMusicPack {
  readonly version: 1; readonly targetTool: "google-flow-music"; readonly flowUrl: string; readonly generatedFromTitle: string;
  readonly style: PromoStyle; readonly styleLabelKo: string; readonly durationSeconds: PromoSeconds; readonly panelCount: number;
  readonly bpmRange: { readonly min: number; readonly max: number; readonly label: string };
  readonly instrumentsKo: readonly string[]; readonly instrumentsEn: readonly string[];
  readonly arcSegments: readonly [GoogleFlowMusicArcSegment, GoogleFlowMusicArcSegment, GoogleFlowMusicArcSegment];
  readonly hasVoiceoverHeadroom: boolean; readonly estimatedCredits: number; readonly paidOverageBlocked: true;
  readonly musicPrompt: string; readonly clipboardText: string;
}

const STYLE_WHISK_DIRECTIVES: Record<PromoStyle, { sceneTone: string; styleTone: string }> = {
  cinematic: { sceneTone: "dramatic sunlit architectural framing with deep atmospheric depth", styleTone: "Korean webtoon cinema cel-shading, crisp ink linework, warm rim light" },
  romance: { sceneTone: "soft golden-hour window light with gentle bokeh and serene interiors", styleTone: "Korean romance manhwa illustration, delicate ink strokes, pastel daylight bloom" },
  action: { sceneTone: "high-contrast kinetic stage with bold directional key lighting and clear silhouette", styleTone: "Korean action webtoon ink style, sharp dynamic line weight, crisp shadows" },
  mystery: { sceneTone: "quiet architectural corridors with cool twilight shafts and restrained shadow depth", styleTone: "Korean mystery webtoon art, clean ink contours, moody atmospheric contrast" },
};

const MUSIC_STYLE_PROFILES: Record<PromoStyle, {
  bpmMin: number; bpmMax: number; moodEn: string; instrumentsKo: readonly string[]; instrumentsEn: readonly string[];
}> = {
  cinematic: { bpmMin: 86, bpmMax: 104, moodEn: "warm cinematic orchestral drama with clear emotional rise", instrumentsKo: ["펠트 피아노", "솔로 첼로", "부드러운 현악 앙상블", "팀파니 크레센도"], instrumentsEn: ["felt piano", "solo cello", "warm string ensemble", "soft timpani swell"] },
  romance: { bpmMin: 74, bpmMax: 92, moodEn: "tender intimate romance with sunlit acoustic warmth", instrumentsKo: ["나일론 어쿠스틱 기타", "업라이트 피아노", "현악 4중주", "브러시 드럼"], instrumentsEn: ["nylon acoustic guitar", "upright piano", "airy string quartet", "light brushed snare"] },
  action: { bpmMin: 124, bpmMax: 142, moodEn: "kinetic modern webtoon action trailer with crisp rhythmic drive", instrumentsKo: ["타격감 있는 타악기", "스타카토 현악", "일렉트릭 기타 리프", "서브 베이스 드롭"], instrumentsEn: ["punchy hybrid percussion", "staccato strings", "tight rhythm guitar stabs", "clean sub-bass drop"] },
  mystery: { bpmMin: 68, bpmMax: 84, moodEn: "restrained noir suspense with subtle investigative pulse", instrumentsKo: ["뮤트 피아노", "콘트라베이스 피치카토", "미니멀 틱 퍼커션", "저역 앰비언트 패드"], instrumentsEn: ["muted felt piano", "contrabass pizzicato", "minimal ticking percussion", "low atmospheric pad"] },
};

function cleanLine(value: string, maxChars: number): string {
  const collapsed = value.replace(/\s+/gu, " ").trim();
  return collapsed.length <= maxChars ? collapsed : `${collapsed.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function shellQuote(value: string): string {
  let clean = "";
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x20 && code !== 0x7f) clean += ch;
  }
  return `'${clean.replace(/\s+/gu, " ").trim().replaceAll("'", "'\\''")}'`;
}

const MAX_SAFE_WEIGHT = 1_000_000;
const MAX_SAFE_TOTAL_CREDITS = 1_000_000;
const MAX_DP_TARGET = 2_000;

function gcdPair(a: number, b: number): number {
  let left = Math.abs(Math.trunc(a));
  let right = Math.abs(Math.trunc(b));
  while (right !== 0) {
    const mod = left % right;
    left = right;
    right = mod;
  }
  return left;
}

function canReachZero(target: number, unitCosts: readonly number[]): boolean {
  if (target === 0) return true;
  if (target < 0) return false;
  const positiveCosts = unitCosts.filter((cost) => Number.isFinite(cost) && cost > 0).map((cost) => Math.trunc(cost));
  if (positiveCosts.length === 0) return false;
  const divisor = positiveCosts.reduce((acc, cost) => gcdPair(acc, cost));
  if (divisor > 0 && target % divisor !== 0) return false;
  if (target > MAX_DP_TARGET) return true;
  const dp = new Uint8Array(target + 1);
  dp[0] = 1;
  for (let amount = 1; amount <= target; amount += 1) {
    for (const cost of positiveCosts) {
      if (cost <= amount && dp[amount - cost] === 1) { dp[amount] = 1; break; }
    }
  }
  return dp[target] === 1;
}

function buildBudgetBatchScript(
  poolLabelKo: string, presetLabelKo: string, totalCredits: number, allocatedCredits: number,
  remainingCredits: number, items: readonly GoogleFlowBudgetAllocationItem[], projectTitle: string, aspectRatio: PromoRatio,
): string {
  const safeTitle = cleanLine(projectTitle || "나의 웹툰", 60);
  const countOf = (id: GoogleFlowBudgetItemId) => items.find((item) => item.id === id)?.units ?? 0;
  const creditsOf = (id: GoogleFlowBudgetItemId) => items.find((item) => item.id === id)?.allocatedCredits ?? 0;
  const coverCount = countOf("flow-cover-still");
  const liteCount = countOf("veo-lite");
  const omniCount = countOf("omni-1-2-flash");
  const upscale4kCount = countOf("4k-upscale");
  const whiskCount = countOf("whisk-animate");
  const musicCount = countOf("flow-music-bgm");
  const coverSample = Math.min(3, coverCount);
  const videoAspect = aspectRatio === "1:1" ? "9:16" : aspectRatio;
  const lines = [
    `# ${GOOGLE_FLOW_CLI_BUDGET_POLICY_KO}`,
    `# 풀: ${poolLabelKo} (${totalCredits}cr) · 프리셋: ${presetLabelKo} · 배분 ${allocatedCredits}cr / 잔여 ${remainingCredits}cr`,
    `# ${GOOGLE_FLOW_CLI_AUTH_COMMAND} (로컬 인증 완료 후 실행)`,
    GOOGLE_FLOW_CLI_CREDITS_COMMAND,
  ];
  if (coverSample > 0) {
    lines.push(
      `# 표지·키비주얼 ${coverCount}장 (nano-pro·nano2는 별도 일일 이미지 한도 · 예시 여유분 2cr/장, 샘플 ${coverSample}장)`,
      ...Array.from({ length: coverSample }, (_, index) =>
        `# gflow image gen --model 'nano-pro' --aspect ${shellQuote(aspectRatio)} --out './flow-renders/covers-${index + 1}' ${shellQuote(`${safeTitle} webtoon cover still, warm sunlit atelier ink style`)}`,
      ),
    );
  }
  if (liteCount > 0 || omniCount > 0) {
    lines.push(
      `# Google Flow 영상 생성: veo-lite ${liteCount}샷(${creditsOf("veo-lite")}cr, 5cr/6s) · omni-1.2-flash ${omniCount}샷(${creditsOf("omni-1-2-flash")}cr, 18cr/6s 720p) -> ${GOOGLE_FLOW_URL}`,
    );
    if (liteCount > 0) {
      lines.push(
        `# gflow video r2v --model 'veo-lite' --duration 6 --aspect ${shellQuote(videoAspect)} --ref './flow-renders/covers-1.png' ${shellQuote(`${safeTitle} opening webtoon motion cut`)}`,
      );
    }
    if (omniCount > 0) {
      lines.push(
        `# gflow video r2v --model 'omni-1.2-flash' --duration 6 --resolution '720p' --aspect ${shellQuote(videoAspect)} --ref './flow-renders/covers-1.png' ${shellQuote(`${safeTitle} cinematic character motion cut`)}`,
      );
    }
  }
  if (upscale4kCount > 0) {
    lines.push(
      `# Ultra 4K 영상 업스케일 ${upscale4kCount}편(${creditsOf("4k-upscale")}cr, 50cr/편 · 1080p는 0cr 무료):`,
      "# gflow video upscale '<MEDIA_ID>' --scale 4k",
    );
  }
  if (whiskCount > 0) lines.push(`# Google Whisk Animate 컷 모션 ${whiskCount}클립(${creditsOf("whisk-animate")}cr) -> ${GOOGLE_WHISK_URL}`);
  if (musicCount > 0) lines.push(`# Google Flow Music BGM ${musicCount}트랙(${creditsOf("flow-music-bgm")}cr) -> ${GOOGLE_FLOW_URL}`);
  lines.push("# gflow data download '<MEDIA_ID>' --out './flow-renders'");
  return lines.join("\n").split(/\r\n|[\r\n\u2028\u2029]/u)
    .map((line) => line === GOOGLE_FLOW_CLI_CREDITS_COMMAND || line.startsWith("#") ? line : `# ${line}`)
    .join("\n");
}

export function planGoogleAiProMonthlyFlowBudget(options: GoogleFlowMonthlyBudgetOptions = {}): GoogleFlowMonthlyBudgetPlan {
  const pool: GoogleFlowBudgetPool = options.pool ?? "pro-monthly";
  const preset = GOOGLE_FLOW_BUDGET_PRESETS.find((item) => item.id === options.presetId) ?? DEFAULT_BUDGET_PRESET;
  const defaultCredits =
    pool === "ultra-monthly"
      ? GOOGLE_FLOW_ULTRA_MONTHLY_CREDITS
      : pool === "pro-monthly"
        ? GOOGLE_FLOW_PRO_MONTHLY_CREDITS
        : GOOGLE_FLOW_DAILY_FREE_CREDITS;
  const totalCredits = typeof options.totalCreditsOverride === "number" && Number.isFinite(options.totalCreditsOverride)
    ? Math.min(MAX_SAFE_TOTAL_CREDITS, Math.max(0, Math.floor(options.totalCreditsOverride))) : defaultCredits;

  const rawWeights: Record<GoogleFlowBudgetItemId, number> = { ...preset.weights };
  if (pool !== "ultra-monthly") rawWeights["4k-upscale"] = 0;
  if (options.customWeights) {
    for (const spec of GOOGLE_FLOW_BUDGET_UNIT_SPECS) {
      const override = options.customWeights[spec.id];
      if (typeof override === "number" && Number.isFinite(override)) {
        rawWeights[spec.id] = Math.min(MAX_SAFE_WEIGHT, Math.max(0, override));
      }
    }
  }
  const rawSum = GOOGLE_FLOW_BUDGET_UNIT_SPECS.reduce((acc, spec) => acc + rawWeights[spec.id], 0);
  const weights = Number.isFinite(rawSum) && rawSum > 0 ? rawWeights : preset.weights;
  const weightSum = GOOGLE_FLOW_BUDGET_UNIT_SPECS.reduce((acc, spec) => acc + weights[spec.id], 0);

  const targets = new Map<GoogleFlowBudgetItemId, number>();
  const unitsById = new Map<GoogleFlowBudgetItemId, number>();
  let remaining = totalCredits;
  for (const spec of GOOGLE_FLOW_BUDGET_UNIT_SPECS) {
    const share = weightSum > 0 ? weights[spec.id] / weightSum : 0;
    const target = totalCredits * share;
    targets.set(spec.id, target);
    const initialUnits = share > 0 ? Math.floor(target / spec.unitCredits) : 0;
    unitsById.set(spec.id, initialUnits);
    remaining -= initialUnits * spec.unitCredits;
  }

  const activeSpecs = GOOGLE_FLOW_BUDGET_UNIT_SPECS.filter((spec) => weights[spec.id] > 0);
  const activeCosts = activeSpecs.map((spec) => spec.unitCredits);
  const minActiveCost = activeCosts.length > 0 ? Math.min(...activeCosts) : Infinity;

  while (remaining >= minActiveCost) {
    const fitting = activeSpecs.filter((spec) => spec.unitCredits <= remaining);
    if (fitting.length === 0) break;
    const zeroSafe = fitting.filter((spec) => canReachZero(remaining - spec.unitCredits, activeCosts));
    const candidates = zeroSafe.length > 0 ? zeroSafe : fitting;
    candidates.sort((left, right) => {
      const leftDeficit = ((targets.get(left.id) ?? 0) - (unitsById.get(left.id) ?? 0) * left.unitCredits) / left.unitCredits;
      const rightDeficit = ((targets.get(right.id) ?? 0) - (unitsById.get(right.id) ?? 0) * right.unitCredits) / right.unitCredits;
      if (Math.abs(rightDeficit - leftDeficit) > 1e-6) return rightDeficit - leftDeficit;
      if (weights[right.id] !== weights[left.id]) return weights[right.id] - weights[left.id];
      return left.unitCredits - right.unitCredits;
    });
    const chosen = candidates[0];
    if (!chosen) break;
    unitsById.set(chosen.id, (unitsById.get(chosen.id) ?? 0) + 1);
    remaining -= chosen.unitCredits;
  }

  const allocatedCredits = totalCredits - remaining;
  const utilizationTenths = totalCredits > 0 ? Math.round((allocatedCredits / totalCredits) * 1000) : 0;
  const exactTenths = GOOGLE_FLOW_BUDGET_UNIT_SPECS.map((spec) => {
    const units = unitsById.get(spec.id) ?? 0;
    const itemCredits = units * spec.unitCredits;
    return totalCredits > 0 ? (itemCredits / totalCredits) * 1000 : 0;
  });
  const tenthFloors = exactTenths.map((value) => Math.floor(value));
  let tenthRemainder = utilizationTenths - tenthFloors.reduce((acc, value) => acc + value, 0);
  const rankedIndices = exactTenths
    .map((value, index) => ({ index, frac: value - tenthFloors[index]! }))
    .sort((left, right) => right.frac - left.frac || left.index - right.index);
  while (tenthRemainder > 0 && rankedIndices.length > 0) {
    for (const entry of rankedIndices) {
      if (tenthRemainder <= 0) break;
      tenthFloors[entry.index] = (tenthFloors[entry.index] ?? 0) + 1;
      tenthRemainder -= 1;
    }
  }

  const items: GoogleFlowBudgetAllocationItem[] = GOOGLE_FLOW_BUDGET_UNIT_SPECS.map((spec, index) => {
    const units = unitsById.get(spec.id) ?? 0;
    const itemCredits = units * spec.unitCredits;
    return { ...spec, units, allocatedCredits: itemCredits, sharePct: (tenthFloors[index] ?? 0) / 10 };
  });
  const poolLabelKo =
    pool === "ultra-monthly"
      ? "Google AI Ultra 월간 25,000크레딧"
      : pool === "pro-monthly"
        ? "Google AI Pro 월간 1,000크레딧"
        : "Google Flow 일일 무료 50크레딧";
  const poolLabelEn =
    pool === "ultra-monthly"
      ? "Google AI Ultra 25,000 cr/mo"
      : pool === "pro-monthly"
        ? "Google AI Pro 1,000 cr/mo"
        : "Google Flow 50 cr/day free";
  const expiryPolicyNoteKo =
    pool === "ultra-monthly"
      ? "배분 예시예요. Veo 3.1 Lite(5cr/6s)·Omni 1.2 Flash(18cr/6s 720p)·4K 업스케일(50cr, Ultra 전용) 기준이며, nano2·nano-pro 이미지는 별도 일일 한도로 처리돼요(표지 예비 2cr/장). 실행 전에 Flow에서 실제 차감량을 확인하세요."
      : "배분 예시예요. Veo 3.1 Lite(5cr/6s)·Omni 1.2 Flash(18cr/6s 720p) 기준이며, 4K 업스케일은 Ultra 전용이라 제외했어요. nano2·nano-pro 이미지는 별도 일일 한도로 처리돼요(표지 예비 2cr/장). 실행 전에 Flow에서 실제 차감량을 확인하세요.";
  const expiryPolicyNoteEn =
    pool === "ultra-monthly"
      ? "Illustrative plan using Veo 3.1 Lite (5 cr/6s), Omni 1.2 Flash (18 cr/6s 720p), and Ultra 4K upscale (50 cr); nano2/nano-pro images use a separate daily quota (2 cr/still buffer). Confirm live costs in Flow."
      : "Illustrative plan using Veo 3.1 Lite (5 cr/6s) and Omni 1.2 Flash (18 cr/6s 720p); 4K upscale requires Ultra. nano2/nano-pro images use a separate daily quota (2 cr/still buffer). Confirm live costs in Flow.";

  return {
    pool, poolLabelKo, poolLabelEn, presetId: preset.id, presetLabelKo: preset.labelKo, presetLabelEn: preset.labelEn,
    presetSummaryKo: preset.summaryKo, presetSummaryEn: preset.summaryEn, totalCredits, allocatedCredits,
    remainingCredits: remaining, utilizationPct: utilizationTenths / 10,
    paidOverageBlocked: true,
    expiryPolicyNoteKo,
    expiryPolicyNoteEn,
    items,
    gflowBatchScript: buildBudgetBatchScript(poolLabelKo, preset.labelKo, totalCredits, allocatedCredits, remaining, items, options.projectTitle ?? "", options.aspectRatio ?? "9:16"),
  };
}

export function buildGoogleWhiskThreeSlotPack(
  project: PromoProject, options: { readonly applyAtelierArtDirectionLock?: boolean } = {},
): GoogleWhiskThreeSlotPack {
  const applyLock = options.applyAtelierArtDirectionLock ?? true;
  const title = cleanLine(project.title || "나의 웹툰", 80);
  const styleLabel = PROMO_STYLE_LABELS[project.style];
  const styleProfile = STYLE_WHISK_DIRECTIVES[project.style];
  const subjectPanel = project.panels.find((panel) => Boolean(panel.foregroundSrc)) ?? project.panels[0];
  const scenePanel = project.panels[1] ?? project.panels[0];
  const subjectName = cleanLine(project.voiceStudio?.speakers[0]?.name || `${title} protagonist`, 40);
  const subjectDetail = cleanLine(subjectPanel?.description || subjectPanel?.caption || `expressive Korean webtoon lead character for ${title}`, 160);
  const sceneDetail = cleanLine(project.synopsis || scenePanel?.description || `${title} signature story setting`, 180);
  const effectCue = scenePanel?.effect && scenePanel.effect !== "none" ? `, subtle ${scenePanel.effect} atmosphere` : "";
  const brandColor = project.presentation?.brandColor ?? "#366857";
  const brandText = cleanLine(project.presentation?.brandText ?? "", 40);
  const lockText = applyLock ? `; ${ATELIER_ART_DIRECTION_LOCK}` : "";

  const slots: readonly [GoogleWhiskSlot, GoogleWhiskSlot, GoogleWhiskSlot] = [
    {
      kind: "subject", labelKo: "1. 주인공 (Subject)", labelEn: "1. Subject",
      sourcePanelId: subjectPanel?.id ?? null, hasReferenceImage: Boolean(subjectPanel?.foregroundSrc || subjectPanel?.src),
      prompt: `Lead character "${subjectName}" (${subjectDetail}); keep consistent facial proportion, hairstyle silhouette, and outfit details, clean background separation.`,
      usageHintKo: subjectPanel?.foregroundSrc
        ? "투명 전경 캐릭터 컷을 Whisk Subject 슬롯에 올리면 얼굴·복장 일관성이 높아져요."
        : "주인공이 선명한 대표 컷을 크롭해 Whisk Subject 슬롯에 넣어 주세요.",
      usageHintEn: "Upload the clearest character cut into the Whisk Subject slot.",
    },
    {
      kind: "scene", labelKo: "2. 배경·조명 (Scene)", labelEn: "2. Scene",
      sourcePanelId: scenePanel?.id ?? null, hasReferenceImage: Boolean(scenePanel?.src),
      prompt: `Story setting for "${title}": ${sceneDetail}; ${styleProfile.sceneTone}${effectCue}; framed cleanly for ${project.ratio} webtoon composition.`,
      usageHintKo: "작품 공간과 시간대가 잘 드러나는 배경 컷을 Whisk Scene 슬롯에 넣으세요.",
      usageHintEn: "Drop an establishing background panel into the Whisk Scene slot.",
    },
    {
      kind: "style", labelKo: `3. 화풍·아틀리에 톤 (Style · ${styleLabel})`, labelEn: `3. Style (${project.style})`,
      sourcePanelId: project.panels[0]?.id ?? null, hasReferenceImage: Boolean(project.panels[0]?.src),
      prompt: `${styleProfile.styleTone}; accent palette ${brandColor}${brandText ? `, editorial mood "${brandText}"` : ""}; zero burned-in text or watermarks${lockText}.`,
      usageHintKo: "대표 채색 컷 1장을 Whisk Style 슬롯에 고정하면 표지·변주 컷의 색감이 일정하게 유지돼요.",
      usageHintEn: "Anchor one colored key panel in the Whisk Style slot to lock palette and ink tone.",
    },
  ];

  const clipboardText = [
    `=== TOONSTUDIO -> GOOGLE WHISK 3-SLOT PACK ===`,
    `Project: ${title} | Aspect: ${project.ratio} | Style: ${styleLabel} (${project.style})`,
    `Whisk URL: ${GOOGLE_WHISK_URL} | Preview only. Confirm the actual cost in the service.`,
    "", ...slots.map((slot) => `[${slot.kind.toUpperCase()}] ${slot.labelKo}\n${slot.prompt}`),
  ].join("\n");

  const exportJson = JSON.stringify({
    version: 1, targetTool: "google-whisk", whiskUrl: GOOGLE_WHISK_URL, generatedFromTitle: title,
    aspectRatio: project.ratio, style: project.style, atelierArtDirectionLocked: applyLock, paidOverageBlocked: true,
    slots: slots.map(({ kind, labelKo, sourcePanelId, hasReferenceImage, prompt }) => ({ kind, labelKo, sourcePanelId, hasReferenceImage, prompt })),
  }, null, 2);

  return {
    version: 1, targetTool: "google-whisk", whiskUrl: GOOGLE_WHISK_URL, exportFilename: GOOGLE_WHISK_PACK_FILENAME,
    generatedFromTitle: title, aspectRatio: project.ratio, style: project.style, atelierArtDirectionLocked: applyLock,
    paidOverageBlocked: true, slots, clipboardText, exportJson,
  };
}

export function buildGoogleFlowMusicPack(
  project: PromoProject, options: { readonly hookArchetype?: PromoHookArchetypeId } = {},
): GoogleFlowMusicPack {
  const title = cleanLine(project.title || "나의 웹툰", 80);
  const styleLabelKo = PROMO_STYLE_LABELS[project.style];
  const profile = MUSIC_STYLE_PROFILES[project.style];
  const paceShift = project.seconds <= 10 ? 4 : project.seconds >= 60 ? -4 : 0;
  const bpmMin = Math.max(56, profile.bpmMin + paceShift);
  const bpmMax = Math.max(bpmMin + 8, profile.bpmMax + paceShift);
  const bodySec = Math.max(4, project.seconds - PROMO_ENDING_SECONDS);
  const introEnd = Math.round(bodySec * 0.35 * 10) / 10;
  const hasVoiceoverHeadroom = Boolean(project.voiceover || (project.voiceStudio?.clips.length ?? 0) > 0);
  const hookNote = options.hookArchetype === "action-beat-drop"
    ? "sharp rhythmic beat drop at the opening cut"
    : options.hookArchetype === "character-voice-tease"
      ? "spacious subdued bed leaving room for lead dialogue"
      : "memorable motif hook in the first 2 seconds";

  const arcSegments: readonly [GoogleFlowMusicArcSegment, GoogleFlowMusicArcSegment, GoogleFlowMusicArcSegment] = [
    { stage: "intro", labelKo: "도입", labelEn: "Intro", startSec: 0, endSec: introEnd, energyPct: 42, cueKo: `${profile.instrumentsKo[0]} 중심으로 시선을 잡는 짧은 도입부`, cueEn: `focused opening led by ${profile.instrumentsEn[0]} (${hookNote})` },
    { stage: "climax", labelKo: "고조", labelEn: "Build & Climax", startSec: introEnd, endSec: bodySec, energyPct: 88, cueKo: `${Math.max(1, project.panels.length)}컷 전개에 맞춰 ${profile.instrumentsKo.slice(1, 3).join("·")} 레이어 확장`, cueEn: `escalate across ${Math.max(1, project.panels.length)} cuts with ${profile.instrumentsEn.slice(1).join(", ")}` },
    { stage: "outro", labelKo: "마무리", labelEn: "Outro", startSec: bodySec, endSec: project.seconds, energyPct: 35, cueKo: `마지막 ${PROMO_ENDING_SECONDS}초 CTA 엔딩 카드에 맞춰 잔향 정리`, cueEn: `clean resolving tail over the final ${PROMO_ENDING_SECONDS}s CTA end card` },
  ];

  const headroomClause = hasVoiceoverHeadroom
    ? " Keep clean mid-range headroom (300Hz-2.5kHz) for Korean voiceover clarity."
    : " Keep mix clean and broadcast-ready without vocals or lyrics.";
  const musicPrompt = `Instrumental Korean webtoon trailer BGM for "${title}", ${project.seconds}s total (${Math.max(1, project.panels.length)} cuts), ${bpmMin}-${bpmMax} BPM, ${profile.moodEn}. Instrumentation: ${profile.instrumentsEn.join(", ")}. Dynamic arc: 0.0s-${introEnd.toFixed(1)}s ${arcSegments[0].cueEn}; ${introEnd.toFixed(1)}s-${bodySec.toFixed(1)}s ${arcSegments[1].cueEn}; ${bodySec.toFixed(1)}s-${project.seconds.toFixed(1)}s ${arcSegments[2].cueEn}.${headroomClause}`;
  const clipboardText = [
    `=== TOONSTUDIO -> GOOGLE FLOW MUSIC BGM PACK ===`,
    `Project: ${title} | Style: ${styleLabelKo} (${project.style}) | Duration: ${project.seconds}s | Cuts: ${project.panels.length}`,
    `Tempo: ${bpmMin}-${bpmMax} BPM | Est. Credits: ${GOOGLE_FLOW_MUSIC_CREDITS_PER_TRACK} cr/track | Preview only. Confirm the actual cost in the service.`,
    `Instruments: ${profile.instrumentsKo.join(", ")}`,
    `Arc: ${arcSegments.map((seg) => `${seg.labelKo}(${seg.startSec.toFixed(1)}-${seg.endSec.toFixed(1)}s)`).join(" -> ")}`,
    "", musicPrompt,
  ].join("\n");

  return {
    version: 1, targetTool: "google-flow-music", flowUrl: GOOGLE_FLOW_URL, generatedFromTitle: title,
    style: project.style, styleLabelKo, durationSeconds: project.seconds, panelCount: project.panels.length,
    bpmRange: { min: bpmMin, max: bpmMax, label: `${bpmMin}–${bpmMax} BPM` },
    instrumentsKo: profile.instrumentsKo, instrumentsEn: profile.instrumentsEn, arcSegments,
    hasVoiceoverHeadroom, estimatedCredits: GOOGLE_FLOW_MUSIC_CREDITS_PER_TRACK, paidOverageBlocked: true,
    musicPrompt, clipboardText,
  };
}
