/**
 * 컷 비율 넓히기가 모델에 보내고 수리 기록(prompt)에 남기는 지시. 코믹 디렉터 배지가 넓히기 결과를 알아보는
 * 표식으로도 쓴다. 넓히기 모듈은 사용 시점에 import()로 불러오므로, 패널이 이 값만 쓰려고 그 모듈을 진입
 * 그래프에 끌어오지 않게 작은 모듈로 둔다.
 */
export const STUDIO_FREE_EXTEND_INSTRUCTION =
  "Extend the picture naturally so the scene, ground line, horizon and any cut-off objects continue seamlessly into the margins.";
