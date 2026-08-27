import * as THREE from 'three';

/**
 * Screen-space callout leaders: an HTML label joined to a projected 3D anchor by
 * an SVG elbow line, the way a printed assembly drawing annotates its parts.
 */
export class Callouts {
  constructor({ svg, layer, camera }) {
    this.svg = svg;
    this.layer = layer;
    this.camera = camera;
    this.items = [];
    this._v = new THREE.Vector3();
  }

  build(defs, lookup) {
    this.layer.innerHTML = '';
    while (this.svg.firstChild) this.svg.removeChild(this.svg.firstChild);
    this.items = defs
      .map((def) => {
        const part = lookup(def.id);
        if (!part) return null;
        const label = document.createElement('div');
        label.className = `callout callout--${def.side}`;
        label.textContent = def.text;
        this.layer.appendChild(label);

        const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        line.setAttribute('class', 'leader');
        this.svg.appendChild(line);

        const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        dot.setAttribute('class', 'leader-dot');
        dot.setAttribute('r', '2.5');
        this.svg.appendChild(dot);

        return { def, part, label, line, dot };
      })
      .filter(Boolean);
  }

  setVisible(visible) {
    this.layer.style.display = visible ? '' : 'none';
    this.svg.style.display = visible ? '' : 'none';
  }

  update(width, height) {
    for (const item of this.items) {
      const { def, part, label, line, dot } = item;
      part.worldAnchor(this._v).project(this.camera);
      const behind = this._v.z > 1;
      const ax = (this._v.x * 0.5 + 0.5) * width;
      const ay = (-this._v.y * 0.5 + 0.5) * height;
      const off = def.side === 'left' ? -1 : 1;
      const lx = Math.min(width - 30, Math.max(30, ax + off * 190));
      const ly = Math.min(height - 30, Math.max(30, ay + (def.dy || 0)));

      const hidden = behind || ax < -80 || ax > width + 80;
      label.style.opacity = hidden ? 0 : 1;
      line.style.opacity = hidden ? 0 : 1;
      dot.style.opacity = hidden ? 0 : 1;
      if (hidden) continue;

      label.style.transform = `translate(${off === -1 ? lx - label.offsetWidth : lx}px, ${ly - label.offsetHeight / 2}px)`;
      const elbowX = lx - off * 16;
      line.setAttribute('points', `${ax},${ay} ${elbowX},${ly} ${lx},${ly}`);
      dot.setAttribute('cx', ax);
      dot.setAttribute('cy', ay);
    }
  }
}
