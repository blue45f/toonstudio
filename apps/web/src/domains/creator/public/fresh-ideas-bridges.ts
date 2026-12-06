/**
 * Lightweight public cross-domain bridge barrel for non-creator domains
 * (e.g., Story Lab, Engagement Growth Lab) without pulling heavy Studio canvas/UI chunks.
 */
export {
  buildFreshIdeasSourceFromChallengeSpark,
  SPARK_LENS_TWISTS,
  type SparkCutCountOption,
  type SparkLensTwistId,
} from "../fresh-ideas/challenge-spark-remix";
export {
  FRESH_IDEAS_BANK_KEY,
  FRESH_IDEAS_BANK_NAMESPACE,
  freshIdeasIdeaBank,
} from "../fresh-ideas/fresh-ideas-idea-bank-repository";
export {
  deconstructFreshIdeasThesis,
  ingestFreshIdeasSources,
  type FreshIdeasSourceItem,
} from "../fresh-ideas/fresh-ideas-ingest-deconstruct";
export {
  generateFiveOrthogonalLenses,
  type FreshIdeaLensCardV2,
} from "../fresh-ideas/fresh-ideas-lenses-engine";
export {
  buildSparkToFreshIdeasHandoff,
  loadFreshIdeasBridgeEnvelope,
  publishPaceHandoffToFreshIdeas,
  publishSparkHandoffToFreshIdeas,
  type PaceToFreshIdeasHandoffPacket,
  type SparkToFreshIdeasHandoffPacket,
} from "../fresh-ideas/fresh-ideas-spark-pace-bridge";
export {
  buildThreeCutStoryboardSeedPacket,
  type FreshIdeasThreeCutStoryboardPacket,
  type StoryboardCutCountOption,
} from "../fresh-ideas/fresh-ideas-storyboard-seed-packet";
export {
  stagePendingStudioScriptSeed,
  type PendingStudioScriptSeedPayload,
} from "../lettering/studio-pending-script-seed";
