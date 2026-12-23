import { isValidElement } from "react";
import type { ReactNode } from "react";

/** 띄어쓰기로 나눈 낱말만 남긴다. 낱말 가운데가 겹친 것은 같은 이름으로 치지 않는다. */
const words = (value: string) => ` ${value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/** 눈에 보이는 글자. 그림이나 직접 만든 부품 안은 들여다보지 않고, 소리로 읽지 않는 글자는 뺀다. */
export function plainText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(plainText).filter(Boolean).join(" ");
  if (!isValidElement<{ children?: ReactNode; "aria-hidden"?: boolean | "true" | "false" }>(node)) return "";
  const hidden = node.props["aria-hidden"];
  return hidden === true || hidden === "true" ? "" : plainText(node.props.children);
}

/**
 * 보이는 글자가 이름에 그대로 들어 있어야 소리로 부를 수 있다.
 * 빠졌으면 앞에 붙이고, 보이는 글자가 이름을 이미 품고 있으면(`전체 분야` · `분야`) 보이는 글자만 읽는다.
 */
export function spokenName(shown: string | undefined, name: string): string {
  if (!shown || words(shown).trim() === "" || words(name).includes(words(shown))) return name;
  if (words(shown).includes(words(name))) return shown;
  return `${shown}, ${name}`;
}
