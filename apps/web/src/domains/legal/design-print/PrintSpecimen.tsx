import { usePrintCopy } from "@/shared/components/manuscript/core/use-print-copy";

import { SPECIMEN_TITLE } from "./specimen-data";
import { SpecimenMaterials } from "./SpecimenMaterials";
import { SpecimenMotion } from "./SpecimenMotion";
import { SpecimenParts } from "./SpecimenParts";
import "./print-specimen.css";

/**
 * /design 인쇄 원고 견본 — 핵(manuscript/core)이 내보내는 부품을 모두 한 번씩 그린다.
 * 뒤 묶음이 보는 살아 있는 정본이다. 값(대비·망점 단·선 굵기·동사)은 핵의 표와 토큰에서 읽는다.
 */
export function PrintSpecimen() {
  const { text } = usePrintCopy();
  return (
    <section id="print" className="ps-root mt-16 scroll-mt-24" aria-labelledby="print-specimen-title">
      <h2 id="print-specimen-title" className="text-2xl font-bold tracking-tight">{text(SPECIMEN_TITLE)}</h2>
      <SpecimenMaterials />
      <SpecimenParts />
      <SpecimenMotion />
    </section>
  );
}
