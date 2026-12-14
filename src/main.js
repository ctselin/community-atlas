import { mapFeedback } from './feedback.js';
import { recordViewer } from './records.js';
import { woodland } from './woodland.js';
import { Buildings, formatHeight } from './buildings.js';
import { FEET_PER_METER } from './geography.js';
import { Measurements } from './measurements.js';
import { Terrain, drape } from './terrain.js';
import { fixedCamera } from './fixed-camera.js';
import { renderRoadLegend, roadAppearance } from './roads.js';

const C = window.Cesium;
const $ = id => document.getElementById(id);
const format = number => Math.round(number).toLocaleString('en-US');
const community = new URLSearchParams(location.search).get('community') || 'tanana';

async function initialize() {
  if (!C) throw new Error('The Cesium application could not be loaded.');
  if (!/^[a-z0-9-]+$/.test(community)) throw new Error('The community URL is invalid.');
  const base = new URL(`../communities/${community}/`, import.meta.url);
  async function fetchAsset(name, method = 'json') {
    const response = await fetch(new URL(name, base));
    if (!response.ok) throw new Error(`${name} could not be loaded (HTTP ${response.status}).`);
    return response[method]();
  }
  const [config, metadata, footprints, map, provenance] = await Promise.all([
    fetchAsset('config.json'), fetchAsset('buildings.json'), fetchAsset('buildings.geojson'),
    fetchAsset('basemap.geojson'), fetchAsset('provenance.json'),
  ]);
  let grid = null;
  if (provenance.terrainAvailable) {
    const [info, data] = await Promise.all([fetchAsset('terrain/grid.json'), fetchAsset('terrain/elevation.bin', 'arrayBuffer')]);
    if (data.byteLength !== info.width * info.height * 2) throw new Error('The terrain grid is incomplete.');
    const view = new DataView(data);
    const values = Int16Array.from({ length: info.width * info.height }, (_, i) => view.getInt16(i * 2, true));
    grid = { ...info, values };
  }

  const viewer = new C.Viewer('map', {
    animation: false, timeline: false, baseLayer: false, baseLayerPicker: false, fullscreenButton: false,
    sceneModePicker: false, homeButton: false, geocoder: false, infoBox: false, selectionIndicator: false,
    navigationHelpButton: false, skyBox: false, skyAtmosphere: false, shadows: false,
    scene3DOnly: true, requestRenderMode: true, maximumRenderTimeChange: Infinity,
    contextOptions: { webgl: { antialias: false } }, msaaSamples: 1, orderIndependentTranslucency: false,
  });
  viewer.resolutionScale = Math.min(1.25, Math.max(0.8, window.devicePixelRatio));
  const { scene, camera } = viewer;
  scene.backgroundColor = C.Color.fromCssColorString('#eee2cf');
  // The local DEM covers the atlas. Avoid rendering a second globe below it.
  scene.globe.show = false;
  scene.globe.depthTestAgainstTerrain = true;
  scene.globe.showGroundAtmosphere = false;
  scene.fog.enabled = false;
  if (scene.sun) scene.sun.show = false;
  if (scene.moon) scene.moon.show = false;
  viewer.cesiumWidget.screenSpaceEventHandler.removeInputAction(C.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
  const terrain = new Terrain(scene, config, grid, map.features);
  const sources = {};
  for (const layer of ['roads', 'airport', 'buildings', 'labels', 'measurement']) {
    sources[layer] = await viewer.dataSources.add(new C.CustomDataSource(layer));
  }
  const buildings = new Buildings(scene, sources.buildings, sources.labels, terrain, metadata, footprints.features, base);
  const trees = config.treeCover ? woodland(scene, terrain, map.features, footprints.features,
    new Uint8Array(await fetchAsset('tree-cover.bin', 'arrayBuffer'))) : null;
  $('tree-control').hidden = $('tree-credit').hidden = !trees;
  const hasRoads = renderRoadLegend($('road-legend-items'), map.features);
  $('road-legend').hidden = !hasRoads;
  sources.labels.show = false;

  function basemapLines() {
    for (const name of ['roads', 'airport']) {
      sources[name].entities.suspendEvents();
      sources[name].entities.removeAll();
    }
    for (const { geometry, properties } of map.features) {
      if (!['road', 'airport'].includes(properties.layer)) continue;
      const road = properties.layer === 'road';
      const runway = properties.kind === 'runway';
      const source = road ? sources.roads : sources.airport;
      const lines = {
        LineString: () => [geometry.coordinates],
        MultiLineString: () => geometry.coordinates,
        Polygon: () => geometry.coordinates,
        MultiPolygon: () => geometry.coordinates.flat(),
      }[geometry.type]();
      for (const coordinates of runway && properties.widthM ? [] : lines) {
        const positions = drape(coordinates, terrain, road ? 1.8 : runway ? 1.4 : 1.0);
        const appearance = road ? roadAppearance(properties.kind, scene) : {
          width: runway ? 6 : 1.25,
          material: C.Color.fromCssColorString(runway ? '#626464' : '#a4a4a0'),
        };
        source.entities.add({
          polyline: {
            positions, arcType: C.ArcType.NONE, ...appearance,
          },
        });
      }
      if (runway || (properties.kind === 'aerodrome' && properties.name)) {
        const line = lines[0];
        const first = line[0];
        const middle = line[Math.floor(line.length / 2)];
        const [lon, lat] = properties.labelPoint ?? first.map((value, i) => (value + middle[i]) / 2);
        source.entities.add({
          position: C.Cartesian3.fromDegrees(lon, lat, terrain.sceneHeight(lon, lat) + 3),
          label: { text: runway ? `Runway ${properties.ref ?? ''}`.trim() : properties.name,
            font: `${runway ? 11 : 12}px Segoe UI`, fillColor: C.Color.fromCssColorString('#303236'),
            showBackground: true, backgroundColor: C.Color.fromCssColorString('#f1f1eedd'),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
            pixelOffset: new C.Cartesian2(0, runway ? 13 : -13),
            distanceDisplayCondition: new C.DistanceDisplayCondition(0, 14_000) },
        });
      }
    }
    const river = map.features.find(feature => feature.properties.layer === 'water' && feature.properties.name === 'Yukon River');
    if (river && config.riverLabel) {
      const point = config.riverLabel;
      sources.airport.entities.add({
        position: C.Cartesian3.fromDegrees(...point, terrain.sceneHeight(...point) + 3),
        label: { text: river.properties.name, font: 'italic 20px Georgia', fillColor: C.Color.fromCssColorString('#eeeee9'),
          outlineColor: C.Color.fromCssColorString('#34383c'), outlineWidth: 2, style: C.LabelStyle.FILL_AND_OUTLINE,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new C.DistanceDisplayCondition(0, 18_000) },
      });
    }
    for (const name of ['roads', 'airport']) sources[name].entities.resumeEvents();
  }
  basemapLines();

  $('community-name').textContent = config.name;
  $('panel-title').textContent = config.name;
  $('summary').textContent = `${format(metadata.length)} mapped buildings`;
  $('contour-interval').textContent = grid ? `(${formatHeight(config.terrain.contourIntervalM)})` : '(unavailable)';
  $('terrain-source').textContent = grid ?
    `USGS 3DEP · ${grid.verticalDatum} · ${grid.spacingM.map(value => formatHeight(value)).join(' × ')} grid. No vertical exaggeration.` :
    'Temporary flat terrain. No source elevations are available.';
  $('dem-credit').hidden = !grid;
  for (const input of document.querySelectorAll('[data-layer="terrain"], [data-layer="contours"]')) {
    input.disabled = !grid;
    if (!grid) input.checked = false;
  }
  function terrainStatus() {
    $('map-status').textContent = grid ? terrain.relief ? 'USGS 3DEP terrain' : 'Terrain hidden' : 'Temporary flat terrain';
  }
  terrainStatus();

  function setPanel(expanded) {
    $('sidebar').hidden = !expanded;
    $('panel-toggle').setAttribute('aria-expanded', String(expanded));
    viewer.resize();
    scene.requestRender();
  }
  $('panel-toggle').addEventListener('click', () => setPanel($('sidebar').hidden));
  if (matchMedia('(max-width: 760px)').matches) setPanel(false);

  const choiceList = $('building-list');
  for (const record of metadata) {
    choiceList.append(new Option(record.name ?? '', record.id));
    if (record.name) choiceList.append(new Option(record.id,record.name));
    for (const alias of record.aliases ?? []) choiceList.append(new Option(record.name,alias));
  }
  function setInspector(id) {
    if (entryActive && (id !== buildings.selected || !buildings.get(id).model?.entryView || !buildings.colors)) {
      navigation.focus(buildings.get(buildings.selected).coordinates, 92);
      resetEntry();
    }
    buildings.select(id);
    $('inspector').hidden = !id;
    if (!id) return;
    const item = buildings.get(id);
    $('entry-view').hidden = !item.model?.entryView || !buildings.colors;
    $('quick-facts').replaceChildren();
    for (const [key,value] of [
      ['Footprint', format(item.footprintAreaM2 * FEET_PER_METER ** 2) + ' sq ft' + (item.verification.footprint==='Estimated' ? ' · est.' : '')],
      ['Height', formatHeight(item.heightM,1) + (item.verification.height==='Estimated' ? ' · est.' : '')],
    ]) {
      const dt=document.createElement('dt'), dd=document.createElement('dd');
      dt.textContent=key;
      dd.textContent=value;
      $('quick-facts').append(dt,dd);
    }
    $('building-id').textContent = item.id + (item.verification.name === 'Estimated' ? ' · Name estimated' : '');
    $('building-title').textContent = item.name ?? 'Unnamed building';

    const fields = [
      ...(item.nameSourceUrl ? [['Name source', item.nameSource, item.verification.name, item.nameSourceUrl]] : []),
      ...(item.verification.coordinates === 'Estimated' ? [['Location', 'Approximate', 'Estimated']] : []),
      ['Footprint', `${format(item.footprintAreaM2 * FEET_PER_METER ** 2)} sq ft`, item.verification.footprint],
      ['Orientation', item.orientationDegrees == null ? 'Unknown' : `${item.orientationDegrees}° true`, item.verification.footprint],
      ['Height', formatHeight(item.heightM, 1), [item.verification.height, item.heightBasis].filter(Boolean).join(' · ')],
      ['Ground', formatHeight(item.groundElevationM, 1), item.verification.ground ? `${item.verification.ground} · ${config.terrain.verticalDatum}` : null],
      ['Roof color', item.roofColor ?? 'Unknown', item.roofColor ? 'Estimated · '+item.roofColorBasis : 'Neutral model'],
      ['Source roof', item.roofType ?? 'Unknown', item.verification.roof],
      ['Model roof', 'Gabled', item.model?.entryView ? 'Estimated exterior from photos' : 'Estimated procedural form'],
      ['Source', item.source, null, item.sourceUrl],
      ['Collection', item.sourceCollectionDate ?? 'Unknown'],
      ['Updated', item.lastUpdated ?? 'Unknown', item.localEdit ? 'Browser-local edit' : null],
      ['Geometry', item.geometryVersion, item.model ? 'Detailed model' : 'Procedural extrusion'],
    ];
    if (item.notes) fields.push(['Notes', item.notes]);
    $('building-fields').replaceChildren(...fields.flatMap(([label, value, status, href]) => {
      const term = document.createElement('dt');
      term.textContent = label;
      const detail = document.createElement('dd');
      if (href) {
        const link = document.createElement('a');
        link.href = href;
        link.textContent = value;
        detail.append(link);
      } else detail.textContent = value;
      if (status) {
        const badge = document.createElement('small');
        badge.textContent = status;
        detail.append(badge);
      }
      return [term, detail];
    }));
    $('edit-name').value = item.name ?? '';
    $('edit-height').value = (item.heightM * FEET_PER_METER).toFixed(2);
    const roof = $('edit-roof');
    roof.querySelector('[data-custom]')?.remove();
    if (item.roofType && ![...roof.options].some(option => option.value === item.roofType)) {
      const custom = new Option(item.roofType, item.roofType);
      custom.dataset.custom = 'true';
      roof.append(custom);
    }
    roof.value = item.roofType ?? '';
    $('edit-notes').value = item.notes ?? '';
    setPanel(true);
  }
  $('clear-building').addEventListener('click', () => setInspector(null));
  $('building-search').addEventListener('submit', event => {
    event.preventDefault();
    const query = $('building-query').value.trim().toLowerCase();
    const found = [...buildings.records.keys()].map(id => buildings.get(id)).find(item =>
      item.id.toLowerCase() === query || item.name?.toLowerCase() === query ||
      item.aliases?.some(alias => alias.toLowerCase() === query));
    $('search-status').textContent = found ? '' : 'No exact building ID or name matches.';
    if (!found) return;
    sources.buildings.show = true;
    document.querySelector('[data-layer="buildings"]').checked = true;
    setInspector(found.id);
    focusBuilding(found);
  });
  $('edit-form').addEventListener('submit', event => {
    event.preventDefault();
    const id = buildings.selected;
    const record = buildings.get(id);
    const input = Number($('edit-height').value);
    const heightM = input.toFixed(2) === (record.heightM * FEET_PER_METER).toFixed(2)
      ? record.heightM : Number((input / FEET_PER_METER).toFixed(3));
    const ok = buildings.save(id, {
      name: $('edit-name').value.trim() || null,
      heightM,
      roofType: $('edit-roof').value || null,
      notes: $('edit-notes').value.trim() || null,
    });
    setInspector(id);
    $('edit-status').textContent = ok ? 'Edit saved in this browser.' : 'Browser storage is unavailable. Export JSON to retain this edit.';
  });
  $('restore-building').addEventListener('click', () => {
    const id = buildings.selected;
    delete buildings.edits[id];
    const ok = buildings.persist();
    setInspector(id);
    $('edit-status').textContent = ok ? 'Browser edit removed.' : 'Edit removed for this session. Browser storage is unavailable.';
  });
  $('export-data').addEventListener('click', () => buildings.export());

  const requestRender = () => scene.requestRender();
  const measurements = new Measurements(sources.measurement, terrain, buildings, (message, mode, canFinish) => {
    $('measure-status').textContent = message;
    $('measure-actions').hidden = !mode;
    $('finish-measure').hidden = !canFinish;
    for (const button of document.querySelectorAll('[data-measure]')) {
      button.setAttribute('aria-pressed', String(button.dataset.measure === mode));
    }
    viewer.canvas.style.cursor = mode ? 'crosshair' : '';
  }, requestRender);
  $('measurement-tools').addEventListener('click', event => {
    const mode = event.target.dataset.measure;
    if (mode) measurements.reset(mode === measurements.mode ? null : mode);
  });
  $('clear-measure').addEventListener('click', () => measurements.reset());
  $('finish-measure').addEventListener('click', () => measurements.finish());

  $('layers').addEventListener('change', event => {
    const { dataset, checked } = event.target;
    if (dataset.layer === 'terrain') {
      terrain.relief = checked;
      terrain.rebuild();
      basemapLines();
      buildings.rebuild();
      trees?.rebuild();
      measurements.reset();
      terrainStatus();
    }
    if (dataset.layer === 'basemap') {
      terrain.basemap = checked;
      terrain.rebuild();
      sources.airport.show = checked;
    }
    if (dataset.layer === 'buildings') terrain.material.uniforms.showBuildings = Number(checked);
    if (dataset.layer === 'colors') {
      buildings.colors = checked;
      buildings.rebuild();
      if (buildings.selected) setInspector(buildings.selected);
    }
    if (dataset.layer === 'trees') trees?.toggle(checked);
    if (dataset.layer === 'contours') terrain.setContours(checked);
    if (sources[dataset.layer]) sources[dataset.layer].show = checked;
    if (dataset.layer === 'roads') $('road-legend').hidden = !checked || !hasRoads;
    if (dataset.layer === 'buildings' && !checked) setInspector(null);
    scene.requestRender();
  });

  function pointAt(position, depth = true) {
    const cartesian = depth && scene.pickPositionSupported
      ? scene.pickPosition(position) ?? camera.pickEllipsoid(position) : camera.pickEllipsoid(position);
    if (!cartesian) return null;
    const coordinate = C.Cartographic.fromCartesian(cartesian);
    return [C.Math.toDegrees(coordinate.longitude), C.Math.toDegrees(coordinate.latitude)];
  }
  const navigation = fixedCamera(viewer, terrain, config, position => {
    const picked = scene.pick(position);
    const id = picked?.id?.properties?.buildingId?.getValue();
    if (measurements.mode) measurements.pick(pointAt(position), id);
    else {
      setInspector(id ?? null);
      if (id && !entryActive) focusBuilding(buildings.get(id));
    }
    scene.requestRender();
  });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !$('records').open) {
      if (measurements.mode) measurements.reset();
      else setInspector(null);
    }
  });

  let entryActive = false;
  recordViewer(() => buildings.get(buildings.selected));
  mapFeedback(scene, buildings, () => !entryActive && !measurements.mode && sources.buildings.show);
  function resetEntry() {
    entryActive = false;
    $('entry-view').textContent = 'View entrance';
  }
  function focusBuilding(item) {
    resetEntry();
    navigation.focus(item.coordinates, item.model?.entryView ? 92 : undefined);
  }
  $('entry-view').addEventListener('click', () => {
    const item = buildings.get(buildings.selected);
    if (entryActive) return focusBuilding(item);
    navigation.entrance(item);
    entryActive = true;
    $('entry-view').textContent = 'Back to site view';
    if (matchMedia('(max-width: 760px)').matches) setPanel(false);
  });
  $('home').addEventListener('click', resetEntry);
  $('extent').addEventListener('click', resetEntry);
  $('home').addEventListener('click', navigation.home);
  $('extent').addEventListener('click', navigation.extent);
  $('zoom-in').addEventListener('click', () => navigation.zoom(0.75));
  $('zoom-out').addEventListener('click', () => navigation.zoom(1 / 0.75));
  $('north-needle').style.transform = `rotate(${-navigation.heading}rad)`;
  let previousScale;
  function updateScale() {
    const scale = camera.frustum.width / viewer.canvas.clientWidth;
    if (scale === previousScale) return;
    previousScale = scale;
    const width = viewer.canvas.clientWidth;
    const height = viewer.canvas.clientHeight;
    const center = Math.round(width / 2);
    const y = Math.max(0, height - 33);
    const a = pointAt(new C.Cartesian2(center - 40, y), false);
    const b = pointAt(new C.Cartesian2(center + 40, y), false);
    $('scale').hidden = !a || !b;
    if (!a || !b) return;
    const feet = new C.EllipsoidGeodesic(C.Cartographic.fromDegrees(...a), C.Cartographic.fromDegrees(...b)).surfaceDistance * FEET_PER_METER;
    const step = 10 ** Math.floor(Math.log10(feet));
    if (!Number.isFinite(step) || step <= 0) return;
    const tick = [5, 2, 1].find(n => n * step <= feet) * step;
    $('scale-label').textContent = tick >= 5280 ? `${(tick / 5280).toFixed(1)} mi` : `${format(tick)} ft`;
    $('scale-bar').style.width = `${80 * tick / feet}px`;
  }
  scene.postRender.addEventListener(updateScale);
  const requested = new URLSearchParams(location.search).get('building');
  if (buildings.records.has(requested)) {
    setInspector(requested);
    focusBuilding(buildings.get(requested));
    if (new URLSearchParams(location.search).get('view') === 'entry' && !$('entry-view').hidden) {
      $('entry-view').click();
    }
    const demo = new URLSearchParams(location.search).get('demo');
    if (demo === 'drawings' || demo === 'facilities') $(demo).click();
  } else navigation.home();
  // Data downloads can finish before Cesium's asynchronous polygon batches.
  const ready = scene.postRender.addEventListener(() => {
    if (!viewer.dataSourceDisplay.update(viewer.clock.currentTime)) {
      scene.requestRender();
      return;
    }
    ready();
    $('map-shell').dataset.ready = 'true';
    scene.requestRender();
  });
  scene.requestRender();
}

initialize().catch(error => {
  console.error(error);
  const message = $('map-error');
  message.textContent = error.message;
  message.hidden = false;
  $('map-status').textContent = 'Unavailable';
});
