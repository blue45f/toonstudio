/** 효과 스택을 진단한 결과를 화면 언어의 안내문으로 바꾼다. */
import { studioAdjustmentEngineLabel } from "../filter/adjustment-stack";
import { studioFilterTitle } from "../filter/studio-filter-names";

import type { StudioAdjustmentEntry } from "../filter/adjustment-stack";
import type { StudioEffectDiagnosticMessage } from "./effects-workspace";

import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

type Bilingual = (ko: string, en: string) => string;

export interface StudioEffectStackFindings {
  readonly active: readonly StudioAdjustmentEntry[];
  readonly expensive: readonly StudioAdjustmentEntry[];
  readonly blurCount: number;
  readonly geometry: readonly StudioAdjustmentEntry[];
  readonly effectsAfterTransparency: boolean;
  readonly colorAfterMono: boolean;
  readonly zeroOpacityCount: number;
}

export function studioEffectStackMessages(findings: StudioEffectStackFindings, bt: Bilingual): StudioEffectDiagnosticMessage[] {
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const nameOf = ({ engine }: Pick<StudioAdjustmentEntry, "engine">) => studioFilterTitle(bt, engine, studioAdjustmentEngineLabel(engine));
  const uses = new Map<StudioAdjustmentEntry["engine"], number>();
  for (const { engine } of findings.active) uses.set(engine, (uses.get(engine) ?? 0) + 1);
  const repeated = [...uses].filter(([, count]) => count >= 3).map(([engine]) => nameOf({ engine }));
  const messages: StudioEffectDiagnosticMessage[] = [];
  const add = (id: string, severity: StudioEffectDiagnosticMessage["severity"], title: string, detail: string) => messages.push({ id, severity, title, detail });

  if (findings.active.length === 0) {
    add("empty-stack", "info", bt("활성 효과 없음", "No active effects"),
      bt("레시피를 적용하거나 아래 카탈로그에서 필터를 추가하면 원본은 그대로 둔 채 시작할 수 있어요.", "Apply a recipe or add a filter from the list below. Your original stays as it is."));
  }
  if (findings.active.length >= 12) {
    add("long-stack", "warning", bt("긴 효과 스택", "Many effects"),
      say("켜진 효과가 {count}개예요. 결과가 비슷한 항목을 합치거나 꺼 둔 항목을 정리하면 조절과 미리보기가 빨라져요.", "{count} effects are on. Combine similar ones or remove the ones you turned off, and adjusting gets faster.", { count: findings.active.length }));
  }
  if (findings.expensive.length >= 3) {
    add("expensive-stack", "warning", bt("고비용 효과 중첩", "Several slow effects"),
      say("{names} 등이 함께 켜져 있어요. 편집하는 동안에는 50% 미리보기를 쓰면 좋아요.", "Slow effects are on together, such as {names}. While editing, a 50% preview works better.", { names: findings.expensive.slice(0, 3).map(nameOf).join(" · ") }));
  }
  if (findings.blurCount >= 3) {
    add("blur-stack", "warning", bt("블러 계열 중첩", "Several blurs"),
      say("블러와 복원 계열이 {count}개 겹쳐요. 반경이 큰 효과를 앞에 두고 세부 보정은 뒤에 두면 의도를 따라가기 쉬워요.", "{count} blur or repair effects are stacked. Put the ones with a large radius first and fine corrections last.", { count: findings.blurCount }));
  }
  if (findings.geometry.length >= 2) {
    add("geometry-stack", "warning", bt("기하 왜곡 중첩", "Several distortions"),
      say("{names} 순서에 따라 가장자리와 중심점이 크게 달라져요. 내보내기 전에 캔버스 경계 전체를 확인하세요.", "The order of {names} changes the edges and center a lot. Check every edge of the canvas before you export.", { names: findings.geometry.map(nameOf).join(" · ") }));
  }
  if (findings.effectsAfterTransparency) {
    add("alpha-order", "warning", bt("투명화 이후 효과 있음", "Effects after transparency"),
      bt("색상 투명화 뒤에 블러나 왜곡을 두면 반투명 가장자리가 다시 생길 수 있어요. 필터 마스크와 알파 가장자리를 확대해서 확인하세요.", "A blur or distortion after Color to alpha can bring back half-transparent edges. Zoom in on the edges and the filter mask to check."));
  }
  if (findings.colorAfterMono) {
    add("mono-color-order", "info", bt("단색 변환 뒤 색 보정", "Color after black and white"),
      bt("지금 순서는 원본 색을 보정하기보다 단색 결과에 색을 입히는 쪽에 가까워요. 원본 색을 보정하려면 색 효과를 단색 변환 앞으로 옮기세요.", "In this order, color is painted over the black-and-white result. To correct the original colors, move the color effect in front."));
  }
  if (repeated.length > 0) {
    add("duplicate-engines", "info", bt("동일 엔진 반복", "Same effect repeated"),
      say("같은 엔진을 3번 이상 썼어요: {names}. 일부러 여러 번 쓴 것인지 불투명도와 순서를 확인하세요.", "Used three times or more: {names}. If that wasn't on purpose, check the opacity and order.", { names: repeated.join(", ") }));
  }
  if (findings.zeroOpacityCount > 0) {
    add("zero-opacity", "info", bt("0% 효과 정리 가능", "Effects at 0%"),
      say("불투명도 0% 항목 {count}개는 렌더 체인에서 빠져요. 비교용이 아니라면 지워서 스택을 단순하게 하세요.", "Effects at 0% opacity ({count}) aren't drawn. Unless you keep them to compare, delete them.", { count: findings.zeroOpacityCount }));
  }
  return messages;
}
