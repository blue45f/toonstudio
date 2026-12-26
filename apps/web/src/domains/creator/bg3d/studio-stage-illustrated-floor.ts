import { illustrated } from "./studio-stage-illustrated-models";

// 배우를 세운 GLB의 바닥만 포함한다. 미터 단위의 얇은 범위로 수면·난간·좌판을 제외한다.
const surfaces = [
  { model: "riverside-promenade", low: 0.035, high: 0.055 },
  { model: "comic-loft", low: 0.16, high: 0.19 },
  { model: "spring-metro", low: 0, high: 0.03 },
] as const;

const floors = new Map(surfaces.flatMap(({ model, low, high }) => {
  const { desktop, mobile, height } = illustrated[model];
  return [desktop, mobile].map(profile => {
    const sha256 = "sha256:" + profile.sha256;
    return [sha256, { kind: "illustrated-floor", id: "webtoon-" + model, sha256, height, low, high }] as const;
  });
}));

export function illustratedStageFloor(hash: string) {
  return floors.get(hash) ?? null;
}
