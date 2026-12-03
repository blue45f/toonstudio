import { Globe2, HardDrive, Layers } from "lucide-react";
import type { CSSProperties } from "react";

import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

import type { HomeProofId } from "./home-bands-content";
import { HOME_PROOFS } from "./home-bands-content";
import { useHomeBandReveal } from "./use-home-band-reveal";

const PROOF_ICONS: Readonly<Record<HomeProofId, typeof Globe2>> = {
  browser: Globe2,
  local: HardDrive,
  psd: Layers,
};

/** C 밴드 — 코드로 확인한 사실 세 줄. 수치·전문어 없이 사실만. */
export function HomeProofBand({ motionAllowed }: { readonly motionAllowed: boolean }) {
  const bi = useBilingualLocalizer("domains.marketing.HomeBands");
  const { ref, state } = useHomeBandReveal<HTMLElement>(motionAllowed);

  return (
    <section ref={ref} className="hb-band hb-proof" data-home-band="proof" data-reveal={state} aria-labelledby="home-proof-title">
      <div className="hb-head">
        <h2 id="home-proof-title" className="hb-title">
          <span className="hb-line"><span>{bi("열자마자 작업실.", "Open it, and you're in the studio.")}</span></span>
        </h2>
      </div>
      <ul className="hb-proof-list">
        {HOME_PROOFS.map((proof, index) => {
          const Icon = PROOF_ICONS[proof.id];
          return (
            <li key={proof.id} className="hb-proof-item hb-rise" data-proof={proof.id} style={{ "--hb-i": String(index) } as CSSProperties}>
              <Icon className="hb-proof-icon" size={28} strokeWidth={1.7} aria-hidden="true" />
              <strong>{bi(proof.title.ko, proof.title.en)}</strong>
              <span>{bi(proof.line.ko, proof.line.en)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
