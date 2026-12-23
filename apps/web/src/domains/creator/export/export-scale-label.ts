/** 배율 이름. 작품이나 플랫폼 너비에 맞춘 배율은 소수가 길어서 둘째 자리까지만 적는다. */
export const exportScaleLabel = (scale: number): string => `${Math.round(scale * 100) / 100}×`;
