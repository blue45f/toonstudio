import { decode } from "image-js";

function luminance(rgb) {
  const linear = rgb.slice(0, 3).map((value) => { const v = value / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

/** 실제 글자 마스크 아래의 배경만 측정한다. 불투명 단색 글자 이외에는 미판정으로 남긴다. */
export async function measureStoryPixelContrast(page, selectors) {
  const checks = [];
  await page.evaluate(() => document.fonts.ready);
  for (const selector of [...new Set(selectors)]) {
    const target = page.locator(selector).first();
    const result = { selector, passed: false, visiblePaintPixels: 0, minimumContrast: null };
    let savedStyles;
    try {
      await target.scrollIntoViewIfNeeded();
      const appearance = await target.evaluate((element) => {
        const style = getComputedStyle(element);
        const svgText = element.namespaceURI === "http://www.w3.org/2000/svg" && ["text", "tspan"].includes(element.localName);
        const canvas = document.createElement("canvas"); canvas.width = 1; canvas.height = 1;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("대비 계산 색상 변환 캔버스가 없습니다.");
        const textFill = svgText ? style.fill : style.webkitTextFillColor;
        context.fillStyle = textFill && textFill !== "currentcolor" ? textFill : style.color;
        context.fillRect(0, 0, 1, 1);
        const color = [...context.getImageData(0, 0, 1, 1).data];
        const blockers = [];
        for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
          const ancestorStyle = getComputedStyle(ancestor);
          if (Number(ancestorStyle.opacity) !== 1 || ancestorStyle.mixBlendMode !== "normal" || ancestorStyle.filter !== "none") blockers.push("opacity/blend/filter");
        }
        if (style.textShadow !== "none" || color[3] !== 255) blockers.push("translucent-text/shadow");
        if (svgText && (Number(style.fillOpacity) !== 1 || style.stroke !== "none")) blockers.push("svg-translucent-fill/stroke");
        // 글자만 있는 버튼은 다시 그릴 때 둥근 테두리의 픽셀도 바뀔 수 있다.
        // 줄바꿈을 포함한 실제 문자열 범위를 잡고, 복합 요소와 SVG는 전체 영역을 쓴다.
        let textBox = null;
        if (!svgText && !element.childElementCount && element.textContent?.trim()) {
          const range = document.createRange();
          range.selectNodeContents(element);
          const { x, y, width, height } = range.getBoundingClientRect();
          if (width > 0 && height > 0) textBox = { x, y, width, height };
        }
        return { color, blockers, svgText, textBox, font: style.font || `${style.fontStyle} ${style.fontWeight} ${style.fontSize}/${style.lineHeight} ${style.fontFamily}`, backgroundImage: style.backgroundImage };
      });
      result.font = appearance.font;
      result.foregroundRgba = appearance.color;
      if (appearance.blockers.length) { result.reason = appearance.blockers.join(","); checks.push(result); continue; }
      const box = appearance.textBox ?? await target.boundingBox();
      if (!box) throw new Error("보이는 텍스트 영역이 없습니다.");
      const clip = { x: Math.floor(box.x), y: Math.floor(box.y), width: Math.ceil(box.x + box.width) - Math.floor(box.x), height: Math.ceil(box.y + box.height) - Math.floor(box.y) };
      const painted = decode(await page.screenshot({ clip, animations: "disabled" }));
      savedStyles = await target.evaluate((element, svgText) => {
        const nodes = [element, ...element.querySelectorAll("*")];
        const styles = nodes.map((node) => node.getAttribute("style"));
        for (const node of nodes) {
          // color까지 바꾸면 버튼 테두리와 아이콘도 글자 마스크에 섞인다.
          node.style.setProperty(svgText ? "fill" : "-webkit-text-fill-color", "transparent", "important");
          if (!svgText) node.style.setProperty("text-shadow", "none", "important");
        }
        return styles;
      }, appearance.svgText);
      const background = decode(await page.screenshot({ clip, animations: "disabled" }));
      await target.evaluate((element, styles) => {
        for (const [index, node] of [element, ...element.querySelectorAll("*")].entries()) { const style = styles[index]; if (style === null) node.removeAttribute("style"); else node.setAttribute("style", style); }
      }, savedStyles);
      savedStyles = undefined;
      const restored = decode(await page.screenshot({ clip, animations: "disabled" }));
      let unstablePixels = 0;
      let min = Infinity;
      const foreground = luminance(appearance.color);
      for (let y = 0; y < painted.height; y += 1) for (let x = 0; x < painted.width; x += 1) {
        const original = painted.getPixel(x, y); const back = background.getPixel(x, y); const after = restored.getPixel(x, y);
        if (original.some((value, channel) => Math.abs(value - after[channel]) > 3)) unstablePixels += 1;
        if (original.slice(0, 3).reduce((sum, value, channel) => sum + Math.abs(value - back[channel]), 0) < 18) continue;
        const behind = luminance(back);
        min = Math.min(min, (Math.max(foreground, behind) + 0.05) / (Math.min(foreground, behind) + 0.05));
        result.visiblePaintPixels += 1;
      }
      result.unstablePixels = unstablePixels;
      result.minimumContrast = Number.isFinite(min) ? min : null;
      result.passed = result.visiblePaintPixels > 0 && unstablePixels === 0 && min >= 4.5;
      if (!result.visiblePaintPixels) result.reason = "글자 마스크가 비어 있어 판정할 수 없습니다.";
      else if (unstablePixels) result.reason = "측정 중 화면이 변해 판정할 수 없습니다.";
    } catch (error) {
      result.reason = error instanceof Error ? error.message : String(error);
    } finally {
      if (savedStyles) await target.evaluate((element, styles) => {
        for (const [index, node] of [element, ...element.querySelectorAll("*")].entries()) { const style = styles[index]; if (style === null) node.removeAttribute("style"); else node.setAttribute("style", style); }
      }, savedStyles);
    }
    checks.push(result);
  }
  return checks;
}
