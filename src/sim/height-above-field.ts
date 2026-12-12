/**
 * Height above the field from a transponder's pressure altitude.
 *
 * ADS-B barometric altitude is referenced to 1013.25 hPa whatever the weather,
 * so on a 996 hPa day an aircraft standing on the runway at O'Hare (680 ft)
 * reports about 1,150 ft, and on a 1030 hPa day about 230 ft. Comparing the
 * raw figure with field elevation is therefore wrong by hundreds of feet in
 * either direction. This recovers the static pressure from the reported
 * altitude and re-reads it against the local altimeter setting, both through
 * the ISA troposphere relation, which is what an altimeter does.
 */
const ISA_SCALE_FT = 145366.45;
const ISA_EXPONENT = 0.190284;
const STANDARD_HPA = 1013.25;

export const heightAboveFieldFt = (
  pressureAltitudeFt: number,
  fieldElevationFt: number,
  altimeterHpa: number,
): number => {
  const staticHpa =
    STANDARD_HPA * (1 - pressureAltitudeFt / ISA_SCALE_FT) ** (1 / ISA_EXPONENT);
  const indicatedFt = ISA_SCALE_FT * (1 - (staticHpa / altimeterHpa) ** ISA_EXPONENT);
  return indicatedFt - fieldElevationFt;
};

/**
 * At or below this height above the field an arrival is treated as landed.
 * 50 ft is the threshold crossing height of a standard approach, so anything
 * lower is in the flare or on the runway. Altitude is reported in 25 ft steps
 * and the altimeter setting can be half an hour old, so the figure is good to
 * roughly 50 ft; the limit is set at the low end so that an airborne leader is
 * kept rather than dropped.
 */
export const LANDED_HEIGHT_FT = 50;
