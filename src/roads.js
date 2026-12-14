const C = window.Cesium;

const styles = {
  connection: { label: 'Connecting roads', color: '#a44b32', width: 4.4 },
  residential: { label: 'Residential streets', color: '#385f78', width: 3.5 },
  service: { label: 'Access roads', color: '#575b4c', width: 2.7 },
  trail: { label: 'Tracks & paths', color: '#715a82', width: 2.4, dashed: true },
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

export function roadAppearance(kind) {
  const { color, width, dashed } = styleFor(kind);
  const line = C.Color.fromCssColorString(color);
  const material = dashed
    ? new C.PolylineDashMaterialProperty({ color: line, dashLength: 12 })
    : new C.PolylineOutlineMaterialProperty({ color: line, outlineColor: C.Color.fromCssColorString('#faf9f3'), outlineWidth: 0.65 });
  return { width, material };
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
