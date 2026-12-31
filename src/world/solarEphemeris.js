import * as THREE from 'three';
import * as Astronomy from 'astronomy-engine';

/**
 * Sano City, Tochigi reference observer (matches `public/data/meta.json` origin).
 * Elevation: 41.0 m above mean sea level (Sano Station South Plaza).
 */
export const SANO_OBSERVER_COORDS = Object.freeze({
  latitude: 36.3162,
  longitude: 139.57895,
  elevationMeters: 41.0,
  utcOffsetHours: 9,
  name: '佐野市 (Sano City, Tochigi)',
});

/**
 * Default solar/lunar calendar date for atmosphere presets (Vernal Equinox 2026):
 * - day   (15:40 JST): crisp afternoon sun ~25.5 deg WSW
 * - dusk  (17:05 JST): warm golden hour ~8.9 deg W over Ashio/Karasawayama ridge
 * - night (19:45 JST): full astronomical night ~-22.9 deg
 */
const DEFAULT_PRESET_DATE = Object.freeze({
  year: 2026,
  month: 3,
  day: 21,
});

export const SANO_TIME_PRESETS = Object.freeze({
  day: Object.freeze({ hour: 15, minute: 40, label: '昼', clock: '15:40' }),
  dusk: Object.freeze({ hour: 17, minute: 5, label: '夕', clock: '17:05' }),
  night: Object.freeze({ hour: 19, minute: 45, label: '夜', clock: '19:45' }),
});

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const DEFAULT_LIGHT_DISTANCE = 100.0;

/**
 * Cached Astronomy.Observer instance for Sano City.
 */
let _sanoObserver = null;
function getSanoObserver() {
  if (!_sanoObserver && typeof Astronomy?.Observer === 'function') {
    _sanoObserver = new Astronomy.Observer(
      SANO_OBSERVER_COORDS.latitude,
      SANO_OBSERVER_COORDS.longitude,
      SANO_OBSERVER_COORDS.elevationMeters
    );
  }
  return _sanoObserver;
}

/**
 * Convert astronomical horizontal coordinates (azimuth clockwise from North,
 * altitude above horizon) to a unit Three.js directional vector:
 *   +X = East, +Y = Up, +Z = South
 */
export function horizontalToThreeDirection(azimuthDeg, altitudeDeg, out = new THREE.Vector3()) {
  const alt = altitudeDeg * DEG_TO_RAD;
  const az = azimuthDeg * DEG_TO_RAD;
  const cosAlt = Math.cos(alt);
  out.set(
    cosAlt * Math.sin(az),
    Math.sin(alt),
    -cosAlt * Math.cos(az)
  );
  return out.normalize();
}

/**
 * Format a UTC Date as HH:MM in Asia/Tokyo (UTC+9).
 */
function formatJstClock(date) {
  const jstMs = date.getTime() + SANO_OBSERVER_COORDS.utcOffsetHours * 3600 * 1000;
  const jst = new Date(jstMs);
  const hh = String(jst.getUTCHours()).padStart(2, '0');
  const mm = String(jst.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Build a UTC Date for a given JST wall-clock time on the specified calendar date.
 */
function buildJstDate(year, month, day, hourJst, minuteJst) {
  const utcMs = Date.UTC(
    year,
    month - 1,
    day,
    hourJst - SANO_OBSERVER_COORDS.utcOffsetHours,
    minuteJst,
    0,
    0
  );
  return new Date(utcMs);
}

/**
 * Resolve preset key ('day' | 'dusk' | 'night'), Date, ISO string, timestamp,
 * or { preset, date } descriptor into a concrete UTC Date + preset key.
 */
function resolvePresetAndDate(presetOrDate = 'day', referenceDate = null) {
  let presetKey = 'custom';
  let candidate = presetOrDate;
  let refDate = referenceDate instanceof Date && Number.isFinite(referenceDate.getTime())
    ? referenceDate
    : null;

  if (presetOrDate && typeof presetOrDate === 'object' && !(presetOrDate instanceof Date)) {
    if (presetOrDate.date !== undefined) {
      refDate = presetOrDate.date instanceof Date
        ? presetOrDate.date
        : new Date(presetOrDate.date);
    }
    candidate = presetOrDate.preset ?? presetOrDate.mode ?? presetOrDate.date ?? 'day';
  }

  if (typeof candidate === 'string' && Object.prototype.hasOwnProperty.call(SANO_TIME_PRESETS, candidate)) {
    presetKey = candidate;
    const spec = SANO_TIME_PRESETS[candidate];
    let y = DEFAULT_PRESET_DATE.year;
    let m = DEFAULT_PRESET_DATE.month;
    let d = DEFAULT_PRESET_DATE.day;
    if (refDate && Number.isFinite(refDate.getTime())) {
      const jst = new Date(refDate.getTime() + SANO_OBSERVER_COORDS.utcOffsetHours * 3600 * 1000);
      y = jst.getUTCFullYear();
      m = jst.getUTCMonth() + 1;
      d = jst.getUTCDate();
    }
    return {
      preset: presetKey,
      date: buildJstDate(y, m, d, spec.hour, spec.minute),
    };
  }

  if (candidate instanceof Date && Number.isFinite(candidate.getTime())) {
    return { preset: presetKey, date: new Date(candidate.getTime()) };
  }

  if (typeof candidate === 'number' && Number.isFinite(candidate)) {
    const parsed = new Date(candidate);
    if (Number.isFinite(parsed.getTime())) {
      return { preset: presetKey, date: parsed };
    }
  }

  if (typeof candidate === 'string') {
    const parsed = new Date(candidate);
    if (Number.isFinite(parsed.getTime())) {
      return { preset: presetKey, date: parsed };
    }
  }

  // Graceful fallback to default 'day' (15:40 JST) when given null/invalid input
  const spec = SANO_TIME_PRESETS.day;
  return {
    preset: 'day',
    date: buildJstDate(
      DEFAULT_PRESET_DATE.year,
      DEFAULT_PRESET_DATE.month,
      DEFAULT_PRESET_DATE.day,
      spec.hour,
      spec.minute
    ),
  };
}

/**
 * Pure-math solar & approximate lunar ephemeris fallback (NOAA solar equations)
 * so the module still returns valid Sano vectors if Astronomy calls ever fail
 * or are invoked with edge-case dates.
 */
function computePureMathFallback(date) {
  const lat = SANO_OBSERVER_COORDS.latitude;
  const lon = SANO_OBSERVER_COORDS.longitude;
  const startOfYear = Date.UTC(date.getUTCFullYear(), 0, 0);
  const dayOfYear = (date.getTime() - startOfYear) / 86400000;
  const hourUtc =
    date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;

  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (hourUtc - 12) / 24);
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const trueSolarMinutes = hourUtc * 60 + eqTime + 4 * lon;
  const hourAngleRad = (trueSolarMinutes / 4 - 180) * DEG_TO_RAD;
  const latRad = lat * DEG_TO_RAD;

  const sinAlt = Math.max(
    -1,
    Math.min(1, Math.sin(latRad) * Math.sin(decl) + Math.cos(latRad) * Math.cos(decl) * Math.cos(hourAngleRad))
  );
  const sunAltRad = Math.asin(sinAlt);
  const cosAlt = Math.max(1e-6, Math.cos(sunAltRad));
  const cosAz = Math.max(
    -1,
    Math.min(1, (Math.sin(decl) - Math.sin(latRad) * sinAlt) / (Math.cos(latRad) * cosAlt))
  );
  let sunAzDeg = Math.acos(cosAz) * RAD_TO_DEG;
  if (hourAngleRad > 0) sunAzDeg = 360 - sunAzDeg;
  const sunAltDeg = sunAltRad * RAD_TO_DEG;

  // Approximate lunar position (29.53-day synodic cycle anchored to J2000 new moon)
  const daysSinceJ2000 = date.getTime() / 86400000 - 10957.5;
  const synodicPhase = (((daysSinceJ2000 - 5.597661) / 29.530588861) % 1 + 1) % 1;
  const moonPhaseAngleDeg = Math.abs(synodicPhase * 360 - 180);
  const moonPhaseFraction = 0.5 * (1 - Math.cos(synodicPhase * Math.PI * 2));
  const moonHaDeg = ((trueSolarMinutes / 4 - 180) - synodicPhase * 360) * DEG_TO_RAD;
  const moonDecl = 0.18 * Math.sin(daysSinceJ2000 * 0.22997);
  const moonSinAlt = Math.max(
    -1,
    Math.min(1, Math.sin(latRad) * Math.sin(moonDecl) + Math.cos(latRad) * Math.cos(moonDecl) * Math.cos(moonHaDeg))
  );
  const moonAltRad = Math.asin(moonSinAlt);
  const moonCosAz = Math.max(
    -1,
    Math.min(1, (Math.sin(moonDecl) - Math.sin(latRad) * moonSinAlt) / (Math.cos(latRad) * Math.max(1e-6, Math.cos(moonAltRad))))
  );
  let moonAzDeg = Math.acos(moonCosAz) * RAD_TO_DEG;
  if (Math.sin(moonHaDeg) > 0) moonAzDeg = 360 - moonAzDeg;

  return {
    source: 'pure-math-fallback',
    sunElevationDeg: sunAltDeg,
    sunAzimuthDeg: sunAzDeg,
    moonElevationDeg: moonAltRad * RAD_TO_DEG,
    moonAzimuthDeg: moonAzDeg,
    moonPhaseFraction,
    moonPhaseAngleDeg,
  };
}

/**
 * Clamp helper.
 */
function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Smoothstep helper (Hermite interpolation).
 */
function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Kasten-Young (1989) approximate atmospheric relative optical air mass.
 */
function estimateOpticalAirMass(elevationDeg) {
  const h = Math.max(-2.0, elevationDeg);
  const denom = Math.sin(h * DEG_TO_RAD) + 0.50572 * Math.pow(h + 6.07995, -1.6364);
  if (!Number.isFinite(denom) || denom <= 0.025) return 38.0;
  return Math.min(38.0, 1.0 / denom);
}

/**
 * Compute physically derived atmospheric scattering & golden-hour factors
 * from solar elevation angle (degrees).
 */
function computeAtmosphericFactors(sunElevationDeg) {
  // Daylight ramps cleanly from -6 deg (civil twilight) to +18 deg (full day)
  const daylightFactor = smoothstep(-6.0, 16.0, sunElevationDeg);

  // Golden hour peaks when sun is between -1 deg and +9 deg above horizon
  const riseSide = smoothstep(-7.5, 1.5, sunElevationDeg);
  const fallSide = 1.0 - smoothstep(6.5, 21.0, sunElevationDeg);
  const goldenHourFactor = clamp01(riseSide * fallSide);

  // Civil/nautical twilight blend
  const twilightFactor = clamp01(
    smoothstep(-16.0, -4.0, sunElevationDeg) * (1.0 - smoothstep(0.0, 10.0, sunElevationDeg))
  );

  const duskMix = clamp01(Math.max(goldenHourFactor, twilightFactor * 0.65));
  const nightMix = clamp01(1.0 - smoothstep(-8.0, 6.0, sunElevationDeg));

  const opticalAirMass = estimateOpticalAirMass(sunElevationDeg);
  const rayleighFactor = clamp01(0.28 + 0.72 * ((opticalAirMass - 1.0) / 14.0));
  const mieFactor = clamp01(0.22 + 0.78 * goldenHourFactor + 0.12 * twilightFactor);

  // Interpolate warm Rayleigh sun tint (white -> amber -> deep sunset orange), then cool moonlight at night
  const warmColor = new THREE.Color('#fff8ec').lerp(
    new THREE.Color('#ff9447'),
    clamp01(goldenHourFactor * 0.92 + twilightFactor * 0.25)
  );
  warmColor.lerp(new THREE.Color('#c0d6fa'), clamp01(nightMix * 0.95));

  return {
    goldenHourFactor: Number(goldenHourFactor.toFixed(4)),
    twilightFactor: Number(twilightFactor.toFixed(4)),
    daylightFactor: Number(daylightFactor.toFixed(4)),
    duskMix: Number(duskMix.toFixed(4)),
    nightMix: Number(nightMix.toFixed(4)),
    scattering: {
      opticalAirMass: Number(opticalAirMass.toFixed(3)),
      rayleighFactor: Number(rayleighFactor.toFixed(4)),
      mieFactor: Number(mieFactor.toFixed(4)),
      warmTintHex: `#${warmColor.getHexString()}`,
    },
  };
}

/**
 * Compute exact solar & lunar ephemeris state for Sano City, Tochigi
 * (`36.31620° N, 139.57895° E, 41.0 m`) using MIT `astronomy-engine`.
 *
 * @param {'day'|'dusk'|'night'|Date|string|number|{preset?:string,date?:Date|string}} [presetOrDate='day']
 * @param {Date|null} [referenceDate=null] Optional calendar date override when passing a preset string.
 * @returns {object} Sun/moon Three.js directional vectors (+X=East, +Y=Up, +Z=South),
 *   elevation/azimuth degrees, lunar illumination, and golden-hour scattering factors.
 */
export function computeSanoSunMoonState(presetOrDate = 'day', referenceDate = null) {
  const { preset, date } = resolvePresetAndDate(presetOrDate, referenceDate);

  let astroData;
  try {
    const observer = getSanoObserver();
    if (!observer || typeof Astronomy.MakeTime !== 'function') {
      throw new Error('astronomy-engine unavailable');
    }
    const astroTime = Astronomy.MakeTime(date);
    const sunEq = Astronomy.Equator(Astronomy.Body.Sun, astroTime, observer, true, true);
    const sunHor = Astronomy.Horizon(astroTime, observer, sunEq.ra, sunEq.dec, 'normal');

    const moonEq = Astronomy.Equator(Astronomy.Body.Moon, astroTime, observer, true, true);
    const moonHor = Astronomy.Horizon(astroTime, observer, moonEq.ra, moonEq.dec, 'normal');
    const moonIllum = Astronomy.Illumination(Astronomy.Body.Moon, astroTime);

    astroData = {
      source: 'astronomy-engine',
      sunElevationDeg: sunHor.altitude,
      sunAzimuthDeg: sunHor.azimuth,
      moonElevationDeg: moonHor.altitude,
      moonAzimuthDeg: moonHor.azimuth,
      moonPhaseFraction: moonIllum?.phase_fraction ?? 0.5,
      moonPhaseAngleDeg: moonIllum?.phase_angle ?? 90.0,
    };
  } catch {
    astroData = computePureMathFallback(date);
  }

  const sunDir = horizontalToThreeDirection(astroData.sunAzimuthDeg, astroData.sunElevationDeg);
  const sunOffset = sunDir.clone().multiplyScalar(DEFAULT_LIGHT_DISTANCE);

  const moonDir = horizontalToThreeDirection(astroData.moonAzimuthDeg, astroData.moonElevationDeg);
  const moonOffset = moonDir.clone().multiplyScalar(DEFAULT_LIGHT_DISTANCE);

  const isSunUp = astroData.sunElevationDeg > -0.833;
  const isMoonUp = astroData.moonElevationDeg > -0.5;

  // Pick active directional light body (sun when near/above horizon, else elevated moon vector)
  let lightBody = 'sun';
  let activeLightDir;
  if (astroData.sunElevationDeg >= -3.0) {
    // Keep shadow-casting vector slightly lifted above horizon when sun just grazes ridge
    const safeAlt = Math.max(astroData.sunElevationDeg, 10.5);
    activeLightDir = horizontalToThreeDirection(astroData.sunAzimuthDeg, safeAlt);
  } else {
    lightBody = 'moon';
    const moonAz = isMoonUp ? astroData.moonAzimuthDeg : ((astroData.moonAzimuthDeg + 180) % 360);
    const safeMoonAlt = isMoonUp ? Math.max(astroData.moonElevationDeg, 24.0) : 42.0;
    activeLightDir = horizontalToThreeDirection(moonAz, safeMoonAlt);
  }
  const activeLightOffset = activeLightDir.clone().multiplyScalar(DEFAULT_LIGHT_DISTANCE);

  const atmo = computeAtmosphericFactors(astroData.sunElevationDeg);

  return {
    preset,
    date,
    isoUtc: date.toISOString(),
    jstClock: formatJstClock(date),
    observer: { ...SANO_OBSERVER_COORDS },
    source: astroData.source,

    // Solar state
    sunElevationDeg: Number(astroData.sunElevationDeg.toFixed(3)),
    sunAzimuthDeg: Number(astroData.sunAzimuthDeg.toFixed(3)),
    sunDir,
    sunOffset,
    isSunUp,

    // Lunar state
    moonElevationDeg: Number(astroData.moonElevationDeg.toFixed(3)),
    moonAzimuthDeg: Number(astroData.moonAzimuthDeg.toFixed(3)),
    moonDir,
    moonOffset,
    moonPhaseFraction: Number(astroData.moonPhaseFraction.toFixed(4)),
    moonPhaseAngleDeg: Number(astroData.moonPhaseAngleDeg.toFixed(2)),
    isMoonUp,

    // Ready-to-use scene directional light vectors (clamped above horizon for clean shadows)
    lightBody,
    activeLightDir,
    activeLightOffset,

    // Atmospheric scattering & time-of-day factors
    goldenHourFactor: atmo.goldenHourFactor,
    twilightFactor: atmo.twilightFactor,
    daylightFactor: atmo.daylightFactor,
    duskMix: atmo.duskMix,
    nightMix: atmo.nightMix,
    scattering: atmo.scattering,
  };
}

export default computeSanoSunMoonState;
