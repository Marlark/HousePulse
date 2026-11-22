'use strict';

/**
 * Sun elevation (degrees above the horizon) for a time and place, with the usual low-precision
 * formulas (NOAA / Astronomical Almanac). Accurate to well under a degree, which is plenty to
 * tell day from night.
 */

const RAD = Math.PI / 180;

function elevation(timestamp, latitude, longitude) {
  const days = timestamp / 86400000 - 10957.5; // days since J2000.0 (2000-01-01 12:00 UTC)
  const meanLongitude = (280.46 + 0.9856474 * days) % 360;
  const meanAnomaly = ((357.528 + 0.9856003 * days) % 360) * RAD;
  const eclipticLongitude = (meanLongitude + 1.915 * Math.sin(meanAnomaly) + 0.02 * Math.sin(2 * meanAnomaly)) * RAD;
  const obliquity = (23.439 - 0.0000004 * days) * RAD;

  const rightAscension = Math.atan2(Math.cos(obliquity) * Math.sin(eclipticLongitude), Math.cos(eclipticLongitude));
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLongitude));

  const siderealDegrees = (280.46061837 + 360.98564736629 * days + longitude) % 360;
  const hourAngle = siderealDegrees * RAD - rightAscension;

  const lat = latitude * RAD;
  const sinElevation = Math.sin(lat) * Math.sin(declination)
    + Math.cos(lat) * Math.cos(declination) * Math.cos(hourAngle);
  return Math.asin(Math.max(-1, Math.min(1, sinElevation))) / RAD;
}

/**
 * True when it is dark enough that solar panels cannot produce: the sun more than 6° below the
 * horizon (after civil twilight).
 */
function isNight(timestamp, latitude, longitude) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  return elevation(timestamp, latitude, longitude) < -6;
}

module.exports = { elevation, isNight };
