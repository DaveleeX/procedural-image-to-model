import * as THREE from 'three';
import { Part, LinkBelt } from './blueprint.js';
import {
  box,
  cyl,
  wheel,
  sphere,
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
  hullFront: 3.1,
  hullRear: -3.16,
  tubWidth: 2.26, // hull tub, i.e. the span between the two tracks
  superWidth: 3.42, // sponsons overhang the tracks — the Tiger's signature
  floorY: 0.47,
  sponsonY: 1.03,
  roofY: 1.62,

  // --- Turret (spec: 1830 mm turret ring)
  turretZ: 0.3, // ring centre, forward of hull centre
  turretHeight: 0.8,
  turretHalfWidth: 1.03,
  turretFront: 1.05, // relative to ring centre
  turretRearArc: -0.35,

  // --- 8.8 cm KwK 36 L/56
  gunAxisY: 2.0,
  gunPivotZ: 0.95, // in turret space
  barrelLength: 3.0, // tube ahead of the mantlet; overall length with gun forward ≈ 8.45 m
  barrelRadius: 0.099,
  muzzleBrakeLength: 0.44,
  muzzleBrakeRadius: 0.152,

  // --- Running gear (Schachtellaufwerk: 8 torsion-bar axles, triple interleaved wheels)
  roadWheelRadius: 0.4,
  roadWheelWidth: 0.088,
  axleCount: 8,
  axleFrontZ: 2.05,
  axlePitch: 0.6,
  wheelRows: [1.24, 1.49, 1.74], // inboard / centre / outboard row offsets
  sprocket: { z: 2.66, y: 0.62, r: 0.42, width: 0.17, teeth: 18 },
  idler: { z: -2.72, y: 0.5, r: 0.32, width: 0.15 },

  // --- Tracks (spec: 725 mm wide, 130 mm link pitch, 96 links per side)
  trackCentre: 1.4925,
  trackWidth: 0.7,
  linkPitch: 0.145,
  linkThickness: 0.04,
};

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

function roadWheelGeometry(P) {
  const r = P.roadWheelRadius;
  const w = P.roadWheelWidth;
  return merge([
    wheel(r, w, 24),
    wheel(r * 0.72, w + 0.02, 20),
    wheel(r * 0.28, w + 0.05, 12),
    wheel(r * 0.1, w + 0.24, 8), // stub axle towards the hull
  ]);
}

function sprocketGeometry(P) {
  const s = P.sprocket;
  const parts = [wheel(s.r * 0.78, s.width, 26), wheel(s.r * 0.42, s.width + 0.04, 18), wheel(0.1, s.width + 0.2, 10)];
  for (let i = 0; i < s.teeth; i++) {
    const a = (i / s.teeth) * Math.PI * 2;
    const g = box(s.width * 0.42, 0.14, 0.07);
    g.rotateX(-a);
    g.translate(0, Math.sin(a) * (s.r - 0.05), Math.cos(a) * (s.r - 0.05));
    parts.push(g, place(g.clone(), [s.width * 0.42, 0, 0]), place(g.clone(), [-s.width * 0.42, 0, 0]));
  }
  return merge(parts);
}

function idlerGeometry(P) {
  const s = P.idler;
  const parts = [wheel(s.r, s.width, 24), wheel(s.r * 0.55, s.width + 0.03, 16), wheel(0.09, s.width + 0.2, 10)];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const g = box(s.width * 0.5, s.r * 0.9, 0.06);
    g.rotateX(-a);
    g.translate(0, Math.sin(a) * s.r * 0.5, Math.cos(a) * s.r * 0.5);
    parts.push(g);
  }
  return merge(parts);
}

/** One track link: pad plate, guide horn and the two link ribs. */
function linkGeometry(P) {
  const w = P.trackWidth;
  const t = P.linkThickness;
  const pitch = 0.13;
  return merge([
    box(w, t, pitch),
    box(0.075, 0.085, 0.07, [0, t * 0.9, 0]), // centre guide horn
    box(w * 0.94, t * 0.5, pitch * 0.4, [0, -t * 0.55, 0]), // ground cleat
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
    explode: [0, -0.9, 0],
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
    explode: [0, 1.15, 0],
  });

  // ------------------------------------------------- glacis and nose fittings
  const visor = merge([
    box(0.42, 0.2, 0.07, [0.62, 1.4, 2.56]),
    box(0.3, 0.05, 0.03, [0.62, 1.4, 2.61]),
  ]);
  const mgMount = merge([
    sphere(0.15, 14, [-0.62, 1.28, 2.55]),
    cyl(0.035, 0.035, 0.34, 10, [-0.62, 1.28, 2.75], [Math.PI / 2, 0, 0]),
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
    explode: [0, 0.55, 0],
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
    explode: [0, 1.6, 0],
  });

  // -------------------------------------------------------- commander's cupola
  const cupolaTop = P.roofY + P.turretHeight;
  const cupolaParts = [
    cyl(0.29, 0.29, 0.24, 22, [0.5, cupolaTop + 0.1, -0.5]),
    cyl(0.33, 0.33, 0.04, 22, [0.5, cupolaTop + 0.23, -0.5]),
    cyl(0.26, 0.26, 0.05, 22, [0.5, cupolaTop + 0.27, -0.5]),
  ];
  for (let i = 0; i < 5; i++) {
    const a = -1.1 + (i / 4) * 2.2;
    cupolaParts.push(
      place(box(0.11, 0.07, 0.05), [0.5 + Math.sin(a) * 0.29, cupolaTop + 0.14, -0.5 + Math.cos(a) * 0.29], [0, a, 0]),
    );
  }
  add(turret, {
    geometry: merge(cupolaParts),
    id: 'TGR-07',
    name: "COMMANDER'S CUPOLA",
    cn: '车长指挥塔',
    assembly: A.turret,
    spec: 'Five armoured vision slits · single-piece hinged hatch',
    explode: [0, 1.1, 0],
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
    explode: [0, 0.7, 0],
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
    cyl(0.13, 0.13, 0.3, 20, [0, 0, bz + 0.15], [Math.PI / 2, 0, 0]),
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
    explode: [0, 0.85, 0],
  });

  // ------------------------------------------------- exhausts and rear fittings
  const muffler = (x) =>
    merge([
      cyl(0.12, 0.12, 0.72, 18, [x, 1.3, -3.3]),
      cyl(0.17, 0.17, 0.26, 18, [x, 1.02, -3.3]),
      cyl(0.06, 0.06, 0.2, 12, [x, 1.72, -3.3]),
      box(0.3, 0.08, 0.16, [x, 0.9, -3.3]),
    ]);
  add(hull, {
    geometry: merge([muffler(0.74), muffler(-0.74)]),
    id: 'TGR-13',
    name: 'EXHAUST MUFFLERS & ARMOURED COWLS',
    cn: '排气消音器 / 装甲护罩',
    assembly: A.power,
    spec: 'Twin vertical mufflers on the rear plate',
    explode: [0, 0, -1.5],
  });

  add(hull, {
    geometry: merge([
      box(0.34, 0.24, 0.1, [0, 1.35, -3.24]), // jack block
      box(0.14, 0.14, 0.42, [1.28, 1.3, -3.1]),
      box(0.14, 0.14, 0.42, [-1.28, 1.3, -3.1]),
      bothSides(box(0.12, 0.2, 0.22, [1.0, 0.7, -3.24])),
      cyl(0.022, 0.022, 1.7, 8, [1.42, 2.4, -1.15], [0.08, 0, 0.05]), // 2 m aerial
      box(0.1, 0.12, 0.12, [1.42, P.roofY + 0.06, -1.15]),
    ]),
    id: 'TGR-14',
    name: 'REAR STOWAGE · TOW HOOKS · AERIAL',
    cn: '尾部工具箱 / 拖曳钩 / 天线',
    assembly: A.power,
    spec: 'Jack, tow hooks and the 2 m Fu 5 aerial base',
    explode: [0, 0, -1.0],
    soft: true,
  });

  // -------------------------------------------------------------- running gear
  const rwGeo = roadWheelGeometry(P);
  const spGeo = sprocketGeometry(P);
  const idGeo = idlerGeometry(P);

  for (const side of [1, -1]) {
    const label = side > 0 ? 'L' : 'R';

    const sp = add(chassis, {
      geometry: side > 0 ? spGeo : mirrorX(spGeo),
      id: `TGR-15${label}`,
      name: 'DRIVE SPROCKET',
      cn: '主动轮（前置）',
      assembly: A.running,
      spec: `${P.sprocket.teeth} teeth · front drive, Maybach through a Maybach-Olvar gearbox`,
      at: [side * P.trackCentre, P.sprocket.y, P.sprocket.z],
      explode: [side * 1.5, 0, 0],
    });
    spinners.push({ part: sp, radius: P.sprocket.r });

    const id = add(chassis, {
      geometry: side > 0 ? idGeo : mirrorX(idGeo),
      id: `TGR-16${label}`,
      name: 'REAR IDLER',
      cn: '诱导轮（后置）',
      assembly: A.running,
      spec: 'Adjustable idler for track tension',
      at: [side * P.trackCentre, P.idler.y, P.idler.z],
      explode: [side * 1.5, 0, 0],
    });
    spinners.push({ part: id, radius: P.idler.r });

    for (let i = 0; i < P.axleCount; i++) {
      // Interleaved rows: every axle carries an inboard wheel, alternating axles
      // add a centre or outboard wheel — the Schachtellaufwerk pattern.
      const rows = [P.wheelRows[0], i % 2 === 0 ? P.wheelRows[2] : P.wheelRows[1]];
      for (const row of rows) {
        const w = add(chassis, {
          geometry: rwGeo,
          id: `TGR-17${label}${i + 1}`,
          name: `ROAD WHEEL ${i + 1} (${row === P.wheelRows[0] ? 'INBOARD' : row === P.wheelRows[1] ? 'CENTRE' : 'OUTBOARD'})`,
          cn: '负重轮（交错式）',
          assembly: A.running,
          spec: '800 mm steel-rimmed wheel on an independent torsion bar',
          at: [side * row, P.roadWheelRadius + P.linkThickness, axleZ(P, i)],
          explode: [side * 1.4, 0, 0],
          soft: row !== P.wheelRows[2],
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
    circles.push({
      z: axleZ(P, i),
      y: P.roadWheelRadius + P.linkThickness,
      r: P.roadWheelRadius + P.linkThickness / 2,
    });
  }
  const sampler = polylineSampler(beltHull(circles, 128));
  const linkGeo = linkGeometry(P);
  for (const side of [1, -1]) {
    const belt = new LinkBelt(linkGeo, sampler, { pitch: P.linkPitch, x: side * P.trackCentre });
    belt.meta = {
      id: side > 0 ? 'TGR-18L' : 'TGR-18R',
      name: 'TRACK BELT (GLEISKETTE)',
      cn: '履带（战斗履带）',
      assembly: A.track,
      spec: `725 mm combat track · ${belt.count} links · 130 mm pitch`,
      note: 'confirmed',
    };
    belt.mesh.userData.part = belt;
    belt.explode = new THREE.Vector3(side * 1.9, 0, 0);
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
    view: { azimuth: -0.7, polar: 1.15, distance: 13.5, target: [0, 1.2, 0.2] },
  },
  {
    key: A.turret,
    code: 'TGR-A2',
    name: 'TURRET ASSEMBLY',
    cn: '炮塔总成',
    view: { azimuth: -1.0, polar: 1.0, distance: 8.5, target: [0, 2.15, 0.2] },
  },
  {
    key: A.gun,
    code: 'TGR-A3',
    name: '8.8 CM KWK 36 ARMAMENT',
    cn: '88 毫米主炮系统',
    view: { azimuth: -1.35, polar: 1.35, distance: 10.5, target: [0, 2.05, 2.4] },
  },
  {
    key: A.running,
    code: 'TGR-A4',
    name: 'INTERLEAVED RUNNING GEAR',
    cn: '交错式负重轮系',
    view: { azimuth: -1.5, polar: 1.42, distance: 11.5, target: [0, 0.65, 0] },
  },
  {
    key: A.track,
    code: 'TGR-A5',
    name: 'TRACK BELTS',
    cn: '战斗履带',
    view: { azimuth: -1.1, polar: 1.5, distance: 12.0, target: [0, 0.5, 0] },
  },
  {
    key: A.power,
    code: 'TGR-A6',
    name: 'POWERPACK & REAR DECK',
    cn: '动力舱与尾部甲板',
    view: { azimuth: 2.2, polar: 1.15, distance: 11.0, target: [0, 1.4, -2.2] },
  },
];

/** Callout leaders drawn over the viewport. */
export const CALLOUTS = [
  { id: 'TGR-02', text: 'TGR-02 SPONSON BOX', side: 'left', dy: -120 },
  { id: 'TGR-10', text: 'TGR-10 8.8 CM KWK 36 L/56', side: 'right', dy: -150 },
  { id: 'TGR-07', text: 'TGR-07 COMMANDER CUPOLA', side: 'right', dy: -80 },
  { id: 'TGR-15L', text: 'TGR-15 DRIVE SPROCKET', side: 'right', dy: 90 },
  { id: 'TGR-17L4', text: 'TGR-17 INTERLEAVED WHEELS', side: 'left', dy: 130 },
  { id: 'TGR-13', text: 'TGR-13 EXHAUST MUFFLERS', side: 'left', dy: 20 },
];
