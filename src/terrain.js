import { localScale, sampleElevation } from './geography.js';

const C = window.Cesium;
const vertexShader = `
in vec3 position3DHigh;
in vec3 position3DLow;
in vec4 color;
in float atlasElevation;
in float batchId;
out vec4 v_atlasColor;
out float v_atlasElevation;
void main() {
  v_atlasColor = color;
  v_atlasElevation = atlasElevation;
  gl_Position = czm_modelViewProjectionRelativeToEye * czm_computePosition();
}`;
const fragmentShader = `
in vec4 v_atlasColor;
in float v_atlasElevation;
void main() {
  czm_materialInput materialInput;
  materialInput.st = vec2(v_atlasElevation, 0.0);
  materialInput.normalEC = vec3(0.0, 0.0, 1.0);
  czm_material contour = czm_getMaterial(materialInput);
  out_FragColor = vec4(mix(v_atlasColor.rgb, contour.diffuse, contour.alpha * (1.0 - v_atlasColor.a)), 1.0);
}`;
const contourShader = `
czm_material czm_getMaterial(czm_materialInput materialInput) {
  czm_material material = czm_getDefaultMaterial(materialInput);
  float level = materialInput.st.x / intervalM;
  float distanceToLine = abs(fract(level + 0.5) - 0.5);
  float gradient = fwidth(level);
  float pixel = max(gradient, 0.0001);
  float line = 1.0 - smoothstep(pixel * 0.35, pixel * 1.05, distanceToLine);
  float readableScale = smoothstep(0.0002, 0.002, gradient) * (1.0 - smoothstep(0.28, 0.65, pixel));
  material.diffuse = vec3(0.31, 0.39, 0.29);
  material.alpha = showContours * line * readableScale * 0.68;
  return material;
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
    this.contours = false;
    this.material = new C.Material({
      fabric: { uniforms: { intervalM: config.terrain.contourIntervalM, showContours: 0.0 }, source: contourShader },
      translucent: false,
    });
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
    const elevations = Float32Array.from(values, value => value / unitsPerMeter);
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
        const waterMaskValue = this.water[i * 4 + 3];
        const water = this.basemap ? waterMaskValue / 255 : 0;
        const lightSlope = this.relief && col > 0 && col < width - 1 && row > 0 && row < height - 1
          ? (values[i + 1] - values[i - 1]) / (2 * unitsPerMeter * spacingM[0]) +
            (values[i + width] - values[i - width]) / (2 * unitsPerMeter * spacingM[1]) : 0;
        const tone = Math.max(-33, Math.min(23, lightSlope * 36)) - Math.max(0, values[i] / unitsPerMeter - 76) * 0.19;
        const land = this.basemap ? [207, 211, 185] : [216, 216, 207];
        const river = [151, 179, 184];
        colors.set([...land.map((value, channel) => (value + (this.relief ? tone : 0)) * (1 - water) + river[channel] * water), waterMaskValue], i * 4);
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
            atlasElevation: new C.GeometryAttribute({ componentDatatype: C.ComponentDatatype.FLOAT, componentsPerAttribute: 1, values: elevations }),
          },
          indices,
          primitiveType: C.PrimitiveType.TRIANGLES,
          boundingSphere: C.BoundingSphere.fromVertices(positions),
        }),
      }),
      appearance: new C.Appearance({
        vertexShaderSource: vertexShader, fragmentShaderSource: fragmentShader,
        material: this.material,
        translucent: false, closed: false, renderState: { depthTest: { enabled: true } },
      }),
    }));
    this.setContours(this.contours);
    this.scene.requestRender();
  }

  setContours(show) {
    this.contours = show;
    this.material.uniforms.showContours = this.relief && show ? 1.0 : 0.0;
    this.scene.requestRender();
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
