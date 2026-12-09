import {
  parseSavedCustomToneProfiles, parseSavedScenarioDraft,
  type SavedScenarioDraft,
} from "./scenario-node-storage";
import type { ToneStyleProfile } from "@toonstudio/contracts/scenario-node-pipeline";

/** 사용자 가져오기 버튼에서만 호출한다. 이전 browser KV를 생성·수정·삭제하지 않는다. */
export function readLegacyScenarioDraftForImport(actorId: string): SavedScenarioDraft | null {
  if (!actorId || typeof localStorage === "undefined") return null;
  const raw = localStorage.getItem("ts_scenario_node_graph_doc:" + encodeURIComponent(actorId));
  return raw === null ? null : parseSavedScenarioDraft(raw);
}
export function readLegacyScenarioTonesForImport(actorId: string): readonly ToneStyleProfile[] {
  if (!actorId || typeof localStorage === "undefined") return [];
  const raw = localStorage.getItem("ts_scenario_custom_tone_profiles:" + encodeURIComponent(actorId));
  return raw === null ? [] : parseSavedCustomToneProfiles(raw);
}
