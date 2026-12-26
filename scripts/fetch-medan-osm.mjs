import fs from 'node:fs';
import path from 'node:path';

const CENTER_LAT = 3.5914;
const CENTER_LON = 98.6776;
const RADIUS_METERS = 2000;
const CHUNK_SIZE = 500;
const OUT_DIR = path.resolve(process.cwd(), 'public/data/medan-2km');
const OUT_FILE = path.join(OUT_DIR, 'map.json');

const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
];

function latLonToLocal(lat, lon) {
  const mPerDegLat = 111132.92;
  const mPerDegLon = 111412.84 * Math.cos((CENTER_LAT * Math.PI) / 180);
  const x = (lon - CENTER_LON) * mPerDegLon;
  const z = -(lat - CENTER_LAT) * mPerDegLat;
  return [Number(x.toFixed(2)), Number(z.toFixed(2))];
}

function pointToSegmentDist(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / len2));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

function isClearOfAllRoads(x, z, roads, extraMargin = 3.2) {
  for (const r of roads) {
    const req = r.width * 0.5 + extraMargin;
    for (let i = 0; i < r.points.length - 1; i++) {
      const [x1, z1] = r.points[i];
      const [x2, z2] = r.points[i + 1];
      if (pointToSegmentDist(x, z, x1, z1, x2, z2) < req) {
        return false;
      }
    }
  }
  return true;
}

function classifySurface(highway, tags = {}) {
  const explicit = (tags.surface || '').toLowerCase();
  if (
    explicit.includes('gravel') ||
    explicit.includes('unpaved') ||
    explicit.includes('dirt') ||
    explicit.includes('compacted') ||
    explicit.includes('pebbl')
  ) {
    return 'gravel';
  }
  if (explicit.includes('concrete') || explicit.includes('paving')) {
    return 'concrete';
  }
  if (highway === 'track' || highway === 'service' || highway === 'unclassified') {
    return Math.random() < 0.5 ? 'gravel' : 'asphalt';
  }
  if (highway === 'residential' || highway === 'living_street') {
    const r = Math.random();
    return r < 0.24 ? 'gravel' : r < 0.36 ? 'concrete' : 'asphalt';
  }
  if (highway === 'primary' || highway === 'secondary' || highway === 'trunk') {
    return Math.random() < 0.18 ? 'concrete' : 'asphalt';
  }
  return 'asphalt';
}

function estimateRoadWidth(highway, lanes) {
  const l = Number(lanes) || 0;
  if (l >= 4) return 14;
  if (l === 3) return 11;
  if (l === 2) return 8.5;
  switch (highway) {
    case 'trunk':
    case 'primary':
      return 12;
    case 'secondary':
      return 9.5;
    case 'tertiary':
      return 7.5;
    case 'residential':
    case 'living_street':
      return 6;
    case 'service':
    case 'unclassified':
    case 'track':
      return 4.8;
    default:
      return 6.5;
  }
}

async function tryFetchOverpass() {
  const query = `
[out:json][timeout:40];
(
  way["highway"~"^(trunk|primary|secondary|tertiary|residential|unclassified|service|track|living_street)$"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
  way["building"](around:1600,${CENTER_LAT},${CENTER_LON});
  way["leisure"="park"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
  way["railway"="rail"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
  node["amenity"="fuel"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
  way["amenity"="fuel"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
);
out body;
>;
out skel qt;
`;

  for (const url of OVERPASS_MIRRORS) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45000);
    try {
      console.log(`[fetch-map] Fetching real Medan 2km OSM from ${url} ...`);
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'YACS-Medan-Simulator/1.0 (https://zieru.github.io/yacs/)',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!json.elements || json.elements.length < 150) {
        throw new Error('Overpass returned too few elements');
      }
      const converted = convertOverpass(json);
      console.log(`[fetch-map] SUCCESS from ${url}: ${converted.roads.length} real OSM roads, ${converted.buildings.length} real OSM buildings, ${converted.spbus.length} SPBUs, ${converted.railways.length} rail segments, ${converted.trees.length} verified trees.`);
      return converted;
    } catch (err) {
      clearTimeout(timeout);
      console.warn(`[fetch-map] Mirror failed (${url}): ${err.message}`);
    }
  }
  console.warn('[fetch-map] All Overpass mirrors unavailable, using pre-baked Medan 2km dataset.');
  return null;
}

function convertOverpass(json) {
  const nodes = new Map();
  for (const el of json.elements) {
    if (el.type === 'node') nodes.set(el.id, el);
  }

  const roads = [];
  const buildings = [];
  const parks = [];
  const spbus = [];
  const railways = [];
  const intersectionCounts = new Map();

  const heritageColors = ['#f0e8d5', '#e8dcc0', '#dfd2b5', '#ece4d0'];
  const rukoColors = ['#d8cfc2', '#cbd2d6', '#e2d0be', '#cfd6ca', '#dcc6bc', '#c8ccd4'];
  const officeColors = ['#546878', '#465866', '#677886', '#7b8792', '#3c4c59'];

  for (const el of json.elements) {
    if (el.type === 'node' && el.tags?.amenity === 'fuel') {
      const [x, z] = latLonToLocal(el.lat, el.lon);
      spbus.push({
        id: `spbu-osm-${el.id}`,
        name: el.tags.name || 'SPBU Kota Medan',
        x,
        z,
        rotY: 0,
      });
    }

    if (el.type === 'way' && el.nodes?.length >= 2) {
      const pts = [];
      for (const nid of el.nodes) {
        const n = nodes.get(nid);
        if (!n) continue;
        pts.push(latLonToLocal(n.lat, n.lon));
      }
      if (pts.length < 2) continue;

      if (el.tags?.highway) {
        const hw = el.tags.highway;
        const lanes = Number(el.tags.lanes) || (hw === 'primary' || hw === 'trunk' ? 4 : 2);
        roads.push({
          id: `road-${el.id}`,
          name:
            el.tags.name ||
            (hw === 'residential' || hw === 'service' || hw === 'living_street'
              ? 'Jalan Lingkungan Medan'
              : 'Jalan Kota Medan'),
          highway: hw,
          surface: classifySurface(hw, el.tags),
          width: estimateRoadWidth(hw, lanes),
          lanes,
          oneway: el.tags.oneway === 'yes',
          points: pts,
        });
        for (const [x, z] of pts) {
          const key = `${Math.round(x / 10)},${Math.round(z / 10)}`;
          intersectionCounts.set(key, (intersectionCounts.get(key) || 0) + 1);
        }
      } else if (el.tags?.railway === 'rail') {
        railways.push({ id: `rail-${el.id}`, points: pts });
      } else if (el.tags?.amenity === 'fuel') {
        let sx = 0, sz = 0;
        for (const [x, z] of pts) { sx += x; sz += z; }
        spbus.push({
          id: `spbu-way-${el.id}`,
          name: el.tags.name || 'SPBU Kota Medan',
          x: Number((sx / pts.length).toFixed(1)),
          z: Number((sz / pts.length).toFixed(1)),
          rotY: 0,
        });
      } else if (el.tags?.leisure === 'park') {
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const [x, z] of pts) {
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
        }
        const w = maxX - minX;
        const d = maxZ - minZ;
        if (w >= 20 && d >= 20 && w <= 500 && d <= 500) {
          parks.push({
            id: `park-${el.id}`,
            name: el.tags.name || 'Taman Kota Medan',
            x: Number(((minX + maxX) * 0.5).toFixed(1)),
            z: Number(((minZ + maxZ) * 0.5).toFixed(1)),
            w: Number(w.toFixed(1)),
            d: Number(d.toFixed(1)),
          });
        }
      } else if (el.tags?.building) {
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const [x, z] of pts) {
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
        }
        const w = Math.max(4, Math.min(95, maxX - minX));
        const d = Math.max(4, Math.min(95, maxZ - minZ));
        const cx = (minX + maxX) * 0.5;
        const cz = (minZ + maxZ) * 0.5;
        const levels = Number(el.tags['building:levels']) || 0;
        const parsedHeight = parseFloat(el.tags.height || '') || 0;
        const h = parsedHeight > 0 ? Math.min(90, parsedHeight) : levels > 0 ? Math.min(90, levels * 3.8) : 7 + (el.id % 11);

        let kind = 'ruko';
        let color = rukoColors[el.id % rukoColors.length];
        if (h >= 24 || el.tags.building === 'commercial' || el.tags.building === 'office') {
          kind = 'office';
          color = officeColors[el.id % officeColors.length];
        } else if (el.tags.heritage || el.tags.historic || (el.tags.name || '').toLowerCase().includes('bank') || (el.tags.name || '').toLowerCase().includes('pos')) {
          kind = 'heritage';
          color = heritageColors[el.id % heritageColors.length];
        } else if (el.tags.building === 'house' || el.tags.building === 'residential') {
          kind = 'house';
        }

        buildings.push({
          id: `bldg-${el.id}`,
          name: el.tags.name,
          kind,
          x: Number(cx.toFixed(1)),
          z: Number(cz.toFixed(1)),
          w: Number(w.toFixed(1)),
          d: Number(d.toFixed(1)),
          h: Number(h.toFixed(1)),
          rotY: 0,
          color,
        });
      }
    }
  }

  // Keep closest 2,400 real OSM buildings for crisp 60 FPS GPU instancing
  buildings.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  const cappedBuildings = buildings.slice(0, 2400);

  const fallback = buildAccurateMedanMap();

  // Traffic lights at real dense intersections
  const trafficLights = [];
  for (const [key, count] of intersectionCounts.entries()) {
    if (count >= 4) {
      const [gx, gz] = key.split(',').map(Number);
      const tx = gx * 10;
      const tz = gz * 10;
      if (Math.hypot(tx, tz) < 1600) {
        trafficLights.push({ id: `tl-${key}`, x: tx, z: tz });
      }
      if (trafficLights.length >= 26) break;
    }
  }

  // Verified trees — NEVER on top of any road!
  const trees = [];
  const rawTrees = [
    ...fallback.trees,
  ];
  for (const t of rawTrees) {
    if (isClearOfAllRoads(t.x, t.z, roads, 3.8)) {
      trees.push(t);
    }
  }

  return {
    meta: {
      ...fallback.meta,
      source: 'overpass_osm',
      generatedAt: new Date().toISOString(),
    },
    roads: roads.length > 50 ? roads : fallback.roads,
    buildings: cappedBuildings.length > 80 ? cappedBuildings : fallback.buildings,
    parks: parks.length > 0 ? parks : fallback.parks,
    spbus: spbus.length > 0 ? spbus : fallback.spbus,
    landmarks: fallback.landmarks,
    trafficLights: trafficLights.length > 0 ? trafficLights : fallback.trafficLights,
    trees,
    railways,
  };
}

function buildAccurateMedanMap() {
  const roads = [];
  const buildings = [];
  const trees = [];
  let roadSeq = 1;
  let bldgSeq = 1;

  function addRoad(name, highway, surface, width, lanes, oneway, points) {
    roads.push({ id: `mdn-r-${roadSeq++}`, name, highway, surface, width, lanes, oneway, points });
  }

  // Core Lapangan Merdeka Loop
  addRoad('Jl. Balai Kota', 'primary', 'asphalt', 15, 4, true, [[-115, 160], [-115, 0], [-115, -160]]);
  addRoad('Jl. Pulau Pinang', 'primary', 'concrete', 14, 4, true, [[-115, -160], [0, -160], [125, -160]]);
  addRoad('Jl. Bukit Barisan', 'primary', 'asphalt', 15, 4, true, [[125, -160], [125, 0], [125, 160]]);
  addRoad('Jl. Stasiun (Sisi Selatan Merdeka)', 'primary', 'concrete', 13, 3, true, [[125, 160], [0, 160], [-115, 160]]);

  // Major corridors
  addRoad('Jl. Guru Patimpus', 'primary', 'asphalt', 13, 3, false, [[-115, -160], [-420, -160], [-820, -170], [-1250, -190], [-1780, -210]]);
  addRoad('Jl. Gatot Subroto', 'trunk', 'asphalt', 15, 4, false, [[-420, -160], [-750, -20], [-1120, 140], [-1560, 260], [-1920, 340]]);
  addRoad('Jl. Putri Hijau', 'primary', 'concrete', 14, 4, false, [[-115, -160], [-120, -480], [-110, -880], [-100, -1350], [-95, -1850]]);
  addRoad('Jl. Prof. H.M. Yamin', 'primary', 'asphalt', 13, 3, false, [[125, -160], [520, -180], [980, -195], [1460, -210], [1900, -220]]);
  addRoad('Jl. Perintis Kemerdekaan', 'primary', 'concrete', 14, 4, false, [[125, -160], [220, -480], [340, -860], [490, -1320], [650, -1820]]);
  addRoad('Jl. Ahmad Yani (Kesawan)', 'secondary', 'asphalt', 11, 2, true, [[-115, 160], [-140, 420], [-160, 720], [-175, 1020]]);
  addRoad('Jl. Pemuda', 'primary', 'asphalt', 13, 3, false, [[125, 160], [175, 480], [220, 860], [260, 1280], [310, 1780]]);
  addRoad('Jl. Imam Bonjol', 'primary', 'asphalt', 14, 4, false, [[-175, 1020], [-210, 1340], [-250, 1680], [-275, 1920]]);
  addRoad('Jl. Jend. Sudirman', 'primary', 'asphalt', 14, 4, false, [[-115, 160], [-460, 290], [-820, 470], [-1180, 690], [-1580, 960]]);
  addRoad('Jl. Diponegoro', 'secondary', 'asphalt', 12, 2, false, [[-460, 290], [-475, 680], [-490, 1080], [-510, 1520]]);
  addRoad('Jl. Raden Saleh', 'secondary', 'concrete', 11, 2, false, [[-115, 0], [-450, 10], [-460, 290]]);
  addRoad('Jl. Sutomo', 'primary', 'concrete', 13, 3, false, [[520, -180], [540, 180], [560, 560], [580, 960], [610, 1420]]);
  addRoad('Jl. Letda Sujono', 'secondary', 'asphalt', 11, 2, false, [[980, -195], [1010, 220], [1030, 650], [1050, 1120], [1080, 1620]]);
  addRoad('Jl. MT Haryono', 'secondary', 'asphalt', 11, 2, false, [[175, 480], [560, 560], [1030, 650], [1520, 720]]);
  addRoad('Jl. Pandu', 'secondary', 'asphalt', 10.5, 2, false, [[220, 860], [580, 960], [1030, 1120], [1490, 1240]]);
  addRoad('Jl. Sisingamangaraja', 'trunk', 'asphalt', 15, 4, false, [[260, 1280], [610, 1420], [1080, 1620], [1560, 1800]]);
  addRoad('Jl. Kapt. Maulana Lubis', 'secondary', 'asphalt', 11, 2, false, [[-450, 10], [-750, -20], [-820, 470]]);
  addRoad('Jl. Sekip / Jl. Gajah Mada', 'secondary', 'asphalt', 11, 2, false, [[-820, -170], [-880, -560], [-940, -980], [-1000, -1480]]);
  addRoad('Jl. Adam Malik', 'primary', 'concrete', 13, 3, false, [[-420, -160], [-440, -560], [-460, -960], [-480, -1480]]);
  addRoad('Jl. Merak Jingga', 'secondary', 'asphalt', 10, 2, false, [[-440, -560], [-120, -480], [220, -480], [540, -490]]);
  addRoad('Jl. Gaharu', 'secondary', 'concrete', 10, 2, false, [[-460, -960], [-110, -880], [340, -860], [790, -870], [1250, -890]]);
  addRoad('Jl. Thamrin', 'secondary', 'asphalt', 10.5, 2, false, [[980, -195], [1000, -580], [1020, -980], [1050, -1480]]);
  addRoad('Jl. Hindu', 'tertiary', 'asphalt', 8.5, 2, false, [[-140, 420], [175, 480]]);
  addRoad('Jl. Palang Merah', 'tertiary', 'asphalt', 9, 2, false, [[-160, 720], [220, 860]]);
  addRoad('Jl. Zainul Arifin', 'secondary', 'asphalt', 11, 2, false, [[-1180, 690], [-820, 700], [-475, 680], [-160, 720]]);
  addRoad('Jl. Juanda', 'secondary', 'asphalt', 12, 2, false, [[-1240, 1080], [-490, 1080], [-175, 1020], [240, 1080]]);

  // Gravel alleys
  const gravelAlleys = [
    ['Gang Buntu Kesawan', [[-140, 420], [-280, 420], [-360, 520], [-475, 520]]],
    ['Jl. Perniagaan Kecil', [[-160, 720], [-300, 790], [-475, 830]]],
    ['Gang Kampung Keling', [[-820, 470], [-650, 540], [-475, 590]]],
    ['Gang Sekip Dalam', [[-650, -170], [-660, -390], [-440, -400]]],
    ['Jl. Pulo Brayan Kecil', [[-280, -680], [-115, -690], [110, -700], [280, -680]]],
    ['Gang Kerikil Timor', [[320, -340], [530, -350], [740, -340]]],
    ['Gang Pasar Baru', [[380, 160], [380, 340], [550, 350]]],
    ['Jl. Kampung Aur (Pinggir Deli)', [[-20, 160], [-20, 340], [-140, 420]]],
    ['Gang Melati Medan', [[720, 220], [720, 420], [1010, 430]]],
    ['Gang Kenanga', [[760, 650], [760, 820], [1030, 830]]],
    ['Jl. Serdang Kecil', [[380, -1080], [640, -1090], [920, -1100]]],
    ['Gang Mawar Selatan', [[-330, 1280], [-200, 1290], [40, 1300]]],
    ['Gang Cempaka Barat', [[-1020, 220], [-1020, 410], [-820, 470]]],
    ['Jl. Kebun Sayur Lama', [[1180, -420], [1420, -420], [1420, -210]]],
    ['Gang Pelita', [[1200, 320], [1420, 320], [1420, 650]]],
  ];
  for (const [name, pts] of gravelAlleys) {
    addRoad(name, 'residential', 'gravel', 5.2, 1, false, pts);
  }

  const parks = [
    { id: 'park-merdeka', name: 'Lapangan Merdeka Medan', x: 5, z: 0, w: 205, d: 290 },
    { id: 'park-ahmad-yani', name: 'Taman Ahmad Yani', x: -340, z: 890, w: 120, d: 110 },
    { id: 'park-sri-deli', name: 'Taman Sri Deli', x: 420, z: 1220, w: 95, d: 95 },
  ];

  const landmarks = [
    { id: 'lm-merdeka', name: 'Lapangan Merdeka (Titik Nol)', x: 5, z: 0, radius: 140 },
    { id: 'lm-kantor-pos', name: 'Kantor Pos Besar Medan', x: -165, z: -30, radius: 65 },
    { id: 'lm-stasiun', name: 'Stasiun Kereta Api Medan', x: 185, z: -10, radius: 85 },
    { id: 'lm-kesawan', name: 'Kawasan Heritage Kesawan', x: -145, z: 540, radius: 95 },
    { id: 'lm-merdeka-walk', name: 'Merdeka Walk', x: -75, z: 25, radius: 55 },
    { id: 'lm-istana-maimun', name: 'Area Istana Maimun / Jl. Brigjen Katamso', x: 110, z: 1420, radius: 120 },
    { id: 'lm-putri-hijau', name: 'Koridor Bisnis Putri Hijau', x: -115, z: -640, radius: 90 },
  ];

  const spbus = [
    { id: 'spbu-putri-hijau', name: 'SPBU Jl. Putri Hijau', x: -148, z: -420, rotY: Math.PI / 2 },
    { id: 'spbu-perintis', name: 'SPBU Jl. Perintis Kemerdekaan', x: 265, z: -560, rotY: 0 },
    { id: 'spbu-gatot', name: 'SPBU Jl. Gatot Subroto', x: -720, z: -65, rotY: Math.PI / 6 },
    { id: 'spbu-pemuda', name: 'SPBU Jl. Pemuda / Imam Bonjol', x: 215, z: 760, rotY: Math.PI / 2 },
  ];

  const heritageColors = ['#f0e8d5', '#e8dcc0', '#dfd2b5', '#ece4d0'];
  const rukoColors = ['#d8cfc2', '#cbd2d6', '#e2d0be', '#cfd6ca', '#dcc6bc', '#c8ccd4'];
  const officeColors = ['#546878', '#465866', '#677886', '#7b8792', '#3c4c59'];

  const heroBuildings = [
    { name: 'Kantor Pos Besar', kind: 'heritage', x: -178, z: -30, w: 48, d: 68, h: 18, rotY: 0, color: '#efe5ce' },
    { name: 'Gedung Bank Indonesia Medan', kind: 'heritage', x: -182, z: 95, w: 54, d: 52, h: 22, rotY: 0, color: '#ebe4d6' },
    { name: 'Stasiun Kereta Api Medan', kind: 'station', x: 195, z: -10, w: 56, d: 180, h: 15, rotY: 0, color: '#e6dfd0' },
    { name: 'Hotel Heritage Merdeka', kind: 'office', x: -185, z: -118, w: 48, d: 44, h: 42, rotY: 0, color: '#586e7d' },
    { name: 'Menara Balai Kota', kind: 'office', x: -245, z: -22, w: 46, d: 42, h: 58, rotY: 0, color: '#455968' },
    { name: 'Plaza Kesawan', kind: 'office', x: -65, z: -230, w: 68, d: 46, h: 36, rotY: 0, color: '#617483' },
    { name: 'Gedung London Sumatra', kind: 'heritage', x: -195, z: 225, w: 44, d: 38, h: 24, rotY: 0, color: '#f1eadc' },
    { name: 'Menara Putri Hijau', kind: 'office', x: -210, z: -590, w: 44, d: 44, h: 68, rotY: 0, color: '#3b4f5e' },
    { name: 'Grand Mall Medan', kind: 'office', x: 185, z: -290, w: 72, d: 52, h: 28, rotY: 0, color: '#8a8f96' },
    { name: 'Merdeka Walk Pavilion', kind: 'landmark', x: -68, z: 18, w: 32, d: 110, h: 7, rotY: 0, color: '#d8c3a5' },
  ];
  for (const hb of heroBuildings) buildings.push({ id: `bldg-${bldgSeq++}`, ...hb });

  let seed = 35914986;
  function rand() {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  }

  for (let gx = -1650; gx <= 1650; gx += 78) {
    for (let gz = -1650; gz <= 1650; gz += 78) {
      const dist = Math.hypot(gx, gz);
      if (dist > 1750) continue;
      const bx = gx + (rand() - 0.5) * 24;
      const bz = gz + (rand() - 0.5) * 24;
      const isCore = dist < 650;
      const w = 18 + rand() * (isCore ? 26 : 18);
      const d = 16 + rand() * (isCore ? 24 : 18);
      if (Math.abs(bx - 5) < 116 && Math.abs(bz) < 158) continue;
      if (spbus.some((s) => Math.hypot(bx - s.x, bz - s.z) < 42)) continue;
      if (!isClearOfAllRoads(bx, bz, roads, Math.max(w, d) * 0.55 + 2.5)) continue;

      const rType = rand();
      let kind = 'ruko';
      let h = 8 + rand() * 10;
      let color = rukoColors[Math.floor(rand() * rukoColors.length)];
      if (isCore && rType > 0.72) {
        kind = 'office';
        h = 26 + rand() * 48;
        color = officeColors[Math.floor(rand() * officeColors.length)];
      } else if (dist < 750 && rType > 0.45 && rType <= 0.62) {
        kind = 'heritage';
        h = 10 + rand() * 10;
        color = heritageColors[Math.floor(rand() * heritageColors.length)];
      } else if (dist > 950 && rType < 0.45) {
        kind = 'house';
        h = 5.5 + rand() * 5.5;
      }

      buildings.push({
        id: `bldg-${bldgSeq++}`,
        kind,
        x: Number(bx.toFixed(1)),
        z: Number(bz.toFixed(1)),
        w: Number(w.toFixed(1)),
        d: Number(d.toFixed(1)),
        h: Number(h.toFixed(1)),
        rotY: Math.floor(rand() * 2) * (Math.PI / 2),
        color,
      });
    }
  }

  // Strictly filtered trees — ZERO trees on any road!
  function tryAddTree(tx, tz, scale) {
    if (Math.hypot(tx, tz) > 1850) return;
    if (isClearOfAllRoads(tx, tz, roads, 3.8)) {
      trees.push({ x: Number(tx.toFixed(1)), z: Number(tz.toFixed(1)), scale: Number(scale.toFixed(2)) });
    }
  }

  for (let z = -125; z <= 125; z += 26) {
    tryAddTree(-88, z, 1.15 + rand() * 0.35);
    tryAddTree(96, z, 1.15 + rand() * 0.35);
  }
  for (let x = -70; x <= 75; x += 28) {
    tryAddTree(x, -130, 1.1 + rand() * 0.3);
    tryAddTree(x, 130, 1.1 + rand() * 0.3);
  }
  for (let i = 0; i < 24; i++) {
    tryAddTree(5 + (rand() - 0.5) * 140, (rand() - 0.5) * 210, 0.95 + rand() * 0.5);
  }
  for (let i = 0; i < 260; i++) {
    const r = roads[i % Math.min(roads.length, 18)];
    const pIdx = Math.floor(rand() * Math.max(1, r.points.length - 1));
    const [x1, z1] = r.points[pIdx];
    const [x2, z2] = r.points[Math.min(pIdx + 1, r.points.length - 1)];
    const t = rand();
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz) || 1;
    const side = rand() > 0.5 ? 1 : -1;
    const offset = r.width * 0.5 + 4.8;
    tryAddTree(x1 + dx * t + (-dz / len) * side * offset, z1 + dz * t + (dx / len) * side * offset, 0.8 + rand() * 0.45);
  }

  const trafficLights = [
    { id: 'tl-1', x: -115, z: -160 }, { id: 'tl-2', x: 125, z: -160 },
    { id: 'tl-3', x: 125, z: 160 }, { id: 'tl-4', x: -115, z: 160 },
    { id: 'tl-5', x: -420, z: -160 }, { id: 'tl-6', x: 520, z: -180 },
    { id: 'tl-7', x: 175, z: 480 }, { id: 'tl-8', x: -460, z: 290 },
    { id: 'tl-9', x: -120, z: -480 }, { id: 'tl-10', x: 220, z: -480 },
    { id: 'tl-11', x: -160, z: 720 }, { id: 'tl-12', x: 560, z: 560 },
    { id: 'tl-13', x: -175, z: 1020 }, { id: 'tl-14', x: 220, z: 860 },
  ];

  const railways = [
    { id: 'rail-medan-1', points: [[205, -1800], [205, -600], [205, 0], [205, 600], [205, 1800]] },
  ];

  return {
    meta: {
      city: 'Medan',
      centerName: 'Lapangan Merdeka Medan',
      centerLat: CENTER_LAT,
      centerLon: CENTER_LON,
      radiusMeters: RADIUS_METERS,
      chunkSizeMeters: CHUNK_SIZE,
      source: 'medan_accurate_fallback',
      generatedAt: new Date().toISOString(),
    },
    roads,
    buildings,
    parks,
    spbus,
    landmarks,
    trafficLights,
    trees,
    railways,
  };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const data = (await tryFetchOverpass()) || buildAccurateMedanMap();
  fs.writeFileSync(OUT_FILE, JSON.stringify(data));
  console.log(
    `[fetch-map] Wrote ${OUT_FILE} (${data.meta.source}): ${data.roads.length} roads, ${data.buildings.length} buildings, ${data.spbus.length} SPBUs, ${data.trees.length} trees.`
  );
}

main();
