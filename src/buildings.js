import { metersToFeet } from './geography.js';
import { gablePlan, roofRise } from './gable.js';

const C = window.Cesium;
const normal = C.Color.fromCssColorString('#ffffff');
const selectedColor = C.Color.fromCssColorString('#c35e39');
const outline = C.Color.fromCssColorString('#66696a');
const selectedOutline = C.Color.fromCssColorString('#722d19');
const roofColors = ['#717579', '#d5d6d4'].map(color => C.Color.fromCssColorString(color));
const redRoof = ['#833b36', '#c97563'].map(color => C.Color.fromCssColorString(color));
const selectedRoofColors = ['#a83c22', '#ed9a6d'].map(color => C.Color.fromCssColorString(color));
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
    this.records = new Map(records.map(building => [building.id, building]));
    this.footprints = new Map(footprints.map(feature => [feature.id, feature.geometry]));
    this.roofs = new Map(records.map(({ id }) => [
      id, this.polygons(id).map(rings => gablePlan(rings, window.polygonClipping.intersection)),
    ]));
    this.entities = new Map();
    this.selected = null;
    this.modelRequest = 0;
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
      geometryVersion: edit.heightM !== record.heightM && !record.model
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
    const previous = this.selected;
    this.selected = id;
    if (previous !== id) this.removeDetailedModel();
    if (id && !this.detailedModel && !this.pendingModel) this.loadDetailedModel(id);
    this.scene.requestRender();
  }

  removeDetailedModel() {
    this.modelRequest++;
    this.pendingModel = false;
    if (!this.detailedModel) return;
    this.scene.primitives.remove(this.detailedModel);
    this.detailedModel = null;
    this.entities.get(this.detailedModelId)?.forEach(entity => { entity.show = true; });
  }

  async loadDetailedModel(id) {
    const record = this.get(id);
    if (!record.model?.uri || this.scene.mode !== C.SceneMode.SCENE3D) return;
    const request = ++this.modelRequest;
    this.pendingModel = true;
    const [lon, lat] = record.coordinates;
    const z = this.terrain.sceneHeight(lon, lat) + (record.model.verticalOffsetM ?? 0);
    const position = C.Cartesian3.fromDegrees(lon, lat, z);
    const modelMatrix = C.Transforms.headingPitchRollToFixedFrame(position,
      new C.HeadingPitchRoll(C.Math.toRadians(record.model.headingDegrees ?? 0), 0, 0));
    try {
      const detail = await C.Model.fromGltfAsync({
        url: new URL(record.model.uri, this.base).href, modelMatrix,
        scale: record.model.scale ?? 1, id: this.entities.get(id)[0],
        silhouetteColor: selectedColor, silhouetteSize: 2,
      });
      if (request !== this.modelRequest) {
        detail.destroy();
        return;
      }
      const showDetail = () => {
        if (request !== this.modelRequest) return;
        this.entities.get(id)?.forEach(entity => { entity.show = false; });
        this.scene.requestRender();
      };
      if (detail.ready) showDetail();
      else detail.readyEvent.addEventListener(showDetail);
      detail.errorEvent.addEventListener(error => {
        if (request !== this.modelRequest) return;
        this.removeDetailedModel();
        console.warn(`Detailed model for ${id} could not be rendered.`, error);
        this.scene.requestRender();
      });
      this.detailedModelId = id;
      this.detailedModel = this.scene.primitives.add(detail);
      this.scene.requestRender();
    } catch (error) {
      if (request === this.modelRequest) console.warn(`Detailed model for ${id} could not be loaded.`, error);
    } finally {
      if (request === this.modelRequest) this.pendingModel = false;
    }
  }

  rebuild() {
    this.removeDetailedModel();
    this.source.entities.suspendEvents();
    this.labels.entities.suspendEvents();
    this.source.entities.removeAll();
    this.labels.entities.removeAll();
    this.entities.clear();
    for (const id of this.records.keys()) {
      const record = this.get(id);
      const [lon, lat] = record.coordinates;
      const z = this.terrain.relief ? this.terrain.sceneHeight(lon, lat) : 0.25;
      const roof = z + record.heightM;
      const properties = { buildingId: id };
      const polygons = this.polygons(id);
      const is3D = this.scene.mode === C.SceneMode.SCENE3D;
      const material = (color, highlight = selectedColor) => new C.ColorMaterialProperty(new C.CallbackProperty(
        () => this.selected === id ? highlight : color, false,
      ));
      const border = new C.CallbackProperty(() => this.selected === id ? selectedOutline : outline, false);
      const entities = polygons.flatMap((rings, i) => {
        const minimum = Math.min(z, ...rings[0].map(point => this.terrain.sceneHeight(...point)));
        const plan = this.roofs.get(id)[i];
        const rise = roofRise(plan.width, record.heightM);
        const eave = roof - rise;
        const parts = [this.source.entities.add({
          name: record.name ?? id,
          properties,
          polygon: {
            hierarchy: hierarchy(rings), height: Math.min(eave - 0.02, Math.max(0.25, minimum - 0.6)),
            extrudedHeight: is3D ? eave : roof,
            material: material(normal), outline: true, outlineColor: border,
            arcType: C.ArcType.GEODESIC,
          },
        })];
        if (!is3D) return parts;
        const altitude = ([, , factor]) => eave + rise * factor;
        const roofPosition = point => C.Cartesian3.fromDegrees(point[0], point[1], altitude(point));
        for (const ring of plan.walls) {
          parts.push(this.source.entities.add({ properties, wall: {
            positions: ring.map(footprintPosition), maximumHeights: ring.map(altitude),
            minimumHeights: ring.map(() => eave), material: material(normal),
          } }));
        }
        plan.slopes.forEach((slope, side) => {
          for (const roofRings of slope) {
            parts.push(this.source.entities.add({ properties, polygon: {
              hierarchy: hierarchy(roofRings, roofPosition), perPositionHeight: true,
              material: material(record.roofColor === 'red' ? redRoof[side] : roofColors[side], selectedRoofColors[side]),
            } }));
          }
        });
        return parts;
      });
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
