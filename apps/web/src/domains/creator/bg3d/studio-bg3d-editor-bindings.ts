/**
 * 편집기 호스트마다 렌더 시점에 필요한 항목만 구조 분해한다.
 * 기존에 런타임을 펼치고 호스트로 덮어쓰던 순서를 유지한다.
 * 열거나 닫는 순간의 콜백을 보존하도록 반환값 자체는 저장하지 않는다.
 */
export function readStudioBg3dEditorBindings<Runtime extends object, Host extends object>(
  runtime: Runtime,
  host: Host,
): Readonly<Runtime & Host> {
  return new Proxy(host, {
    get(target, key) {
      if (Object.hasOwn(target, key)) return Reflect.get(target, key);
      if (Object.hasOwn(runtime, key)) return Reflect.get(runtime, key);
      return undefined;
    },
  }) as Readonly<Runtime & Host>;
}
