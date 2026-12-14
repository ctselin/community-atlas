const C = window.Cesium;
const $ = id => document.getElementById(id);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export function modelPreview(buildings) {
  const stage = $('model-stage'), dialog = $('model-dialog'), card = $('model-card');
  let viewer, item, detail, generation = 0, center, radius, heading, tilt, zoom;
  const pointers = new Map();

  function render() {
    if (!item || !stage.clientWidth) return;
    viewer.resize();
    const aspect = stage.clientWidth / stage.clientHeight;
    const camera = viewer.camera;
    camera.lookAt(center, new C.HeadingPitchRange(C.Math.toRadians(heading),
      -C.Math.toRadians(tilt), 5 * radius));
    camera.frustum.width = 2.35 * radius * Math.max(1, aspect * 0.54) / zoom;
    viewer.scene.requestRender();
  }
  function reset() {
    heading = (item.model?.entryView?.headingDegrees ?? 0) - 28;
    tilt = 24;
    zoom = 1;
    render();
  }
  function scale(factor) {
    zoom = clamp(zoom * factor, 0.6, 6);
    render();
  }
  function rotate(dx, dy) {
    heading = (heading - dx * 300 / stage.clientWidth) % 360;
    tilt = clamp(tilt + dy * 100 / stage.clientHeight, 3, 88);
    render();
  }
  stage.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);
  });
  stage.addEventListener('pointermove', e => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    if (pointers.size === 1) rotate(e.clientX - last.clientX, e.clientY - last.clientY);
    if (pointers.size === 2) {
      const other = [...pointers.values()].find(p => p !== last);
      const span = p => Math.max(5, Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY));
      scale(span(e) / span(last));
    }
    pointers.set(e.pointerId, e);
  });
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    stage.addEventListener(type, e => pointers.delete(e.pointerId));
  }
  stage.addEventListener('wheel', e => {
    e.preventDefault();
    scale(Math.exp(-clamp(e.deltaY * 0.002, -0.5, 0.5)));
  }, { passive:false });
  stage.addEventListener('keydown', e => {
    const step = {ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,1], ArrowDown:[0,-1]}[e.key];
    if (!step) return;
    e.preventDefault();
    rotate(step[0] * stage.clientWidth / 18, step[1] * stage.clientHeight / 10);
  });
  $('model-in').onclick = () => scale(1.25);
  $('model-out').onclick = () => scale(0.8);
  $('model-reset').onclick = reset;
  function expand() {
    dialog.append(card);
    dialog.showModal();
    render();
    stage.focus();
  }
  $('model-expand').onclick = expand;
  $('model-close').onclick = () => dialog.close();
  dialog.onclose = () => {
    $('model-slot').append(card);
    render();
    $('model-expand').focus();
  };
  new ResizeObserver(render).observe(stage);

  function clear() {
    generation++;
    pointers.clear();
    item = null;
    if (detail) viewer.scene.primitives.remove(detail);
    detail = null;
    viewer?.entities.removeAll();
    delete stage.dataset.detail;
  }
  function show(record) {
    clear();
    if (!viewer) {
      viewer = new C.Viewer(stage, {
        animation:false, timeline:false, baseLayer:false, baseLayerPicker:false, fullscreenButton:false,
        sceneModePicker:false, homeButton:false, geocoder:false, infoBox:false, selectionIndicator:false,
        navigationHelpButton:false, skyBox:false, skyAtmosphere:false, shadows:false, globe:false,
        scene3DOnly:true, requestRenderMode:true, maximumRenderTimeChange:Infinity,
      });
      const scene = viewer.scene;
      scene.backgroundColor = C.Color.fromCssColorString('#ece9df');
      scene.screenSpaceCameraController.enableInputs = false;
      scene.fog.enabled = false;
      if (scene.sun) scene.sun.show = false;
      if (scene.moon) scene.moon.show = false;
      viewer.screenSpaceEventHandler.removeInputAction(C.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
      viewer.camera.frustum = new C.OrthographicFrustum({width:50, aspectRatio:1, near:0.01, far:1e6});
    }
    item = record;
    $('model-title').textContent = item.name || item.id;
    $('model-note').textContent = 'Drag to rotate · Estimated massing';
    const points = buildings.polygons(item.id).flatMap(rings => rings[0].flatMap(p =>
      [0,item.heightM].map(z => C.Cartesian3.fromDegrees(p[0],p[1],z))));
    ({center, radius} = C.BoundingSphere.fromPoints(points));
    buildings.massing(item.id, viewer.entities, true);
    reset();
    if (item.model?.uri) load(record, generation);
  }

  async function load(record, token) {
    const model = record.model;
    try {
      const mesh = await C.Model.fromGltfAsync({
        url:new URL(model.uri, buildings.base).href, scale:model.scale ?? 1,
        modelMatrix:C.Transforms.headingPitchRollToFixedFrame(C.Cartesian3.fromDegrees(...record.coordinates),
          new C.HeadingPitchRoll(C.Math.toRadians(model.headingDegrees ?? 0),0,0)),
      });
      if (token !== generation) return mesh.destroy();
      detail = viewer.scene.primitives.add(mesh);
      function ready() {
        if (token !== generation) return;
        viewer.entities.removeAll();
        center = C.Cartesian3.clone(mesh.boundingSphere.center);
        radius = mesh.boundingSphere.radius;
        stage.dataset.detail = record.id;
        $('model-note').textContent = 'Drag to rotate · ' + (model.verification || 'Estimated exterior');
        render();
      }
      if (mesh.ready) ready();
      else mesh.readyEvent.addEventListener(ready);
      viewer.scene.requestRender();
    } catch (error) {
      console.warn('Model preview unavailable', error);
    }
  }
  return { show, expand, clear };
}
