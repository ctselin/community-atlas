import { metersToFeet } from './geography.js';
import { gablePlan, roofRise } from './gable.js';

const C = window.Cesium;
const normal = C.Color.fromCssColorString('#f1e4cf');
const outlineColor = C.Color.fromCssColorString('#273e43');
const roofColors = ['#d3c7b9', '#fffaf6'].map(color => C.Color.fromCssColorString(color));
const roofPalette = {
  brick: ['#893f3b','#c66b59'], slate: ['#6a717a','#a9afb4'], silver: ['#a8a7a3','#ece9e4'],
  blue: ['#566e87','#95b1c8'], sage: ['#526c5f','#8da493'], taupe: ['#947c69','#c7af99'],
};
const wallPalette = { barn:'#c46452', log:'#916749', rose:'#da9e94', ivory:'#fffaf5', sand:'#d3b999' };
const footprintPosition = ([lon, lat]) => C.Cartesian3.fromDegrees(lon, lat);
const hierarchy = (rings, position = footprintPosition) => new C.PolygonHierarchy(
  rings[0].slice(0, -1).map(position),
  rings.slice(1).map(ring => new C.PolygonHierarchy(ring.slice(0, -1).map(position))),
);

export class Buildings {
  constructor(scene, source, labels, terrain, records, footprints, base) {
    this.source = source;
    this.labels = labels;
    this.terrain = terrain;
    this.base = base;
    this.scene = scene;
    this.colors = true;
    this.records = new Map(records.map(building => [building.id, building]));
    this.footprints = new Map(footprints.map(feature => [feature.id, feature.geometry]));
    this.roofs = new Map(records.map(({ id }) => [
      id, this.polygons(id).map(rings => gablePlan(rings, window.polygonClipping.intersection)),
    ]));
    this.entities = new Map();
    this.selected = null;
    this.details = new Map();
    this.candidates = records.filter(r => r.model?.uri);
    scene.preRender.addEventListener(() => this.updateDetails());
    this.storageKey = `community-atlas:${terrain.config.id}:edits:1`;
    try {
      const stored = JSON.parse(localStorage.getItem(this.storageKey) ?? '{}');
      this.edits = Object.fromEntries(Object.entries(stored).filter(([id, edit]) => this.records.has(id) &&
        edit && Number.isFinite(edit.heightM) && edit.heightM > 0 && edit.heightM <= 150));
    } catch {
      this.edits = {};
    }
    this.rebuild();
  }

  polygons(id) {
    const geometry = this.footprints.get(id);
    return geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  }

  get(id) {
    const record = this.records.get(id);
    const edit = this.edits[id];
    if (!edit) return record;
    return { ...record, ...edit,
      model: edit.heightM === record.heightM ? record.model : null,
      geometryVersion: edit.heightM !== record.heightM
        ? `${record.geometryVersion}+local-${edit.heightM.toFixed(3)}` : record.geometryVersion,
      verification: { ...record.verification,
        name: edit.name === record.name ? record.verification.name : edit.name ? 'Estimated' : null,
        height: edit.heightM === record.heightM ? record.verification.height : 'Estimated',
        roof: edit.roofType === record.roofType ? record.verification.roof : edit.roofType ? 'Estimated' : null },
      heightBasis: edit.heightM === record.heightM ? record.heightBasis : 'Browser-local estimate',
    };
  }

  save(id, fields) {
    this.edits[id] = { ...fields, localEdit: true, lastUpdated: new Date().toISOString().slice(0, 10) };
    return this.persist();
  }

  persist() {
    this.rebuild();
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.edits));
      return true;
    } catch {
      return false;
    }
  }

  select(id) {
    this.selected = id;
    this.scene.requestRender();
  }

  updateDetails() {
    const { camera, canvas } = this.scene;
    for (const { id } of this.candidates) {
      const record = this.get(id);
      const active = this.details.has(id);
      const point = C.SceneTransforms.worldToWindowCoordinates(this.scene,
        C.Cartesian3.fromDegrees(...record.coordinates, this.terrain.sceneHeight(...record.coordinates)));
      const margin = active ? 0.6 : 0.4;
      const visible = point && Math.abs(point.x / canvas.clientWidth - 0.5) < 0.5 + margin
        && Math.abs(point.y / canvas.clientHeight - 0.5) < 0.5 + margin;
      const wanted = visible && this.source.show && this.colors && record.model?.uri
        && camera.frustum.width < (active ? 550 : 450);
      if (wanted && !active) this.loadDetailedModel(record);
      if (!wanted && active) this.removeDetailedModel(id);
    }
  }

  removeDetailedModel(id) {
    const state = this.details.get(id);
    this.details.delete(id);
    if (state?.model) this.scene.primitives.remove(state.model);
    this.entities.get(id)?.forEach(entity => { entity.show = true; });
    if (this.scene.canvas.dataset.detail === id) delete this.scene.canvas.dataset.detail;
  }

  async loadDetailedModel(record) {
    const { id } = record;
    const state = {};
    this.details.set(id, state);
    const current = () => this.details.get(id) === state;
    const [lon, lat] = record.coordinates;
    const z = this.terrain.sceneHeight(lon, lat) + (record.model.verticalOffsetM ?? 0);
    const position = C.Cartesian3.fromDegrees(lon, lat, z);
    const modelMatrix = C.Transforms.headingPitchRollToFixedFrame(position,
      new C.HeadingPitchRoll(C.Math.toRadians(record.model.headingDegrees ?? 0), 0, 0));
    try {
      const detail = await C.Model.fromGltfAsync({
        url: new URL(record.model.uri, this.base).href, modelMatrix,
        scale: record.model.scale ?? 1, id: this.entities.get(id)[0],
        silhouetteColor: outlineColor, silhouetteSize: 0,
      });
      if (!current()) {
        detail.destroy();
        return;
      }
      const showDetail = () => {
        if (!current()) return;
        this.entities.get(id)?.forEach(entity => { entity.show = false; });
        this.scene.canvas.dataset.detail = id;
        this.scene.requestRender();
      };
      if (detail.ready) showDetail();
      else detail.readyEvent.addEventListener(showDetail);
      detail.errorEvent.addEventListener(error => {
        if (!current()) return;
        this.removeDetailedModel(id);
        this.details.set(id, {});
        console.warn(`Detailed model for ${id} could not be rendered.`, error);
        this.scene.requestRender();
      });
      state.model = this.scene.primitives.add(detail);
      this.scene.requestRender();
    } catch (error) {
      if (current()) console.warn(`Detailed model for ${id} could not be loaded.`, error);
    }
  }

  massing(id, collection, flat = false) {
    const record = this.get(id);
    const [lon, lat] = record.coordinates;
    const z = flat ? 0 : this.terrain.relief ? this.terrain.sceneHeight(lon, lat) : 0.25;
    const roof = z + record.heightM;
    const properties = { buildingId: id };
    const polygons = this.polygons(id);
    const is3D = this.scene.mode === C.SceneMode.SCENE3D;
    const wall = this.colors && wallPalette[record.wallColor] ? C.Color.fromCssColorString(wallPalette[record.wallColor]) : normal;
    const palette = this.colors && roofPalette[record.roofColor];
    const shades = palette ? palette.map(hex => C.Color.fromCssColorString(hex)) : roofColors;

    const entities = polygons.flatMap((rings, i) => {
      const minimum = Math.min(z, ...rings[0].map(point => flat ? z : this.terrain.sceneHeight(...point)));
      const plan = this.roofs.get(id)[i];
      const rise = roofRise(plan.width, record.heightM);
      const eave = roof - rise;
      const parts = [collection.add({
        name: record.name ?? id,
        properties,
        polygon: {
          hierarchy: hierarchy(rings), height: Math.min(eave - 0.02, Math.max(0.25, minimum - 0.6)),
          extrudedHeight: is3D ? eave : roof,
          material: wall, outline: false,
          arcType: C.ArcType.GEODESIC,
        },
      })];
      if (!is3D) return parts;
      const altitude = ([, , factor]) => eave + rise * factor;
      const roofPosition = point => C.Cartesian3.fromDegrees(point[0], point[1], altitude(point));
      for (const ring of plan.walls) {
        parts.push(collection.add({ properties, wall: {
          positions: ring.map(footprintPosition), maximumHeights: ring.map(altitude),
          minimumHeights: ring.map(() => eave), material: wall,
        } }));
      }
      plan.slopes.forEach((slope, side) => {
        for (const roofRings of slope) {
          parts.push(collection.add({ properties, polygon: {
            hierarchy: hierarchy(roofRings, roofPosition), perPositionHeight: true,
            material: shades[side],
          } }));
        }
      });
      return parts;
    });
    return { entities, roof, properties };
  }

  rebuild() {
    for (const id of this.details.keys()) this.removeDetailedModel(id);
    this.source.entities.suspendEvents();
    this.labels.entities.suspendEvents();
    this.source.entities.removeAll();
    this.labels.entities.removeAll();
    this.entities.clear();
    for (const id of this.records.keys()) {
      const record = this.get(id);
      const [lon, lat] = record.coordinates;
      const { entities, roof, properties } = this.massing(id, this.source.entities);
      this.entities.set(id, entities);
      this.labels.entities.add({
        position: C.Cartesian3.fromDegrees(lon, lat, roof + 2),
        properties,
        label: { text: record.name ?? id, font: '11px Segoe UI', fillColor: C.Color.WHITE,
          showBackground: true, backgroundColor: C.Color.fromCssColorString('#262729dd'),
          pixelOffset: new C.Cartesian2(0, -6), distanceDisplayCondition: new C.DistanceDisplayCondition(0, 3200) },
      });
    }
    this.source.entities.resumeEvents();
    this.labels.entities.resumeEvents();
    this.terrain.updateShadows(this);
    this.select(this.selected);
  }

  export() {
    const data = [...this.records.keys()].map(id => ({ ...this.get(id), footprint: this.footprints.get(id) }));
    const file = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${this.terrain.config.id}-buildings.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function formatHeight(value, digits = 0) {
  return value == null ? 'Unknown' : `${metersToFeet(value).toLocaleString('en-US', { maximumFractionDigits: digits })} ft`;
}
