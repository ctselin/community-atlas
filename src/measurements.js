import { FEET_PER_METER, localScale, polygonArea } from './geography.js';
import { formatHeight } from './buildings.js';

const C = window.Cesium;
const color = C.Color.fromCssColorString('#166145');
const cross = ([a, b], [c, d]) => a * d - b * c;
const difference = (a, b) => [a[0] - b[0], a[1] - b[1]];
const nearest = (p, a, b) => {
  const [dx, dy] = difference(b, a);
  const d2 = dx ** 2 + dy ** 2;
  const t = d2 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / d2)) : 0;
  return [a[0] + t * dx, a[1] + t * dy];
};

function insideRing([x, y], ring) {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1];
    const [bx, by] = ring[i];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

export function separation(left, right) {
  const origin = left[0][0][0];
  const scale = localScale(origin[1]);
  const project = point => point.map((value, i) => (value - origin[i]) * scale[i]);
  const unproject = point => point.map((value, i) => value / scale[i] + origin[i]);
  const segments = polygons => polygons.flatMap(rings => rings.flatMap(ring =>
    ring.slice(1).map((point, i) => [project(ring[i]), project(point)])));
  const within = (point, polygons) => polygons.some(rings => insideRing(point, rings[0]) &&
    rings.slice(1).every(ring => !insideRing(point, ring)));
  for (const [a, b] of [[left, right], [right, left]]) {
    const overlap = a.find(polygon => within(polygon[0][0], b));
    if (overlap) return { distance: 0, points: [overlap[0][0], overlap[0][0]] };
  }
  let best = Infinity;
  let points;
  for (const [a, b] of segments(left)) {
    for (const [c, d] of segments(right)) {
      const r = difference(b, a);
      const s = difference(d, c);
      const delta = difference(c, a);
      const denominator = cross(r, s);
      const t = cross(delta, s) / denominator;
      const u = cross(delta, r) / denominator;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
        const intersection = unproject([a[0] + r[0] * t, a[1] + r[1] * t]);
        return { distance: 0, points: [intersection, intersection] };
      }
      for (const [p, q] of [[a, nearest(a, c, d)], [b, nearest(b, c, d)], [c, nearest(c, a, b)], [d, nearest(d, a, b)]]) {
        const value = Math.hypot(...difference(p, q));
        if (value < best) {
          best = value;
          points = [unproject(p), unproject(q)];
        }
      }
    }
  }
  return { distance: best, points };
}

const instructions = {
  distance: 'Click two points to measure horizontal distance.',
  separation: 'Click two buildings to measure the shortest footprint separation.',
  area: 'Click a perimeter in order. Finish area after at least three points.',
  elevation: 'Click the map to sample the source DEM.',
  height: 'Click a building to read its model height and verification status.',
};

export class Measurements {
  constructor(source, terrain, buildings, ui, requestRender) {
    Object.assign(this, { source, terrain, buildings, ui, requestRender });
    this.reset();
  }

  reset(mode = null) {
    this.mode = mode;
    this.points = [];
    this.areaComplete = false;
    this.buildingId = null;
    this.source.entities.removeAll();
    this.ui(instructions[mode] ?? '', mode, false);
    this.requestRender();
  }

  position(point, rise = 1.4) {
    return C.Cartesian3.fromDegrees(...point, this.terrain.sceneHeight(...point) + rise);
  }

  marker(point) {
    this.source.entities.add({ position: this.position(point), point: { color, pixelSize: 7, outlineColor: C.Color.WHITE, outlineWidth: 1 } });
  }

  line(points) {
    this.source.entities.add({ polyline: {
      positions: points.map(point => this.position(point)), width: 3,
      material: color, depthFailMaterial: color, arcType: C.ArcType.GEODESIC,
    } });
  }

  pick(point, id) {
    if (this.mode === 'height') {
      if (!id) return;
      const building = this.buildings.get(id);
      this.source.entities.removeAll();
      const p = building.coordinates;
      const bottom = this.position(p, 0.3);
      const top = this.position(p, building.heightM + 0.3);
      this.source.entities.add({ polyline: { positions: [bottom, top], width: 4, material: color, depthFailMaterial: color, arcType: C.ArcType.NONE } });
      this.ui(`${id} · ${formatHeight(building.heightM, 1)} · ${building.verification.height ?? 'Unknown'}`, this.mode, false);
    } else if (this.mode === 'separation') {
      if (!id) return;
      if (!this.buildingId || id === this.buildingId) {
        this.source.entities.removeAll();
        this.buildingId = id;
        this.marker(this.buildings.get(id).coordinates);
        this.ui(`${id} selected. Click another building.`, this.mode, false);
      } else {
        const result = separation(this.buildings.polygons(this.buildingId), this.buildings.polygons(id));
        this.source.entities.removeAll();
        result.points.forEach(position => this.marker(position));
        if (result.distance > 0) this.line(result.points);
        this.ui(`Footprint separation · ${formatHeight(result.distance, 1)}`, this.mode, false);
        this.buildingId = null;
      }
    } else if (point) {
      if (this.mode === 'elevation') {
        this.source.entities.removeAll();
        this.marker(point);
        const value = this.terrain.elevation(...point);
        this.ui(value === null ? 'Source elevation is unavailable at this point.' :
          `${formatHeight(value, 1)} · ${this.terrain.config.terrain.verticalDatum}`, this.mode, false);
      } else if (this.mode === 'distance') {
        if (this.points.length === 2) {
          this.points = [];
          this.source.entities.removeAll();
        }
        this.points.push(point);
        this.marker(point);
        if (this.points.length === 2) {
          const [a, b] = this.points;
          this.line(this.points);
          const length = new C.EllipsoidGeodesic(C.Cartographic.fromDegrees(...a), C.Cartographic.fromDegrees(...b)).surfaceDistance;
          this.ui(`Horizontal distance · ${formatHeight(length, 1)}`, this.mode, false);
        } else {
          this.ui('First point marked. Click the end point.', this.mode, false);
        }
      } else if (this.mode === 'area') {
        if (this.areaComplete) {
          this.points = [];
          this.areaComplete = false;
          this.source.entities.removeAll();
        }
        this.points.push(point);
        this.marker(point);
        if (this.points.length > 1) this.line(this.points.slice(-2));
        this.ui(`${this.points.length} points marked. ${this.points.length >= 3 ? 'Add more or finish area.' : 'Continue around the perimeter.'}`,
          this.mode, this.points.length >= 3);
      }
    }
    this.requestRender();
  }

  finish() {
    if (this.mode !== 'area' || this.points.length < 3 || this.areaComplete) return;
    this.line([this.points.at(-1), this.points[0]]);
    const area = polygonArea([this.points]) * FEET_PER_METER ** 2;
    this.areaComplete = true;
    this.ui(`Area · ${Math.round(area).toLocaleString('en-US')} sq ft`, this.mode, false);
    this.requestRender();
  }
}
