import { useId } from "react";

import {
  ArchitectureLayersDiagram,
  CanvasXrayStackDiagram,
  FivePassNprDiagram,
  LocalFirstStorageDiagram,
  WorkflowEightStageDiagram,
} from "./TechSlideVisualDiagramCore";
import {
  BufferCurve14dDiagram,
  ComplianceShieldMatrixDiagram,
  FiveDeviceEcosystemDiagram,
  HybridAiRoutingDiagram,
  SpatialPlazaRingsDiagram,
} from "./TechSlideVisualDiagramOps";
import type { TechDeckVisualKind } from "./tech-presentation-deck-data";

export interface TechSlideVisualDiagramProps {
  readonly visualKind: TechDeckVisualKind;
  readonly title: string;
  readonly locale: "ko" | "en";
}

function renderDiagramBody(visualKind: TechDeckVisualKind, locale: "ko" | "en", arrowMarkerUrl: string) {
  switch (visualKind) {
    case "architecture-layers":
      return <ArchitectureLayersDiagram locale={locale} arrowMarkerUrl={arrowMarkerUrl} />;
    case "workflow-8-stage":
      return <WorkflowEightStageDiagram locale={locale} arrowMarkerUrl={arrowMarkerUrl} />;
    case "canvas-xray-stack":
      return <CanvasXrayStackDiagram locale={locale} arrowMarkerUrl={arrowMarkerUrl} />;
    case "five-pass-npr":
      return <FivePassNprDiagram locale={locale} arrowMarkerUrl={arrowMarkerUrl} />;
    case "local-first-storage":
      return <LocalFirstStorageDiagram locale={locale} arrowMarkerUrl={arrowMarkerUrl} />;
    case "spatial-plaza-rings":
      return <SpatialPlazaRingsDiagram locale={locale} arrowMarkerUrl={arrowMarkerUrl} />;
    case "buffer-curve-14d":
      return <BufferCurve14dDiagram locale={locale} arrowMarkerUrl={arrowMarkerUrl} />;
    case "hybrid-ai-routing":
      return <HybridAiRoutingDiagram locale={locale} arrowMarkerUrl={arrowMarkerUrl} />;
    case "compliance-shield-matrix":
      return <ComplianceShieldMatrixDiagram locale={locale} arrowMarkerUrl={arrowMarkerUrl} />;
    case "five-device-ecosystem":
      return <FiveDeviceEcosystemDiagram locale={locale} arrowMarkerUrl={arrowMarkerUrl} />;
  }
}

export function TechSlideVisualDiagram({ visualKind, title, locale }: TechSlideVisualDiagramProps) {
  const uid = useId().replace(/[^A-Za-z0-9_-]/gu, "");
  const gridPatternId = `ppt-grid-${uid}`;
  const arrowMarkerId = `ppt-arrow-${uid}`;
  const arrowMarkerUrl = `url(#${arrowMarkerId})`;

  return (
    <svg
      role="img"
      aria-label={title}
      data-tech-slide-diagram={visualKind}
      viewBox="0 0 840 420"
      className="block h-auto w-full rounded-2xl"
    >
      <title>{title}</title>
      <defs>
        <pattern id={gridPatternId} width="28" height="28" patternUnits="userSpaceOnUse">
          <path d="M 28 0 L 0 0 0 28" fill="none" stroke="var(--ppt-grid-line)" strokeWidth="1" />
        </pattern>
        <marker
          id={arrowMarkerId}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto"
        >
          <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="var(--ppt-forest, #1f4435)" />
        </marker>
      </defs>

      <rect
        x={2}
        y={2}
        width={836}
        height={416}
        rx={18}
        fill="var(--ppt-paper, #faf8f3)"
        stroke="var(--ppt-border, rgba(34, 62, 48, 0.16))"
        strokeWidth={1.5}
      />
      <rect x={3} y={3} width={834} height={414} rx={17} fill={`url(#${gridPatternId})`} />

      {renderDiagramBody(visualKind, locale, arrowMarkerUrl)}
    </svg>
  );
}
