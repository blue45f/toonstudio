import { parseStudioBg3dSolarSettings, type StudioBg3dSolarSettings } from "../contracts/studio-bg3d-scenery-settings";
import { studioBg3dKelvinToHexColor } from "./studio-bg3d-sun-rig";
import type { StudioBg3dLightingSettings, StudioBg3dVec3 } from "./studio-bg3d-scene-document-types";

const RAD = Math.PI / 180;
const degrees = (radians: number) => radians / RAD;
const wrap = (angle: number) => ((angle % 360) + 360) % 360;
const clamp = (value: number) => Math.min(1, Math.max(-1, value));

export const DEFAULT_STUDIO_BG3D_SOLAR_SETTINGS: StudioBg3dSolarSettings = Object.freeze({
  date: "2026-06-21", time: "12:00:00", utcOffsetMinutes: 540,
  latitudeDegrees: 37.5665, longitudeDegrees: 126.978, northRotationDegrees: 0,
});

export interface StudioBg3dSolarPosition {
  readonly julianDay: number;
  readonly azimuthDegrees: number;
  readonly geometricElevationDegrees: number;
  readonly apparentElevationDegrees: number;
  readonly direction: StudioBg3dVec3;
  readonly aboveHorizon: boolean;
}

/** NOAA/Meeus 식. 대기 굴절은 NOAA 표준 근사이며 고도·기압 보정을 하는 SPA와 구분한다.
 * https://gml.noaa.gov/grad/solcalc/calcdetails.html
 * https://qed.epa.gov/hms/meteorology/solarcalculator/algorithms/
 */
export function computeStudioBg3dGeographicSun(input: StudioBg3dSolarSettings): StudioBg3dSolarPosition {
  const config = parseStudioBg3dSolarSettings(input);
  if (!config) throw new TypeError("태양 위치를 계산할 설정이 없어요.");
  const utcMs = Date.parse(`${config.date}T${config.time}.000Z`) - config.utcOffsetMinutes * 60_000;
  const julianDay = utcMs / 86_400_000 + 2440587.5;
  const t = (julianDay - 2451545) / 36525;
  const meanLongitude = wrap(280.46646 + t * (36000.76983 + t * 0.0003032));
  const meanAnomaly = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const m = meanAnomaly * RAD;
  const center = Math.sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t))
    + Math.sin(2 * m) * (0.019993 - 0.000101 * t) + Math.sin(3 * m) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const apparentLongitude = meanLongitude + center - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const obliquity = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60
    + 0.00256 * Math.cos(omega * RAD);
  const declination = Math.asin(Math.sin(obliquity * RAD) * Math.sin(apparentLongitude * RAD));
  const y = Math.tan(obliquity * RAD / 2) ** 2;
  const l = meanLongitude * RAD;
  const equationOfTime = 4 * degrees(y * Math.sin(2 * l) - 2 * eccentricity * Math.sin(m)
    + 4 * eccentricity * y * Math.sin(m) * Math.cos(2 * l)
    - 0.5 * y * y * Math.sin(4 * l) - 1.25 * eccentricity ** 2 * Math.sin(2 * m));
  const localMinutes = Number(config.time.slice(0, 2)) * 60 + Number(config.time.slice(3, 5)) + Number(config.time.slice(6, 8)) / 60;
  const solarMinutes = ((localMinutes + equationOfTime + 4 * config.longitudeDegrees - config.utcOffsetMinutes) % 1440 + 1440) % 1440;
  const hourAngle = (solarMinutes / 4 - 180) * RAD;
  const latitude = config.latitudeDegrees * RAD;
  const elevation = degrees(Math.asin(clamp(Math.sin(latitude) * Math.sin(declination)
    + Math.cos(latitude) * Math.cos(declination) * Math.cos(hourAngle))));
  const azimuthDegrees = wrap(degrees(Math.atan2(Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(latitude) - Math.tan(declination) * Math.cos(latitude))) + 180);
  const tangent = Math.tan(elevation * RAD);
  const refractionArcSeconds = elevation > 85 ? 0 : elevation > 5
    ? 58.1 / tangent - 0.07 / tangent ** 3 + 0.000086 / tangent ** 5
    : elevation > -0.575 ? 1735 + elevation * (-518.2 + elevation * (103.4 + elevation * (-12.79 + elevation * 0.711)))
      : -20.774 / tangent;
  const apparentElevationDegrees = elevation + refractionArcSeconds / 3600;
  const directionAzimuth = (azimuthDegrees + config.northRotationDegrees) * RAD;
  const directionElevation = apparentElevationDegrees * RAD;
  const horizontal = Math.cos(directionElevation);
  const direction: StudioBg3dVec3 = Object.freeze([Math.sin(directionAzimuth) * horizontal,
    Math.sin(directionElevation), Math.cos(directionAzimuth) * horizontal]);
  return Object.freeze({ julianDay, azimuthDegrees, geometricElevationDegrees: elevation,
    apparentElevationDegrees, direction, aboveHorizon: apparentElevationDegrees > 0 });
}

/** 지리 설정을 실제 키 라이트에 굽는다. 밤에는 태양을 달로 바꾸지 않는다. */
export function applyStudioBg3dGeographicSun(lighting: StudioBg3dLightingSettings, input: StudioBg3dSolarSettings): StudioBg3dLightingSettings {
  const solar = parseStudioBg3dSolarSettings(input);
  if (!solar) throw new TypeError("태양 위치를 적용할 설정이 없어요.");
  const position = computeStudioBg3dGeographicSun(solar);
  const daylight = Math.max(0, Math.sin(position.apparentElevationDegrees * RAD));
  const temperature = 2400 + Math.min(1, Math.max(0, position.apparentElevationDegrees) / 55) * 3600;
  return { ...lighting, solar, key: { ...lighting.key, direction: position.direction,
    intensity: position.aboveHorizon ? 0.3 + 1.5 * daylight : 0,
    color: studioBg3dKelvinToHexColor(temperature), castsShadow: lighting.key.castsShadow } };
}
