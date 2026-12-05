/** 동적 글자 스위치를 바꿔도 글자 속성과 문장은 그대로 둔다. */
export function toggleDynamicText<T extends { dynamicText?: boolean }>(element: T): T {
  return { ...element, dynamicText: element.dynamicText !== true };
}
