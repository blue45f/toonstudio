import { useLayoutEffect, useRef, type HTMLAttributes, type ReactElement } from "react";

import { sanitizeAndParseSvg } from "./safe-inline-svg-sanitizer";

export interface SafeInlineSvgProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "children" | "dangerouslySetInnerHTML"> {
  readonly markup: string;
}

/**
 * 정화된 SVG DOM을 `replaceChildren`으로 마운트하는 인라인 미리보기 래퍼.
 * `dangerouslySetInnerHTML` 없이 자체 생성 SVG(배경 이미지·클립 ID·스프라이트)를 렌더링한다.
 */
export function SafeInlineSvg({ markup, ...rest }: SafeInlineSvgProps): ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const svg = sanitizeAndParseSvg(host.ownerDocument, markup);
    if (svg) {
      host.replaceChildren(svg);
    } else {
      host.replaceChildren();
    }
    return () => {
      host.replaceChildren();
    };
  }, [markup]);

  return <div ref={hostRef} {...rest} />;
}
