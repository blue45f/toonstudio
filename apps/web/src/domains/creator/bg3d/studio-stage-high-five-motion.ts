import { stageHeroActorForHash, stageWebtoonActorForHash } from "./studio-stage-model-identity";

export type StageHighFiveMotion = "kneel" | "jump";

interface Participant {
  readonly model?: { readonly scale?: readonly number[] };
  readonly contentHash?: string | null;
}

function silhouette({ model, contentHash }: Participant) {
  const scale = model?.scale;
  if (!scale || scale.length !== 3 || !Number.isFinite(scale[0]) || scale[0] <= 0 || scale.some(v => v !== scale[0])) return null;
  const name = stageWebtoonActorForHash(contentHash);
  const hero = stageHeroActorForHash(contentHash);
  if (!name && !hero) return null;
  // 치맛단과 망토를 따로 움직일 수 없는 의상에서는 무릎이 옷을 뚫지 않게 한다.
  const bends = Boolean(name && name !== "dahye" && name !== "seoha");
  const jumps = name ? name !== "dahye" : !hero?.id.endsWith("rofan-empress");
  return { scale: scale[0], bends, jumps };
}

/** 검수한 인물끼리 기본 키가 크게 다를 때만 전신 동작을 제안한다. 실제 도달 범위는 양팔을 재서 정한다. */
export function stageHighFiveMotions(first: Participant, second: Participant) {
  const a = silhouette(first), b = silhouette(second);
  if (!a || !b) return null;
  const [tall, short] = a.scale > b.scale ? [a, b] : [b, a];
  const ratio = short.scale / tall.scale;
  if (ratio < 0.45 || ratio > 0.76 || (!tall.bends && !short.jumps)) return null;
  return { firstTaller: tall === a, kneel: tall.bends, jump: short.jumps };
}
