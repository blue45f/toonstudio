/**
 * 브러시 스튜디오 "도장 간격과 테이퍼" 탭의 산포 묶음(반경·도장 개수·개수 무작위) 문구.
 *
 * 컨트롤 청크가 평가될 때 ko/en을 동기 등록한다(`studio-brush-canvas-status-i18n.ts`와 같은 패턴).
 * 화면은 `t(key, 한국어 폴백)`으로 부르므로 키가 등록되기 전이나 누락돼도 한국어 문구가 그대로
 * 보인다. 나머지 로케일은 en 원문을 기준으로 기존 런타임 번역 파이프라인이 채운다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

/** 화면이 폴백으로도 쓰는 한국어 정본. 키 목록은 en과 정확히 같아야 한다(테스트가 고정). */
export const STUDIO_BRUSH_SCATTER_COUNT_I18N_KO = Object.freeze({
  "studio.brushScatterCount.radiusLabel": "산포 반경",
  "studio.brushScatterCount.radiusHint": "진행 경로 주변으로 퍼지는 결정론적 입자 반경",
  "studio.brushScatterCount.countLabel": "도장 개수",
  "studio.brushScatterCount.countHint": "간격 위치마다 찍는 도장 수(1~16)예요. 도장마다 산포 반경 안에서 따로 흩어지고 각도 무작위도 따로 받아요.",
  "studio.brushScatterCount.jitterLabel": "도장 개수 무작위",
  "studio.brushScatterCount.jitterHint": "위치마다 1개부터 설정한 개수 사이에서 달라져요. 같은 획은 다시 열어도 똑같이 재현돼요.",
  "studio.brushScatterCount.lateralLabel": "옆 방향 흩어짐",
  "studio.brushScatterCount.lateralHint": "산포 반경 안에서 획에 수직으로 흩어지는 몫이에요. 0% 면 진행 방향으로만 흩어져요.",
  "studio.brushScatterCount.linearLabel": "진행 방향 흩어짐",
  "studio.brushScatterCount.linearHint": "산포 반경 안에서 획이 나아가는 방향으로 흩어지는 몫이에요. 0% 면 옆으로만 흩어져요.",
  "studio.brushScatterCount.flipXLabel": "좌우 뒤집기",
  "studio.brushScatterCount.flipXHint": "도장마다 팁 모양을 좌우로 뒤집을 확률이에요. 100% 면 늘 뒤집고, 50% 면 도장마다 무작위예요.",
  "studio.brushScatterCount.flipYLabel": "상하 뒤집기",
  "studio.brushScatterCount.flipYHint": "도장마다 팁 모양을 위아래로 뒤집을 확률이에요. 둥근 팁은 뒤집어도 모양이 같아요.",
});

export const STUDIO_BRUSH_SCATTER_COUNT_I18N_EN = Object.freeze({
  "studio.brushScatterCount.radiusLabel": "Scatter radius",
  "studio.brushScatterCount.radiusHint": "Deterministic particle radius spread around the stroke path",
  "studio.brushScatterCount.countLabel": "Stamp count",
  "studio.brushScatterCount.countHint": "Stamps placed at each spacing position (1–16). Each stamp scatters within the radius and gets its own angle jitter.",
  "studio.brushScatterCount.jitterLabel": "Count jitter",
  "studio.brushScatterCount.jitterHint": "Varies each position between 1 and the set count. The same stroke replays identically.",
  "studio.brushScatterCount.lateralLabel": "Lateral scatter",
  "studio.brushScatterCount.lateralHint": "Share of the scatter across the stroke. At 0% stamps only shift along the stroke.",
  "studio.brushScatterCount.linearLabel": "Linear scatter",
  "studio.brushScatterCount.linearHint": "Share of the scatter along the stroke. At 0% stamps only shift sideways.",
  "studio.brushScatterCount.flipXLabel": "Flip horizontally",
  "studio.brushScatterCount.flipXHint": "Chance that each stamp mirrors the tip left to right. 100% always flips; 50% flips at random.",
  "studio.brushScatterCount.flipYLabel": "Flip vertically",
  "studio.brushScatterCount.flipYHint": "Chance that each stamp mirrors the tip top to bottom. Round tips look the same when flipped.",
});

registerI18nLocaleEntries("ko", STUDIO_BRUSH_SCATTER_COUNT_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_BRUSH_SCATTER_COUNT_I18N_EN);
