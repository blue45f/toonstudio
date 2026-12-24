import { isBrushStudioV6TopologyNodeCompatible } from "./brush-studio-topology-material";
import { BRUSH_STUDIO_V7_ADVANCED_SURFACES, brushStudioV7AdvancedSurface } from "./brush-studio-surface-library";
import { BRUSH_STUDIO_V6_TOPOLOGIES, brushStudioV6Topology } from "./brush-studio-topology-catalog";
import { planBrushStudioV6ProviderRuntime } from "./brush-studio-provider-runtime";
import { BRUSH_STUDIO_V6_RECIPE_SEEDS } from "./brush-studio-recipe-catalog-lab";
import { resolveCanonicalBrushStudioV6RecipeId } from "./brush-studio-recipe-dedupe";
import { dedupeBrushStudioV6Recipes } from "./brush-studio-recipe-duplicate-audit";
import {
  BRUSH_STUDIO_V6_DEFAULT_LICENSE_PROFILE,
  brushStudioV6LicenseProfileAllows,
  brushStudioV6ProviderManifestForNode,
} from "./brush-studio-license-profile";

import type {
  BrushStudioV6LicenseProfile,
  BrushStudioV6Rights,
} from "./brush-studio-license-profile";
import type { BrushStudioV6ProviderRuntimePlan } from "./brush-studio-provider-runtime";

export const BRUSH_STUDIO_V6_SCHEMA_VERSION = 6 as const;

export type BrushStudioV6QualityGoal = "responsive" | "balanced" | "material" | "cinematic";
export type BrushStudioV6DeviceProfile = "desktop-pen" | "tablet-pen" | "touch-hybrid" | "mouse";
export type BrushStudioV6TouchPolicy = "pen-only" | "pen-draw-finger-pan" | "pen-draw-two-finger-gesture" | "pen-ink-finger-water" | "touch-draw";
export type BrushStudioV6InputTransport = "auto" | "raw-coalesced" | "move-coalesced" | "move-basic";
export type BrushStudioV6FilmProfile = "glass" | "matte" | "paperlike-fine" | "paperlike-rough";
export type BrushStudioV6Slot = "input" | "motion" | "carrier" | "tip" | "surface" | "deposition" | "pickup" | "pigment" | "physics" | "pattern" | "finish" | "output";
export type BrushStudioV6Phase = "hover" | "preview" | "live" | "settle" | "commit" | "export";
export type BrushStudioV6Domain = "main" | "input-worker" | "webgpu" | "wasm-worker" | "webgl-worker" | "cpu-worker";
export type BrushStudioV6Authority = "input" | "motion" | "carrier" | "surface" | "deposition" | "pickup" | "pigment" | "wet" | "bristle" | "particle" | "reaction" | "height" | "pattern" | "composite" | "output";
export type BrushStudioV6PortType = "raw-samples" | "modeled-samples" | "path" | "mesh" | "contact-patches" | "marks" | "paper-field" | "coverage-field" | "pigment-field" | "wet-field" | "velocity-field" | "reservoir-state" | "height-field" | "pattern-field" | "rgba-tiles" | "vector-artifact";
export type BrushStudioV6Capability = "webgpu" | "wasm" | "webgl2" | "shared-array-buffer" | "pointerrawupdate" | "coalesced-events" | "predicted-events" | "pressure" | "tilt" | "twist" | "hover";
export type BrushStudioV6IssueSeverity = "error" | "warning" | "info";
export type BrushStudioV6NodeId = string;

export interface BrushStudioV6NodeDescriptor {
  readonly id: BrushStudioV6NodeId;
  readonly label: string;
  readonly slot: BrushStudioV6Slot;
  readonly provider: string;
  readonly description: string;
  readonly domain: BrushStudioV6Domain;
  readonly phase: BrushStudioV6Phase;
  readonly authority?: BrushStudioV6Authority;
  readonly accepts: readonly BrushStudioV6PortType[];
  readonly emits: readonly BrushStudioV6PortType[];
  readonly requires: readonly BrushStudioV6Capability[];
  readonly rights: BrushStudioV6Rights;
  readonly latency: number;
  readonly fidelity: number;
  readonly uniqueness: number;
  readonly memory: number;
  readonly tags: readonly string[];
}

type CompactNode = readonly [BrushStudioV6NodeId, BrushStudioV6Slot, BrushStudioV6Domain, BrushStudioV6Phase, BrushStudioV6Authority | undefined, BrushStudioV6Rights, requires?: readonly BrushStudioV6Capability[]];
const W = ["webgpu"] as const;
const A = ["wasm"] as const;
const G = ["webgl2"] as const;
const T = ["webgpu", "tilt"] as const;
const NODE_SPECS: readonly CompactNode[] = [
  ["pigment-spectral-js", "pigment", "main", "live", "pigment", "permissive"],
  ["pigment-open-km-spectral", "pigment", "main", "live", "pigment", "permissive"],
  ["pigment-colormix-lab", "pigment", "main", "live", "pigment", "permissive"],
  ["pigment-latent", "pigment", "main", "live", "pigment", "internal"],
  ["pigment-paint", "pigment", "main", "live", "pigment", "internal"],
  ["pigment-km7-spectral", "pigment", "webgpu", "live", "pigment", "internal"],

  ...BRUSH_STUDIO_V6_TOPOLOGIES.map((entry): CompactNode => [entry.id, "carrier", "main", "live", "carrier", entry.rights ?? "internal"]),
  ["input-pointer-v3", "input", "input-worker", "preview", "input", "internal", ["pressure"]],
  ["motion-direct", "motion", "input-worker", "preview", "motion", "internal"], ["motion-adaptive-ema", "motion", "input-worker", "preview", "motion", "internal"], ["motion-spring", "motion", "input-worker", "preview", "motion", "internal"], ["motion-google-ink", "motion", "wasm-worker", "preview", "motion", "permissive", ["wasm", "predicted-events"]], ["motion-brush-inertia", "motion", "input-worker", "preview", "motion", "internal"], ["motion-lazy-leash", "motion", "input-worker", "preview", "motion", "internal"],
  ["carrier-webgpu-centerline", "carrier", "webgpu", "live", "carrier", "internal", W], ["carrier-perfect-outline", "carrier", "wasm-worker", "live", "carrier", "permissive", A], ["carrier-google-mesh", "carrier", "wasm-worker", "live", "carrier", "permissive", A], ["carrier-webgpu-ribbon", "carrier", "webgpu", "live", "carrier", "internal", T], ["carrier-libmypaint-dabs", "carrier", "wasm-worker", "live", "carrier", "permissive", A], ["carrier-hokusai-dabs", "carrier", "wasm-worker", "live", "carrier", "permissive", A], ["carrier-krita-hairy", "carrier", "wasm-worker", "live", "carrier", "copyleft", A], ["carrier-webgpu-particles", "carrier", "webgpu", "live", "carrier", "internal", W], ["carrier-p5-flow", "carrier", "webgl-worker", "settle", "carrier", "permissive", G],
  ["tip-round-sdf", "tip", "webgpu", "live", undefined, "internal", W], ["tip-chisel-sdf", "tip", "webgpu", "live", undefined, "internal", T], ["tip-grain-exemplar", "tip", "webgpu", "live", undefined, "internal", W], ["tip-krita-dual", "tip", "wasm-worker", "live", undefined, "copyleft", A], ["tip-pigment-normal", "tip", "webgpu", "live", undefined, "copyleft", W], ["tip-motif-atlas", "tip", "webgpu", "live", undefined, "internal", W],
  ...BRUSH_STUDIO_V7_ADVANCED_SURFACES.map((entry): CompactNode => [entry.id, "surface", "webgpu", "live", "surface", "internal", W]),
  ["surface-smooth", "surface", "webgpu", "live", "surface", "internal", W], ["surface-kent", "surface", "webgpu", "live", "surface", "internal", W], ["surface-coldpress", "surface", "webgpu", "live", "surface", "internal", W], ["surface-printmaking", "surface", "webgpu", "live", "surface", "internal", W], ["surface-linen", "surface", "webgpu", "live", "surface", "internal", W], ["surface-porous", "surface", "webgpu", "live", "surface", "internal", W], ["surface-realbrush", "surface", "webgpu", "live", "surface", "internal", W],
  ["deposit-ink", "deposition", "webgpu", "live", "deposition", "internal", W], ["deposit-marker", "deposition", "webgpu", "live", "deposition", "internal", W], ["deposit-dry", "deposition", "webgpu", "live", "deposition", "internal", W], ["deposit-watercolor", "deposition", "webgpu", "live", "deposition", "internal", W], ["deposit-wet", "deposition", "webgpu", "live", "deposition", "private-grant", W], ["deposit-oil", "deposition", "webgpu", "live", "deposition", "internal", W], ["deposit-particles", "deposition", "webgpu", "live", "deposition", "internal", W], ["deposit-light", "deposition", "webgpu", "live", "deposition", "internal", W],
  ["pickup-none", "pickup", "webgpu", "live", "pickup", "internal", W], ["pickup-krita-smudge", "pickup", "wasm-worker", "live", "pickup", "copyleft", A], ["pickup-pigment-reservoir", "pickup", "main", "live", "pickup", "internal"],
  ["pigment-rgb", "pigment", "webgpu", "live", "pigment", "internal", W], ["pigment-spectral", "pigment", "webgpu", "live", "pigment", "permissive", W], ["pigment-open-km", "pigment", "webgpu", "live", "pigment", "permissive", W], ["pigment-painter-lut", "pigment", "webgpu", "live", "pigment", "copyleft", W], ["pigment-mixbox", "pigment", "main", "live", "pigment", "internal"], ["pigment-inkwash-density", "pigment", "webgpu", "settle", "pigment", "private-grant", W],
  ["physics-dry-contact", "physics", "webgpu", "live", undefined, "internal", W], ["physics-porous-paper", "physics", "webgpu", "settle", undefined, "internal", W], ["physics-inkwash", "physics", "webgpu", "settle", "wet", "private-grant", W], ["physics-thin-film", "physics", "webgpu", "settle", "wet", "internal", W], ["physics-bristle", "physics", "webgpu", "live", "bristle", "internal", W], ["physics-particles", "physics", "webgpu", "settle", "particle", "internal", W], ["physics-reaction", "physics", "webgpu", "settle", "reaction", "internal", W], ["physics-height", "physics", "webgpu", "settle", "height", "internal", W], ["physics-backrun-capillary", "physics", "webgpu", "settle", "wet", "internal", W], ["physics-pigment-sedimentation", "physics", "webgpu", "settle", "wet", "internal", W], ["physics-bristle-split-merge", "physics", "webgpu", "live", "bristle", "internal", W], ["physics-centripetal-adaptive-stamp", "physics", "webgpu", "live", undefined, "internal", W], ["physics-centrifugal-bristle-turn", "physics", "webgpu", "live", "bristle", "internal", W], ["physics-dual-mask-boolean", "physics", "webgpu", "live", undefined, "internal", W], ["physics-barrel-twist-chisel", "physics", "webgpu", "live", undefined, "internal", T], ["physics-nib-split-pooling", "physics", "webgpu", "live", undefined, "internal", W],
  ["pattern-none", "pattern", "webgpu", "live", "pattern", "internal", W], ["pattern-dot-tone", "pattern", "webgpu", "live", "pattern", "internal", W], ["pattern-cross-hatch", "pattern", "webgpu", "live", "pattern", "internal", W], ["pattern-weave", "pattern", "webgpu", "live", "pattern", "internal", W], ["pattern-brick", "pattern", "webgpu", "live", "pattern", "internal", W], ["pattern-foliage", "pattern", "webgpu", "live", "pattern", "internal", W], ["pattern-stitch", "pattern", "webgpu", "live", "pattern", "internal", W], ["pattern-kaleido", "pattern", "webgpu", "live", "pattern", "internal", W], ["pattern-flow-field", "pattern", "webgl-worker", "settle", "pattern", "permissive", G], ["pattern-vector-flow", "pattern", "webgpu", "live", "pattern", "internal", W], ["pattern-vector-vortex", "pattern", "webgpu", "live", "pattern", "internal", W], ["pattern-vector-contour", "pattern", "webgpu", "live", "pattern", "internal", W], ["pattern-textile-satin", "pattern", "webgpu", "live", "pattern", "internal", W], ["pattern-textile-twill", "pattern", "webgpu", "live", "pattern", "internal", W], ["pattern-rainbow", "pattern", "webgpu", "live", "pattern", "internal", W],
  ["finish-edge-bloom", "finish", "webgpu", "settle", "composite", "internal", W], ["finish-wet-sheen", "finish", "webgpu", "settle", "composite", "internal", W], ["finish-relief", "finish", "webgpu", "settle", "composite", "internal", W], ["finish-directional-relief", "finish", "webgpu", "settle", "composite", "internal", W], ["finish-neon", "finish", "webgpu", "live", "composite", "internal", W], ["finish-grain", "finish", "webgpu", "live", "composite", "internal", W], ["finish-subpixel-sdf-aa", "finish", "webgpu", "live", "composite", "internal", W], ["finish-chroma", "finish", "webgpu", "settle", "composite", "private-grant", W],
  ["output-contact-canvas-svg", "output", "main", "commit", "output", "internal"],
  ["output-raster-tiles", "output", "webgpu", "commit", "output", "internal", W], ["output-hybrid", "output", "webgpu", "commit", "output", "internal", W], ["output-vector", "output", "webgpu", "commit", "output", "internal", W],
];

const LABELS: Readonly<Record<string, string>> = Object.freeze({
  "pigment-spectral-js": "Spectral.js · 분광 K/S",
  "pigment-open-km-spectral": "open-km · 합성 분광 K/S",
  "pigment-colormix-lab": "ColorMix.js · Lab 비교",
  "pigment-latent": "ToonStudio Latent Pigment",
  "pigment-paint": "맑은 물감",
  "pigment-km7-spectral": "7밴드 분광 KM (WebGPU)",

  "input-pointer-v3": "Pointer Input V3", "motion-direct": "Direct", "motion-adaptive-ema": "Adaptive EMA", "motion-spring": "Spring", "motion-google-ink": "Google Ink Modeler", "motion-brush-inertia": "Brush Inertia", "motion-lazy-leash": "Lazy Leash",
  "carrier-webgpu-centerline": "WebGPU Centerline", "carrier-perfect-outline": "Perfect Freehand Outline", "carrier-google-mesh": "Google Ink Mesh", "carrier-webgpu-ribbon": "WebGPU Tilt Ribbon", "carrier-libmypaint-dabs": "libmypaint Dabs", "carrier-hokusai-dabs": "Hokusai Dabs", "carrier-krita-hairy": "Krita Hairy Carrier", "carrier-webgpu-particles": "WebGPU Particle Stream", "carrier-p5-flow": "p5.brush Flow Carrier",
  "tip-round-sdf": "Round SDF", "tip-chisel-sdf": "Chisel SDF", "tip-grain-exemplar": "Captured Grain Tip", "tip-krita-dual": "Krita Dual Tip", "tip-pigment-normal": "Normal-mapped Tip", "tip-motif-atlas": "Motif Atlas",
  "surface-smooth": "Smooth Film", "surface-kent": "Kent Paper", "surface-coldpress": "Cold-press Watercolor", "surface-printmaking": "Printmaking Tooth", "surface-linen": "Linen Canvas", "surface-porous": "Porous Fiber", "surface-realbrush": "Captured Material Surface", "deposit-watercolor": "Capillary Watercolor Deposit",
  "pickup-none": "No Pickup", "pickup-krita-smudge": "Krita Color Smudge", "pickup-pigment-reservoir": "Local Pigment Reservoir", "pigment-rgb": "RGB / OKLab", "pigment-spectral": "Spectral WGSL", "pigment-open-km": "Open K/S WGSL", "pigment-painter-lut": "Pigment Painter LUT", "pigment-mixbox": "잠재 안료 (이전 Mixbox)", "pigment-inkwash-density": "Inkwash Optical Density",
  "physics-dry-contact": "Dry Contact", "physics-porous-paper": "Porous Paper", "physics-inkwash": "Inkwash Wet Flow", "physics-thin-film": "Thin-film Gravity", "physics-bristle": "Bristle Dynamics", "physics-particles": "Particle Ballistics", "physics-reaction": "Reaction–Diffusion", "physics-height": "Height Field", "physics-backrun-capillary": "Capillary Backrun", "physics-pigment-sedimentation": "Pigment Sedimentation", "physics-bristle-split-merge": "Bristle Split / Merge", "physics-centripetal-adaptive-stamp": "Centripetal Adaptive Stamp", "physics-centrifugal-bristle-turn": "Centrifugal Bristle Fan-Splay", "physics-dual-mask-boolean": "Dual-Brush Boolean Carve", "physics-barrel-twist-chisel": "3D Barrel-Twist Chisel Nib", "physics-nib-split-pooling": "Dip-Pen Nib Split & Pooling",
  "pattern-none": "No Pattern", "pattern-dot-tone": "Document Dot Tone", "pattern-cross-hatch": "Contour Cross Hatch", "pattern-weave": "Fabric Weave", "pattern-brick": "Brick Mortar", "pattern-foliage": "Foliage Cluster", "pattern-stitch": "Stitch / Chain", "pattern-kaleido": "Kaleido Graph", "pattern-flow-field": "Flow-field Mass", "pattern-vector-flow": "Native Vector Flow", "pattern-vector-vortex": "Vortex Field", "pattern-vector-contour": "Contour Field", "pattern-textile-satin": "Satin Weave", "pattern-textile-twill": "Twill Weave", "pattern-rainbow": "Rainbow Flow",
  "finish-edge-bloom": "Edge Bloom", "finish-wet-sheen": "Wet Sheen", "finish-relief": "Relief Lighting", "finish-directional-relief": "Directional Relief Lighting", "finish-neon": "Neon Bloom", "finish-grain": "Grain Boost", "finish-subpixel-sdf-aa": "Subpixel SDF Anti-Aliasing", "finish-chroma": "Chromatic Fringe", "output-contact-canvas-svg": "Canvas Contacts + SVG", "output-raster-tiles": "Raster Tile Authority", "output-hybrid": "Hybrid Editable Authority", "output-vector": "Vector Authority",
});

function labelFor(id: string): string { return brushStudioV6Topology(id)?.label ?? brushStudioV7AdvancedSurface(id)?.label ?? LABELS[id] ?? id.replace(/^(deposit|surface|carrier|motion|tip|physics|pattern|finish|pigment|pickup|output)-/u, "").split("-").map((part) => part[0]?.toUpperCase() + part.slice(1)).join(" "); }
function providerFor(id: string): string {
  const manifest = brushStudioV6ProviderManifestForNode(id);
  if (brushStudioV6Topology(id) && (!manifest || manifest.id === "toonstudio-cpu-contact-v2")) return "ToonStudio CPU Topology";
  return manifest?.label ?? "Unregistered provider";
}
function ports(slot: BrushStudioV6Slot): readonly [readonly BrushStudioV6PortType[], readonly BrushStudioV6PortType[]] {
  const map: Record<BrushStudioV6Slot, readonly [readonly BrushStudioV6PortType[], readonly BrushStudioV6PortType[]]> = {
    input: [[], ["raw-samples"]], motion: [["raw-samples"], ["modeled-samples"]], carrier: [["modeled-samples"], ["path", "mesh", "marks", "contact-patches", "reservoir-state"]], tip: [["path", "mesh", "marks"], ["contact-patches", "height-field"]], surface: [[], ["paper-field"]], deposition: [["contact-patches", "marks", "paper-field"], ["coverage-field", "pigment-field", "height-field"]], pickup: [["contact-patches", "pigment-field"], ["pigment-field", "reservoir-state"]], pigment: [["pigment-field", "coverage-field"], ["pigment-field", "rgba-tiles"]], physics: [["paper-field", "pigment-field", "coverage-field", "height-field"], ["wet-field", "velocity-field", "height-field", "rgba-tiles"]], pattern: [["path", "marks", "coverage-field", "pigment-field"], ["pattern-field", "marks", "pigment-field"]], finish: [["rgba-tiles", "wet-field", "height-field", "paper-field"], ["rgba-tiles"]], output: [["path", "mesh", "rgba-tiles", "coverage-field"], ["rgba-tiles", "vector-artifact"]],
  }; return map[slot];
}
function metric(id: string, domain: BrushStudioV6Domain, kind: "latency" | "fidelity" | "uniqueness" | "memory"): number {
  const external = domain === "wasm-worker" || domain === "webgl-worker"; const physical = /(inkwash|bristle|reaction|height|thin-film|backrun|sedimentation|realbrush|krita|open-km|centripetal|centrifugal|subpixel|dual-mask|barrel-twist|nib-split)/u.test(id); const procedural = /(kaleido|flow|vortex|contour|textile|foliage|stitch|particles)/u.test(id);
  if (kind === "latency") return domain === "webgpu" ? (physical ? 72 : 94) : external ? 58 : 98;
  if (kind === "fidelity") return physical ? 99 : external ? 96 : 92;
  if (kind === "uniqueness") return physical || procedural ? 98 : 72;
  return domain === "webgpu" ? (physical ? 66 : 90) : external ? 64 : 96;
}

export const BRUSH_STUDIO_V6_NODES: readonly BrushStudioV6NodeDescriptor[] = Object.freeze(NODE_SPECS.map(([id, slot, domain, phase, authority, rights, requires = []]) => {
  const [accepts, emits] = ports(slot); const label = labelFor(id);
  return Object.freeze({ id, label, slot, provider: providerFor(id), description: brushStudioV6Topology(id)?.description ?? brushStudioV7AdvancedSurface(id)?.description ?? `${label} 노드를 브러시 구성의 ${slot} 단계에서 실행해요.`, domain, phase, authority, accepts, emits, requires: Object.freeze([...requires]), rights, latency: metric(id, domain, "latency"), fidelity: metric(id, domain, "fidelity"), uniqueness: metric(id, domain, "uniqueness"), memory: metric(id, domain, "memory"), tags: Object.freeze([slot, providerFor(id)]) });
}));
const NODE_BY_ID = new Map(BRUSH_STUDIO_V6_NODES.map((entry) => [entry.id, entry]));

export interface BrushStudioV6Slots { readonly input: BrushStudioV6NodeId; readonly motion: BrushStudioV6NodeId; readonly carrier: BrushStudioV6NodeId; readonly tip: BrushStudioV6NodeId; readonly surface: BrushStudioV6NodeId; readonly deposition: BrushStudioV6NodeId; readonly pickup: BrushStudioV6NodeId; readonly pigment: BrushStudioV6NodeId; readonly physics: readonly BrushStudioV6NodeId[]; readonly pattern: BrushStudioV6NodeId; readonly finish: readonly BrushStudioV6NodeId[]; readonly output: BrushStudioV6NodeId; }
export interface BrushStudioV6InputPolicy { readonly transport: BrushStudioV6InputTransport; readonly predictionPreviewOnly: boolean; readonly touchPolicy: BrushStudioV6TouchPolicy; readonly palmRejection: boolean; readonly hoverPreview: boolean; readonly pressureOnset: number; readonly pressureSaturation: number; readonly pressureGamma: number; readonly pressureHysteresis: number; readonly tiltEnabled: boolean; readonly tiltDeadZoneDeg: number; readonly tiltSmoothing: number; readonly twistSmoothing: number; readonly film: BrushStudioV6FilmProfile; readonly audioFeedback: boolean; readonly hapticFeedback: boolean; }
export interface BrushStudioV6Tuning { readonly size: number; readonly opacity: number; readonly flow: number; readonly spacing: number; readonly stabilization: number; readonly surfaceTooth: number; readonly friction: number; readonly absorbency: number; readonly granulation: number; readonly edgeDarkening: number; readonly pickup: number; readonly reservoir: number; readonly wetness: number; readonly diffusion: number; readonly advection: number; readonly evaporation: number; readonly viscosity: number; readonly plasticity: number; readonly gravity: number; readonly bristleStrands: number; readonly bristleIterations: number; readonly particleCount: number; readonly reactionRate: number; readonly patternDensity: number; readonly patternScale: number; readonly patternJitter: number; readonly relief: number; readonly gloss: number; readonly primaryColor: string; readonly secondaryColor: string; }
export interface BrushStudioV6Proofs { readonly mixboxDistinctiveness: { readonly verified: boolean; readonly spectralReproductionFailed: boolean; readonly blindPreference: number; readonly blindDistinguishability: number; readonly meanPathDeltaE: number; }; readonly deterministicPatternSeed: boolean; readonly rasterReceipt: boolean; }
export interface BrushStudioV6Program { readonly licenseProfile?: BrushStudioV6LicenseProfile; readonly schemaVersion: typeof BRUSH_STUDIO_V6_SCHEMA_VERSION; readonly id: string; readonly name: string; readonly description: string; readonly qualityGoal: BrushStudioV6QualityGoal; readonly deviceProfile: BrushStudioV6DeviceProfile; readonly seed: number; readonly input: BrushStudioV6InputPolicy; readonly slots: BrushStudioV6Slots; readonly tuning: BrushStudioV6Tuning; readonly proofs: BrushStudioV6Proofs; }
export interface BrushStudioV6Capabilities { readonly webgpu: boolean; readonly wasm: boolean; readonly webgl2: boolean; readonly sharedArrayBuffer: boolean; readonly pointerRawUpdate: boolean; readonly coalescedEvents: boolean; readonly predictedEvents: boolean; readonly pressure: boolean; readonly tilt: boolean; readonly twist: boolean; readonly hover: boolean; readonly maxTextureDimension2D: number; readonly memoryBudgetMb: number; }
export interface BrushStudioV6Issue { readonly id: string; readonly severity: BrushStudioV6IssueSeverity; readonly title: string; readonly detail: string; readonly fix?: string; }
export interface BrushStudioV6ExecutionPass { readonly id: string; readonly phase: BrushStudioV6Phase; readonly domain: BrushStudioV6Domain; readonly label: string; readonly nodeIds: readonly BrushStudioV6NodeId[]; readonly canonical: boolean; readonly budgetMs: number; }
export interface BrushStudioV6Resource { readonly id: string; readonly format: string; readonly scale: number; readonly owner: BrushStudioV6Authority; readonly estimatedMb: number; }
export interface BrushStudioV6Analysis { readonly valid: boolean; readonly issues: readonly BrushStudioV6Issue[]; readonly nodes: readonly BrushStudioV6NodeDescriptor[]; readonly passes: readonly BrushStudioV6ExecutionPass[]; readonly resources: readonly BrushStudioV6Resource[]; readonly metrics: { readonly handFeel: number; readonly materialFidelity: number; readonly colorFidelity: number; readonly temporalFidelity: number; readonly uniqueness: number; readonly performance: number; readonly determinism: number; }; readonly estimatedInputLatencyMs: number; readonly estimatedFrameCostMs: number; readonly estimatedSettleMs: number; readonly estimatedGpuMemoryMb: number; readonly rightsProfile: "commercial-safe" | "copyleft-distribution" | "noncommercial" | "private-grant"; readonly licenseProfile: BrushStudioV6LicenseProfile; readonly providerPlan: BrushStudioV6ProviderRuntimePlan; readonly resolvedTransport: Exclude<BrushStudioV6InputTransport, "auto">; }
export interface BrushStudioV6Recipe { readonly id: string; readonly label: string; readonly group: string; readonly description: string; readonly create: () => BrushStudioV6Program; }

const GOALS: readonly BrushStudioV6QualityGoal[] = ["responsive", "balanced", "material", "cinematic"];
const DEVICES: readonly BrushStudioV6DeviceProfile[] = ["desktop-pen", "tablet-pen", "touch-hybrid", "mouse"];
const TOUCH: readonly BrushStudioV6TouchPolicy[] = ["pen-only", "pen-draw-finger-pan", "pen-draw-two-finger-gesture", "pen-ink-finger-water", "touch-draw"];
const TRANSPORTS: readonly BrushStudioV6InputTransport[] = ["auto", "raw-coalesced", "move-coalesced", "move-basic"];
const FILMS: readonly BrushStudioV6FilmProfile[] = ["glass", "matte", "paperlike-fine", "paperlike-rough"];
const SINGLE: readonly Exclude<BrushStudioV6Slot, "physics" | "finish">[] = ["input", "motion", "carrier", "tip", "surface", "deposition", "pickup", "pigment", "pattern", "output"];
function obj(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function clamp(value: unknown, min: number, max: number, fallback: number): number { return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback; }
function int(value: unknown, min: number, max: number, fallback: number): number { return Math.round(clamp(value, min, max, fallback)); }
function pick<T extends string>(values: readonly T[], value: unknown, fallback: T): T { return typeof value === "string" && (values as readonly string[]).includes(value) ? value as T : fallback; }
function text(value: unknown, fallback: string): string { return typeof value === "string" && value.trim() ? value.slice(0, 240) : fallback; }
function nodeFor(id: string): BrushStudioV6NodeDescriptor { return NODE_BY_ID.get(id) ?? BRUSH_STUDIO_V6_NODES[0]!; }
function validNode(value: unknown, slot: BrushStudioV6Slot, fallback: string): string { return typeof value === "string" && NODE_BY_ID.get(value)?.slot === slot ? value : fallback; }
function multi(value: unknown, slot: BrushStudioV6Slot): readonly string[] { return Object.freeze(Array.from(new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && NODE_BY_ID.get(id)?.slot === slot) : []))); }
function inputDefaults(): BrushStudioV6InputPolicy { return Object.freeze({ transport: "auto", predictionPreviewOnly: true, touchPolicy: "pen-draw-two-finger-gesture", palmRejection: true, hoverPreview: true, pressureOnset: 0.02, pressureSaturation: 0.94, pressureGamma: 0.82, pressureHysteresis: 0.02, tiltEnabled: true, tiltDeadZoneDeg: 2, tiltSmoothing: 0.18, twistSmoothing: 0.22, film: "glass", audioFeedback: false, hapticFeedback: false }); }
function tuningDefaults(): BrushStudioV6Tuning { return Object.freeze({ size: 18, opacity: 0.95, flow: 0.8, spacing: 0.14, stabilization: 0.18, surfaceTooth: 0.18, friction: 0.18, absorbency: 0.05, granulation: 0, edgeDarkening: 0, pickup: 0, reservoir: 0.4, wetness: 0, diffusion: 0.15, advection: 0.25, evaporation: 0.35, viscosity: 0.45, plasticity: 0.25, gravity: 0.25, bristleStrands: 48, bristleIterations: 4, particleCount: 640, reactionRate: 0.35, patternDensity: 0.55, patternScale: 1, patternJitter: 0.2, relief: 0, gloss: 0.2, primaryColor: "#111827", secondaryColor: "#2563eb" }); }
function proofDefaults(): BrushStudioV6Proofs { return Object.freeze({ mixboxDistinctiveness: Object.freeze({ verified: false, spectralReproductionFailed: false, blindPreference: 0, blindDistinguishability: 0, meanPathDeltaE: 0 }), deterministicPatternSeed: true, rasterReceipt: true }); }
function baseProgram(): BrushStudioV6Program { return Object.freeze({ schemaVersion: 6, id: "clean-ink", name: "클린 잉크", description: "낮은 지연과 매끈한 WebGPU 잉크", qualityGoal: "balanced", deviceProfile: "desktop-pen", seed: 20260909, input: inputDefaults(), slots: Object.freeze({ input: "input-pointer-v3", motion: "motion-adaptive-ema", carrier: "carrier-webgpu-centerline", tip: "tip-round-sdf", surface: "surface-smooth", deposition: "deposit-ink", pickup: "pickup-none", pigment: "pigment-rgb", physics: Object.freeze([]), pattern: "pattern-none", finish: Object.freeze([]), output: "output-contact-canvas-svg" }), tuning: tuningDefaults(), proofs: proofDefaults() }); }
export type BrushStudioV6ProgramPatch = Partial<Omit<BrushStudioV6Program, "schemaVersion" | "input" | "slots" | "tuning" | "proofs">> & { readonly input?: Partial<BrushStudioV6InputPolicy>; readonly slots?: Partial<BrushStudioV6Slots>; readonly tuning?: Partial<BrushStudioV6Tuning>; readonly proofs?: Partial<BrushStudioV6Proofs> & { readonly mixboxDistinctiveness?: Partial<BrushStudioV6Proofs["mixboxDistinctiveness"]> }; };
function patch(program: BrushStudioV6Program, delta: BrushStudioV6ProgramPatch): BrushStudioV6Program { return Object.freeze({ ...program, ...delta, schemaVersion: 6, input: Object.freeze({ ...program.input, ...delta.input }), slots: Object.freeze({ ...program.slots, ...delta.slots, physics: Object.freeze([...(delta.slots?.physics ?? program.slots.physics)]), finish: Object.freeze([...(delta.slots?.finish ?? program.slots.finish)]) }), tuning: Object.freeze({ ...program.tuning, ...delta.tuning }), proofs: Object.freeze({ ...program.proofs, ...delta.proofs, mixboxDistinctiveness: Object.freeze({ ...program.proofs.mixboxDistinctiveness, ...delta.proofs?.mixboxDistinctiveness }) }) }); }
function recipe(
  id: string,
  label: string,
  group: string,
  description: string,
  delta: BrushStudioV6ProgramPatch,
): BrushStudioV6Recipe {
  return Object.freeze({
    id,
    label,
    group,
    description,
    create: () => patch(baseProgram(), { id, name: label, description, ...delta }),
  });
}

export const BRUSH_STUDIO_V6_RECIPES: readonly BrushStudioV6Recipe[] = Object.freeze(
  BRUSH_STUDIO_V6_RECIPE_SEEDS.map((entry) =>
    recipe(entry.id, entry.label, entry.group, entry.description, entry.delta),
  ),
);

/** 12슬롯 완전 중복 별칭을 제외한 정본 V6 레시피 목록(카탈로그 노출용). */
export const BRUSH_STUDIO_V6_CANONICAL_RECIPES: readonly BrushStudioV6Recipe[] =
  dedupeBrushStudioV6Recipes(BRUSH_STUDIO_V6_RECIPES);

export function brushStudioV6NodesForSlot(slot: BrushStudioV6Slot): readonly BrushStudioV6NodeDescriptor[] { return BRUSH_STUDIO_V6_NODES.filter((entry) => entry.slot === slot); }
export function brushStudioV6Node(id: string): BrushStudioV6NodeDescriptor { return nodeFor(id); }
export function createBrushStudioV6Program(recipeId = "clean-ink"): BrushStudioV6Program {
  const direct = BRUSH_STUDIO_V6_RECIPES.find((entry) => entry.id === recipeId);
  if (direct) return direct.create();
  const canonicalId = resolveCanonicalBrushStudioV6RecipeId(recipeId);
  const canonical = BRUSH_STUDIO_V6_RECIPES.find((entry) => entry.id === canonicalId);
  return (canonical ?? BRUSH_STUDIO_V6_RECIPES[0]!).create();
}

export function normalizeBrushStudioV6Program(value: unknown): BrushStudioV6Program {
  const source = obj(value); if (source.schemaVersion !== 6) return createBrushStudioV6Program();
  const fallback = createBrushStudioV6Program(); const input = obj(source.input); const slots = obj(source.slots); const tuning = obj(source.tuning); const proofs = obj(source.proofs); const mixbox = obj(proofs.mixboxDistinctiveness);
  const normalizedSlots = { ...fallback.slots } as Record<string, string | readonly string[]>; for (const slot of SINGLE) normalizedSlots[slot] = validNode(slots[slot], slot, fallback.slots[slot] as string);
  const hex = (candidate: unknown, defaultValue: string) => typeof candidate === "string" && /^#[0-9a-f]{6}$/iu.test(candidate) ? candidate : defaultValue;
  const numberFields: Readonly<Record<Exclude<keyof BrushStudioV6Tuning, "primaryColor" | "secondaryColor" | "bristleStrands" | "bristleIterations" | "particleCount">, readonly [number, number]>> = { size: [1, 240], opacity: [0, 1], flow: [0, 1], spacing: [0.01, 4], stabilization: [0, 1], surfaceTooth: [0, 1], friction: [0, 1], absorbency: [0, 1], granulation: [0, 1], edgeDarkening: [0, 1], pickup: [0, 1], reservoir: [0, 1], wetness: [0, 1], diffusion: [0, 1], advection: [0, 1], evaporation: [0, 1], viscosity: [0, 1], plasticity: [0, 1], gravity: [-1, 1], reactionRate: [0, 1], patternDensity: [0, 1], patternScale: [0.1, 4], patternJitter: [0, 1], relief: [0, 1], gloss: [0, 1] };
  const normalizedTuning = { ...fallback.tuning } as Record<string, number | string>; for (const [key, range] of Object.entries(numberFields)) normalizedTuning[key] = clamp(tuning[key], range[0], range[1], fallback.tuning[key as keyof typeof numberFields]);
  normalizedTuning.bristleStrands = int(tuning.bristleStrands, 8, 256, fallback.tuning.bristleStrands); normalizedTuning.bristleIterations = int(tuning.bristleIterations, 1, 12, fallback.tuning.bristleIterations); normalizedTuning.particleCount = int(tuning.particleCount, 16, 4096, fallback.tuning.particleCount); normalizedTuning.primaryColor = hex(tuning.primaryColor, fallback.tuning.primaryColor); normalizedTuning.secondaryColor = hex(tuning.secondaryColor, fallback.tuning.secondaryColor);
  return Object.freeze({ ...(source.licenseProfile === undefined ? {} : { licenseProfile: pick(["permissive-only", "source-available", "noncommercial-full"] as const, source.licenseProfile, BRUSH_STUDIO_V6_DEFAULT_LICENSE_PROFILE) }), schemaVersion: 6, id: text(source.id, fallback.id), name: text(source.name, fallback.name), description: text(source.description, fallback.description), qualityGoal: pick(GOALS, source.qualityGoal, fallback.qualityGoal), deviceProfile: pick(DEVICES, source.deviceProfile, fallback.deviceProfile), seed: int(source.seed, 1, 2147483647, fallback.seed), input: Object.freeze({ transport: pick(TRANSPORTS, input.transport, fallback.input.transport), predictionPreviewOnly: input.predictionPreviewOnly === undefined ? true : Boolean(input.predictionPreviewOnly), touchPolicy: pick(TOUCH, input.touchPolicy, fallback.input.touchPolicy), palmRejection: input.palmRejection === undefined ? true : Boolean(input.palmRejection), hoverPreview: input.hoverPreview === undefined ? true : Boolean(input.hoverPreview), pressureOnset: clamp(input.pressureOnset, 0, 0.4, fallback.input.pressureOnset), pressureSaturation: clamp(input.pressureSaturation, 0.5, 1, fallback.input.pressureSaturation), pressureGamma: clamp(input.pressureGamma, 0.2, 3, fallback.input.pressureGamma), pressureHysteresis: clamp(input.pressureHysteresis, 0, 0.2, fallback.input.pressureHysteresis), tiltEnabled: input.tiltEnabled === undefined ? true : Boolean(input.tiltEnabled), tiltDeadZoneDeg: clamp(input.tiltDeadZoneDeg, 0, 20, fallback.input.tiltDeadZoneDeg), tiltSmoothing: clamp(input.tiltSmoothing, 0, 1, fallback.input.tiltSmoothing), twistSmoothing: clamp(input.twistSmoothing, 0, 1, fallback.input.twistSmoothing), film: pick(FILMS, input.film, fallback.input.film), audioFeedback: Boolean(input.audioFeedback), hapticFeedback: Boolean(input.hapticFeedback) }), slots: Object.freeze({ ...(normalizedSlots as unknown as BrushStudioV6Slots), physics: multi(slots.physics, "physics"), finish: multi(slots.finish, "finish") }), tuning: Object.freeze(normalizedTuning as unknown as BrushStudioV6Tuning), proofs: Object.freeze({ mixboxDistinctiveness: Object.freeze({ verified: Boolean(mixbox.verified), spectralReproductionFailed: Boolean(mixbox.spectralReproductionFailed), blindPreference: clamp(mixbox.blindPreference, 0, 1, 0), blindDistinguishability: clamp(mixbox.blindDistinguishability, 0, 1, 0), meanPathDeltaE: clamp(mixbox.meanPathDeltaE, 0, 100, 0) }), deterministicPatternSeed: proofs.deterministicPatternSeed === undefined ? true : Boolean(proofs.deterministicPatternSeed), rasterReceipt: proofs.rasterReceipt === undefined ? true : Boolean(proofs.rasterReceipt) }) });
}

export function detectBrushStudioV6Capabilities(): BrushStudioV6Capabilities {
  const nav = typeof navigator === "undefined" ? undefined : navigator as Navigator & { gpu?: unknown }; const win = typeof window === "undefined" ? undefined : window; const proto = typeof PointerEvent === "undefined" ? undefined : PointerEvent.prototype as PointerEvent & { getCoalescedEvents?: unknown; getPredictedEvents?: unknown };
  return Object.freeze({ webgpu: Boolean(nav?.gpu), wasm: typeof WebAssembly !== "undefined", webgl2: typeof document !== "undefined" && Boolean(document.createElement("canvas").getContext("webgl2")), sharedArrayBuffer: typeof SharedArrayBuffer !== "undefined" && Boolean(globalThis.crossOriginIsolated), pointerRawUpdate: Boolean(win && "onpointerrawupdate" in win), coalescedEvents: typeof proto?.getCoalescedEvents === "function", predictedEvents: typeof proto?.getPredictedEvents === "function", pressure: typeof PointerEvent !== "undefined", tilt: Boolean(proto && "tiltX" in proto), twist: Boolean(proto && "twist" in proto), hover: typeof matchMedia === "function" && matchMedia("(hover: hover)").matches, maxTextureDimension2D: 8192, memoryBudgetMb: 512 });
}
export const BRUSH_STUDIO_V6_FULL_CAPABILITIES: BrushStudioV6Capabilities = Object.freeze({ webgpu: true, wasm: true, webgl2: true, sharedArrayBuffer: true, pointerRawUpdate: true, coalescedEvents: true, predictedEvents: true, pressure: true, tilt: true, twist: true, hover: true, maxTextureDimension2D: 16384, memoryBudgetMb: 2048 });
export function brushStudioV6ActiveNodes(program: BrushStudioV6Program): readonly BrushStudioV6NodeDescriptor[] {
  const topology = brushStudioV6Topology(program.slots.carrier);
  return Object.freeze([program.slots.input, program.slots.motion, program.slots.carrier, program.slots.tip,
    program.slots.surface, program.slots.deposition, program.slots.pickup, program.slots.pigment,
    ...program.slots.physics, program.slots.pattern, ...program.slots.finish, program.slots.output].map((id) => {
      const node = nodeFor(id);
      return topology && isBrushStudioV6TopologyNodeCompatible(id)
        ? Object.freeze({ ...node, domain: "main" as const, provider: "ToonStudio CPU contact kernel", requires: Object.freeze([]) })
        : node;
    }));
}
function capability(c: BrushStudioV6Capabilities, id: BrushStudioV6Capability): boolean { return ({ webgpu: c.webgpu, wasm: c.wasm, webgl2: c.webgl2, "shared-array-buffer": c.sharedArrayBuffer, pointerrawupdate: c.pointerRawUpdate, "coalesced-events": c.coalescedEvents, "predicted-events": c.predictedEvents, pressure: c.pressure, tilt: c.tilt, twist: c.twist, hover: c.hover })[id]; }
function transport(program: BrushStudioV6Program, c: BrushStudioV6Capabilities): Exclude<BrushStudioV6InputTransport, "auto"> {
  if (program.input.transport === "move-basic") return "move-basic";
  if (program.input.transport !== "move-coalesced" && c.pointerRawUpdate && c.coalescedEvents) return "raw-coalesced";
  return c.coalescedEvents ? "move-coalesced" : "move-basic";
}
function issue(id: string, severity: BrushStudioV6IssueSeverity, title: string, detail: string, fix?: string): BrushStudioV6Issue { return Object.freeze({ id, severity, title, detail, ...(fix ? { fix } : {}) }); }
const PHASES: readonly BrushStudioV6Phase[] = ["hover", "preview", "live", "settle", "commit", "export"];
function passes(nodes: readonly BrushStudioV6NodeDescriptor[]): readonly BrushStudioV6ExecutionPass[] {
  const result: BrushStudioV6ExecutionPass[] = [{ id: "hover-main", phase: "hover", domain: "main", label: "호버 촉·접촉면", nodeIds: [], canonical: false, budgetMs: 0.25 }];
  for (const entry of [...nodes].sort((a, b) => PHASES.indexOf(a.phase) - PHASES.indexOf(b.phase))) { const last = result[result.length - 1]; if (last?.phase === entry.phase && last.domain === entry.domain && entry.domain === "webgpu") result[result.length - 1] = { ...last, label: `${last.label} + ${entry.label}`, nodeIds: [...last.nodeIds, entry.id], budgetMs: Number((last.budgetMs + Math.max(0.15, (100 - entry.latency) / 45)).toFixed(2)) }; else result.push({ id: `${entry.phase}-${entry.domain}-${result.length}`, phase: entry.phase, domain: entry.domain, label: entry.label, nodeIds: [entry.id], canonical: entry.phase !== "preview", budgetMs: Number(Math.max(0.2, (100 - entry.latency) / 35).toFixed(2)) }); }
  const topology = nodes.some((node) => Boolean(brushStudioV6Topology(node.id)));
  result.push({ id: topology ? "export-contact-cpu" : "export-webgpu", phase: "export", domain: topology ? "main" : "webgpu", label: topology ? "공통 CPU 접촉·Canvas/SVG 출력" : "고품질 타일 재평가·출력", nodeIds: [], canonical: true, budgetMs: 6 }); return Object.freeze(result.map((entry) => Object.freeze({ ...entry, nodeIds: Object.freeze([...entry.nodeIds]) })));
}
function resources(program: BrushStudioV6Program): readonly BrushStudioV6Resource[] { if (brushStudioV6Topology(program.slots.carrier)) return Object.freeze([]); const p = new Set(program.slots.physics); const result: BrushStudioV6Resource[] = [{ id: "coverage", format: "r16float", scale: 1, owner: "deposition", estimatedMb: 8 }, { id: "paper", format: "rgba8unorm", scale: 1, owner: "surface", estimatedMb: 16 }, { id: "color", format: "rgba16float", scale: 1, owner: "pigment", estimatedMb: 32 }]; if (p.has("physics-inkwash")) result.push({ id: "mobile-pigment", format: "rgba16float", scale: 1, owner: "wet", estimatedMb: 32 }, { id: "fixed-pigment", format: "rgba16float", scale: 1, owner: "wet", estimatedMb: 32 }, { id: "wetness", format: "r16float", scale: 1, owner: "wet", estimatedMb: 8 }, { id: "velocity", format: "rg16float", scale: 0.5, owner: "wet", estimatedMb: 4 }, { id: "pressure", format: "r16float", scale: 0.5, owner: "wet", estimatedMb: 2 }); if (p.has("physics-height")) result.push({ id: "height", format: "r16float", scale: 1, owner: "height", estimatedMb: 8 }, { id: "normal", format: "rg16snorm", scale: 1, owner: "height", estimatedMb: 16 }); if (p.has("physics-bristle")) result.push({ id: "bristle-state", format: "storage-buffer", scale: 1, owner: "bristle", estimatedMb: 6 }); if (p.has("physics-reaction")) result.push({ id: "reaction-a", format: "r16float", scale: 0.5, owner: "reaction", estimatedMb: 2 }, { id: "reaction-b", format: "r16float", scale: 0.5, owner: "reaction", estimatedMb: 2 }); if (p.has("physics-particles")) result.push({ id: "particles", format: "storage-buffer", scale: 1, owner: "particle", estimatedMb: 12 }); if (p.has("physics-backrun-capillary")) result.push({ id: "capillary-saturation", format: "r16float", scale: 0.5, owner: "wet", estimatedMb: 2 }); if (p.has("physics-pigment-sedimentation")) result.push({ id: "sediment-load", format: "r16float", scale: 0.5, owner: "wet", estimatedMb: 2 }); if (p.has("physics-bristle-split-merge")) result.push({ id: "bristle-cluster-state", format: "storage-buffer", scale: 1, owner: "bristle", estimatedMb: 2 }); if (p.has("physics-centrifugal-bristle-turn")) result.push({ id: "bristle-centrifugal-fan", format: "storage-buffer", scale: 1, owner: "bristle", estimatedMb: 2 }); return Object.freeze(result.map((entry): BrushStudioV6Resource => Object.freeze({ ...entry }))); }

export function analyzeBrushStudioV6Program(
  input: BrushStudioV6Program,
  c: BrushStudioV6Capabilities = detectBrushStudioV6Capabilities(),
  licenseProfile: BrushStudioV6LicenseProfile = input.licenseProfile ?? BRUSH_STUDIO_V6_DEFAULT_LICENSE_PROFILE,
): BrushStudioV6Analysis {
  const program = normalizeBrushStudioV6Program(input); const nodes = brushStudioV6ActiveNodes(program); const p = new Set(program.slots.physics); const issues: BrushStudioV6Issue[] = [];
  const providerPlan = planBrushStudioV6ProviderRuntime(nodes, licenseProfile);
  for (const node of nodes) for (const requirement of node.requires) if (!capability(c, requirement)) issues.push(issue(`capability-${node.id}-${requirement}`, "error", `${node.label} 실행 불가`, `${requirement} 기능이 현재 브라우저에 없어요.`));
  for (const nodeId of providerPlan.blockedNodeIds) {
    const node = nodeFor(nodeId);
    issues.push(issue(
      `provider-${nodeId}`,
      "error",
      `${node.label} 무폴백 실행 불가`,
      "선택한 엔진 또는 명시적 호환 어댑터가 제품 재료 경로에 연결되지 않았어요. 다른 엔진으로 자동 대체하지 않아요.",
    ));
  }
  for (const node of nodes) if (!brushStudioV6LicenseProfileAllows(licenseProfile, node.rights)) issues.push(issue(
    `license-${node.id}`,
    "error",
    `${node.label} 라이선스 프로필에서 제외`,
    `${node.rights} 권리의 엔진은 ${licenseProfile} 프로필에서 실행할 수 없어요.`,
  ));
  if (program.input.pressureSaturation - program.input.pressureOnset < 0.4) issues.push(issue("pressure-range", "error", "필압 유효 범위가 좁음", "장치 보정 후 사용할 수 있는 필압 구간이 부족해요."));
  if (!program.input.predictionPreviewOnly) issues.push(issue("prediction-authority", "error", "예측 입력이 canonical 상태를 변경함", "예측 샘플은 수분·안료·히스토리를 바꾸면 안 돼요."));
  if (program.input.touchPolicy === "pen-ink-finger-water" && !p.has("physics-inkwash")) issues.push(issue("finger-water", "error", "손가락 물붓의 습식 authority 누락", "Inkwash를 추가하세요."));
  if (program.slots.pigment === "pigment-inkwash-density" && !p.has("physics-inkwash")) issues.push(issue("inkwash-density", "error", "광학 밀도에 습식 필드가 없음", "Inkwash를 추가하세요."));
  if (p.has("physics-thin-film") && !(p.has("physics-inkwash") || p.has("physics-height"))) issues.push(issue("thin-film-source", "error", "Thin-film 입력 필드가 없음", "Inkwash 또는 Height Field를 추가하세요."));
  if (program.slots.carrier === "carrier-krita-hairy" && !p.has("physics-bristle")) issues.push(issue("hairy-without-bristle", "error", "Krita Hairy에 강모 역학이 없음", "Bristle Dynamics를 추가하세요."));
  if (p.has("physics-bristle-split-merge") && !p.has("physics-bristle")) issues.push(issue("split-without-bristle", "error", "Split/Merge에 강모 역학이 없음", "Bristle Dynamics를 함께 추가하세요."));
  if (p.has("physics-centrifugal-bristle-turn") && !p.has("physics-bristle")) issues.push(issue("centrifugal-without-bristle", "error", "원심 부채꼴 벌어짐에 강모 역학이 없음", "Bristle Dynamics를 함께 추가하세요."));
  const hasCapillaryWetAuthority = p.has("physics-inkwash") || (program.slots.deposition === "deposit-watercolor" && p.has("physics-porous-paper"));
  if ((p.has("physics-backrun-capillary") || p.has("physics-pigment-sedimentation")) && !hasCapillaryWetAuthority) issues.push(issue("advanced-wet-without-inkwash", "error", "고급 수채 물리에 습식 필드가 없음", "Inkwash 또는 다공성 수채 도포를 함께 추가하세요."));
  if ((program.slots.tip === "tip-pigment-normal" || program.slots.finish.includes("finish-relief") || program.slots.finish.includes("finish-directional-relief")) && !p.has("physics-height")) issues.push(issue("relief-without-height", "error", "릴리프 높이가 없음", "Height Field를 추가하세요."));
  if (program.slots.finish.some((id) => ["finish-edge-bloom", "finish-wet-sheen", "finish-chroma"].includes(id)) && !(p.has("physics-inkwash") || p.has("physics-porous-paper") || p.has("physics-reaction"))) issues.push(issue("wet-finish-source", "error", "습식 마감 입력이 없음", "습식 물리를 연결하세요."));
  if (program.slots.output === "output-vector" && (program.slots.physics.length > 0 || program.slots.pickup !== "pickup-none")) issues.push(issue("vector-physical-output", "error", "물리 브러시는 순수 벡터 출력 불가", "Raster 또는 Hybrid를 선택하세요."));
  if (program.slots.pattern !== "pattern-none" && !program.proofs.deterministicPatternSeed) issues.push(issue("pattern-seed", "error", "패턴 시드가 비결정적", "결정적 시드를 활성화하세요."));
  if (program.slots.physics.length > 0 && !program.proofs.rasterReceipt) issues.push(issue("raster-receipt", "error", "물리 결과 영수증이 없음", "커밋 타일 영수증을 활성화하세요."));
  if (program.slots.pigment === "pigment-mixbox") {
    issues.push(issue("legacy-pigment-internalized", "info", "이전 Mixbox 안료를 자체 엔진으로 실행", "팁·입력·질감 설정은 보존하고 자체 잠재 안료로 혼색해요. 이전 Mixbox와 색 결과가 다를 수 있어요."));
  }
  if (p.has("physics-inkwash") && p.has("physics-thin-film")) issues.push(issue("wet-coupling", "info", "Inkwash→Thin-film 결합", "질량 보존 어댑터를 사용해요."));
  if (!brushStudioV6Topology(program.slots.carrier) && program.tuning.bristleStrands * program.tuning.bristleIterations > 768) issues.push(issue("bristle-cost", "warning", "강모 비용이 높음", "라이브 LOD를 낮추세요."));
  const allocated = resources(program); const chosenTransport = transport(program, c); const inputLatency = 2.4 + (chosenTransport === "move-basic" ? 5 : chosenTransport === "move-coalesced" ? 2 : 0.7) + program.tuning.stabilization * 2.5; const frameCost = 0.7 + nodes.reduce((sum, node) => sum + (100 - node.latency) / 70, 0) + (p.has("physics-bristle") ? program.tuning.bristleStrands * program.tuning.bristleIterations / 520 : 0) + (p.has("physics-particles") ? program.tuning.particleCount / 1250 : 0); const settle = brushStudioV6Topology(program.slots.carrier) ? 0 : 6 + (p.has("physics-inkwash") ? 72 : 0) + (p.has("physics-thin-film") ? 58 : 0) + (p.has("physics-reaction") ? 84 : 0) + (p.has("physics-height") ? 28 : 0) + (p.has("physics-backrun-capillary") ? 18 : 0) + (p.has("physics-pigment-sedimentation") ? 12 : 0); const memory = allocated.reduce((sum, entry) => sum + entry.estimatedMb, 0); const average = (key: "fidelity" | "uniqueness") => nodes.reduce((sum, node) => sum + node[key], 0) / Math.max(1, nodes.length); const score = (value: number) => Math.round(Math.max(0, Math.min(100, value))); const metrics = Object.freeze({ handFeel: score(102 - inputLatency * 3), materialFidelity: score(average("fidelity") + program.tuning.surfaceTooth * 4 + program.tuning.pickup * 4), colorFidelity: score(program.slots.pigment === "pigment-rgb" ? 68 : 94 + program.tuning.granulation * 5), temporalFidelity: score(55 + program.slots.physics.filter((id) => ["physics-inkwash", "physics-thin-film", "physics-reaction", "physics-height", "physics-backrun-capillary", "physics-pigment-sedimentation", "physics-bristle-split-merge", "physics-centrifugal-bristle-turn", "physics-centripetal-adaptive-stamp"].includes(id)).length * 11), uniqueness: score(average("uniqueness") + program.slots.physics.length * 2), performance: score(105 - frameCost * 6 - memory * 0.08), determinism: score(100 - (program.proofs.deterministicPatternSeed ? 0 : 24) - (program.proofs.rasterReceipt ? 0 : program.slots.physics.length * 8)) }); const rightsProfile = nodes.some((node) => node.rights === "private-grant") ? "private-grant" : nodes.some((node) => node.rights === "noncommercial") ? "noncommercial" : nodes.some((node) => node.rights === "copyleft") ? "copyleft-distribution" : "commercial-safe";
  return Object.freeze({ valid: !issues.some((entry) => entry.severity === "error"), issues: Object.freeze(issues), nodes, passes: passes(nodes), resources: allocated, metrics, estimatedInputLatencyMs: Number(inputLatency.toFixed(1)), estimatedFrameCostMs: Number(frameCost.toFixed(1)), estimatedSettleMs: Math.round(settle), estimatedGpuMemoryMb: Number(memory.toFixed(1)), rightsProfile, licenseProfile, providerPlan, resolvedTransport: chosenTransport });
}

export function optimizeBrushStudioV6Program(input: BrushStudioV6Program, capabilities: BrushStudioV6Capabilities = detectBrushStudioV6Capabilities()): BrushStudioV6Program { const program = normalizeBrushStudioV6Program(input); let next = patch(program, { input: { transport: transport(program, capabilities), tiltEnabled: program.input.tiltEnabled && capabilities.tilt, hoverPreview: program.input.hoverPreview && capabilities.hover } }); if (next.qualityGoal === "responsive") next = patch(next, { tuning: { bristleStrands: Math.min(48, next.tuning.bristleStrands), bristleIterations: Math.min(4, next.tuning.bristleIterations), particleCount: Math.min(768, next.tuning.particleCount), diffusion: Math.min(0.55, next.tuning.diffusion) } }); return normalizeBrushStudioV6Program(next); }
export function replaceBrushStudioV6Slot(program: BrushStudioV6Program, slot: Exclude<BrushStudioV6Slot, "input" | "physics" | "finish">, id: string): BrushStudioV6Program {
  if (slot !== "carrier" && brushStudioV6Topology(program.slots.carrier) && !isBrushStudioV6TopologyNodeCompatible(id)) return program;
  if (slot === "carrier" && brushStudioV6Topology(id)) {
    return normalizeBrushStudioV6Program(patch(program, { slots: {
      carrier: id, motion: "motion-direct",
      pickup: isBrushStudioV6TopologyNodeCompatible(program.slots.pickup) ? program.slots.pickup : "pickup-none",
      physics: [], pattern: "pattern-none",
      finish: program.slots.finish.filter((node) => node === "finish-neon"), output: "output-contact-canvas-svg",
      tip: isBrushStudioV6TopologyNodeCompatible(program.slots.tip) ? program.slots.tip : "tip-round-sdf",
      deposition: ["deposit-ink", "deposit-marker", "deposit-dry", "deposit-wet", "deposit-watercolor", "deposit-oil"].includes(program.slots.deposition) ? program.slots.deposition : "deposit-ink",
      pigment: ["pigment-rgb", "pigment-spectral", "pigment-mixbox", "pigment-spectral-js", "pigment-open-km-spectral", "pigment-colormix-lab", "pigment-latent", "pigment-paint", "pigment-km7-spectral"].includes(program.slots.pigment) ? program.slots.pigment : "pigment-spectral",
    } }));
  }
  return normalizeBrushStudioV6Program(patch(program, { slots: { [slot]: validNode(id, slot, program.slots[slot] as string) } }));
}
export function toggleBrushStudioV6Node(program: BrushStudioV6Program, slot: "physics" | "finish", id: string): BrushStudioV6Program { if (brushStudioV6Topology(program.slots.carrier) && !isBrushStudioV6TopologyNodeCompatible(id) && !program.slots[slot].includes(id)) return program; if (nodeFor(id).slot !== slot) return program; const values = new Set(program.slots[slot]); if (values.has(id)) values.delete(id); else values.add(id); return normalizeBrushStudioV6Program(patch(program, { slots: { [slot]: [...values] } })); }
export function patchBrushStudioV6Tuning(program: BrushStudioV6Program, delta: Partial<BrushStudioV6Tuning>): BrushStudioV6Program { return normalizeBrushStudioV6Program(patch(program, { tuning: delta })); }
export function patchBrushStudioV6Input(program: BrushStudioV6Program, delta: Partial<BrushStudioV6InputPolicy>): BrushStudioV6Program { return normalizeBrushStudioV6Program(patch(program, { input: delta })); }
export function patchBrushStudioV6Proofs(program: BrushStudioV6Program, delta: BrushStudioV6ProgramPatch["proofs"]): BrushStudioV6Program { return normalizeBrushStudioV6Program(patch(program, { proofs: delta })); }
export function patchBrushStudioV6Metadata(program: BrushStudioV6Program, delta: Partial<Pick<BrushStudioV6Program, "name" | "description" | "qualityGoal" | "deviceProfile" | "seed">>): BrushStudioV6Program { return normalizeBrushStudioV6Program(patch(program, delta)); }

/** User-requested texture variation stays within the existing persisted seed range. */
export function nextBrushStudioV6Seed(seed: number): number {
  const current = Number.isFinite(seed) ? Math.max(1, Math.min(2147483646, Math.trunc(seed))) : 1;
  return (current * 48271) % 2147483647;
}
