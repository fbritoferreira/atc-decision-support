import type { Gate, Runway } from "./types";

export type Airport = {
  icao: string;
  iata: string;
  name: string;
  city: string;
  arp: { lat: number; lon: number };
  /**
   * Field elevation in feet above mean sea level, from the OurAirports
   * airports.csv as retrieved on 2026-12-11. The wake detector needs it to
   * tell a leader on the runway from one on short final. When runway geometry
   * is next regenerated from a NASR cycle, take the US values from APT_BASE.
   */
  elevationFt: number;
  runways: Runway[];
  gates: Gate[];
};

const generateGates = (terminals: { name: string; size: "medium" | "heavy" | "super"; count: number }[]): Gate[] => {
  const gates: Gate[] = [];
  let n = 1;
  for (const t of terminals) {
    for (let i = 0; i < t.count; i++) {
      gates.push({ id: `${t.name}${n}`, terminal: t.name, maxWake: t.size });
      n++;
    }
  }
  return gates;
};

export const AIRPORTS: Record<string, Airport> = {
  KJFK: {
    icao: "KJFK",
    iata: "JFK",
    name: "John F. Kennedy Intl",
    city: "New York, NY",
    arp: { lat: 40.6398, lon: -73.7789 },
    elevationFt: 13,
    runways: [
      { id: "04L/22R", headingDeg: 43, lengthFt: 12079, mode: "mixed", surfaceFriction: "dry" },
      { id: "04R/22L", headingDeg: 43, lengthFt: 8400, mode: "mixed", surfaceFriction: "dry" },
      { id: "13L/31R", headingDeg: 133, lengthFt: 10000, mode: "mixed", surfaceFriction: "dry" },
      { id: "13R/31L", headingDeg: 133, lengthFt: 14572, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: generateGates([
      { name: "T1-", size: "super", count: 4 },
      { name: "T4-", size: "super", count: 6 },
      { name: "T5-", size: "medium", count: 6 },
      { name: "T7-", size: "heavy", count: 4 },
      { name: "T8-", size: "super", count: 6 },
    ]),
  },
  KLAX: {
    icao: "KLAX",
    iata: "LAX",
    name: "Los Angeles Intl",
    city: "Los Angeles, CA",
    arp: { lat: 33.9425, lon: -118.4081 },
    elevationFt: 125,
    runways: [
      { id: "06L/24R", headingDeg: 72, lengthFt: 8925, mode: "mixed", surfaceFriction: "dry" },
      { id: "06R/24L", headingDeg: 72, lengthFt: 10885, mode: "mixed", surfaceFriction: "dry" },
      { id: "07L/25R", headingDeg: 72, lengthFt: 12091, mode: "mixed", surfaceFriction: "dry" },
      { id: "07R/25L", headingDeg: 72, lengthFt: 11095, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: generateGates([
      { name: "T1-", size: "medium", count: 6 },
      { name: "T2-", size: "heavy", count: 4 },
      { name: "T4-", size: "super", count: 6 },
      { name: "TBIT-", size: "super", count: 6 },
      { name: "T7-", size: "heavy", count: 4 },
    ]),
  },
  KSFO: {
    icao: "KSFO",
    iata: "SFO",
    name: "San Francisco Intl",
    city: "San Francisco, CA",
    arp: { lat: 37.6188, lon: -122.3754 },
    elevationFt: 13,
    runways: [
      { id: "01L/19R", headingDeg: 15, lengthFt: 7650, mode: "departures", surfaceFriction: "dry" },
      { id: "01R/19L", headingDeg: 15, lengthFt: 8650, mode: "departures", surfaceFriction: "dry" },
      { id: "10L/28R", headingDeg: 105, lengthFt: 11870, mode: "arrivals", surfaceFriction: "dry" },
      { id: "10R/28L", headingDeg: 105, lengthFt: 11381, mode: "arrivals", surfaceFriction: "dry" },
    ],
    gates: generateGates([
      { name: "T1-", size: "heavy", count: 6 },
      { name: "T2-", size: "medium", count: 4 },
      { name: "T3-", size: "heavy", count: 6 },
      { name: "Intl-", size: "super", count: 6 },
    ]),
  },
  KORD: {
    icao: "KORD",
    iata: "ORD",
    name: "Chicago O'Hare Intl",
    city: "Chicago, IL",
    arp: { lat: 41.9786, lon: -87.9048 },
    elevationFt: 680,
    runways: [
      { id: "04L/22R", headingDeg: 43, lengthFt: 7500, mode: "mixed", surfaceFriction: "dry" },
      { id: "04R/22L", headingDeg: 45, lengthFt: 8075, mode: "mixed", surfaceFriction: "dry" },
      { id: "09L/27R", headingDeg: 94, lengthFt: 7967, mode: "mixed", surfaceFriction: "dry" },
      { id: "09C/27C", headingDeg: 94, lengthFt: 11245, mode: "mixed", surfaceFriction: "dry" },
      { id: "09R/27L", headingDeg: 94, lengthFt: 7500, mode: "mixed", surfaceFriction: "dry" },
      { id: "10L/28R", headingDeg: 94, lengthFt: 13000, mode: "mixed", surfaceFriction: "dry" },
      { id: "10C/28C", headingDeg: 94, lengthFt: 10800, mode: "mixed", surfaceFriction: "dry" },
      { id: "10R/28L", headingDeg: 94, lengthFt: 7500, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: generateGates([
      { name: "T1-", size: "heavy", count: 6 },
      { name: "T2-", size: "medium", count: 6 },
      { name: "T3-", size: "heavy", count: 6 },
      { name: "T5-", size: "super", count: 6 },
    ]),
  },
  KATL: {
    icao: "KATL",
    iata: "ATL",
    name: "Hartsfield–Jackson Atlanta Intl",
    city: "Atlanta, GA",
    arp: { lat: 33.6407, lon: -84.4277 },
    elevationFt: 1026,
    runways: [
      { id: "08L/26R", headingDeg: 96, lengthFt: 9000, mode: "mixed", surfaceFriction: "dry" },
      { id: "08R/26L", headingDeg: 96, lengthFt: 10000, mode: "mixed", surfaceFriction: "dry" },
      { id: "09L/27R", headingDeg: 96, lengthFt: 12390, mode: "mixed", surfaceFriction: "dry" },
      { id: "09R/27L", headingDeg: 96, lengthFt: 9000, mode: "mixed", surfaceFriction: "dry" },
      { id: "10/28", headingDeg: 96, lengthFt: 9000, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: generateGates([
      { name: "T-", size: "medium", count: 6 },
      { name: "A-", size: "heavy", count: 8 },
      { name: "F-", size: "super", count: 6 },
    ]),
  },
  KDEN: {
    icao: "KDEN",
    iata: "DEN",
    name: "Denver Intl",
    city: "Denver, CO",
    arp: { lat: 39.8617, lon: -104.6731 },
    elevationFt: 5431,
    runways: [
      { id: "07/25", headingDeg: 83, lengthFt: 12000, mode: "mixed", surfaceFriction: "dry" },
      { id: "08/26", headingDeg: 83, lengthFt: 12000, mode: "mixed", surfaceFriction: "dry" },
      { id: "16L/34R", headingDeg: 173, lengthFt: 12000, mode: "mixed", surfaceFriction: "dry" },
      { id: "16R/34L", headingDeg: 173, lengthFt: 16000, mode: "mixed", surfaceFriction: "dry" },
      // 174, not 184. All six KDEN strips share one true course family, and
      // four of them give a variation of -6.5 degrees against these two at
      // +3.5: the wrong sign for a field where magnetic runs about eight
      // degrees east of true. The 184 came from the runway designator, which
      // is shifted here because six parallels need more labels than L, C and R
      // provide. Corrected 2026-08-29; KDEN is not in the sampling set, so
      // this could land while a measurement window was open on KATL, KORD and
      // KDFW, whose equivalents stay pinned until it closes.
      { id: "17L/35R", headingDeg: 173, lengthFt: 12000, mode: "mixed", surfaceFriction: "dry" },
      { id: "17R/35L", headingDeg: 173, lengthFt: 12000, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: generateGates([
      { name: "A-", size: "heavy", count: 8 },
      { name: "B-", size: "medium", count: 8 },
      { name: "C-", size: "super", count: 8 },
    ]),
  },
  KDFW: {
    icao: "KDFW",
    iata: "DFW",
    name: "Dallas/Fort Worth Intl",
    city: "Dallas, TX",
    arp: { lat: 32.8998, lon: -97.0403 },
    elevationFt: 607,
    runways: [
      { id: "13L/31R", headingDeg: 133, lengthFt: 9301, mode: "mixed", surfaceFriction: "dry" },
      { id: "13R/31L", headingDeg: 136, lengthFt: 9301, mode: "mixed", surfaceFriction: "dry" },
      { id: "17C/35C", headingDeg: 178, lengthFt: 13401, mode: "mixed", surfaceFriction: "dry" },
      { id: "17L/35R", headingDeg: 178, lengthFt: 8500, mode: "mixed", surfaceFriction: "dry" },
      { id: "17R/35L", headingDeg: 178, lengthFt: 13401, mode: "mixed", surfaceFriction: "dry" },
      { id: "18L/36R", headingDeg: 178, lengthFt: 13401, mode: "mixed", surfaceFriction: "dry" },
      { id: "18R/36L", headingDeg: 178, lengthFt: 13401, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: generateGates([
      { name: "A-", size: "heavy", count: 8 },
      { name: "C-", size: "medium", count: 6 },
      { name: "D-", size: "super", count: 8 },
      { name: "E-", size: "heavy", count: 6 },
    ]),
  },
  KSEA: {
    icao: "KSEA",
    iata: "SEA",
    name: "Seattle–Tacoma Intl",
    city: "Seattle, WA",
    arp: { lat: 47.4502, lon: -122.3088 },
    elevationFt: 433,
    runways: [
      { id: "16L/34R", headingDeg: 165, lengthFt: 11901, mode: "mixed", surfaceFriction: "dry" },
      { id: "16C/34C", headingDeg: 165, lengthFt: 9426, mode: "mixed", surfaceFriction: "dry" },
      { id: "16R/34L", headingDeg: 165, lengthFt: 8500, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: generateGates([
      { name: "A-", size: "medium", count: 6 },
      { name: "B-", size: "heavy", count: 6 },
      { name: "C-", size: "super", count: 6 },
      { name: "S-", size: "super", count: 4 },
    ]),
  },
  KBOS: {
    icao: "KBOS",
    iata: "BOS",
    name: "Boston Logan Intl",
    city: "Boston, MA",
    arp: { lat: 42.3656, lon: -71.0096 },
    elevationFt: 20,
    runways: [
      { id: "04L/22R", headingDeg: 34, lengthFt: 7861, mode: "mixed", surfaceFriction: "dry" },
      { id: "04R/22L", headingDeg: 34, lengthFt: 10081, mode: "mixed", surfaceFriction: "dry" },
      { id: "09/27", headingDeg: 90, lengthFt: 7000, mode: "mixed", surfaceFriction: "dry" },
      { id: "14/32", headingDeg: 140, lengthFt: 5000, mode: "mixed", surfaceFriction: "dry" },
      { id: "15R/33L", headingDeg: 149, lengthFt: 10005, mode: "mixed", surfaceFriction: "dry" },
      { id: "15L/33R", headingDeg: 149, lengthFt: 2557, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: generateGates([
      { name: "A-", size: "heavy", count: 6 },
      { name: "B-", size: "medium", count: 6 },
      { name: "C-", size: "heavy", count: 6 },
      { name: "E-", size: "super", count: 6 },
    ]),
  },
  KMIA: {
    icao: "KMIA",
    iata: "MIA",
    name: "Miami Intl",
    city: "Miami, FL",
    arp: { lat: 25.7959, lon: -80.287 },
    elevationFt: 8,
    runways: [
      { id: "08L/26R", headingDeg: 95, lengthFt: 8600, mode: "mixed", surfaceFriction: "dry" },
      { id: "08R/26L", headingDeg: 95, lengthFt: 10506, mode: "mixed", surfaceFriction: "dry" },
      { id: "09/27", headingDeg: 95, lengthFt: 13016, mode: "mixed", surfaceFriction: "dry" },
      { id: "12/30", headingDeg: 127, lengthFt: 9355, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: generateGates([
      { name: "D-", size: "heavy", count: 8 },
      { name: "E-", size: "super", count: 6 },
      { name: "F-", size: "heavy", count: 6 },
      { name: "H-", size: "super", count: 6 },
      { name: "J-", size: "super", count: 6 },
    ]),
  },
  KDCA: {
    icao: "KDCA",
    iata: "DCA",
    name: "Ronald Reagan Washington National Airport",
    city: "Washington",
    arp: { lat: 38.8521, lon: -77.0377 },
    elevationFt: 15,
    runways: [
      { id: "01/19", headingDeg: 6, lengthFt: 7169, mode: "mixed", surfaceFriction: "dry" },
      { id: "04/22", headingDeg: 36, lengthFt: 5000, mode: "mixed", surfaceFriction: "dry" },
      { id: "15/33", headingDeg: 153, lengthFt: 5204, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KEWR: {
    icao: "KEWR",
    iata: "EWR",
    name: "Newark Liberty International Airport",
    city: "Newark",
    arp: { lat: 40.6894, lon: -74.1705 },
    elevationFt: 18,
    runways: [
      { id: "04L/22R", headingDeg: 38, lengthFt: 11000, mode: "mixed", surfaceFriction: "dry" },
      { id: "04R/22L", headingDeg: 38, lengthFt: 9999, mode: "mixed", surfaceFriction: "dry" },
      { id: "11/29", headingDeg: 107, lengthFt: 6725, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KMEM: {
    icao: "KMEM",
    iata: "MEM",
    name: "Frederick W. Smith International Airport",
    city: "Memphis",
    arp: { lat: 35.0438, lon: -89.9763 },
    elevationFt: 341,
    runways: [
      { id: "09/27", headingDeg: 94, lengthFt: 8946, mode: "mixed", surfaceFriction: "dry" },
      { id: "18C/36C", headingDeg: 181, lengthFt: 11120, mode: "mixed", surfaceFriction: "dry" },
      { id: "18L/36R", headingDeg: 181, lengthFt: 9000, mode: "mixed", surfaceFriction: "dry" },
      { id: "18R/36L", headingDeg: 181, lengthFt: 9320, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KSDF: {
    icao: "KSDF",
    iata: "SDF",
    name: "Louisville Muhammad Ali International Airport",
    city: "Louisville",
    arp: { lat: 38.1706, lon: -85.7351 },
    elevationFt: 501,
    runways: [
      { id: "11/29", headingDeg: 116, lengthFt: 7251, mode: "mixed", surfaceFriction: "dry" },
      { id: "17L/35R", headingDeg: 170, lengthFt: 8578, mode: "mixed", surfaceFriction: "dry" },
      { id: "17R/35L", headingDeg: 171, lengthFt: 11887, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KPDX: {
    icao: "KPDX",
    iata: "PDX",
    name: "Portland International Airport",
    city: "Portland",
    arp: { lat: 45.5887, lon: -122.598 },
    elevationFt: 31,
    runways: [
      { id: "03/21", headingDeg: 30, lengthFt: 6000, mode: "mixed", surfaceFriction: "dry" },
      { id: "10L/28R", headingDeg: 105, lengthFt: 9825, mode: "mixed", surfaceFriction: "dry" },
      { id: "10R/28L", headingDeg: 105, lengthFt: 11000, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KSAN: {
    icao: "KSAN",
    iata: "SAN",
    name: "San Diego International Airport",
    city: "San Diego",
    arp: { lat: 32.7336, lon: -117.19 },
    elevationFt: 17,
    runways: [
      { id: "09/27", headingDeg: 95, lengthFt: 9401, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KCLE: {
    icao: "KCLE",
    iata: "CLE",
    name: "Cleveland Hopkins International Airport",
    city: "Cleveland",
    arp: { lat: 41.4117, lon: -81.8498 },
    elevationFt: 791,
    runways: [
      { id: "06L/24R", headingDeg: 58, lengthFt: 9000, mode: "mixed", surfaceFriction: "dry" },
      { id: "06R/24L", headingDeg: 58, lengthFt: 9953, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KLGA: {
    icao: "KLGA",
    iata: "LGA",
    name: "LaGuardia Airport",
    city: "New York",
    arp: { lat: 40.7772, lon: -73.8726 },
    elevationFt: 21,
    runways: [
      { id: "04/22", headingDeg: 45, lengthFt: 7002, mode: "mixed", surfaceFriction: "dry" },
      { id: "13/31", headingDeg: 135, lengthFt: 7002, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KDTO: {
    icao: "KDTO",
    iata: "DTO",
    name: "Denton Enterprise",
    city: "Denton, TX",
    arp: { lat: 33.202, lon: -97.1991 },
    elevationFt: 643,
    runways: [
      { id: "18L/36R", headingDeg: 178, lengthFt: 7002, mode: "mixed", surfaceFriction: "dry" },
      { id: "18R/36L", headingDeg: 178, lengthFt: 5003, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KOUN: {
    icao: "KOUN",
    iata: "OUN",
    name: "University of Oklahoma Westheimer",
    city: "Norman, OK",
    arp: { lat: 35.2456, lon: -97.4721 },
    elevationFt: 1182,
    runways: [
      { id: "03/21", headingDeg: 33, lengthFt: 4748, mode: "mixed", surfaceFriction: "dry" },
      { id: "18/36", headingDeg: 177, lengthFt: 5199, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KMQY: {
    icao: "KMQY",
    iata: "MQY",
    name: "Smyrna",
    city: "Smyrna, TN",
    arp: { lat: 36.009, lon: -86.5201 },
    elevationFt: 543,
    runways: [
      { id: "01/19", headingDeg: 9, lengthFt: 5546, mode: "mixed", surfaceFriction: "dry" },
      { id: "14/32", headingDeg: 144, lengthFt: 8038, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KASH: {
    icao: "KASH",
    iata: "ASH",
    name: "Boire Field",
    city: "Nashua, NH",
    arp: { lat: 42.7824, lon: -71.5141 },
    elevationFt: 200,
    runways: [
      { id: "14/32", headingDeg: 137, lengthFt: 6000, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KJQF: {
    icao: "KJQF",
    iata: "JQF",
    name: "Concord-Padgett Regional",
    city: "Concord, NC",
    arp: { lat: 35.3878, lon: -80.7091 },
    elevationFt: 704,
    runways: [
      { id: "02/20", headingDeg: 19, lengthFt: 7402, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KBZN: {
    icao: "KBZN",
    iata: "BZN",
    name: "Bozeman Yellowstone Intl",
    city: "Bozeman, MT",
    arp: { lat: 45.7772, lon: -111.1503 },
    elevationFt: 4473,
    runways: [
      { id: "03/21", headingDeg: 34, lengthFt: 2650, mode: "mixed", surfaceFriction: "dry" },
      { id: "11/29", headingDeg: 125, lengthFt: 5050, mode: "mixed", surfaceFriction: "dry" },
      { id: "12/30", headingDeg: 125, lengthFt: 8994, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KSWO: {
    icao: "KSWO",
    iata: "SWO",
    name: "Stillwater Regional",
    city: "Stillwater, OK",
    arp: { lat: 36.1614, lon: -97.0859 },
    elevationFt: 1000,
    runways: [
      { id: "04/22", headingDeg: 42, lengthFt: 5002, mode: "mixed", surfaceFriction: "dry" },
      { id: "17/35", headingDeg: 177, lengthFt: 7401, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KFDK: {
    icao: "KFDK",
    iata: "FDK",
    name: "Frederick Municipal",
    city: "Frederick, MD",
    arp: { lat: 39.417, lon: -77.3747 },
    elevationFt: 309,
    runways: [
      { id: "05/23", headingDeg: 51, lengthFt: 5819, mode: "mixed", surfaceFriction: "dry" },
      { id: "12/30", headingDeg: 127, lengthFt: 3599, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KSQL: {
    icao: "KSQL",
    iata: "SQL",
    name: "San Carlos",
    city: "San Carlos, CA",
    arp: { lat: 37.5119, lon: -122.2495 },
    elevationFt: 6,
    runways: [
      { id: "12/30", headingDeg: 125, lengthFt: 2621, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KCHD: {
    icao: "KCHD",
    iata: "CHD",
    name: "Chandler Municipal",
    city: "Chandler, AZ",
    arp: { lat: 33.2691, lon: -111.8111 },
    elevationFt: 1243,
    runways: [
      { id: "04L/22R", headingDeg: 40, lengthFt: 4401, mode: "mixed", surfaceFriction: "dry" },
      { id: "04R/22L", headingDeg: 40, lengthFt: 4870, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KGEU: {
    icao: "KGEU",
    iata: "GEU",
    name: "Glendale Regional",
    city: "Glendale, AZ",
    arp: { lat: 33.5269, lon: -112.2951 },
    elevationFt: 1071,
    runways: [
      { id: "01/19", headingDeg: 16, lengthFt: 7150, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KTTA: {
    icao: "KTTA",
    iata: "TTA",
    name: "Raleigh Executive Jetport at Sanford-Lee County",
    city: "Sanford, NC",
    arp: { lat: 35.5824, lon: -79.1013 },
    elevationFt: 247,
    runways: [
      { id: "03/21", headingDeg: 30, lengthFt: 6501, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KMBT: {
    icao: "KMBT",
    iata: "MBT",
    name: "Murfreesboro Municipal",
    city: "Murfreesboro, TN",
    arp: { lat: 35.8787, lon: -86.3775 },
    elevationFt: 614,
    runways: [
      { id: "18/36", headingDeg: 187, lengthFt: 4750, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KEZM: {
    icao: "KEZM",
    iata: "EZM",
    name: "Heart of Georgia Regional",
    city: "Eastman, GA",
    arp: { lat: 32.2164, lon: -83.1287 },
    elevationFt: 303,
    runways: [
      { id: "02/20", headingDeg: 22, lengthFt: 6506, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KMKT: {
    icao: "KMKT",
    iata: "MKT",
    name: "Mankato Regional",
    city: "Mankato, MN",
    arp: { lat: 44.2228, lon: -93.9193 },
    elevationFt: 1021,
    runways: [
      { id: "04/22", headingDeg: 47, lengthFt: 4000, mode: "mixed", surfaceFriction: "dry" },
      { id: "15/33", headingDeg: 154, lengthFt: 6600, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KLGU: {
    icao: "KLGU",
    iata: "LGU",
    name: "Logan-Cache",
    city: "Logan, UT",
    arp: { lat: 41.7918, lon: -111.8516 },
    elevationFt: 4457,
    runways: [
      { id: "10/28", headingDeg: 112, lengthFt: 4075, mode: "mixed", surfaceFriction: "dry" },
      { id: "17/35", headingDeg: 172, lengthFt: 9020, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KDUA: {
    icao: "KDUA",
    iata: "DUA",
    name: "Durant Regional/Eaker Field",
    city: "Durant, OK",
    arp: { lat: 33.9397, lon: -96.3951 },
    elevationFt: 699,
    runways: [
      { id: "17/35", headingDeg: 178, lengthFt: 6800, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KRCM: {
    icao: "KRCM",
    iata: "RCM",
    name: "Skyhaven",
    city: "Warrensburg, MO",
    arp: { lat: 38.7842, lon: -93.8029 },
    elevationFt: 798,
    runways: [
      { id: "01/19", headingDeg: 8, lengthFt: 4206, mode: "mixed", surfaceFriction: "dry" },
      { id: "14/32", headingDeg: 137, lengthFt: 2801, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KAWO: {
    icao: "KAWO",
    iata: "AWO",
    name: "Arlington Municipal",
    city: "Arlington, WA",
    arp: { lat: 48.1608, lon: -122.159 },
    elevationFt: 142,
    runways: [
      { id: "11/29", headingDeg: 112, lengthFt: 3498, mode: "mixed", surfaceFriction: "dry" },
      { id: "16/34", headingDeg: 164, lengthFt: 5332, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  KEUL: {
    icao: "KEUL",
    iata: "EUL",
    name: "Caldwell Executive",
    city: "Caldwell, ID",
    arp: { lat: 43.6418, lon: -116.6358 },
    elevationFt: 2431,
    runways: [
      { id: "12/30", headingDeg: 122, lengthFt: 5500, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: [],
  },
  OMDB: {
    icao: "OMDB",
    iata: "DXB",
    name: "Dubai International",
    city: "Dubai, UAE",
    arp: { lat: 25.2528, lon: 55.3644 },
    elevationFt: 62,
    runways: [
      { id: "12L/30R", headingDeg: 119, lengthFt: 13287, mode: "mixed", surfaceFriction: "dry" },
      { id: "12R/30L", headingDeg: 119, lengthFt: 13123, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: generateGates([
      { name: "A-", size: "super", count: 8 },
      { name: "B-", size: "super", count: 8 },
      { name: "C-", size: "heavy", count: 8 },
      { name: "D-", size: "super", count: 6 },
    ]),
  },
  EGLL: {
    icao: "EGLL",
    iata: "LHR",
    name: "London Heathrow",
    city: "London, UK",
    arp: { lat: 51.4706, lon: -0.4619 },
    elevationFt: 83,
    runways: [
      { id: "09L/27R", headingDeg: 89, lengthFt: 12798, mode: "mixed", surfaceFriction: "dry" },
      { id: "09R/27L", headingDeg: 89, lengthFt: 12001, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: generateGates([
      { name: "T2-", size: "super", count: 6 },
      { name: "T3-", size: "super", count: 6 },
      { name: "T4-", size: "heavy", count: 6 },
      { name: "T5-", size: "super", count: 8 },
    ]),
  },
  LPPR: {
    icao: "LPPR",
    iata: "OPO",
    name: "Francisco Sá Carneiro",
    city: "Porto, Portugal",
    arp: { lat: 41.23556, lon: -8.67806 },
    elevationFt: 228,
    runways: [
      { id: "17/35", headingDeg: 170, lengthFt: 11483, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: generateGates([
      { name: "A-", size: "heavy", count: 8 },
      { name: "B-", size: "super", count: 4 },
    ]),
  },
  LPPT: {
    icao: "LPPT",
    iata: "LIS",
    name: "Humberto Delgado",
    city: "Lisbon, Portugal",
    arp: { lat: 38.7813, lon: -9.1359 },
    elevationFt: 374,
    runways: [
      { id: "02/20", headingDeg: 24, lengthFt: 12484, mode: "mixed", surfaceFriction: "dry" },
      { id: "17/35", headingDeg: 169, lengthFt: 7874, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: generateGates([
      { name: "T1-", size: "heavy", count: 8 },
      { name: "T2-", size: "super", count: 6 },
    ]),
  },
  EPWA: {
    icao: "EPWA",
    iata: "WAW",
    name: "Warsaw Chopin",
    city: "Warsaw, Poland",
    arp: { lat: 52.1657, lon: 20.9671 },
    elevationFt: 362,
    runways: [
      { id: "11/29", headingDeg: 108, lengthFt: 9186, mode: "mixed", surfaceFriction: "dry" },
      { id: "15/33", headingDeg: 145, lengthFt: 12106, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: generateGates([
      { name: "T1-", size: "heavy", count: 10 },
      { name: "T1R-", size: "medium", count: 8 },
    ]),
  },
  EPKK: {
    icao: "EPKK",
    iata: "KRK",
    name: "Kraków–Balice (John Paul II)",
    city: "Kraków, Poland",
    arp: { lat: 50.0777, lon: 19.7848 },
    elevationFt: 791,
    runways: [
      { id: "07/25", headingDeg: 72, lengthFt: 8366, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: generateGates([
      { name: "T1-", size: "heavy", count: 6 },
      { name: "T1R-", size: "medium", count: 6 },
    ]),
  },
  EPPO: {
    icao: "EPPO",
    iata: "POZ",
    name: "Poznań–Ławica",
    city: "Poznań, Poland",
    arp: { lat: 52.421, lon: 16.8263 },
    elevationFt: 308,
    runways: [
      { id: "10/28", headingDeg: 101, lengthFt: 8215, mode: "mixed", surfaceFriction: "dry" },
    ],
    gates: generateGates([{ name: "T1-", size: "medium", count: 8 }]),
  },
};

export const lookupAirport = (code: string): Airport | undefined => {
  const upper = code.toUpperCase();
  return AIRPORTS[upper] ?? Object.values(AIRPORTS).find((a) => a.iata === upper);
};

export const KJFK = AIRPORTS.KJFK;

export const listAirports = (): Airport[] => Object.values(AIRPORTS);

const NM_PER_DEG_LAT = 60;

export const latLonToLocalNm = (
  lat: number,
  lon: number,
  arp: { lat: number; lon: number },
): { x: number; y: number } => {
  const dLat = lat - arp.lat;
  const dLon = lon - arp.lon;
  const y = -dLat * NM_PER_DEG_LAT;
  const x = dLon * NM_PER_DEG_LAT * Math.cos((arp.lat * Math.PI) / 180);
  return { x, y };
};

export const distanceNm = (
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number => {
  const { x, y } = latLonToLocalNm(a.lat, a.lon, b);
  return Math.sqrt(x * x + y * y);
};
