// The Gestaltung360 demo robot: interactive 3D with soft shadows, drag to
// orbit, wheel to zoom, part names on hover and an exploded view.
//
// Ported from the approved design handoff (g360-robot-model.js, three r128
// globals) to the `three` package this project installs (r180):
//   - outputEncoding -> outputColorSpace; colours are converted by three's
//     colour management, so the manual convertSRGBToLinear() calls are gone;
//   - light intensities are multiplied by PI (r155+ lights are physical);
//   - the loop stops and everything is disposed in dispose().
// Import this file only from the browser, through a dynamic import()
// (components/three/robot-stage.tsx), so three.js is never in a page's
// first-load JavaScript and never runs on the server.
import * as T from "three";

export type RobotOptions = {
  lang: "en" | "ar";
  /** Home: assemble / explode on a loop. */
  auto?: boolean;
  /** Slow turn while nobody is dragging. Default true. */
  spin?: boolean;
  /** Start value, 0 (assembled) to 1 (exploded). */
  explode?: number;
  yaw?: number;
  /** The element that shows the hovered part's name. */
  label?: HTMLElement | null;
};

export type RobotApi = {
  setExplode: (v: number) => void;
  reset: () => void;
  dispose: () => void;
};

export function mountRobot(canvas: HTMLCanvasElement, opts: RobotOptions): RobotApi {
  const ar = opts.lang === "ar";
  const L = (en: string, a: string) => (ar ? a : en);
  const stage = canvas.parentElement as HTMLElement;
  const lab = opts.label ?? null;

  const R = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
  R.shadowMap.enabled = true;
  R.shadowMap.type = T.PCFSoftShadowMap;
  R.outputColorSpace = T.SRGBColorSpace;
  R.toneMapping = T.ACESFilmicToneMapping;
  R.toneMappingExposure = 1.05;

  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(30, 1.5, 10, 4000);
  const root = new T.Group();
  scene.add(root);
  scene.add(new T.HemisphereLight(0xffffff, 0x9aa6b8, 0.75 * Math.PI));
  const key = new T.DirectionalLight(0xffffff, 1.05 * Math.PI);
  key.position.set(180, 320, 220);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -200, right: 200, top: 200, bottom: -200, near: 50, far: 900 });
  key.shadow.bias = -0.0005;
  key.shadow.radius = 4;
  scene.add(key);
  const rim = new T.DirectionalLight(0xdbe6ff, 0.45 * Math.PI);
  rim.position.set(-220, 160, -200);
  scene.add(rim);
  const gnd = new T.Mesh(new T.PlaneGeometry(2000, 2000), new T.ShadowMaterial({ opacity: 0.14 }));
  gnd.rotation.x = -Math.PI / 2;
  gnd.receiveShadow = true;
  scene.add(gnd);

  const M = (c: number, o: T.MeshStandardMaterialParameters = {}) =>
    new T.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.05, ...o });
  const mk = {
    shell: M(0xf3f5f8, { roughness: 0.42 }),
    base: M(0x2a3650, { roughness: 0.5 }),
    pcb: M(0x1d3f8a, { roughness: 0.45 }),
    chip: M(0x15181e, { roughness: 0.35 }),
    silver: M(0xc3cad4, { metalness: 0.8, roughness: 0.28 }),
    gold: M(0xd4a53a, { metalness: 0.85, roughness: 0.3 }),
    batt: M(0x55657d, { roughness: 0.4 }),
    white: M(0xfafafa, { roughness: 0.5 }),
    accent: M(0x2563eb, { roughness: 0.35 }),
    glass: M(0x0b1220, { roughness: 0.12, metalness: 0.3 }),
  };

  /** Rounded box (extruded rounded rectangle), w x d footprint, h tall. */
  function RB(w: number, d: number, h: number, r: number, m: T.Material, name?: string) {
    const s = new T.Shape();
    const x = -w / 2;
    const y = -d / 2;
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + d - r);
    s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
    s.lineTo(x + r, y + d);
    s.quadraticCurveTo(x, y + d, x, y + d - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    const g = new T.ExtrudeGeometry(s, { depth: h - 2, bevelEnabled: true, bevelThickness: 1, bevelSize: 1, bevelSegments: 4, curveSegments: 10 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, 1, 0);
    const o = new T.Mesh(g, m);
    o.castShadow = o.receiveShadow = true;
    if (name) o.name = name;
    return o;
  }
  function B(w: number, h: number, d: number, m: T.Material, x: number, y: number, z: number, p: T.Object3D, name?: string) {
    const o = new T.Mesh(new T.BoxGeometry(w, h, d), m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    if (name) o.name = name;
    p.add(o);
    return o;
  }
  function Cy(r: number, h: number, m: T.Material, x: number, y: number, z: number, p: T.Object3D, name?: string) {
    const o = new T.Mesh(new T.CylinderGeometry(r, r, h, 32), m);
    o.position.set(x, y, z);
    o.castShadow = true;
    if (name) o.name = name;
    p.add(o);
    return o;
  }
  function G(name: string, y: number) {
    const g = new T.Group();
    g.name = name;
    g.position.y = y;
    root.add(g);
    return g;
  }
  const parts: { g: T.Object3D; p: T.Vector3; d: number; dir: T.Vector3 }[] = [];
  const ex = (g: T.Object3D, d: number, dir?: T.Vector3) => parts.push({ g, p: g.position.clone(), d, dir: dir ?? new T.Vector3(0, 1, 0) });

  // Plain words only: what the client sees, never a board or part number.
  const N = {
    chassis: L("Chassis", "الهيكل السفلي"),
    wheel: L("Wheel", "العجلة"),
    motor: L("Drive motor", "محرك الحركة"),
    batt: L("Battery", "البطارية"),
    board: L("Main controller", "وحدة التحكم"),
    shell: L("Body shell", "الغطاء الخارجي"),
    head: L("Head", "الرأس"),
    eyes: L("Distance sensor eyes", "عيون حساس المسافة"),
    screw: L("Screws", "البراغي"),
    caster: L("Front ball wheel", "العجلة الكروية الأمامية"),
  };

  /* chassis */
  const ch = G(N.chassis, 8);
  ch.add(RB(100, 84, 8, 14, mk.base, N.chassis));
  Cy(6, 10, mk.silver, 0, -3, 30, ch, N.caster);
  const ball = new T.Mesh(new T.SphereGeometry(6, 24, 16), mk.chip);
  ball.position.set(0, -2, 30);
  ball.castShadow = true;
  ball.name = N.caster;
  ch.add(ball);

  /* motors */
  const mot = G(N.motor, 22);
  const motorCap = M(0xd9a21c, { roughness: 0.4 });
  for (const s of [-1, 1]) {
    const m = new T.Mesh(new T.CylinderGeometry(9, 9, 26, 28), mk.silver);
    m.rotation.z = Math.PI / 2;
    m.position.set(s * 30, 0, -14);
    m.castShadow = true;
    m.name = N.motor;
    mot.add(m);
    B(10, 14, 16, motorCap, s * 15, 0, -14, mot, N.motor);
  }
  ex(mot, 18);

  /* wheels */
  const wheels: T.Group[] = [];
  const tyre = M(0x1b1f29, { roughness: 0.85 });
  for (const s of [-1, 1]) {
    const w = new T.Group();
    w.name = N.wheel;
    w.position.set(s * 60, 24, -14);
    root.add(w);
    const t = new T.Mesh(new T.TorusGeometry(17, 6.5, 18, 40), tyre);
    t.rotation.y = Math.PI / 2;
    t.castShadow = true;
    t.name = N.wheel;
    w.add(t);
    const h = new T.Mesh(new T.CylinderGeometry(13, 13, 10, 36), mk.accent);
    h.rotation.z = Math.PI / 2;
    h.castShadow = true;
    h.name = N.wheel;
    w.add(h);
    const c = new T.Mesh(new T.CylinderGeometry(4, 4, 12, 20), mk.silver);
    c.rotation.z = Math.PI / 2;
    c.name = N.wheel;
    w.add(c);
    for (let k = 0; k < 5; k++) {
      const sp = B(1.6, 20, 3, mk.white, s * 5.2, 0, 0, w, N.wheel);
      sp.rotation.x = ((k * Math.PI) / 5) * 2;
    }
    wheels.push(w);
    ex(w, 42, new T.Vector3(s, 0, 0));
  }

  /* battery */
  const batt = G(N.batt, 17);
  const bb = RB(54, 30, 12, 4, mk.batt, N.batt);
  bb.position.set(0, 0, 14);
  batt.add(bb);
  B(18, 0.4, 10, mk.white, 0, 12.3, 14, batt, N.batt);
  ex(batt, 40);

  /* controller board */
  const board = G(N.board, 34);
  B(76, 2, 58, mk.pcb, 0, 1, 4, board, N.board);
  B(14, 2.4, 14, mk.chip, -12, 3.2, 4, board, N.board);
  B(8, 2, 8, mk.chip, 14, 3, 18, board, N.board);
  B(16, 4, 10, mk.silver, 22, 4, -14, board, N.board);
  for (const p of [[-33, -20], [33, -20], [-33, 28], [33, 28]]) Cy(2.6, 2.2, mk.gold, p[0], 1.2, p[1], board, N.board);
  for (let i = 0; i < 10; i++) B(1.2, 0.6, 4, mk.gold, -30 + i * 2.6, 2.2, 30, board, N.board);
  const cap = M(0x1b1f29);
  for (const i of [0, 1]) Cy(2.6, 6, cap, -28, 5, -12 + i * -8, board, N.board);
  ex(board, 78);

  /* shell */
  const shell = G(N.shell, 16);
  shell.add(RB(104, 88, 30, 22, mk.shell, N.shell));
  const vent = M(0xc9d1dc);
  for (let v = 0; v < 4; v++) B(26, 0.8, 2.4, vent, -26, 30.2, -30 + v * 5, shell, N.shell);
  Cy(8, 2, mk.accent, 26, 30.6, -18, shell, N.shell);
  const band = RB(106, 90, 4, 23, mk.accent, N.shell);
  band.position.y = -1;
  shell.add(band);
  ex(shell, 150);

  /* head */
  const head = G(N.head, 46);
  const hd = RB(62, 40, 26, 12, mk.shell, N.head);
  hd.position.set(0, 0, 14);
  head.add(hd);
  B(50, 18, 2, mk.glass, 0, 14, 35, head, N.head);
  const eyeM = M(0x93c5fd, { emissive: 0x3b82f6, emissiveIntensity: 1.6, roughness: 0.2 });
  const eyes = new T.Group();
  eyes.name = N.eyes;
  head.add(eyes);
  for (const x of [-12, 12]) {
    const e1 = new T.Mesh(new T.CylinderGeometry(7.5, 7.5, 5, 40), mk.silver);
    e1.rotation.x = Math.PI / 2;
    e1.position.set(x, 14, 37);
    e1.name = N.eyes;
    e1.castShadow = true;
    eyes.add(e1);
    const e2 = new T.Mesh(new T.CylinderGeometry(5.4, 5.4, 5.4, 40), eyeM);
    e2.rotation.x = Math.PI / 2;
    e2.position.set(x, 14, 37.3);
    e2.name = N.eyes;
    eyes.add(e2);
  }
  Cy(1.2, 16, mk.silver, 18, 34, 6, head, N.head);
  const tip = new T.Mesh(new T.SphereGeometry(3.4, 20, 14), mk.accent);
  tip.position.set(18, 43, 6);
  tip.name = N.head;
  head.add(tip);
  ex(head, 200, new T.Vector3(0, 1, 0.18).normalize());

  /* screws */
  const scw = G(N.screw, 47);
  for (const p of [[-40, -30], [40, -30], [-40, 30], [40, 30]]) {
    Cy(2.4, 2.6, mk.silver, p[0], 0, p[1], scw, N.screw);
    Cy(1.3, 12, mk.silver, p[0], -7, p[1], scw, N.screw);
  }
  ex(scw, 240);

  /* state */
  let e = opts.explode ?? 0;
  let targetE = e;
  let auto = !!opts.auto;
  const spinOn = opts.spin !== false;
  const applyEx = () => {
    for (const p of parts) p.g.position.copy(p.p).addScaledVector(p.dir, p.d * e);
  };
  const yaw0 = opts.yaw ?? 0.75;
  let yaw = yaw0;
  let pit = 0.5;
  const tg = new T.Vector3(0, 40, 0);
  let baseD = 0;
  function place() {
    const dd = baseD * (1 + e * 0.55);
    tg.y = 40 + e * 120;
    cam.position.set(tg.x + dd * Math.cos(pit) * Math.sin(yaw), tg.y + dd * Math.sin(pit), tg.z + dd * Math.cos(pit) * Math.cos(yaw));
    cam.lookAt(tg);
  }
  function rs() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (!w || !h) return;
    R.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    R.setSize(w, h, false);
    cam.aspect = w / h;
    baseD = w / h < 1.2 ? 520 : 380;
    cam.updateProjectionMatrix();
  }
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(rs) : null;
  if (ro) ro.observe(stage);
  else window.addEventListener("resize", rs);

  /* pointer */
  let down: [number, number] | null = null;
  let moved = 0;
  let idle = 0;
  const ray = new T.Raycaster();
  const pt = new T.Vector2();
  function pick(ev: PointerEvent) {
    if (!lab) return;
    const r = canvas.getBoundingClientRect();
    pt.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(pt, cam);
    const hit = ray.intersectObjects(root.children, true)[0];
    if (!hit) {
      lab.style.opacity = "0";
      canvas.style.cursor = "grab";
      return;
    }
    let o: T.Object3D | null = hit.object;
    while (o && !o.name) o = o.parent;
    if (!o) return;
    lab.textContent = o.name;
    // Positioned with left/top on purpose: these are canvas pixels, not text direction.
    lab.style.left = `${Math.min(ev.clientX - r.left + 14, r.width - 170)}px`;
    lab.style.top = `${Math.max(ev.clientY - r.top - 34, 4)}px`;
    lab.style.opacity = "1";
    canvas.style.cursor = "pointer";
  }
  const onDown = (ev: PointerEvent) => {
    canvas.setPointerCapture(ev.pointerId);
    down = [ev.clientX, ev.clientY];
    moved = 0;
    idle = 0;
  };
  const onMove = (ev: PointerEvent) => {
    if (!down) return pick(ev);
    const dx = ev.clientX - down[0];
    const dy = ev.clientY - down[1];
    moved += Math.abs(dx) + Math.abs(dy);
    down = [ev.clientX, ev.clientY];
    yaw -= dx * 0.008;
    pit = Math.min(1.35, Math.max(0.12, pit + dy * 0.006));
    idle = 0;
  };
  const onUp = (ev: PointerEvent) => {
    if (moved < 5) pick(ev);
    down = null;
  };
  const onLeave = () => {
    if (lab) lab.style.opacity = "0";
  };
  // Zoom only with Ctrl / Cmd (or a pinch, which browsers report the same
  // way), so a plain scroll over the model still scrolls the page.
  const onWheel = (ev: WheelEvent) => {
    if (!ev.ctrlKey && !ev.metaKey) return;
    ev.preventDefault();
    baseD = Math.min(900, Math.max(220, baseD * Math.exp(ev.deltaY * 0.0012)));
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });

  /* loop: paused while the canvas is off screen or the tab is hidden */
  let raf = 0;
  let running = false;
  let visible = true;
  let last = performance.now();
  const t0 = last;
  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    idle += dt;
    if (auto) {
      const c = ((now - t0) / 1000) % 8;
      targetE = c < 2 ? 0 : c < 4 ? (c - 2) / 2 : c < 6 ? 1 : 1 - (c - 6) / 2;
      targetE = targetE * targetE * (3 - 2 * targetE);
    }
    e += (targetE - e) * Math.min(1, dt * 6);
    applyEx();
    if (spinOn && !down && idle > 1.5) yaw += dt * 0.18;
    for (const w of wheels) w.rotation.x += dt * (1 - e) * 1.4;
    place();
    R.render(scene, cam);
    raf = requestAnimationFrame(frame);
  }
  function setRunning() {
    const want = visible && !document.hidden;
    if (want && !running) {
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    } else if (!want && running) {
      running = false;
      cancelAnimationFrame(raf);
    }
  }
  const io =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((entries) => {
          visible = entries.some((en) => en.isIntersecting);
          setRunning();
        })
      : null;
  io?.observe(canvas);
  document.addEventListener("visibilitychange", setRunning);

  rs();
  applyEx();
  place();
  R.render(scene, cam);
  setRunning();

  return {
    setExplode(v: number) {
      auto = false;
      targetE = Math.min(1, Math.max(0, v));
    },
    reset() {
      yaw = yaw0;
      pit = 0.5;
      rs();
    },
    dispose() {
      running = false;
      cancelAnimationFrame(raf);
      io?.disconnect();
      if (ro) ro.disconnect();
      else window.removeEventListener("resize", rs);
      document.removeEventListener("visibilitychange", setRunning);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("wheel", onWheel);
      scene.traverse((o) => {
        const mesh = o as T.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) m.dispose();
      });
      R.dispose();
    },
  };
}
