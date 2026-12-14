const C = window.Cesium;
export function mapFeedback(scene, buildings, canHover) {
  const canvas = scene.canvas;
  const frame = document.getElementById('selection');
  const hover = document.getElementById('hover-label');
  const caption = record => (record.name || record.id) +
    (record.name && record.verification.name === 'Estimated' ? ' · est.' : '');
  let timer;
  function hide() {
    clearTimeout(timer);
    hover.hidden = true;
  }
  for (const event of ['pointerdown','pointerleave','wheel','pointercancel']) {
    canvas.addEventListener(event, hide);
  }
  canvas.addEventListener('pointermove', event => {
    hide();
    if (event.buttons || event.pointerType === 'touch' || !canHover()) return;
    const x = event.offsetX, y = event.offsetY;
    timer = setTimeout(() => {
      if (!canHover()) return;
      const id = scene.pick(new C.Cartesian2(x,y))?.id?.properties?.buildingId?.getValue();
      if (!id || !buildings.records.has(id)) return;
      hover.textContent = caption(buildings.get(id));
      hover.hidden = false;
      hover.style.left = Math.max(6, Math.min(x+14, canvas.clientWidth-hover.offsetWidth-6))+'px';
      hover.style.top = (y<48 ? y+18 : y-38)+'px';
    },85);
  });
  let previous, corners;
  scene.postRender.addEventListener(() => {
    const id = buildings.selected;
    frame.hidden = !id || !canHover();
    if (frame.hidden) { previous = null; return; }
    const record = buildings.get(id);
    const key = id + record.geometryVersion + buildings.terrain.relief + record.name;
    if (previous !== key) {
      previous = key;
      const z = buildings.terrain.sceneHeight(...record.coordinates);
      corners = buildings.polygons(id).flatMap(rings => rings[0].flatMap(([lon,lat]) =>
        [z,z+record.heightM].map(h=>C.Cartesian3.fromDegrees(lon,lat,h))));
      frame.querySelector('span').textContent = caption(record);
    }
    const projected = corners.map(p=>C.SceneTransforms.worldToWindowCoordinates(scene,p)).filter(Boolean);
    if (!projected.length) { frame.hidden = true; return; }
    const x = projected.map(p=>p.x), y = projected.map(p=>p.y);
    const pad = record.model ? 18 : 8;
    const l = Math.min(...x)-pad, t = Math.min(...y)-pad;
    const w = Math.max(...x)-l+pad, h = Math.max(...y)-t+pad;
    frame.style.transform = 'translate('+Math.round(l)+'px,'+Math.round(t)+'px)';
    frame.style.width = w+'px';
    frame.style.height = h+'px';
  });
}
