export type SpectrumDomainKind = "draw" | "3d" | "character" | "market" | "collab";

export const resolveSpectrumDomainForNav = (k: string): SpectrumDomainKind =>
  /3d|three-d|research|grow|reference/.test(k) ? "3d"
  : /character|shaper|support|rest|personal/.test(k) ? "character"
  : /market|discover/.test(k) ? "market"
  : /collab|connect|social|destination|workspace/.test(k) ? "collab"
  : "draw";
