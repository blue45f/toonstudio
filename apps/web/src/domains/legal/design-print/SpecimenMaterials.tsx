import { useEffect, useId, useState } from "react";

import { halftoneField } from "@/shared/components/manuscript/core/halftone-field";
import { InkStroke } from "@/shared/components/manuscript/core/InkStroke";
import { oklchContrast } from "@/shared/components/manuscript/core/print-contrast";
import { PrintDefs } from "@/shared/components/manuscript/core/PrintDefs";
import { PrintLabels } from "@/shared/components/manuscript/core/PrintLabels";
import { PLATE_IDS } from "@/shared/components/manuscript/core/print-plates";
import { PrintSheet } from "@/shared/components/manuscript/core/PrintSheet";
import type { PrintToneStep } from "@/shared/components/manuscript/core/print-tone";
import { INK_WEIGHTS, PRINT_COVERAGE_STEPS, printSketchHatch, printTone } from "@/shared/components/manuscript/core/print-tone";
import type { PlateId } from "@/shared/components/manuscript/core/print-types";
import { usePrintCopy } from "@/shared/components/manuscript/core/use-print-copy";

import { CONTRAST_HEAD, HATCH_NAMES, LABEL_SLOTS_TEXT, LINE_NAMES, PART_TITLES, PLATE_NAMES } from "./specimen-data";

const STEPS: readonly PrintToneStep[] = [1, 2, 3, 4, 5];
const ROTATE = -6;
const FACE = { x: 16, y: 16, w: 208, h: 128 } as const;
const FACE_DOTS = halftoneField({ rect: FACE, cell: 7, angle: 15, coverage: (u, v) => Math.max(0, 90 - Math.hypot(u - 0.28, v - 0.7) * 120) });

type Ratios = Readonly<Record<string, number | null>>;

/** 화면에 실린 토큰 값으로 종이 위 대비를 센다(값을 손으로 적어 두지 않는다). */
function useMeasuredContrast(): Ratios {
  const [ratios, setRatios] = useState<Ratios>({});
  useEffect(() => {
    const style = getComputedStyle(document.documentElement);
    const paper = style.getPropertyValue("--print-paper");
    const read = (name: string) => oklchContrast(style.getPropertyValue(name), paper);
    const next: Record<string, number | null> = { ink: read("--print-ink"), sketch: read("--print-sketch") };
    for (const plate of PLATE_IDS) next[plate] = read(`--print-plate-${plate}`);
    setRatios(next);
  }, []);
  return ratios;
}

function PlateRow({ plate, base }: { readonly plate: PlateId; readonly base: string }) {
  const { text } = usePrintCopy();
  const id = `${base}-${plate}`;
  return (
    <li className="ps-plate">
      <span className="ps-plate__name">{text(PLATE_NAMES[plate])}</span>
      <svg viewBox="0 0 220 40" className="ps-plate__steps" aria-hidden="true">
        <PrintDefs id={id} plate={plate} sketch={false} />
        {STEPS.map((step, index) => (
          <g key={step} transform={`translate(${index * 44} 0)`}>
            <rect x={2} y={2} width={38} height={36} fill={printTone(id, "plate", step)} />
            <rect x={2} y={2} width={38} height={36} fill="none" stroke="var(--print-ink)" strokeOpacity={0.5} strokeWidth={1} />
          </g>
        ))}
      </svg>
    </li>
  );
}

/** 판 다섯 × 망점 다섯 단 · 대비표 · 선 네 단계 · 빗금 두 종 · 망점 번짐 면 · 이름표 층. */
export function SpecimenMaterials() {
  const { text } = usePrintCopy();
  const base = `ps${useId().replace(/:/g, "")}`;
  const ratios = useMeasuredContrast();
  const ratioText = (key: string) => (typeof ratios[key] === "number" ? `${ratios[key]!.toFixed(2)}:1` : text(CONTRAST_HEAD.unread));
  return (
    <div className="ps-grid">
      <PrintSheet variant="plate" plate="vermilion" as="div" className="ps-card">
        <h3 className="ps-card__title">{text(PART_TITLES.plates)}</h3>
        <ul className="ps-plates">
          {PLATE_IDS.map((plate) => <PlateRow key={plate} plate={plate} base={base} />)}
          <li className="ps-plate">
            <span className="ps-plate__name">{text(CONTRAST_HEAD.ink)}</span>
            <svg viewBox="0 0 220 40" className="ps-plate__steps" aria-hidden="true">
              <PrintDefs id={`${base}-ink`} plate="vermilion" sketch={false} />
              {STEPS.map((step, index) => (
                <rect key={step} x={index * 44 + 2} y={2} width={38} height={36} fill={printTone(`${base}-ink`, "ink", step)} stroke="var(--print-ink)" strokeOpacity={0.5} />
              ))}
            </svg>
          </li>
        </ul>
        <p className="ps-card__foot">{PRINT_COVERAGE_STEPS.map((step) => `${step}%`).join(" · ")}</p>
      </PrintSheet>

      <PrintSheet variant="plate" plate="teal" as="div" className="ps-card">
        <h3 className="ps-card__title">{text(PART_TITLES.contrast)}</h3>
        <table className="ps-table">
          <thead>
            <tr><th scope="col">{text(CONTRAST_HEAD.plate)}</th><th scope="col">{text(CONTRAST_HEAD.ratio)}</th><th scope="col">{text(CONTRAST_HEAD.use)}</th></tr>
          </thead>
          <tbody>
            <tr><th scope="row">{text(CONTRAST_HEAD.ink)}</th><td>{ratioText("ink")}</td><td>{text(CONTRAST_HEAD.lines)}</td></tr>
            {PLATE_IDS.map((plate) => (
              <tr key={plate}>
                <th scope="row"><span className="ps-chip" style={{ background: `var(--print-plate-${plate})` }} aria-hidden="true" />{text(PLATE_NAMES[plate])}</th>
                <td>{ratioText(plate)}</td><td>{text(CONTRAST_HEAD.faces)}</td>
              </tr>
            ))}
            <tr><th scope="row"><span className="ps-chip" style={{ background: "var(--print-sketch)" }} aria-hidden="true" />{text(CONTRAST_HEAD.sketch)}</th><td>{ratioText("sketch")}</td><td>{text(CONTRAST_HEAD.faces)}</td></tr>
          </tbody>
        </table>
      </PrintSheet>

      <PrintSheet variant="plate" plate="blue" as="div" className="ps-card">
        <h3 className="ps-card__title">{text(PART_TITLES.lines)}</h3>
        <svg viewBox="0 0 240 150" className="ps-art" aria-hidden="true">
          <PrintDefs id={`${base}-ln`} plate="blue" />
          {(Object.keys(INK_WEIGHTS) as (keyof typeof INK_WEIGHTS)[]).map((weight, index) => (
            <InkStroke key={weight} d={`M12 ${18 + index * 22}C60 ${6 + index * 22} 100 ${30 + index * 22} 150 ${18 + index * 22}`} weight={weight} layer="ink" />
          ))}
          <rect x={14} y={104} width={64} height={38} fill={`url(#${base}-ln-h70)`} stroke="var(--print-ink)" strokeWidth={1} />
          <rect x={92} y={104} width={64} height={38} fill={`url(#${base}-ln-h30)`} stroke="var(--print-ink)" strokeWidth={1} />
        </svg>
        <ul className="ps-legend">
          {(Object.keys(LINE_NAMES) as (keyof typeof LINE_NAMES)[]).map((weight) => <li key={weight}>{text(LINE_NAMES[weight])} {INK_WEIGHTS[weight]}</li>)}
          <li>{text(HATCH_NAMES.dense)}</li>
          <li>{text(HATCH_NAMES.light)}</li>
        </ul>
      </PrintSheet>

      <PrintSheet variant="plate" plate="amber" as="div" className="ps-card">
        <h3 className="ps-card__title">{text(PART_TITLES.labels)}</h3>
        <div className="ms-art">
          <svg viewBox="0 0 240 160" aria-hidden="true">
            <PrintDefs id={`${base}-lb`} plate="amber" />
            <g transform={`rotate(${ROTATE} 120 80)`}>
              <rect x={FACE.x} y={FACE.y} width={FACE.w} height={FACE.h} fill={printSketchHatch(`${base}-lb`)} opacity={0.5} />
              <path d={FACE_DOTS} fill="var(--print-plate)" />
              <path d="M150 40L196 86L178 104L132 58Z" fill="var(--print-paper)" stroke="var(--print-ink)" strokeWidth={1.8} strokeLinejoin="round" />
              <path d="M178 104L196 124L188 96" fill="var(--print-ink)" />
              <rect x={FACE.x} y={FACE.y} width={FACE.w} height={FACE.h} fill="none" stroke="var(--print-ink)" strokeWidth={2.2} />
            </g>
          </svg>
          <PrintLabels
            viewBox={[240, 160]}
            transform={{ rotate: ROTATE, origin: [120, 80] }}
            slots={[
              { id: "nib", x: 196, y: 30, anchor: "end", base: "bottom", text: LABEL_SLOTS_TEXT.nib, tone: "head" },
              { id: "dots", x: 34, y: 138, anchor: "start", base: "bottom", text: LABEL_SLOTS_TEXT.dots },
              { id: "hatch", x: 214, y: 140, anchor: "end", base: "bottom", text: LABEL_SLOTS_TEXT.hatch },
            ]}
          />
        </div>
      </PrintSheet>
    </div>
  );
}
