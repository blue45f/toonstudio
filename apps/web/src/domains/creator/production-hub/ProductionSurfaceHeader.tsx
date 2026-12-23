import { productionSurfaceDefinition, type ProductionProjectSurface } from "./production-project-surfaces";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 지금 면의 제목. 눈에는 머리의 이름표가 보여 주므로 화면 읽기와 제목 차례에만 남긴다. */
export function ProductionSurfaceHeader({ surface }: { readonly surface: ProductionProjectSurface }) {
  const bt = useBilingual("ProductionSurfaceHeader");
  const definition = productionSurfaceDefinition(surface);
  return <h2 data-production-surface-header={surface} className="sr-only">{bt(definition.label.ko, definition.label.en)}</h2>;
}
