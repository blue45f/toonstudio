/** 작업 분야 이름마다 그 일을 하는 사람 그림 한 장. 글로 읽기 전에 무슨 일인지 보인다. */
const JOB_ART_BY_KO: Readonly<Record<string, string>> = Object.freeze({
  "글·각색": "story",
  "스토리·콘티": "story",
  "콘티": "storyboard",
  "러프·스케치": "storyboard",
  "선화": "line",
  "밑색": "flat",
  "채색": "shade",
  "채색·명암": "shade",
  "배경": "background",
  "3D 배치": "model",
  "3D 모델·소재": "model",
  "효과·보정": "effect",
  "모션·영상": "effect",
  "식자": "letter",
  "식자·편집": "letter",
  "검수": "review",
  "번역·현지화": "translate",
  "어시스트": "assist",
  "어시스턴트": "assist",
  "제작 관리": "manage",
  "기타·복합 작업": "manage",
});

/** 맞는 그림이 없는 분야는 `undefined`를 돌려준다. 비슷한 그림으로 얼버무리지 않는다. */
export function jobArt(job: string): string | undefined {
  const name = Object.hasOwn(JOB_ART_BY_KO, job) ? JOB_ART_BY_KO[job] : undefined;
  return name ? `/brand/ink-tide/jobs/${name}.webp` : undefined;
}

export const JOB_ART_LABELS: readonly string[] = Object.freeze(Object.keys(JOB_ART_BY_KO));
