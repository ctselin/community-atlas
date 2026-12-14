const C = window.Cesium;
const between = (value, min, max) => Math.min(max, Math.max(min, value));
const distanceBetween = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a, b) => new C.Cartesian2((a.x + b.x) / 2, (a.y + b.y) / 2);

export function fixedCamera(viewer, terrain, config, onTap) {
  const { canvas, scene, camera } = viewer;
  const view = config.townsiteView ?? { focus: config.focus, headingDegrees: 0, pitchDegrees: -40, distanceM: config.homeDistanceM };
  let heading = C.Math.toRadians(view.headingDegrees);
  let pitch = C.Math.toRadians(view.pitchDegrees);
  const [west, south, east, north] = config.bounds;
  const maxDistance = config.homeDistanceM * 3;
  let targetHeight = 0;
  function orient(preset = view) {
    heading = C.Math.toRadians(preset.headingDegrees);
    pitch = C.Math.toRadians(preset.pitchDegrees);
    targetHeight = preset.localTargetM?.[2] ?? 0;
    document.getElementById('north-needle').style.transform = 'rotate(' + (-heading) + 'rad)';
  }
  let focus = view.focus;
  let distance = view.distanceM;
  let tap;
  const pointers = new Map();
  scene.screenSpaceCameraController.enableInputs = false;

  camera.frustum = new C.OrthographicFrustum({
    width: distance, aspectRatio: canvas.clientWidth / canvas.clientHeight, near: 1, far: 1e7,
  });

  function setView(point, range) {
    focus = [between(point[0], west, east), between(point[1], south, north)];
    distance = between(range, 28, maxDistance);
    const target = C.Cartesian3.fromDegrees(...focus, terrain.sceneHeight(...focus) + targetHeight);
    camera.lookAt(target, new C.HeadingPitchRange(heading, pitch, Math.max(400, distance)));
    camera.lookAtTransform(C.Matrix4.IDENTITY);
    camera.frustum.width = distance;
    scene.requestRender();
  }

  function ground(position) {
    const point = camera.pickEllipsoid(position);
    return point ? C.Cartographic.fromCartesian(point) : null;
  }

  function align(start, end) {
    if (!start || !end) return;
    setView([
      focus[0] + C.Math.toDegrees(start.longitude - end.longitude),
      focus[1] + C.Math.toDegrees(start.latitude - end.latitude),
    ], distance);
  }

  function zoom(factor, at, to = at) {
    const start = at && ground(at);
    setView(focus, distance * factor);
    if (start) align(start, ground(to));
  }

  // Only reduce fill rate on slower continuous gestures. Picking and stills
  // always use the original canvas resolution.
  const nativeScale = viewer.resolutionScale;
  let previousMove = 0;
  let slowFrames = 0;
  let wheelTimer;
  function moving() {
    const now = performance.now();
    const elapsed = now - previousMove;
    previousMove = now;
    if (elapsed > 28 && elapsed < 650) slowFrames++;
    if (slowFrames >= 2 && viewer.resolutionScale === nativeScale) {
      viewer.resolutionScale = Math.min(nativeScale, 0.68);
    }
  }
  function settle() {
    clearTimeout(wheelTimer);
    slowFrames = previousMove = 0;
    if (viewer.resolutionScale !== nativeScale) {
      viewer.resolutionScale = nativeScale;
      scene.requestRender();
    }
  }

  function point(event) {
    const { left, top } = canvas.getBoundingClientRect();
    return new C.Cartesian2(event.clientX - left, event.clientY - top);
  }

  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || pointers.size >= 2) return;
    const position = point(event);
    pointers.set(event.pointerId, position);
    tap = pointers.size === 1 ? position : null;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const position = point(event);
    if (tap && distanceBetween(tap, position) < 5) return;
    tap = null;
    moving();
    canvas.classList.add('is-panning');
    if (pointers.size === 2) {
      const other = [...pointers].find(([id]) => id !== event.pointerId)[1];
      const before = distanceBetween(previous, other);
      const after = distanceBetween(position, other);
      if (Math.min(before, after) > 5) zoom(before / after, midpoint(previous, other), midpoint(position, other));
    } else {
      align(ground(previous), ground(position));
    }
    pointers.set(event.pointerId, position);
  });
  function finish(event) {
    if (!pointers.delete(event.pointerId)) return;
    if (!pointers.size) settle();
    const position = point(event);
    if (event.type === 'pointerup' && tap && distanceBetween(tap, position) < 5) onTap(position);
    tap = null;
    if (!pointers.size) canvas.classList.remove('is-panning');
  }
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);
  canvas.addEventListener('lostpointercapture', finish);
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    moving();
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(settle, 220);
    const unit = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    zoom(Math.exp(between(event.deltaY * unit * 0.0015, -0.65, 0.65)), point(event));
  }, { passive: false });
  canvas.addEventListener('contextmenu', event => event.preventDefault());

  return {
    heading,
    home() { orient(); setView(view.focus, view.distanceM); },
    entrance(record) {
      const preset = record.model.entryView;
      orient(preset);
      const [x,y] = preset.localTargetM;
      const origin = C.Cartesian3.fromDegrees(...record.coordinates);
      const frame = C.Transforms.headingPitchRollToFixedFrame(origin,
        new C.HeadingPitchRoll(C.Math.toRadians(record.model.headingDegrees),0,0));
      const point = C.Cartographic.fromCartesian(C.Matrix4.multiplyByPoint(frame,
        new C.Cartesian3(x,y,0), new C.Cartesian3()));
      setView([C.Math.toDegrees(point.longitude), C.Math.toDegrees(point.latitude)],preset.widthM);
    },
    extent: () => {
      orient();
      const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
      const pitchFactor = Math.sin(C.Math.toRadians(53)) / Math.sin(-pitch);
      setView([(west + east) / 2, (south + north) / 2],
        config.homeDistanceM * Math.max(1.22, 0.6 * aspect / pitchFactor));
    },
    zoom,
    focus(coordinates, span) {
      orient();
      setView(coordinates, span ?? Math.min(distance, 185));
    },
  };
}
