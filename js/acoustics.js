// Underwater acoustics: published empirical formulas, ported from the author's PROMETHEON
// project. They suit planning and teaching. They do not replace calibrated measurements.
//
// - Sound speed: Mackenzie (1981), nine-term equation, J. Acoust. Soc. Am. 70(3).
// - Absorption: Ainslie & McColm (1998), J. Acoust. Soc. Am. 103(3).
// - Ambient noise: Coates' approximation of wind noise, plus thermal noise.
// - Seabed echo: Lambert's law over the ensonified area.

/** Assumed sonar. These are typical placeholder values, not one manufacturer's product. */
export const SONAR = Object.freeze({
  sourceLevelDb: 200, // dB re 1 uPa at 1 m
  apertureM: 0.3, // transducer length, which sets the beam width
  pulseMs: 1,
  bandwidthFraction: 0.1, // sweep width as a share of the frequency
  detectionThresholdDb: 10,
  safetyMarginDb: 6, // spare echo strength kept in hand
  maxBeamAngleDeg: 65, // widest beam each side of straight down
  receiveBeamDeg: 2,
  lambertDb: -27, // seabed reflectivity
});

const RAD = Math.PI / 180;
const log10dB = (value) => 10 * Math.log10(value);

/** Speed of sound in seawater (m/s) from temperature (C), salinity (PSU) and depth (m). */
export function soundSpeed(t, s, d) {
  return 1448.96 + 4.591 * t - 5.304e-2 * t ** 2 + 2.374e-4 * t ** 3 + 1.34 * (s - 35)
    + 1.63e-2 * d + 1.675e-7 * d ** 2 - 1.025e-2 * t * (s - 35) - 7.139e-13 * t * d ** 3;
}

/** Sound absorbed by seawater (dB/km) at a frequency in kHz. */
export function absorption(fKhz, t, s, depthM, ph = 8) {
  const f2 = fKhz * fKhz;
  const z = depthM / 1000;
  const f1 = 0.78 * Math.sqrt(Math.max(s, 0) / 35) * Math.exp(t / 26);
  const fm = 42 * Math.exp(t / 17);
  const boric = 0.106 * ((f1 * f2) / (f1 * f1 + f2)) * Math.exp((ph - 8) / 0.56);
  const magnesium = 0.52 * (1 + t / 43) * (s / 35) * ((fm * f2) / (fm * fm + f2)) * Math.exp(-z / 6);
  const water = 0.00049 * f2 * Math.exp(-(t / 27 + z / 17));
  return boric + magnesium + water;
}

/** Ambient noise level (dB re 1 uPa^2/Hz) from wind and thermal noise. */
export function noiseLevel(fKhz, windMs) {
  const f = Math.max(fKhz, 0.1);
  const wind = 50 + 7.5 * Math.sqrt(Math.max(windMs, 0)) + 20 * Math.log10(f) - 40 * Math.log10(f + 0.4);
  const thermal = -15 + 20 * Math.log10(f);
  return log10dB(10 ** (wind / 10) + 10 ** (thermal / 10));
}

/** Beam width (degrees) of the transducer. A higher frequency gives a narrower beam. */
export function beamWidth(fKhz, c, aperture = SONAR.apertureM) {
  return Math.min(120, (58.9 * (c / (fKhz * 1000))) / aperture);
}

/**
 * Strength of the seabed echo above the noise (dB) for one beam.
 *
 * @param {object} beam frequency (kHz), range (m) and angle from straight down (degrees).
 * @param {object} water temperature, salinity, depth, wind and sound speed at the vehicle.
 */
export function echoStrength({ frequency, range, angle }, water) {
  const { temperature, salinity, depth, wind, c } = water;
  const alpha = absorption(frequency, temperature, salinity, depth);
  const loss = 20 * Math.log10(Math.max(range, 1)) + (alpha * range) / 1000;
  const x = (Math.PI * SONAR.apertureM * frequency * 1000) / c;
  const directivity = log10dB(1 + x * x);

  const grazing = Math.max(90 - angle, 1) * RAD;
  const pulseLimited = c / (2 * SONAR.bandwidthFraction * frequency * 1000) / Math.max(Math.cos(grazing), 1e-3);
  const beamLimited = (range * SONAR.receiveBeamDeg * RAD) / Math.sin(grazing);
  const area = Math.min(pulseLimited, beamLimited) * range * beamWidth(frequency, c) * RAD;
  const target = SONAR.lambertDb + log10dB(Math.sin(grazing) ** 2) + log10dB(Math.max(area, 1e-3));

  return SONAR.sourceLevelDb + log10dB(SONAR.pulseMs / 1000) - 2 * loss + target
    - (noiseLevel(frequency, wind) - directivity);
}

/**
 * How wide a strip of seabed the sonar can use at one frequency and height.
 *
 * The strip ends where the echo gets too weak, where the beam's spot gets larger than the
 * object to find, or at the edge of the sonar's fan, whichever comes first.
 *
 * @return {object} Strip width, range, spot size, spare echo strength and what limits it.
 */
export function sonarPerformance({ frequency, altitude, objectSize }, water) {
  const c = soundSpeed(water.temperature, water.salinity, water.depth);
  const here = { ...water, c };
  const width = beamWidth(frequency, c);
  const needed = SONAR.detectionThresholdDb + SONAR.safetyMarginDb;
  let angle = -1;
  let limitedBy = "fan";
  for (let next = 0; next <= SONAR.maxBeamAngleDeg; next += 0.5) {
    const range = altitude / Math.cos(next * RAD);
    if (echoStrength({ frequency, range, angle: next }, here) < needed) {
      limitedBy = "echo";
      break;
    }
    if (range * width * RAD > objectSize) {
      limitedBy = "detail";
      break;
    }
    angle = next;
  }
  const usable = angle > 0;
  const edge = Math.max(angle, 0);
  const range = altitude / Math.cos(edge * RAD);
  return {
    usable,
    limitedBy,
    soundSpeed: c,
    absorption: absorption(frequency, water.temperature, water.salinity, water.depth),
    beamWidth: width,
    beamAngle: edge,
    swath: usable ? 2 * altitude * Math.tan(edge * RAD) : 0,
    range,
    spotSize: range * width * RAD,
    echoMargin: echoStrength({ frequency, range, angle: edge }, here) - SONAR.detectionThresholdDb,
    pingInterval: ((2 * range) / c) * 1.1 + SONAR.pulseMs / 1000,
  };
}
