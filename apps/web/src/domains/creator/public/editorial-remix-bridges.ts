/**
 * Lightweight public cross-domain bridge barrel for non-creator domains
 * (e.g., Story Lab, Engagement Growth Lab) without pulling heavy Studio canvas/UI chunks.
 */
export {
  buildFreshIdeasSourceFromChallengeSpark,
  SPARK_LENS_TWISTS,
  type SparkCutCountOption,
  type SparkLensTwistId,
} from "../editorial-remix/pacing/challenge-spark-remix";
export {
  FRESH_IDEAS_BANK_KEY,
  FRESH_IDEAS_BANK_NAMESPACE,
  freshIdeasIdeaBank,
} from "../editorial-remix/seed-archive-repository";
export {
  deconstructFreshIdeasThesis,
  ingestFreshIdeasSources,
  type FreshIdeasSourceItem,
} from "../editorial-remix/lenses/source-thesis-deconstruct";
export {
  generateFiveOrthogonalLenses,
  type FreshIdeaLensCardV2,
} from "../editorial-remix/lenses/orthogonal-lenses";
export {
  buildSparkToFreshIdeasHandoff,
  loadFreshIdeasBridgeEnvelope,
  publishPaceHandoffToFreshIdeas,
  publishSparkHandoffToFreshIdeas,
  type PaceToFreshIdeasHandoffPacket,
  type SparkToFreshIdeasHandoffPacket,
} from "../editorial-remix/pacing/spark-pace-motion-bridge";
export {
  buildThreeCutStoryboardSeedPacket,
  type FreshIdeasThreeCutStoryboardPacket,
  type StoryboardCutCountOption,
} from "../editorial-remix/storyboard/cut-seed-packet";
export {
  stagePendingStudioScriptSeed,
  type PendingStudioScriptSeedPayload,
} from "../lettering/studio-pending-script-seed";
