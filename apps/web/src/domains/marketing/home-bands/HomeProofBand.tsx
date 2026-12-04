import { ClipboardCheck, FileOutput, Globe2, HardDrive, Layers, PenLine } from "lucide-react";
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

const PRODUCT_STEPS = [
  { id: "draw", image: "03-draw.png", icon: PenLine, ko: "원고 그리기", en: "Draw your pages" },
  { id: "review", image: "07-production.png", icon: ClipboardCheck, ko: "팀과 검수하기", en: "Review with your team" },
  { id: "export", image: "09-publish.png", icon: FileOutput, ko: "완성본 내보내기", en: "Export the final pages" },
] as const;

/** C 밴드 — 실제 작업 화면과 사용 전에 알아둘 세 가지. */
export function HomeProofBand({ motionAllowed }: { readonly motionAllowed: boolean }) {
  const bi = useBilingualLocalizer("domains.marketing.HomeBands");
  const { ref, state } = useHomeBandReveal<HTMLElement>(motionAllowed);

  return (
    <section ref={ref} className="hb-band hb-proof" data-home-band="proof" data-reveal={state} aria-labelledby="home-proof-title">
      <div className="hb-head">
        <h2 id="home-proof-title" className="hb-title">
          <span className="hb-line"><span>{bi("웹툰은 이렇게 완성돼요", "See how a webtoon comes together")}</span></span>
        </h2>
      </div>
      <p className="hb-product-caption">{bi("툰스튜디오 실제 작업 화면", "Actual ToonStudio screens")}</p>
      <ol className="hb-product-steps" role="list" data-home-product-steps>
        {PRODUCT_STEPS.map(({ id, image, icon: Icon, ko, en }, index) => (
          <li key={id} className="hb-product-step" data-home-product-step={id}>
            <img src={`/brand/product-tour/${image}`} alt="" width={1440} height={1000} loading="lazy" decoding="async" />
            <div className="hb-product-step-label">
              <Icon size={20} aria-hidden="true" />
              <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              <strong>{bi(ko, en)}</strong>
            </div>
          </li>
        ))}
      </ol>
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
