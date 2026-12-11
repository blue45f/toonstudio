/**
 * GIMP 3.0.4의 내장 sRGB 프로필(ICC cprt: Public Domain)에서 생성 시각만 0으로 둔 표본.
 * 헤더·태그 표·백색점·색 변환 행렬·TRC를 포함한 나머지 바이트가 전부 일치해야 한다.
 * 이름이나 색 공간 식별자만으로 다른 프로필을 sRGB로 추정하지 않는다.
 */
export const REFERENCE_SRGB_ICC =
  "AAACoGxjbXMEQAAAbW50clJHQiBYWVogAAAAAAAAAAAAAAAAYWNzcEFQUEwAAAAAAAAAAAAAAAAA" +
  "AAAAAAAAAAAAAAAAAPbWAAEAAAAA0y1sY21zAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" +
  "AAAAAAAAAAAAAAAAAAAAAAANZGVzYwAAASAAAABAY3BydAAAAWAAAAA2d3RwdAAAAZgAAAAUY2hh" +
  "ZAAAAawAAAAsclhZWgAAAdgAAAAUYlhZWgAAAewAAAAUZ1hZWgAAAgAAAAAUclRSQwAAAhQAAAAg" +
  "Z1RSQwAAAhQAAAAgYlRSQwAAAhQAAAAgY2hybQAAAjQAAAAkZG1uZAAAAlgAAAAkZG1kZAAAAnwA" +
  "AAAkbWx1YwAAAAAAAAABAAAADGVuVVMAAAAkAAAAHABHAEkATQBQACAAYgB1AGkAbAB0AC0AaQBu" +
  "ACAAcwBSAEcAQm1sdWMAAAAAAAAAAQAAAAxlblVTAAAAGgAAABwAUAB1AGIAbABpAGMAIABEAG8A" +
  "bQBhAGkAbgAAWFlaIAAAAAAAAPbWAAEAAAAA0y1zZjMyAAAAAAABDEIAAAXe///zJQAAB5MAAP2Q" +
  "///7of///aIAAAPcAADAblhZWiAAAAAAAABvoAAAOPUAAAOQWFlaIAAAAAAAACSfAAAPhAAAtsRY" +
  "WVogAAAAAAAAYpcAALeHAAAY2XBhcmEAAAAAAAMAAAACZmYAAPKnAAANWQAAE9AAAApbY2hybQAA" +
  "AAAAAwAAAACj1wAAVHwAAEzNAACZmgAAJmcAAA9cbWx1YwAAAAAAAAABAAAADGVuVVMAAAAIAAAA" +
  "HABHAEkATQBQbWx1YwAAAAAAAAABAAAADGVuVVMAAAAIAAAAHABzAFIARwBC";

export function matchesBuiltinSrgbProfile(bytes: Uint8Array): boolean {
  if (bytes.byteLength !== 672) return false;
  const reference = atob(REFERENCE_SRGB_ICC);
  for (let i = 0; i < bytes.length; i += 1) {
    if (i >= 24 && i < 36) continue;
    if (bytes[i] !== reference.charCodeAt(i)) return false;
  }
  // ICC dateTimeNumber는 UTC의 연·월·일·시·분·초를 각각 16비트로 나타낸다.
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const year = view.getUint16(24);
  const month = view.getUint16(26);
  const day = view.getUint16(28);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return (
    year >= 1900 && year <= 9999 && month >= 1 && month <= 12 &&
    day >= 1 && day <= lastDay && view.getUint16(30) < 24 &&
    view.getUint16(32) < 60 && view.getUint16(34) < 60
  );
}
