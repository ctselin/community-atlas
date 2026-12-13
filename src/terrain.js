import { localScale, sampleElevation } from './geography.js';

const C = window.Cesium;
const vertexShader = `
in vec3 position3DHigh;
in vec3 position3DLow;
in vec4 color;
in float batchId;
out vec4 v_atlasColor;
void main() {
  v_atlasColor = color;
  gl_Position = czm_modelViewProjectionRelativeToEye * czm_computePosition();
}`;
const fragmentShader = `
in vec4 v_atlasColor;
void main() {
  out_FragColor = v_atlasColor;
}`;

export function coordinateAt(grid, row, col) {
  const [west, south, east, north] = grid.bounds;
  return [
    west + (east - west) * (col + 0.5) / grid.width,
    north - (north - south) * (row + 0.5) / grid.height,
  ];
}

function waterMask(grid, features) {
  const canvas = document.createElement('canvas');
  canvas.width = grid.width;
  canvas.height = grid.height;
  const context = canvas.getContext('2d');
  const [west, south, east, north] = grid.bounds;
  for (const feature of features.filter(item => item.properties.layer === 'water')) {
    const { coordinates, type } = feature.geometry;
    for (const rings of type === 'Polygon' ? [coordinates] : coordinates) {
      context.beginPath();
      for (const ring of rings) {
        ring.forEach(([lon, lat], i) => {
          const x = (lon - west) / (east - west) * grid.width;
          const y = (north - lat) / (north - south) * grid.height;
          if (i === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        });
        context.closePath();
      }
      context.fill('evenodd');
    }
  }
  return context.getImageData(0, 0, grid.width, grid.height).data;
}

export class Terrain {
  constructor(scene, config, grid, basemap) {
    this.scene = scene;
    this.config = config;
    this.grid = grid;
    this.relief = Boolean(grid);
    this.basemap = true;
    this.renderGrid = grid ?? {
      bounds: config.bounds, width: config.terrain.width, height: config.terrain.height,
      unitsPerMeter: 10, values: new Int16Array(config.terrain.width * config.terrain.height),
    };
    this.water = waterMask(this.renderGrid, basemap);
    this.rebuild();
  }

  elevation(lon, lat) {
    return sampleElevation(this.grid, lon, lat);
  }

  sceneHeight(lon, lat) {
    const height = this.relief ? this.elevation(lon, lat) : null;
    return height === null ? 0 : height + this.config.terrain.sceneDatumOffsetM;
  }

  rebuild() {
    if (this.mesh) this.scene.primitives.remove(this.mesh);
    const grid = this.renderGrid;
    const { width, height, values, unitsPerMeter, spacingM } = grid;
    const positions = new Float64Array(width * height * 3);
    const colors = new Uint8Array(width * height * 4);
    const indices = new Uint32Array((width - 1) * (height - 1) * 6);
    const scratch = new C.Cartesian3();
    let index = 0;
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const i = row * width + col;
        const coords = coordinateAt(grid, row, col);
        const z = this.relief ? values[i] / unitsPerMeter + this.config.terrain.sceneDatumOffsetM : 0.25;
        C.Cartesian3.fromDegrees(...coords, z, undefined, scratch);
        positions.set([scratch.x, scratch.y, scratch.z], i * 3);
        const water = this.basemap ? this.water[i * 4 + 3] / 255 : 0;
        const lightSlope = this.relief && col > 0 && col < width - 1 && row > 0 && row < height - 1
          ? (values[i + 1] - values[i - 1]) / (2 * unitsPerMeter * spacingM[0]) +
            (values[i + width] - values[i - width]) / (2 * unitsPerMeter * spacingM[1]) : 0;
        const tone = Math.max(-33, Math.min(23, lightSlope * 36)) - Math.max(0, values[i] / unitsPerMeter - 76) * 0.19;
        const land = this.basemap ? [207, 211, 185] : [216, 216, 207];
        const river = [151, 179, 184];
        colors.set([...land.map((value, channel) => (value + (this.relief ? tone : 0)) * (1 - water) + river[channel] * water), 255], i * 4);
        if (row < height - 1 && col < width - 1) {
          indices.set([i, i + width, i + 1, i + 1, i + width, i + width + 1], index);
          index += 6;
        }
      }
    }
    this.mesh = this.scene.primitives.add(new C.Primitive({
      allowPicking: false, asynchronous: false,
      geometryInstances: new C.GeometryInstance({
        geometry: new C.Geometry({
          attributes: {
            position: new C.GeometryAttribute({ componentDatatype: C.ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: positions }),
            color: new C.GeometryAttribute({ componentDatatype: C.ComponentDatatype.UNSIGNED_BYTE, componentsPerAttribute: 4, normalize: true, values: colors }),
          },
          indices,
          primitiveType: C.PrimitiveType.TRIANGLES,
          boundingSphere: C.BoundingSphere.fromVertices(positions),
        }),
      }),
      appearance: new C.Appearance({
        vertexShaderSource: vertexShader, fragmentShaderSource: fragmentShader,
        translucent: false, closed: false, renderState: { depthTest: { enabled: true } },
      }),
    }));
    this.scene.requestRender();
  }

  contourCollection() {
    const lines = new C.PolylineCollection();
    if (!this.grid) return lines;
    const { width, height, values, unitsPerMeter } = this.grid;
    const interval = this.config.terrain.contourIntervalM * unitsPerMeter;
    function edge(a, b, heights, points, level) {
      const ratio = (level - heights[a]) / (heights[b] - heights[a]);
      return points[a].map((value, i) => value + (points[b][i] - value) * ratio);
    }
    for (let row = 0; row < height - 1; row++) {
      for (let col = 0; col < width - 1; col++) {
        const i = row * width + col;
        const heights = [values[i], values[i + 1], values[i + width], values[i + width + 1]];
        const min = Math.min(...heights);
        const max = Math.max(...heights);
        const first = (Math.floor(min / interval) + 1) * interval;
        if (first > max) continue;
        const points = [
          coordinateAt(this.grid, row, col), coordinateAt(this.grid, row, col + 1),
          coordinateAt(this.grid, row + 1, col), coordinateAt(this.grid, row + 1, col + 1),
        ];
        for (let level = first; level <= max; level += interval) {
          for (const triangle of [[0, 1, 2], [1, 2, 3]]) {
            const crossings = [];
            for (let j = 0; j < 3; j++) {
              const a = triangle[j];
              const b = triangle[(j + 1) % 3];
              if ((heights[a] < level) !== (heights[b] < level)) crossings.push(edge(a, b, heights, points, level));
            }
            if (crossings.length !== 2 || crossings[0].every((value, j) => value === crossings[1][j])) continue;
            const z = level / unitsPerMeter + this.config.terrain.sceneDatumOffsetM + 0.6;
            lines.add({
              positions: crossings.map(point => C.Cartesian3.fromDegrees(...point, z)),
              width: 1.15,
              material: C.Material.fromType('Color', { color: C.Color.fromCssColorString('#68765e').withAlpha(0.62) }),
            });
          }
        }
      }
    }
    return lines;
  }
}

export function drape(points, terrain, offset = 0.7) {
  const output = [];
  const scales = localScale(points[0][1]);
  for (let i = 1; i < points.length; i++) {
    const start = points[i - 1];
    const end = points[i];
    const diffs = [end[0] - start[0], end[1] - start[1]];
    const segments = Math.max(1, Math.ceil(Math.hypot(...diffs.map((value, j) => value * scales[j])) / 10));
    for (let j = 0; j < segments; j++) {
      const [lon, lat] = start.map((value, k) => value + diffs[k] * j / segments);
      output.push(C.Cartesian3.fromDegrees(lon, lat, terrain.sceneHeight(lon, lat) + offset));
    }
  }
  const [lon, lat] = points.at(-1);
  output.push(C.Cartesian3.fromDegrees(lon, lat, terrain.sceneHeight(lon, lat) + offset));
  return output;
}
