const C = window.Cesium;

const styles = {
  connection: { label: 'Connecting roads', color: '#af9377', width: 6.5 },
  residential: { label: 'Residential streets', color: '#c8ae92', width: 5 },
  service: { label: 'Access roads', color: '#b8ac94', width: 3.4 },
  trail: { label: 'Tracks & paths', color: '#9b8368', width: 1.1, dashed: true },
};

function styleFor(kind) {
  switch (kind) {
    case 'track':
    case 'path':
    case 'footway':
    case 'cycleway':
    case 'bridleway':
    case 'steps':
      return styles.trail;
    case 'service':
      return styles.service;
    case 'residential':
    case 'living_street':
      return styles.residential;
    default:
      return styles.connection;
  }
}

export function roadAppearance(kind, scene) {
  const { color, width, dashed } = styleFor(kind);
  const line = C.Color.fromCssColorString(color);
  const material = dashed
    ? new C.PolylineDashMaterialProperty({ color: line, dashLength: 12 })
    : new C.PolylineOutlineMaterialProperty({ color: line, outlineColor: C.Color.fromCssColorString('#9f876e'), outlineWidth: 0.45 });
  return { width: new C.CallbackProperty(() => {
    const pixels = width * scene.canvas.clientWidth / scene.camera.frustum.width;
    return Math.max(dashed ? 1 : 1.5, Math.min(dashed ? 2.4 : 96, pixels * 0.76));
  }, false), material };
}

export function renderRoadLegend(list, features) {
  const present = new Set(features.filter(feature => feature.properties.layer === 'road')
    .map(feature => styleFor(feature.properties.kind)));
  for (const style of Object.values(styles)) {
    if (!present.has(style)) continue;
    const item = document.createElement('li');
    const sample = document.createElement('i');
    sample.style.color = style.color;
    if (style.dashed) sample.classList.add('is-dashed');
    item.append(sample, style.label);
    list.append(item);
  }
  return present.size > 0;
}
