import * as THREE from 'three';
import { Part, LinkBelt } from './blueprint.js';
import {
  box,
  cyl,
  wheel,
  place,
  extrudeProfile,
  extrudePlan,
  bothSides,
  mirrorX,
  merge,
  beltHull,
  polylineSampler,
} from './geo.js';

/**
 * Panzerkampfwagen VI Ausf. E — "Tiger I", mid production (approx. Fgst. Nr. 250400,
 * summer 1943): steel road wheels, no Feifel air cleaners, single commander's cupola
 * with vision slits, 725 mm Gefechtsketten combat tracks.
 *
 * Every dimension below is a named parameter derived from published figures, so the
 * geometry stays editable: change a number, the whole drawing rebuilds.
 */
export const PARAMS = {
  // --- Hull envelope (spec: 6.316 m long, 3.705 m wide, 3.0 m tall, 470 mm clearance)
  hullFront: 3.16,
  hullRear: -3.16,
  tubWidth: 2.26, // hull tub, i.e. the span between the two tracks
  superWidth: 3.42, // sponsons overhang the tracks — the Tiger's signature
  floorY: 0.47,
  sponsonY: 1.03,
  roofY: 1.62,

  // --- Turret (spec: 1830 mm turret ring)
  turretZ: 0.3, // ring centre, forward of hull centre
  turretHeight: 0.86,
  turretHalfWidth: 1.15,
  turretFront: 1.05, // relative to ring centre
  turretRearArc: -0.35,

  // --- 8.8 cm KwK 36 L/56
  gunAxisY: 2.05,
  gunPivotZ: 0.95, // in turret space
  barrelLength: 3.03, // tube ahead of the mantlet; overall length with gun forward ≈ 8.45 m
  barrelRadius: 0.099,
  muzzleBrakeLength: 0.44,
  muzzleBrakeRadius: 0.152,

  // --- Running gear (Schachtellaufwerk: 8 torsion-bar axles, triple interleaved wheels)
  roadWheelRadius: 0.4,
  roadWheelWidth: 0.088,
  axleCount: 8,
  axleFrontZ: 2.05,
  axlePitch: 0.6,
  // Every axle carries an inboard wheel; the visible outer wheels alternate between
  // two planes so consecutive wheels overlap — the interleaved Tiger signature.
  wheelRows: { inboard: 1.26, outerNear: 1.74, outerFar: 1.6 },
  sprocket: { z: 2.66, y: 0.62, r: 0.42, width: 0.17, teeth: 18 },
  idler: { z: -2.72, y: 0.5, r: 0.32, width: 0.15 },

  // --- Tracks (spec: 725 mm wide, 130 mm link pitch, 96 links per side)
  trackCentre: 1.4925,
  trackWidth: 0.725,
  linkPitch: 0.138,
  linkThickness: 0.04,
  cleatDepth: 0.022,
};

/** Height of a road wheel axle: the wheel rides on the inner face of the pads. */
function rideHeight(P) {
  return P.roadWheelRadius + P.linkThickness + P.cleatDepth;
}

const A = {
  hull: 'hull',
  turret: 'turret',
  gun: 'gun',
  running: 'running',
  track: 'track',
  power: 'power',
};

/** Axle centre line for axle i, front to rear. */
function axleZ(P, i) {
  return P.axleFrontZ - i * P.axlePitch;
}

function roadWheelGeometry(P, inwards) {
  const r = P.roadWheelRadius;
  const w = P.roadWheelWidth;
  return merge([
    wheel(r, w, 24),
    wheel(r * 0.72, w + 0.02, 20),
    wheel(r * 0.28, w + 0.05, 12),
    // Stub axle runs inboard only, so no hub pokes out past the track.
    wheel(r * 0.1, 0.22, 8, [-inwards * 0.13, 0, 0]),
  ]);
}

function sprocketGeometry(P, inwards) {
  const s = P.sprocket;
  const parts = [
    wheel(s.r * 0.78, s.width, 26),
    wheel(s.r * 0.42, s.width + 0.04, 18),
    wheel(0.1, 0.24, 10, [-inwards * 0.16, 0, 0]),
  ];
  for (let i = 0; i < s.teeth; i++) {
    const a = (i / s.teeth) * Math.PI * 2;
    const g = box(s.width * 0.42, 0.14, 0.07);
    g.rotateX(-a);
    g.translate(0, Math.sin(a) * (s.r - 0.05), Math.cos(a) * (s.r - 0.05));
    parts.push(g, place(g.clone(), [s.width * 0.42, 0, 0]), place(g.clone(), [-s.width * 0.42, 0, 0]));
  }
  return merge(parts);
}

function idlerGeometry(P, inwards) {
  const s = P.idler;
  const parts = [
    wheel(s.r, s.width, 24),
    wheel(s.r * 0.55, s.width + 0.03, 16),
    wheel(0.09, 0.22, 10, [-inwards * 0.15, 0, 0]),
  ];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const g = box(s.width * 0.5, s.r * 0.9, 0.06);
    g.rotateX(-a);
    g.translate(0, Math.sin(a) * s.r * 0.5, Math.cos(a) * s.r * 0.5);
    parts.push(g);
  }
  return merge(parts);
}

/** One track link: pad plate, guide horn, ground cleat and the two link ribs. */
function linkGeometry(P) {
  const w = P.trackWidth;
  const t = P.linkThickness;
  const pitch = 0.13;
  return merge([
    box(w, t, pitch),
    box(0.075, 0.085, 0.07, [0, t * 0.9, 0]), // centre guide horn
    box(w * 0.9, P.cleatDepth, pitch * 0.45, [0, -(t + P.cleatDepth) / 2, 0]), // ground cleat
    box(0.05, t * 1.4, pitch * 0.55, [w * 0.44, 0, pitch * 0.3]),
    box(0.05, t * 1.4, pitch * 0.55, [-w * 0.44, 0, pitch * 0.3]),
  ]);
}

export function buildTiger(P = PARAMS) {
  const parts = [];
  const spinners = [];
  const belts = [];

  const root = new THREE.Group();
  const chassis = new THREE.Group(); // wheels + tracks: stays level with the ground
  const hull = new THREE.Group(); // hull + turret: can pitch and bob when driving
  const turret = new THREE.Group();
  const gun = new THREE.Group();
  root.add(chassis, hull);
  hull.add(turret);
  turret.add(gun);
  turret.position.set(0, 0, P.turretZ);
  gun.position.set(0, P.gunAxisY, P.gunPivotZ);

  const add = (parent, spec) => {
    const part = new Part(spec);
    if (spec.at) part.basePosition.fromArray(spec.at);
    part.group.position.copy(part.basePosition);
    part.addTo(parent);
    parts.push(part);
    return part;
  };

  // ------------------------------------------------------------------ hull tub
  // Side profile of the armoured tub: sloped lower nose plate, vertical rear plate.
  const tubProfile = [
    [-2.95, P.floorY],
    [2.72, P.floorY],
    [P.hullFront, 0.78],
    [P.hullFront, P.sponsonY],
    [P.hullRear, P.sponsonY],
    [P.hullRear, 0.86],
  ];
  add(hull, {
    geometry: extrudeProfile(tubProfile, P.tubWidth),
    id: 'TGR-01',
    name: 'LOWER HULL TUB',
    cn: '下部车体 / 装甲浴缸',
    assembly: A.hull,
    spec: '100 mm nose · 60 mm side · 26 mm floor',
    explode: [0, 0, 0], // datum for the exploded view
  });

  // ------------------------------------------------- superstructure & sponsons
  const superProfile = [
    [P.hullRear, P.sponsonY],
    [2.52, P.sponsonY],
    [2.42, P.roofY],
    [P.hullRear, P.roofY],
  ];
  add(hull, {
    geometry: extrudeProfile(superProfile, P.superWidth),
    id: 'TGR-02',
    name: 'SUPERSTRUCTURE / SPONSON BOX',
    cn: '上部车体 / 悬垂侧裙',
    assembly: A.hull,
    spec: '100 mm driver plate at 9° · sponsons overhang both tracks',
    explode: [0, 0.95, 0],
  });

  // ------------------------------------------------- glacis and nose fittings
  const visor = merge([
    box(0.42, 0.2, 0.07, [0.62, 1.4, 2.56]),
    box(0.3, 0.05, 0.03, [0.62, 1.4, 2.61]),
  ]);
  // Kugelblende: read as concentric bosses rather than a faceted ball, which is
  // what a hidden-line drawing of a spherical mount actually looks like.
  const mgMount = merge([
    cyl(0.17, 0.17, 0.08, 20, [-0.62, 1.28, 2.56], [Math.PI / 2, 0, 0]),
    cyl(0.1, 0.14, 0.1, 18, [-0.62, 1.28, 2.64], [Math.PI / 2, 0, 0]),
    cyl(0.035, 0.035, 0.3, 10, [-0.62, 1.28, 2.8], [Math.PI / 2, 0, 0]),
  ]);
  const headlight = merge([
    cyl(0.085, 0.085, 0.12, 14, [0, 1.16, 2.9], [Math.PI / 2, 0, 0]),
    box(0.06, 0.1, 0.06, [0, 1.08, 2.9]),
  ]);
  const shackles = bothSides(merge([box(0.1, 0.24, 0.3, [0.82, 0.66, 3.16]), box(0.26, 0.1, 0.12, [0.82, 0.72, 3.28])]));
  add(hull, {
    geometry: merge([visor, mgMount, headlight, shackles]),
    id: 'TGR-03',
    name: 'DRIVER VISOR · MG 34 BALL MOUNT · NOTEK',
    cn: '驾驶员观察窗 / 车体机枪球形座 / 夜行灯',
    assembly: A.hull,
    spec: 'Fahrersehklappe 50 mm · Kugelblende 100 mm',
    explode: [0, 0, 1.5],
    soft: true,
  });

  // ------------------------------------------------------------- crew hatches
  const hatch = (x, z, r) =>
    merge([cyl(r, r, 0.07, 20, [x, P.roofY + 0.02, z]), cyl(r * 1.15, r * 1.15, 0.03, 20, [x, P.roofY - 0.01, z])]);
  add(hull, {
    geometry: merge([
      hatch(0.72, 1.95, 0.3),
      hatch(-0.72, 1.95, 0.3),
      box(0.16, 0.09, 0.12, [0.95, P.roofY + 0.04, 2.2]),
      box(0.16, 0.09, 0.12, [-0.95, P.roofY + 0.04, 2.2]),
    ]),
    id: 'TGR-04',
    name: 'DRIVER & RADIO OPERATOR HATCHES',
    cn: '驾驶员 / 无线电员舱盖',
    assembly: A.hull,
    spec: 'Two hinged circular hatches with rotating periscopes',
    explode: [0, 1.55, 0],
    soft: true,
  });

  // ------------------------------------------------------------- track guards
  const guard = (z, dir) =>
    merge([
      box(0.74, 0.04, 0.34, [P.trackCentre, P.sponsonY + 0.02, z]),
      box(0.74, 0.16, 0.05, [P.trackCentre, P.sponsonY - 0.05, z + dir * 0.16]),
    ]);
  add(hull, {
    geometry: merge([guard(3.16, 1), mirrorX(guard(3.16, 1)), guard(-3.2, -1), mirrorX(guard(-3.2, -1))]),
    id: 'TGR-05',
    name: 'HINGED TRACK GUARDS',
    cn: '前后履带挡泥板',
    assembly: A.hull,
    spec: 'Folding mudguards, front and rear',
    explode: [0, 0.4, 0],
    soft: true,
  });

  // ------------------------------------------------------------- turret shell
  const t = new THREE.Shape();
  const hw = P.turretHalfWidth;
  t.moveTo(-0.62, P.turretFront);
  t.lineTo(0.62, P.turretFront);
  t.lineTo(hw, P.turretFront - 0.4);
  t.lineTo(hw, P.turretRearArc);
  t.absarc(0, P.turretRearArc, hw, 0, -Math.PI, true);
  t.lineTo(-hw, P.turretFront - 0.4);
  t.closePath();
  const shell = extrudePlan(t, P.turretHeight, { curveSegments: 24 });
  shell.translate(0, P.roofY, 0);
  add(turret, {
    geometry: shell,
    id: 'TGR-06',
    name: 'TURRET SHELL (HORSESHOE)',
    cn: '马蹄形炮塔壳体',
    assembly: A.turret,
    spec: '100 mm front · 80 mm sides and rear · 1830 mm ring',
    explode: [0, 1.5, 0],
  });

  // -------------------------------------------------------- commander's cupola
  const cupolaTop = P.roofY + P.turretHeight;
  const cupolaParts = [
    cyl(0.29, 0.29, 0.34, 22, [0.5, cupolaTop + 0.15, -0.5]),
    cyl(0.33, 0.33, 0.05, 22, [0.5, cupolaTop + 0.34, -0.5]),
    cyl(0.27, 0.27, 0.06, 22, [0.5, cupolaTop + 0.4, -0.5]),
    box(0.1, 0.05, 0.24, [0.5, cupolaTop + 0.44, -0.62]), // hatch hinge
  ];
  for (let i = 0; i < 5; i++) {
    const a = -1.1 + (i / 4) * 2.2;
    cupolaParts.push(
      place(box(0.11, 0.08, 0.05), [0.5 + Math.sin(a) * 0.29, cupolaTop + 0.17, -0.5 + Math.cos(a) * 0.29], [0, a, 0]),
    );
  }
  add(turret, {
    geometry: merge(cupolaParts),
    id: 'TGR-07',
    name: "COMMANDER'S CUPOLA",
    cn: '车长指挥塔',
    assembly: A.turret,
    spec: 'Five armoured vision slits · single-piece hinged hatch',
    explode: [0, 2.2, 0],
  });

  // ---------------------------------------------------- turret roof and flanks
  const roofFittings = [
    cyl(0.27, 0.27, 0.06, 20, [-0.46, cupolaTop + 0.02, -0.4]), // loader's hatch
    cyl(0.14, 0.14, 0.08, 16, [0, cupolaTop + 0.03, -0.05]), // roof ventilator
    cyl(0.26, 0.26, 0.07, 20, [-0.3, P.roofY + 0.42, -1.35], [Math.PI / 2, 0, 0]), // rear escape hatch
    cyl(0.05, 0.05, 0.06, 10, [hw, P.roofY + 0.42, -0.8], [0, 0, Math.PI / 2]), // pistol port
  ];
  const linkRack = [];
  for (let i = 0; i < 3; i++) {
    const z = 0.35 - i * 0.34;
    linkRack.push(box(0.06, 0.16, 0.28, [hw + 0.03, P.roofY + 0.24, z]));
    linkRack.push(box(0.06, 0.16, 0.28, [-hw - 0.03, P.roofY + 0.24, z]));
  }
  add(turret, {
    geometry: merge([...roofFittings, ...linkRack]),
    id: 'TGR-08',
    name: 'ROOF FITTINGS & SPARE LINK RACKS',
    cn: '炮塔顶部装置 / 备用履带板',
    assembly: A.turret,
    spec: 'Loader hatch · ventilator · escape hatch · three spare links per side',
    explode: [0, 1.9, 0],
    soft: true,
  });

  // -------------------------------------------------------------- gun mantlet
  add(gun, {
    geometry: merge([
      box(1.12, 0.58, 0.3, [0, 0, 0.24]),
      cyl(0.24, 0.24, 0.34, 22, [0, 0, 0.42], [Math.PI / 2, 0, 0]),
      box(1.12, 0.14, 0.12, [0, -0.29, 0.24]),
      cyl(0.05, 0.05, 0.24, 10, [-0.36, -0.03, 0.5], [Math.PI / 2, 0, 0]), // coaxial MG 34
    ]),
    id: 'TGR-09',
    name: 'GUN MANTLET (TURMBLENDE)',
    cn: '火炮防盾',
    assembly: A.gun,
    spec: '100–120 mm cast mantlet with coaxial MG 34',
    explode: [0, 0, 0.9],
  });

  // ------------------------------------------------- 8.8 cm KwK 36 L/56 barrel
  const bz = 0.55;
  const barrel = merge([
    cyl(0.115, 0.115, 0.3, 20, [0, 0, bz + 0.15], [Math.PI / 2, 0, 0]),
    cyl(P.barrelRadius, P.barrelRadius, 1.5, 20, [0, 0, bz + 1.05], [Math.PI / 2, 0, 0]),
    cyl(0.084, P.barrelRadius, 0.12, 20, [0, 0, bz + 1.86], [Math.PI / 2, 0, 0]),
    cyl(0.084, 0.084, P.barrelLength - 1.92, 20, [0, 0, bz + 1.92 + (P.barrelLength - 1.92) / 2], [Math.PI / 2, 0, 0]),
  ]);
  add(gun, {
    geometry: barrel,
    id: 'TGR-10',
    name: '8.8 CM KWK 36 L/56 BARREL',
    cn: '88 毫米 KwK 36 L/56 炮管',
    assembly: A.gun,
    spec: 'L/56 · 4930 mm tube · 2.7° per crank of hand traverse',
    explode: [0, 0, 1.9],
  });

  const mz = bz + P.barrelLength + P.muzzleBrakeLength / 2;
  const brake = [
    cyl(P.muzzleBrakeRadius, P.muzzleBrakeRadius, P.muzzleBrakeLength, 22, [0, 0, mz], [Math.PI / 2, 0, 0]),
    cyl(0.17, 0.17, 0.05, 22, [0, 0, mz - P.muzzleBrakeLength / 2], [Math.PI / 2, 0, 0]),
    cyl(0.16, 0.16, 0.04, 22, [0, 0, mz + P.muzzleBrakeLength / 2], [Math.PI / 2, 0, 0]),
    box(0.34, 0.14, 0.13, [0, 0, mz - 0.05]),
    box(0.34, 0.14, 0.13, [0, 0, mz + 0.12]),
  ];
  add(gun, {
    geometry: merge(brake),
    id: 'TGR-11',
    name: 'DOUBLE-BAFFLE MUZZLE BRAKE',
    cn: '双室炮口制退器',
    assembly: A.gun,
    spec: 'Two-chamber brake, ~70% recoil reduction',
    explode: [0, 0, 2.6],
  });

  // ------------------------------------------------------------ engine deck
  const deckPlates = [
    cyl(0.34, 0.34, 0.06, 22, [0, P.roofY + 0.01, -2.0]), // engine access hatch
    cyl(0.3, 0.3, 0.05, 20, [1.12, P.roofY + 0.01, -1.45]),
    cyl(0.3, 0.3, 0.05, 20, [-1.12, P.roofY + 0.01, -1.45]),
    cyl(0.3, 0.3, 0.05, 20, [1.12, P.roofY + 0.01, -2.55]),
    cyl(0.3, 0.3, 0.05, 20, [-1.12, P.roofY + 0.01, -2.55]),
    box(0.5, 0.05, 0.34, [0, P.roofY + 0.02, -1.2]),
  ];
  add(hull, {
    geometry: merge(deckPlates),
    id: 'TGR-12',
    name: 'ENGINE DECK & RADIATOR COVERS',
    cn: '发动机甲板 / 散热器盖板',
    assembly: A.power,
    spec: 'Maybach HL 230 P45 · 700 PS · four radiator fans',
    explode: [0, 1.4, 0],
  });

  // ------------------------------------------------- exhausts and rear fittings
  const muffler = (x) =>
    merge([
      cyl(0.12, 0.12, 0.72, 18, [x, 1.3, -3.26]),
      cyl(0.17, 0.17, 0.26, 18, [x, 1.02, -3.26]),
      cyl(0.06, 0.06, 0.2, 12, [x, 1.72, -3.26]),
      box(0.3, 0.08, 0.16, [x, 0.9, -3.26]),
    ]);
  add(hull, {
    geometry: merge([muffler(0.74), muffler(-0.74)]),
    id: 'TGR-13',
    name: 'EXHAUST MUFFLERS & ARMOURED COWLS',
    cn: '排气消音器 / 装甲护罩',
    assembly: A.power,
    spec: 'Twin vertical mufflers on the rear plate',
    explode: [0, 0.3, -1.4],
  });

  add(hull, {
    geometry: merge([
      box(0.34, 0.24, 0.12, [0, 1.34, -3.26]), // jack block
      box(0.36, 0.18, 0.14, [1.16, 1.3, -3.27]), // track tension tools
      box(0.36, 0.18, 0.14, [-1.16, 1.3, -3.27]),
      bothSides(box(0.12, 0.2, 0.22, [1.0, 0.7, -3.28])), // tow hooks
      cyl(0.022, 0.022, 1.2, 8, [1.42, 2.2, -1.15], [0.06, 0, 0.04]), // Fu 5 aerial
      box(0.1, 0.12, 0.12, [1.42, P.roofY + 0.06, -1.15]),
    ]),
    id: 'TGR-14',
    name: 'REAR STOWAGE · TOW HOOKS · AERIAL',
    cn: '尾部工具箱 / 拖曳钩 / 天线',
    assembly: A.power,
    spec: 'Jack, tow hooks and the Fu 5 aerial base',
    explode: [0, 0, -1.0],
    soft: true,
  });

  // ----------------------------------------------------------- sponson stowage
  // Tools and tow cables live on the sponson tops on every wartime photograph.
  const sponsonTop = P.roofY + 0.02;
  add(hull, {
    geometry: merge([
      cyl(0.026, 0.026, 2.3, 8, [1.55, sponsonTop, 0.1], [Math.PI / 2, 0, 0]), // tow cables
      cyl(0.026, 0.026, 2.3, 8, [-1.55, sponsonTop, -0.3], [Math.PI / 2, 0, 0]),
      box(0.2, 0.14, 0.52, [1.5, sponsonTop + 0.06, -1.7]), // tool bins
      box(0.2, 0.14, 0.52, [-1.5, sponsonTop + 0.06, -1.9]),
      box(0.16, 0.16, 0.3, [1.5, sponsonTop + 0.07, 1.6]), // spare parts box
      cyl(0.07, 0.07, 0.42, 12, [-1.52, sponsonTop + 0.09, 1.5], [Math.PI / 2, 0, 0]), // extinguisher
    ]),
    id: 'TGR-15',
    name: 'SPONSON STOWAGE & TOW CABLES',
    cn: '侧裙工具箱与拖曳钢缆',
    assembly: A.hull,
    spec: 'Tow cables, tool bins and the fire extinguisher',
    explode: [0, 1.7, 0],
    soft: true,
    note: 'probable — exact stowage varied between vehicles',
  });

  // -------------------------------------------------------------- running gear
  const ride = rideHeight(P);
  const geoCache = new Map();
  const sideGeo = (kind, side) => {
    const key = `${kind}${side}`;
    if (!geoCache.has(key)) {
      const build = { wheel: roadWheelGeometry, sprocket: sprocketGeometry, idler: idlerGeometry }[kind];
      geoCache.set(key, build(P, side));
    }
    return geoCache.get(key);
  };

  for (const side of [1, -1]) {
    const label = side > 0 ? 'L' : 'R';

    const sp = add(chassis, {
      geometry: sideGeo('sprocket', side),
      id: `TGR-16${label}`,
      name: 'DRIVE SPROCKET',
      cn: '主动轮（前置）',
      assembly: A.running,
      spec: `${P.sprocket.teeth} teeth · front drive, Maybach through a Maybach-Olvar gearbox`,
      at: [side * P.trackCentre, P.sprocket.y, P.sprocket.z],
      explode: [side * 1.05, 0, 0],
    });
    spinners.push({ part: sp, radius: P.sprocket.r });

    const id = add(chassis, {
      geometry: sideGeo('idler', side),
      id: `TGR-17${label}`,
      name: 'REAR IDLER',
      cn: '诱导轮（后置）',
      assembly: A.running,
      spec: 'Adjustable idler for track tension',
      at: [side * P.trackCentre, P.idler.y, P.idler.z],
      explode: [side * 1.05, 0, 0],
    });
    spinners.push({ part: id, radius: P.idler.r });

    for (let i = 0; i < P.axleCount; i++) {
      // Interleaved rows: every axle carries an inboard wheel, and the outer wheel
      // alternates between two planes so neighbours overlap by 200 mm.
      const rows = [
        { x: P.wheelRows.inboard, tag: 'INBOARD' },
        i % 2 === 0 ? { x: P.wheelRows.outerNear, tag: 'OUTBOARD' } : { x: P.wheelRows.outerFar, tag: 'CENTRE' },
      ];
      for (const row of rows) {
        const w = add(chassis, {
          geometry: sideGeo('wheel', side),
          id: `TGR-18${label}${i + 1}`,
          name: `ROAD WHEEL ${i + 1} (${row.tag})`,
          cn: '负重轮（交错式）',
          assembly: A.running,
          spec: '800 mm steel-rimmed wheel on an independent torsion bar',
          at: [side * row.x, ride, axleZ(P, i)],
          explode: [side * 0.95, 0, 0],
          soft: row.tag === 'INBOARD',
        });
        spinners.push({ part: w, radius: P.roadWheelRadius });
      }
    }
  }

  // -------------------------------------------------------------- track belts
  const circles = [
    { z: P.sprocket.z, y: P.sprocket.y, r: P.sprocket.r + P.linkThickness / 2 },
    { z: P.idler.z, y: P.idler.y, r: P.idler.r + P.linkThickness / 2 },
  ];
  for (let i = 0; i < P.axleCount; i++) {
    circles.push({ z: axleZ(P, i), y: ride, r: P.roadWheelRadius + P.linkThickness / 2 });
  }
  const sampler = polylineSampler(beltHull(circles, 128));
  const linkGeo = linkGeometry(P);
  for (const side of [1, -1]) {
    const belt = new LinkBelt(linkGeo, sampler, { pitch: P.linkPitch, x: side * P.trackCentre });
    belt.meta = {
      id: side > 0 ? 'TGR-19L' : 'TGR-19R',
      name: 'TRACK BELT (GLEISKETTE)',
      cn: '履带（战斗履带）',
      assembly: A.track,
      spec: `725 mm combat track · ${belt.count} links · ${Math.round(P.linkPitch * 1000)} mm spacing`,
      note: 'confirmed',
    };
    belt.mesh.userData.part = belt;
    belt.explode = new THREE.Vector3(side * 1.4, 0, 0);
    belt.basePosition = new THREE.Vector3(side * P.trackCentre, 0, 0);
    belt.group.position.copy(belt.basePosition);
    belt.setExplodeAmount = (amount) => belt.group.position.copy(belt.basePosition).addScaledVector(belt.explode, amount);
    belt.worldAnchor = (target) => target.set(belt.basePosition.x, 0.45, 0.2);
    chassis.add(belt.group);
    belts.push(belt);
  }

  const beltLength = sampler.total;

  return {
    root,
    chassis,
    hull,
    turret,
    gun,
    parts,
    belts,
    spinners,
    sampler,
    beltLength,
    params: P,
    /** Every selectable item, tracks included. */
    selectables: [...parts, ...belts.map((b) => Object.assign(b, b.meta))],
  };
}

export const ASSEMBLIES = [
  {
    key: A.hull,
    code: 'TGR-A1',
    name: 'HULL & SUPERSTRUCTURE',
    cn: '装甲车体与上部结构',
    view: { azimuth: -0.7, polar: 1.15, distance: 17.5, target: [0, 1.25, 0.3] },
  },
  {
    key: A.turret,
    code: 'TGR-A2',
    name: 'TURRET ASSEMBLY',
    cn: '炮塔总成',
    view: { azimuth: -1.0, polar: 1.0, distance: 11.5, target: [0, 2.1, 0.3] },
  },
  {
    key: A.gun,
    code: 'TGR-A3',
    name: '8.8 CM KWK 36 ARMAMENT',
    cn: '88 毫米主炮系统',
    view: { azimuth: -1.3, polar: 1.4, distance: 13.5, target: [0, 2.05, 2.6] },
  },
  {
    key: A.running,
    code: 'TGR-A4',
    name: 'INTERLEAVED RUNNING GEAR',
    cn: '交错式负重轮系',
    view: { azimuth: -1.5, polar: 1.42, distance: 15.0, target: [0, 0.7, 0.1] },
  },
  {
    key: A.track,
    code: 'TGR-A5',
    name: 'TRACK BELTS',
    cn: '战斗履带',
    view: { azimuth: -1.15, polar: 1.5, distance: 16.0, target: [0, 0.55, 0.1] },
  },
  {
    key: A.power,
    code: 'TGR-A6',
    name: 'POWERPACK & REAR DECK',
    cn: '动力舱与尾部甲板',
    view: { azimuth: 2.3, polar: 1.18, distance: 14.0, target: [0, 1.35, -2.0] },
  },
];

/** Callout leaders drawn over the viewport. */
export const CALLOUTS = [
  { id: 'TGR-02', text: 'TGR-02 SPONSON BOX', side: 'left', dy: -120 },
  { id: 'TGR-10', text: 'TGR-10 8.8 CM KWK 36 L/56', side: 'right', dy: -150 },
  { id: 'TGR-07', text: 'TGR-07 COMMANDER CUPOLA', side: 'right', dy: -80 },
  { id: 'TGR-16L', text: 'TGR-16 DRIVE SPROCKET', side: 'right', dy: 90 },
  { id: 'TGR-18L4', text: 'TGR-18 INTERLEAVED WHEELS', side: 'left', dy: 130 },
  { id: 'TGR-13', text: 'TGR-13 EXHAUST MUFFLERS', side: 'left', dy: 20 },
];
