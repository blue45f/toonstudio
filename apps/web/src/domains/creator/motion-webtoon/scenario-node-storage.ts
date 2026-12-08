import { z } from "zod";
import {
  DEFAULT_TONE_STYLE_PROFILES,
  parseScenarioToNodeGraph,
  scenarioNodeGraphDocumentSchema,
  toneStyleProfileSchema,
  type ScenarioNodeGraphDocument,
  type ToneStyleProfile,
} from "@toonstudio/contracts/scenario-node-pipeline";

import { DEFAULT_SAMPLE_SCENARIO_TEXT } from "./scenario-node-sample";

const draftSchema = z
  .object({
    version: z.literal(1),
    graph: scenarioNodeGraphDocumentSchema,
    revision: z
      .number()
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER - 1),
    dirty: z.boolean(),
    writerId: z.string().min(1).max(100).optional(),
  })
  .strict();
export type SavedScenarioDraft = z.infer<typeof draftSchema>;
const draftKey = (actorId: string): string =>
  `ts_scenario_node_graph_doc:${encodeURIComponent(actorId)}`;
const tonesKey = (actorId: string): string =>
  `ts_scenario_custom_tone_profiles:${encodeURIComponent(actorId)}`;
const customTonesSchema = z
  .array(toneStyleProfileSchema)
  .max(32)
  .refine(
    (values) => new Set(values.map((item) => item.id)).size === values.length
  );

export function defaultScenarioGraph(): ScenarioNodeGraphDocument {
  return parseScenarioToNodeGraph({
    title: "마지막 열차의 기록",
    rawScenarioText: DEFAULT_SAMPLE_SCENARIO_TEXT,
    genre: "modern-thriller",
  });
}
export function loadSavedScenarioDraft(actorId: string | null): {
  readonly draft: SavedScenarioDraft;
  readonly warning: string | null;
} {
  const fallback = (): SavedScenarioDraft => ({
    version: 1,
    graph: defaultScenarioGraph(),
    revision: 0,
    dirty: true,
  });
  if (!actorId || typeof localStorage === "undefined")
    return { draft: fallback(), warning: null };
  try {
    const raw = localStorage.getItem(draftKey(actorId));
    if (!raw) return { draft: fallback(), warning: null };
    if (raw.length > 2_200_000) throw new Error("저장 원고 크기 제한");
    const parsed = draftSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) throw new Error("저장 원고 형식 오류");
    return { draft: parsed.data, warning: null };
  } catch {
    return {
      draft: fallback(),
      warning:
        "이 계정의 로컬 복구본을 읽지 못했어요. 기존 복구본은 보존했고 새로 편집하면 별도 백업 후 저장해요.",
    };
  }
}
/** 읽어 온 내용이 아직 동일할 때만 새 탭이 복구본의 쓰기 소유를 인수한다. */
export function claimScenarioDraft(
  actorId: string | null,
  expected: SavedScenarioDraft,
  writerId: string
): boolean {
  if (!actorId || typeof localStorage === "undefined") return false;
  try {
    const key = draftKey(actorId);
    const raw = localStorage.getItem(key);
    if (raw === null) return true;
    const parsed =
      raw.length <= 2_200_000 ? draftSchema.safeParse(JSON.parse(raw)) : null;
    if (!parsed?.success) return false;
    const content = (value: SavedScenarioDraft): string =>
      JSON.stringify({
        graph: value.graph,
        revision: value.revision,
        dirty: value.dirty,
      });
    if (content(parsed.data) !== content(expected)) return false;
    localStorage.setItem(key, JSON.stringify({ ...parsed.data, writerId }));
    return true;
  } catch {
    return false;
  }
}
export function saveScenarioDraft(
  actorId: string | null,
  draft: SavedScenarioDraft
): boolean {
  if (!actorId || typeof localStorage === "undefined") return false;
  const serialized = JSON.stringify(draftSchema.parse(draft));
  try {
    const key = draftKey(actorId);
    const previous = localStorage.getItem(key);
    if (previous) {
      let valid = false;
      try {
        const parsed =
          previous.length <= 2_200_000
            ? draftSchema.safeParse(JSON.parse(previous))
            : null;
        valid = parsed?.success === true;
        if (parsed?.success) {
          if (
            parsed.data.graph.projectId === draft.graph.projectId &&
            parsed.data.revision > draft.revision
          )
            return false;
          if (
            parsed.data.writerId &&
            draft.writerId &&
            parsed.data.writerId !== draft.writerId &&
            parsed.data.dirty &&
            JSON.stringify(parsed.data.graph) !== JSON.stringify(draft.graph)
          )
            return false;
        }
      } catch {
        valid = false;
      }
      if (!valid) {
        const recoveryKey = `${key}:unreadable`;
        const recovered = localStorage.getItem(recoveryKey);
        if (recovered !== null && recovered !== previous) return false;
        if (recovered === null) localStorage.setItem(recoveryKey, previous);
      }
    }
    localStorage.setItem(key, serialized);
    return true;
  } catch {
    return false;
  }
}
export function loadSavedToneProfiles(
  actorId: string | null = null
): readonly ToneStyleProfile[] {
  if (!actorId || typeof localStorage === "undefined")
    return DEFAULT_TONE_STYLE_PROFILES;
  try {
    const raw = localStorage.getItem(tonesKey(actorId));
    if (!raw || raw.length > 128_000) return DEFAULT_TONE_STYLE_PROFILES;
    const parsed = customTonesSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return DEFAULT_TONE_STYLE_PROFILES;
    return [
      ...DEFAULT_TONE_STYLE_PROFILES,
      ...parsed.data.filter(
        (item) =>
          !DEFAULT_TONE_STYLE_PROFILES.some((preset) => preset.id === item.id)
      ),
    ];
  } catch {
    return DEFAULT_TONE_STYLE_PROFILES;
  }
}
export function saveCustomToneProfile(
  profile: ToneStyleProfile,
  actorId: string | null = null,
  inMemoryProfiles: readonly ToneStyleProfile[] = loadSavedToneProfiles(actorId)
): readonly ToneStyleProfile[] {
  const next = customTonesSchema.parse([
    ...inMemoryProfiles.filter(
      (item) =>
        item.id !== profile.id &&
        !DEFAULT_TONE_STYLE_PROFILES.some((preset) => preset.id === item.id)
    ),
    toneStyleProfileSchema.parse(profile),
  ]);
  if (actorId && typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(tonesKey(actorId), JSON.stringify(next));
    } catch {
      throw new Error(
        "문체 프로필을 로컬에 저장할 공간이 부족해요. 파일은 그대로 보관해 주세요."
      );
    }
  }
  return [...DEFAULT_TONE_STYLE_PROFILES, ...next];
}
