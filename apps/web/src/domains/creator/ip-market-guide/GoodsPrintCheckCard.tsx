import { useId, useState } from "react";

import { checkGoodsPrint, type GoodsPrintItemId, type GoodsPrintSpec, type GoodsPrintState } from "./goods-print-check";
import { readAmount } from "./read-amount";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type SizeField = "widthMm" | "heightMm" | "bleedMm" | "safeMarginMm" | "imageWidthPx" | "imageHeightPx";
type AnswerField = "dieCut" | "hasCutLine" | "rightsChecked";

const STATE_TONES: Readonly<Record<GoodsPrintState, string>> = { ok: "good", fix: "bad", ask: "warn" };

/** 굿즈를 맡기기 전에 크기와 해상도, 여백을 작가가 적은 값으로 점검한다. */
export function GoodsPrintCheckCard() {
  const bt = useBilingual("GrowthToolsHub");
  const id = useId();
  const [sizes, setSizes] = useState<Readonly<Record<SizeField, string>>>({ widthMm: "", heightMm: "", bleedMm: "", safeMarginMm: "", imageWidthPx: "", imageHeightPx: "" });
  const [color, setColor] = useState<GoodsPrintSpec["color"]>("unknown");
  const [answers, setAnswers] = useState<Readonly<Record<AnswerField, boolean>>>({ dieCut: false, hasCutLine: false, rightsChecked: false });

  const [widthMm, heightMm, bleedMm, safeMarginMm] = [sizes.widthMm, sizes.heightMm, sizes.bleedMm, sizes.safeMarginMm].map((text) => readAmount(text, 5_000));
  const [imageWidthPx, imageHeightPx] = [sizes.imageWidthPx, sizes.imageHeightPx].map((text) => readAmount(text, 200_000) || null);
  const result = widthMm && heightMm
    ? checkGoodsPrint({ widthMm, heightMm, bleedMm: bleedMm ?? null, safeMarginMm: safeMarginMm ?? null, imageWidthPx: imageWidthPx ?? null, imageHeightPx: imageHeightPx ?? null, color, ...answers })
    : null;
  const needed = result ? `${result.neededPx.map((px) => px.toLocaleString("ko-KR")).join("×")}px` : "";

  const stateLabel: Readonly<Record<GoodsPrintState, string>> = {
    ok: bt("괜찮아요", "Fine"),
    fix: bt("고쳐 주세요", "Needs a fix"),
    ask: bt("확인해 주세요", "Please check"),
  };
  const describe = (item: GoodsPrintItemId, state: GoodsPrintState): string => {
    switch (item) {
      case "resolution":
        return state === "ask"
          ? bt("그림의 가로와 세로 픽셀을 적으면 해상도를 셈해요.", "Enter the image width and height in pixels to work out the resolution.")
          : formatI18nTemplate(bt("이 크기로 인쇄하면 {dpi} DPI예요.", "Printed at this size, the image is {dpi} DPI."), { dpi: result?.dpi ?? 0 });
      case "bleed":
        return bt("자를 때 밀려도 흰 테두리가 남지 않게, 그림을 재단선 밖으로 3mm쯤 더 그려요.", "Draw about 3 mm past the cut line so that no white edge shows if the cut shifts.");
      case "safe-margin":
        return bt("글자와 얼굴은 재단선에서 3mm 넘게 안쪽에 둬요.", "Keep text and faces more than 3 mm inside the cut line.");
      case "color":
        return bt("RGB 그림은 인쇄하면 밝은 색이 탁해질 수 있어요. 업체가 어떤 색 방식을 받는지 확인해요.", "Bright RGB colors can turn dull in print. Check which color mode the shop accepts.");
      case "cut-line":
        return bt("모양대로 자르려면 자를 자리를 그린 선이 따로 있어야 해요.", "Cutting to shape needs a separate line that marks where to cut.");
      case "rights":
        return bt("그림과 글꼴, 소재를 굿즈로 팔아도 되는지 이용 조건을 확인해요.", "Check that the terms of your pictures, fonts and assets allow selling goods.");
    }
  };

  const fields: readonly (readonly [field: SizeField, label: string])[] = [
    ["widthMm", bt("완성 가로 (mm)", "Finished width (mm)")],
    ["heightMm", bt("완성 세로 (mm)", "Finished height (mm)")],
    ["bleedMm", bt("재단 여백 (mm)", "Bleed (mm)")],
    ["safeMarginMm", bt("안전 여백 (mm)", "Safe margin (mm)")],
    ["imageWidthPx", bt("그림 가로 (px)", "Image width (px)")],
    ["imageHeightPx", bt("그림 세로 (px)", "Image height (px)")],
  ];
  const questions: readonly (readonly [field: AnswerField, label: string])[] = [
    ["dieCut", bt("모양대로 잘라요 (아크릴, 스티커)", "Cut to shape (acrylic, stickers)")],
    ...(answers.dieCut ? [["hasCutLine", bt("칼선을 따로 그렸어요", "I drew a separate cut line")] as const] : []),
    ["rightsChecked", bt("굿즈로 팔아도 되는 소재인지 확인했어요", "I checked that my assets may be sold as goods")],
  ];

  return (
    <section className="img-hub-card" aria-labelledby={`${id}-title`} data-testid="goods-print-card">
      <h3 id={`${id}-title`} className="img-hub-section-title">{bt("굿즈 인쇄 전 점검", "Check goods before printing")}</h3>
      <p className="img-hub-muted">
        {bt("적은 값으로만 점검해요. 300 DPI와 3mm는 인쇄소가 흔히 요구하는 값이고 업체마다 달라요. 업체 안내를 먼저 따라 주세요.", "This checks only what you enter. 300 DPI and 3 mm are common requirements, but shops differ. Follow your shop's guide first.")}
      </p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
        {fields.map(([field, label]) => (
          <label key={field} className="text-xs font-bold text-fg-2">
            {label}
            <input type="number" inputMode="decimal" min={0} step="any" className="img-hub-input img-hub-num mt-1" value={sizes[field]} onChange={(event) => setSizes((current) => ({ ...current, [field]: event.target.value }))} />
          </label>
        ))}
        <label className="text-xs font-bold text-fg-2">
          {bt("색 방식", "Color mode")}
          <select className="img-hub-select mt-1" value={color} onChange={(event) => setColor(event.target.value as GoodsPrintSpec["color"])}>
            <option value="unknown">{bt("모르겠어요", "Not sure")}</option>
            <option value="rgb">RGB</option>
            <option value="cmyk">CMYK</option>
          </select>
        </label>
      </div>
      <div className="flex flex-col">
        {questions.map(([field, label]) => (
          <label key={field} className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-bold text-fg">
            <input type="checkbox" className="size-4 shrink-0 accent-accent" checked={answers[field]} onChange={(event) => setAnswers((current) => ({ ...current, [field]: event.target.checked }))} />
            {label}
          </label>
        ))}
      </div>

      <div className="flex flex-col gap-2">
        <p role="status" className="img-hub-muted img-hub-num">
          {result
            ? formatI18nTemplate(bt("300 DPI로 인쇄하려면 그림이 {size} 이상이어야 해요.", "To print at 300 DPI, the image must be at least {size}."), { size: needed })
            : bt("완성 가로와 세로를 적으면 필요한 그림 크기를 알려 드려요.", "Enter the finished width and height to see the image size you need.")}
        </p>
        {result ? (
          <ul className="img-hub-step-list">
            {result.items.map(({ id: item, state }) => (
              <li key={item} className="img-hub-step-item">
                <span className="img-hub-badge" data-tone={STATE_TONES[state]}>{stateLabel[state]}</span>{" "}
                <span className="min-w-[min(100%,10rem)] flex-1 text-xs text-fg">{describe(item, state)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
