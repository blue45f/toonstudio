import { ClipboardCheck, FileOutput, Globe2, HardDrive, Layers, PenLine, Play } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, useRef } from "react";

import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

import type { HomeProofId } from "./home-bands-content";
import { HOME_PROOFS } from "./home-bands-content";
import { HOME_DEMOS, type OpenHomeDemo } from "./home-tour-scenes";
import { HomeTourDialog } from "./HomeTourDialog";
import { useHomeBandReveal } from "./use-home-band-reveal";

const PROOF_ICONS: Readonly<Record<HomeProofId, typeof Globe2>> = {
  browser: Globe2,
  local: HardDrive,
  psd: Layers,
};

/**
 * 실제 편집기 화면을 잘라 낸 세 조각(dev 서버의 예제 원고를 2배 밀도로 찍어 자름, 폰 폭에서도 글자가 읽힌다).
 * 원고 그리기 = 도구 막대와 캔버스, 팀과 검수하기 = 원고에 꽂은 의견 핀과 그 댓글, 완성본 내보내기 = 파일 형식.
 * width·height는 그림 파일의 픽셀 크기(CSS 크기의 2배)다.
 */
const PRODUCT_STEPS = [
  { id: "draw", image: "proof-draw.webp", width: 1440, height: 1080, icon: PenLine, ko: "원고 그리기", en: "Draw your pages" },
  { id: "review", image: "proof-review.webp", width: 1440, height: 1080, icon: ClipboardCheck, ko: "팀과 검수하기", en: "Review with your team" },
  { id: "export", image: "proof-export.webp", width: 1440, height: 1080, icon: FileOutput, ko: "완성본 내보내기", en: "Export the final pages" },
] as const;

/** C 밴드 — 실제 작업 화면과 사용 전에 알아둘 세 가지. */
export function HomeProofBand({ motionAllowed }: { readonly motionAllowed: boolean }) {
  const bi = useBilingualLocalizer("domains.marketing.HomeBands");
  const showDemo = useRef<OpenHomeDemo>(null);
  const clips = useRef<(HTMLButtonElement | null)[]>([]);

  function chooseClip(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    const last = PRODUCT_STEPS.length - 1;
    const target = event.key === "ArrowRight" ? Math.min(last, index + 1)
      : event.key === "ArrowLeft" ? Math.max(0, index - 1)
      : event.key === "Home" ? 0 : event.key === "End" ? last : -1;
    if (target < 0) return;
    event.preventDefault();
    clips.current[target]?.focus();
  }
  const { ref, state } = useHomeBandReveal<HTMLElement>(motionAllowed);

  return (
    <section ref={ref} className="hb-band hb-proof" data-home-band="proof" data-reveal={state} aria-labelledby="home-proof-title">
      <div className="hb-head">
        <h2 id="home-proof-title" className="hb-title">
          <span className="hb-line"><span>{bi("웹툰은 이렇게 완성돼요", "See how a webtoon comes together")}</span></span>
        </h2>
        <HomeTourDialog openerRef={showDemo} />
      </div>
      <p className="hb-product-caption" id="home-proof-caption">
        {bi("예제 원고를 편집하는 모습이에요. 장면을 눌러 보세요.", "Pick a clip to see how we edited the sample pages.")}
      </p>
      <ol
        className="hb-product-steps"
        data-home-product-steps
        aria-labelledby="home-proof-title"
        aria-describedby="home-proof-caption"
      >
        {PRODUCT_STEPS.map(({ id, image, width, height, icon: Icon, ko, en }, index) => {
          const clip = HOME_DEMOS[id];
          const seconds = clip.end - clip.start;
          const duration = `${seconds}${bi("초", "s")}`;
          const label = bi(ko, en);
          return (
            <li key={id} className="hb-product-step" data-home-product-step={id}>
              <button
                type="button"
                className="hb-product-demo"
                ref={(button) => { clips.current[index] = button; }}
                onKeyDown={(event) => chooseClip(event, index)}
                aria-haspopup="dialog"
                aria-label={`${duration} ${label} ${bi("시연", "demo")}`}
                onClick={(event) => showDemo.current?.(clip, event.currentTarget)}
              >
                <span className="hb-product-shot">
                  <img src={`/brand/home/${image}`} alt="" width={width} height={height} loading="lazy" decoding="async" />
                  <span aria-hidden="true" className="hb-product-play">
                    <Play size={14} fill="currentColor" />{duration}
                  </span>
                </span>
                {" "}
                <span className="hb-product-step-label">
                  <Icon size={18} aria-hidden="true" />
                  <strong>{label}</strong>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <ul className="hb-proof-list">
        {HOME_PROOFS.map((proof, index) => {
          const Icon = PROOF_ICONS[proof.id];
          return (
            <li
              key={proof.id}
              className="hb-proof-item hb-rise"
              data-proof={proof.id}
              data-spectrum-domain={proof.pigment}
              style={{ "--hb-i": String(index) } as CSSProperties}
            >
              <div className="hb-proof-head">
                <span className="hb-proof-emblem" aria-hidden="true">
                  <span className="hb-proof-emblem-ring">
                    <Icon className="hb-proof-icon" size={22} strokeWidth={1.85} />
                  </span>
                </span>
                <span className="hb-proof-chip tabular-nums">{bi(proof.chip.ko, proof.chip.en)}</span>
              </div>
              <strong>{bi(proof.title.ko, proof.title.en)}</strong>
              <span className="hb-proof-line">{bi(proof.line.ko, proof.line.en)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
