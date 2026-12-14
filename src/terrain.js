import { localScale, sampleElevation } from './geography.js';

const C = window.Cesium;
const vertexShader = `
in vec3 position3DHigh;
in vec3 position3DLow;
in vec4 color;
in float atlasElevation;
in vec2 atlasUv;
in float batchId;
out vec4 v_atlasColor;
out float v_atlasElevation;
out vec2 v_atlasUv;
void main() {
  v_atlasColor = color;
  v_atlasElevation = atlasElevation;
  v_atlasUv = atlasUv;
  gl_Position = czm_modelViewProjectionRelativeToEye * czm_computePosition();
}`;
const fragmentShader = `
in vec4 v_atlasColor;
in float v_atlasElevation;
in vec2 v_atlasUv;
void main() {
  czm_materialInput materialInput;
  materialInput.st = vec2(v_atlasElevation, 0.0);
  materialInput.normalEC = vec3(0.0, 0.0, 1.0);
  czm_material contour = czm_getMaterial(materialInput);
  vec2 features = atlasSurfaceFeatures(v_atlasUv);
  float water = features.r;
  vec3 land = mix(v_atlasColor.rgb, contour.diffuse, contour.alpha * (1.0 - water));
  out_FragColor = vec4(atlasSurface(land, water, features.g, v_atlasUv), 1.0);
}`;
const contourShader = `
vec2 atlasSurfaceFeatures(vec2 uv) {
  return texture(surfaceMask, uv).rg;
}
vec3 atlasSurface(vec3 land, float water, float runway, vec2 uv) {
  float fill = showWater * smoothstep(0.44, 0.56, water);
  float edge = showWater * (1.0 - smoothstep(0.08, 0.39, abs(water - 0.5)));
  vec2 pos = uv * shadeTransform.xy + shadeTransform.zw;
  vec2 shade = texture(shadeMask, clamp(pos, 0.0, 1.0)).rg;
  float shadow = max(shade.r * showBuildings, shade.g * showTrees);
  float grain = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584)))) - 0.5;
  vec3 paper = land - shadow * vec3(0.305, 0.29, 0.259) + grain * 0.061;
  vec3 surface = mix(paper, vec3(0.59, 0.725, 0.755) + grain * 0.022, fill);
  surface = mix(surface, vec3(0.46, 0.415, 0.337), edge * 0.29);
  return mix(surface, vec3(0.48, 0.49, 0.49), showWater * runway * 0.78);
}
czm_material czm_getMaterial(czm_materialInput materialInput) {
  czm_material material = czm_getDefaultMaterial(materialInput);
  float level = materialInput.st.x / intervalM;
  float distanceToLine = abs(fract(level + 0.5) - 0.5);
  float gradient = fwidth(level);
  float pixel = max(gradient, 0.0001);
  float line = 1.0 - smoothstep(pixel * 0.35, pixel * 1.05, distanceToLine);
  float readableScale = smoothstep(0.0002, 0.002, gradient) * (1.0 - smoothstep(0.28, 0.65, pixel));
  material.diffuse = vec3(0.43, 0.44, 0.44);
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

function surfaceMask(grid, features) {
  const canvas = document.createElement('canvas');
  const scale = 2048 / Math.max(grid.width, grid.height);
  canvas.width = Math.round(grid.width * scale);
  canvas.height = Math.round(grid.height * scale);
  const context = canvas.getContext('2d');
  context.fillStyle = '#000';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const [west, south, east, north] = grid.bounds;
  for (const feature of features) {
    const { layer, kind, widthM } = feature.properties;
    if (layer !== 'water' && !(kind === 'runway' && widthM)) continue;
    context.fillStyle = layer === 'water' ? '#f00' : '#0f0';
    const { coordinates, type } = feature.geometry;
    for (const rings of type === 'Polygon' ? [coordinates] : coordinates) {
      context.beginPath();
      for (const ring of rings) {
        ring.forEach(([lon, lat], i) => {
          const x = (lon - west) / (east - west) * canvas.width;
          const y = (north - lat) / (north - south) * canvas.height;
          if (i === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        });
        context.closePath();
      }
      context.fill('evenodd');
    }
  }
  return canvas;
}

export class Terrain {
  constructor(scene, config, grid, basemap) {
    this.scene = scene;
    this.config = config;
    this.grid = grid;
    this.relief = Boolean(grid);
    this.basemap = true;
    this.contours = false;
    this.renderGrid = grid ?? {
      bounds: config.bounds, width: config.terrain.width, height: config.terrain.height,
      unitsPerMeter: 10, values: new Int16Array(config.terrain.width * config.terrain.height),
    };
    // A metre per texel in the town centre. Outside the crop the border is black.
    const [west, south, east, north] = this.renderGrid.bounds;
    const [x, y] = config.focus;
    const [sx, sy] = localScale(y);
    this.project = ([lon, lat]) => [1536 + (lon-x)*sx, 768 + (y-lat)*sy];
    const shadeTransform = new C.Cartesian4((east-west)*sx/3072, (north-south)*sy/1536,
      0.5+(west-x)*sx/3072, 0.5+(south-y)*sy/1536);
    this.material = new C.Material({
      fabric: { uniforms: {
        shadeMask: C.Material.DefaultImageId, shadeTransform, showBuildings: 1.0, showTrees: 1.0,
        intervalM: config.terrain.contourIntervalM, showContours: 0.0,
        surfaceMask: surfaceMask(this.renderGrid, basemap), showWater: 1.0,
      }, source: contourShader },
      translucent: false,
    });
    this.rebuild();
  }

  updateShadows(buildings = this.buildings) {
    this.buildings = buildings;
    const mask = document.createElement('canvas');
    mask.width = 3072;
    mask.height = 1536;
    const ctx = mask.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, mask.width, mask.height);
    ctx.beginPath();
    ctx.rect(3, 3, mask.width-6, mask.height-6);
    ctx.clip();
    // Sample a fixed studio light at different heights for a soft contact edge.
    for (const id of buildings.records.keys()) {
      const h = buildings.get(id).heightM;
      for (const rings of buildings.polygons(id)) {
        const path = new Path2D();
        for (const ring of rings) {
          ring.forEach((p,i) => path[i ? 'lineTo' : 'moveTo'](...this.project(p)));
          path.closePath();
        }
        ctx.resetTransform();
        ctx.strokeStyle = 'rgba(255,0,0,0.82)';
        ctx.lineWidth = 1.35;
        ctx.stroke(path);
        for (let i=0; i<6; i++) {
          ctx.setTransform(1,0,0,1,-h*i/12,h*i/27);
          ctx.fillStyle = 'rgba(255,0,0,' + (0.36-i*0.05) + ')';
          ctx.fill(path, 'evenodd');
        }
      }
    }
    ctx.resetTransform();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = '#006900';
    ctx.beginPath();
    for (const { point, height } of this.trees ?? []) {
      const [x,y] = this.project(point);
      ctx.moveTo(x,y);
      ctx.ellipse(x-height*0.19,y+height*0.08,height*0.29,height*0.16,-0.42,0,2*Math.PI);
    }
    ctx.fill();
    this.material.uniforms.shadeMask = mask;
    this.scene.requestRender();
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
    this.mesh = this.scene.primitives.add(new C.PrimitiveCollection());
    const grid = this.renderGrid;
    // Each patch gets its own bounding sphere. Shared edge samples keep the
    // original DEM triangles continuous and permit offscreen GPU culling.
    for (let y = 0; y < grid.height - 1; y += 72) {
      for (let x = 0; x < grid.width - 1; x += 96) {
        this.addPatch(x, y, Math.min(97, grid.width - x), Math.min(73, grid.height - y));
      }
    }
    this.material.uniforms.showWater = this.basemap ? 1.0 : 0.0;
    this.setContours(this.contours);
    this.scene.requestRender();
  }

  addPatch(x, y, cols, rows) {
    const grid = this.renderGrid;
    const { width, height, values, unitsPerMeter, spacingM } = grid;
    const count = rows * cols;
    const positions = new Float64Array(count * 3);
    const elevations = new Float32Array(count);
    const colors = new Uint8Array(count * 4);
    const uv = new Float32Array(count * 2);
    const indices = new Uint16Array((cols - 1) * (rows - 1) * 6);
    const scratch = new C.Cartesian3();
    let index = 0;
    for (let row = y; row < y + rows; row++) {
      for (let col = x; col < x + cols; col++) {
        const i = (row - y) * cols + col - x;
        const sample = row * width + col;
        elevations[i] = values[sample] / unitsPerMeter;
        const z = this.relief ? values[sample] / unitsPerMeter + this.config.terrain.sceneDatumOffsetM : 0.25;
        C.Cartesian3.fromDegrees(...coordinateAt(grid, row, col), z, undefined, scratch);
        positions.set([scratch.x, scratch.y, scratch.z], i * 3);
        uv.set([(col + 0.5) / width, 1 - (row + 0.5) / height], i * 2);
        const lightSlope = this.relief && col > 0 && col < width - 1 && row > 0 && row < height - 1
          ? (values[sample + 1] - values[sample - 1]) / (2 * unitsPerMeter * spacingM[0]) +
            (values[sample + width] - values[sample - width]) / (2 * unitsPerMeter * spacingM[1]) : 0;
        const tone = Math.max(-34, Math.min(8, lightSlope * 52)) - Math.max(0, values[sample] / unitsPerMeter - 76) * 0.20;
        const land = this.basemap ? [239, 222, 199] : [239, 239, 236];
        colors.set([...land.map(value => value + (this.relief ? tone : 0)), 255], i * 4);
        if (row < y + rows - 1 && col < x + cols - 1) {
          indices.set([i, i + cols, i + 1, i + 1, i + cols, i + cols + 1], index);
          index += 6;
        }
      }
    }
    this.mesh.add(new C.Primitive({
      allowPicking: false, asynchronous: false,
      geometryInstances: new C.GeometryInstance({
        geometry: new C.Geometry({
          attributes: {
            position: new C.GeometryAttribute({ componentDatatype: C.ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: positions }),
            color: new C.GeometryAttribute({ componentDatatype: C.ComponentDatatype.UNSIGNED_BYTE, componentsPerAttribute: 4, normalize: true, values: colors }),
            atlasElevation: new C.GeometryAttribute({ componentDatatype: C.ComponentDatatype.FLOAT, componentsPerAttribute: 1, values: elevations }),
            atlasUv: new C.GeometryAttribute({ componentDatatype: C.ComponentDatatype.FLOAT, componentsPerAttribute: 2, values: uv }),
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
