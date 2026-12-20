import type { WebtoonStageActor, WEBTOON_STAGE_PROPS } from "./studio-stage-webtoon-scenes";

interface AttachedModel {
  readonly model: WebtoonStageActor | (typeof WEBTOON_STAGE_PROPS)[number];
  readonly sha256: string;
  readonly byteLength: number;
}

/**
 * 현재 형식 원고에 저장한 첨부의 신원과 보관함 사진을 유지한다.
 * 새로 추가할 모델을 선택하거나 검수 기록을 전파하는 용도로 쓰지 않는다.
 */
export const STUDIO_STAGE_ATTACHED_MODELS = [
  { model: "station", sha256: "900377ada26d24c1d713034817d28afb7be8cefc8816470f74c4db85f32a46ef", byteLength: 1130368 },
  { model: "station", sha256: "98e7882341c8df4a74b94eb3223e723f7d0cd80b0641026194f442bb2ec2fb9e", byteLength: 741492 },
  { model: "coffeehouse", sha256: "aeaacb369055c51404c7ab5dd0b5553dbd85f0f182e73a74983e5e33fee00eb0", byteLength: 1378316 },
  { model: "coffeehouse", sha256: "d9754a318c5cae6d72fb803221da8d20fbefc118b5a83bb2d95237aa4577a1e9", byteLength: 718480 },
  { model: "rooftop", sha256: "56bfb6b8998a87d67298d3b66e729f91b1863fce376996179490f3979160066e", byteLength: 1095388 },
  { model: "rooftop", sha256: "b64590cb8499361056e2d9981fd20e83db05e43f6a0af0a8477ac7bed1cf682c", byteLength: 478208 },
  { model: "taeoh", sha256: "95f100cdd669285bf5e97fb73cce06511c50a189c0da941b1d2024bfc68de33f", byteLength: 2535584 },
  { model: "taeoh", sha256: "22d036a62403c43eb5c7897a3f1dc662f5fa23b145d2fd840341e0afd8081915", byteLength: 1746424 },
] as const satisfies readonly AttachedModel[];
