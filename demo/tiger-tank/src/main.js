import * as THREE from 'three';
import { STLExporter } from '../vendor/STLExporter.js';
import { buildTiger, ASSEMBLIES, CALLOUTS } from './tiger.js';
import { buildGrid } from './blueprint.js';
import { OrbitRig, VIEWS } from './camera-rig.js';
import { Callouts } from './callouts.js';

const $ = (sel) => document.querySelector(sel);
const canvas = $('#view');

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
} catch (err) {
  $('#boot').textContent = 'WEBGL UNAVAILABLE — 无法初始化 3D 上下文';
  throw err;
}
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.setClearAlpha(0);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 400);
const rig = new OrbitRig(camera, canvas);

const grid = buildGrid({ size: 30, divisions: 30 });
scene.add(grid);

const tiger = buildTiger();
scene.add(tiger.root);

const byId = new Map(tiger.selectables.map((item) => [item.id, item]));
const callouts = new Callouts({ svg: $('#leaders'), layer: $('#labels'), camera });
callouts.build(CALLOUTS, (id) => byId.get(id));

const state = {
  explode: 0,
  explodeTarget: 0,
  animate: false,
  animMix: 0,
  phase: 0,
  speed: 0,
  drive: 0,
  isolate: null,
  selected: null,
  hover: null,
  leaders: true,
  frames: 0,
};

const TRACK_SPEED = 2.4; // m/s, roughly the Tiger's cross-country pace

// --------------------------------------------------------------- assembly index
const list = $('#assembly-list');
const indexEntries = [{ key: null, code: 'TGR-A0', name: 'ALL SYSTEMS', cn: '全车总装', view: VIEWS['3/4 R'] }, ...ASSEMBLIES];
indexEntries.forEach((entry) => {
  const li = document.createElement('li');
  li.innerHTML = `<span class="code">${entry.code} ${entry.name}</span><span class="state">${
    entry.key === null ? 'ACTIVE SYSTEM' : 'STANDBY'
  }</span><span class="cn">${entry.cn}</span>`;
  li.addEventListener('click', () => selectAssembly(entry));
  entry.el = li;
  list.appendChild(li);
});

function selectAssembly(entry) {
  state.isolate = entry.key;
  indexEntries.forEach((e) => {
    e.el.classList.toggle('is-active', e === entry);
    e.el.querySelector('.state').textContent = e === entry ? 'ACTIVE SYSTEM' : 'STANDBY';
  });
  $('#vehicle-status').textContent = entry.key === null ? 'ACTIVE SYSTEM' : `ISOLATED · ${entry.code}`;
  rig.setView(entry.view);
  refreshPartStates();
}
selectAssembly(indexEntries[0]);

// ------------------------------------------------------------------- view keys
const viewButtons = $('#view-buttons');
const viewNames = Object.keys(VIEWS);
viewNames.forEach((name) => {
  const b = document.createElement('button');
  b.className = 'btn';
  b.textContent = name;
  b.addEventListener('click', () => {
    rig.setView(VIEWS[name]);
    rig.resetPan();
    setActive(viewButtons, b);
  });
  viewButtons.appendChild(b);
});
setActive(viewButtons, viewButtons.firstChild);

function setActive(container, el) {
  [...container.children].forEach((c) => c.classList.toggle('is-on', c === el));
}

// ---------------------------------------------------------------- layer action
const actionButtons = [...document.querySelectorAll('[data-action]')];
const actionBtn = (name) => actionButtons.find((b) => b.dataset.action === name);
const explodeRange = $('#explode-range');

actionBtn('explode').addEventListener('click', () => setExplode(state.explodeTarget > 0.5 ? 0 : 1));
actionBtn('animate').addEventListener('click', () => setAnimate(true));
actionBtn('static').addEventListener('click', () => setAnimate(false));
actionBtn('labels').addEventListener('click', () => setLeaders(!state.leaders));
actionBtn('grid').addEventListener('click', () => {
  grid.visible = !grid.visible;
  actionBtn('grid').classList.toggle('is-on', grid.visible);
});
actionBtn('export').addEventListener('click', exportSTL);
explodeRange.addEventListener('input', () => setExplode(Number(explodeRange.value) / 100));

function setExplode(v) {
  state.explodeTarget = v;
  explodeRange.value = Math.round(v * 100);
  actionBtn('explode').classList.toggle('is-on', v > 0.5);
}

function setAnimate(on) {
  state.animate = on;
  actionBtn('animate').classList.toggle('is-on', on);
  actionBtn('static').classList.toggle('is-on', !on);
}

function setLeaders(on) {
  state.leaders = on;
  callouts.setVisible(on);
  actionBtn('labels').classList.toggle('is-on', on);
}

// ------------------------------------------------------------------- picking
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const pickTargets = [...tiger.parts.map((p) => p.mesh), ...tiger.belts.map((b) => b.mesh)];
let pickDirty = false;
let pressInfo = null;

canvas.addEventListener('pointermove', (e) => {
  pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  pickDirty = true;
});
canvas.addEventListener('pointerdown', (e) => {
  pressInfo = { x: e.clientX, y: e.clientY, t: performance.now() };
});
canvas.addEventListener('pointerup', (e) => {
  if (!pressInfo) return;
  const moved = Math.hypot(e.clientX - pressInfo.x, e.clientY - pressInfo.y);
  const quick = performance.now() - pressInfo.t < 500;
  pressInfo = null;
  if (moved > 5 || !quick) return;
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObjects(pickTargets, false)[0];
  setSelected(hit ? hit.object.userData.part : null);
});

function resolveHover() {
  if (!pickDirty) return;
  pickDirty = false;
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObjects(pickTargets, false)[0];
  const part = hit ? hit.object.userData.part : null;
  if (part !== state.hover) {
    state.hover = part;
    refreshPartStates();
  }
}

function setSelected(part) {
  state.selected = part;
  const panel = $('#selected-panel');
  panel.classList.toggle('is-empty', !part);
  $('#sel-code').textContent = part ? part.id : '—';
  $('#sel-name').textContent = part ? part.name : 'CLICK ANY COMPONENT';
  $('#sel-cn').textContent = part ? part.cn : '点击模型上的任意构件';
  $('#sel-spec').textContent = part ? part.spec || '' : '';
  $('#sel-note').textContent = part ? `EVIDENCE · ${String(part.note).toUpperCase()}` : '';
  refreshPartStates();
}

function refreshPartStates() {
  for (const item of tiger.selectables) {
    item.setState({
      dim: state.isolate !== null && item.assembly !== state.isolate,
      hot: item === state.selected || item === state.hover,
    });
  }
}

// ------------------------------------------------------------------ STL export
function exportSTL() {
  const btn = actionBtn('export');
  btn.textContent = 'BAKING…';
  tiger.root.updateMatrixWorld(true);

  const bake = new THREE.Scene();
  for (const part of tiger.parts) {
    const g = part.mesh.geometry.clone();
    g.applyMatrix4(part.mesh.matrixWorld);
    bake.add(new THREE.Mesh(g));
  }
  // InstancedMesh is invisible to the exporter, so every track link is baked out.
  const m = new THREE.Matrix4();
  for (const belt of tiger.belts) {
    for (let i = 0; i < belt.count; i++) {
      belt.mesh.getMatrixAt(i, m);
      const g = belt.mesh.geometry.clone();
      g.applyMatrix4(m.premultiply(belt.mesh.matrixWorld));
      bake.add(new THREE.Mesh(g));
    }
  }

  const data = new STLExporter().parse(bake, { binary: true });
  const url = URL.createObjectURL(new Blob([data], { type: 'model/stl' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'tiger-i-ausf-e.stl';
  a.click();
  URL.revokeObjectURL(url);
  bake.traverse((o) => o.geometry && o.geometry.dispose());
  btn.textContent = 'EXPORT STL';
}

// -------------------------------------------------------------------- keyboard
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  const key = e.key.toLowerCase();
  const viewIndex = '123456'.indexOf(key);
  if (viewIndex >= 0 && viewIndex < viewNames.length) {
    rig.setView(VIEWS[viewNames[viewIndex]]);
    rig.resetPan();
    setActive(viewButtons, viewButtons.children[viewIndex]);
    return;
  }
  if (key === 'e') setExplode(state.explodeTarget > 0.5 ? 0 : 1);
  if (key === 'a') setAnimate(true);
  if (key === 's') setAnimate(false);
  if (key === 'l') setLeaders(!state.leaders);
  if (key === 'g') actionBtn('grid').click();
  if (key === 'h') document.body.classList.toggle('hud-hidden');
  if (key === 'escape') {
    setSelected(null);
    selectAssembly(indexEntries[0]);
  }
});

// ---------------------------------------------------------------------- layout
/** Region the callout labels may occupy, i.e. the viewport minus the panels. */
function safeBand() {
  const hudHidden = document.body.classList.contains('hud-hidden');
  const left = hudHidden ? 40 : $('#index-panel').getBoundingClientRect().right + 24;
  const right = hudHidden ? window.innerWidth - 40 : $('#right-col').getBoundingClientRect().left - 24;
  return { left, right: Math.max(left + 120, right), top: 60, bottom: window.innerHeight - 90 };
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  $('#leaders').setAttribute('viewBox', `0 0 ${w} ${h}`);
}
window.addEventListener('resize', resize);
resize();

// ------------------------------------------------------------------- main loop
const tmEls = {
  az: $('#tm-az'),
  el: $('#tm-el'),
  zoom: $('#tm-zoom'),
  explode: $('#tm-explode'),
  pan: $('#tm-pan'),
  track: $('#tm-track'),
  parts: $('#tm-parts'),
  frames: $('#tm-frames'),
  mode: $('#status-mode'),
  hint: $('#viewport-hint'),
  read: $('#explode-read'),
};
tmEls.parts.textContent = `${tiger.parts.length + tiger.belts.length} / ${tiger.belts.reduce((n, b) => n + b.count, 0)}`;

let last = performance.now();
let fps = 60;
let telemetryClock = 0;
let lastExplode = -1;

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  state.frames++;
  // Ignore sub-millisecond frames; they make the first samples read in the hundreds.
  if (dt > 0.002) fps += (1 / dt - fps) * 0.08;

  // Exploded view -------------------------------------------------------
  state.explode += (state.explodeTarget - state.explode) * Math.min(1, dt * 4.5);
  if (Math.abs(state.explode - lastExplode) > 0.0004) {
    lastExplode = state.explode;
    for (const item of tiger.selectables) item.setExplodeAmount(state.explode);
    // Pull back as the assembly opens up so it keeps fitting the sheet.
    rig.bias = 1 + state.explode * 0.55;
  }

  // Drive cycle ---------------------------------------------------------
  const mixTarget = state.animate ? 1 : 0;
  state.animMix += (mixTarget - state.animMix) * Math.min(1, dt * 2.2);
  state.speed += (TRACK_SPEED * mixTarget - state.speed) * Math.min(1, dt * 1.6);
  if (state.animate || state.animMix > 0.002) state.phase += dt;

  if (state.speed > 0.002) {
    state.drive += state.speed * dt;
    for (const belt of tiger.belts) belt.update(-state.drive);
    for (const s of tiger.spinners) s.part.group.rotation.x = (state.drive / s.radius) % (Math.PI * 2);
  }

  const mix = state.animMix;
  tiger.turret.rotation.y = Math.sin(state.phase * 0.36) * 0.55 * mix;
  tiger.gun.rotation.x = -(0.025 + Math.sin(state.phase * 0.52) * 0.085) * mix;
  tiger.hull.position.y = Math.sin(state.phase * 7.1) * 0.012 * mix;
  tiger.hull.rotation.x = Math.sin(state.phase * 5.3) * 0.0055 * mix;

  resolveHover();
  rig.update(dt);
  renderer.render(scene, camera);
  if (state.leaders) callouts.update(window.innerWidth, window.innerHeight, safeBand());

  // Telemetry -----------------------------------------------------------
  telemetryClock += dt;
  if (telemetryClock > 0.1) {
    telemetryClock = 0;
    const t = rig.telemetry;
    tmEls.az.textContent = `${t.azimuth.toFixed(1)}°`;
    tmEls.el.textContent = `${t.elevation.toFixed(1)}°`;
    tmEls.zoom.textContent = `${t.zoom.toFixed(2)} m`;
    tmEls.explode.textContent = `${Math.round(state.explode * 100)}%`;
    tmEls.read.textContent = `${Math.round(state.explode * 100)}%`;
    tmEls.pan.textContent = `${t.pan.toFixed(2)} m`;
    tmEls.track.textContent = `${state.drive.toFixed(1)} m`;
    tmEls.frames.textContent = `${state.frames} · ${Math.round(fps)} FPS`;
    tmEls.mode.textContent = state.animate
      ? 'MODE ANIMATE'
      : state.explode > 0.02
        ? `MODE EXPLODE ${Math.round(state.explode * 100)}%`
        : 'MODE STATIC';
    tmEls.hint.textContent = t.auto ? 'AUTO-ORBIT / DRAG TO TAKE OVER' : 'FREE / DRAG TO ORBIT';
  }

  requestAnimationFrame(frame);
}

// Debug handle: lets the drawing be measured from the console or a test harness,
// e.g. __TIGER__.bounds('TGR-10') to check a part against the published figures.
window.__TIGER__ = {
  tiger,
  state,
  rig,
  scene,
  camera,
  bounds(id) {
    const target = id ? byId.get(id).group : tiger.root;
    target.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(target);
    return { min: b.min.toArray(), max: b.max.toArray(), size: b.getSize(new THREE.Vector3()).toArray() };
  },
  ids: () => [...byId.keys()],
};

requestAnimationFrame((t) => {
  last = t;
  frame(t);
  const boot = $('#boot');
  boot.classList.add('is-done');
  setTimeout(() => boot.remove(), 600);
});
