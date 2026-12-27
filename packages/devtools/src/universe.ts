import { createSelectBox } from "./ui/select";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Trace } from "./model";
import { colors } from "./view";

function glowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "#fff");
  gradient.addColorStop(0.24, "#ffffff55");
  gradient.addColorStop(1, "#ffffff00");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}
export function mountUniverse(host: HTMLElement, trace: Trace, select: (id: number) => void) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  camera.position.set(0, 3.8, 7.6);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.minDistance = 3;
  controls.maxDistance = 30;
  controls.enablePan = false;
  const canvas = renderer.domElement;
  canvas.setAttribute(
    "aria-label",
    "Drag to orbit. Scroll to zoom. Select a client below for its latest event.",
  );
  const picker = document.createElement("span");
  picker.style.marginInlineStart = "12px";

  host.append(picker, canvas);
  const glow = glowTexture();
  function halo(size: number, color: string) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glow,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.46,
        depthWrite: false,
        color,
      }),
    );
    sprite.scale.setScalar(size);
    return sprite;
  }
  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.84, 1),
    new THREE.MeshBasicMaterial({ wireframe: true, color: 0x61ebbd }),
  );
  core.add(
    halo(4.8, "#34ffbf"),
    new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.47, 0),
      new THREE.MeshBasicMaterial({ color: 0xc2ffe8, wireframe: true }),
    ),
  );
  const rings = [1.05, 1.22, 1.43].map((r, i) => {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(r, 0.008, 6, 96),
      new THREE.MeshBasicMaterial({
        color: i === 1 ? 0x957eff : 0x64eacc,
        transparent: true,
        opacity: 0.58,
      }),
    );
    ring.rotation.x = Math.PI / 2 + 0.24 * i;
    ring.rotation.y = 0.3 * (i - 1);
    scene.add(ring);
    return ring;
  });
  const grid = new THREE.GridHelper(32, 44, 0x243b43, 0x202935);
  grid.position.y = -1.85;
  scene.add(core, grid);
  const tracks = trace.initial.map((s, i) => {
    const a = (i / trace.initial.length) * Math.PI * 2;
    const pos = new THREE.Vector3(Math.cos(a) * 4.3, Math.sin(a * 3) * 0.65, Math.sin(a) * 3.1);
    const node = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.36, 1),
      new THREE.MeshBasicMaterial({ wireframe: true }),
    );
    node.position.copy(pos);
    const light = halo(2.4, colors[i % colors.length]);
    node.add(light);
    scene.add(node);
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(),
      pos
        .clone()
        .multiplyScalar(0.5)
        .add(new THREE.Vector3(0, 1.2, 0)),
      pos,
    );
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(curve.getPoints(48)),
      new THREE.LineBasicMaterial({ transparent: true, opacity: 0.54 }),
    );
    scene.add(line);
    return { node, line, curve, light, client: s.client, color: colors[i % colors.length] };
  });
  const legend = document.createElement("div");
  legend.className = "actions";
  host.append(legend);
  function resize() {
    const width = Math.max(host.clientWidth, 1);
    renderer.setSize(width, 320);
    camera.aspect = width / 320;
    camera.position.setLength(Math.max(8.5, 13.8 / camera.aspect));
    camera.updateProjectionMatrix();
    controls.update();
    renderer.render(scene, camera);
  }
  const size = new ResizeObserver(resize);
  size.observe(host);
  resize();
  let frame = 0,
    dead = false,
    lastTrace = trace,
    lastIndex = trace.events.length - 1;
  const packets = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.055, 8, 6),
    new THREE.MeshBasicMaterial(),
    128,
  );
  scene.add(packets);
  const matrix = new THREE.Matrix4(),
    color = new THREE.Color();
  let focusKey = "";
  const config = {
    label: "Focus key",
    onValueChange(value: string) {
      focusKey = value;
      update(lastTrace, lastIndex);
    },
  };
  const focusControl = createSelectBox(picker, { ...config, options: [] });
  function update(t: Trace, cursor = t.events.length - 1) {
    lastTrace = t;
    lastIndex = cursor;
    cancelAnimationFrame(frame);
    const keys = new Set(t.events.flatMap((e) => (e.key ? [e.key] : [])));
    if (!keys.has(focusKey)) focusKey = "";
    focusControl.update({
      ...config,
      value: focusKey,
      options: [
        { label: "All keys", value: "" },
        ...[...keys].map((value) => ({ label: value, value })),
      ],
    });
    const events = t.events.slice(0, cursor + 1);
    legend.replaceChildren();
    for (const track of tracks) {
      const latest = events.findLast(
        (e) => e.client === track.client && (!focusKey || focusKey === e.key),
      );
      const state = latest ?? t.initial.find((e) => e.client === track.client)!;
      const c = !state.connected ? "#ff8065" : state.pending > 0 ? "#ffc55d" : track.color;
      track.line.material.color.set(c);
      track.node.material.color.set(c);
      track.light.material.color.set(c);
      track.node.scale.setScalar(1 + Math.min(1.5, state.pending * 0.1));
      const b = document.createElement("button");
      b.style.color = c;
      b.textContent = track.client + " · " + state.state + " · " + state.pending;
      b.disabled = !latest;
      b.onclick = () => latest && select(latest.id);
      legend.append(b);
    }
    const activity = events
      .filter(
        (e) =>
          (!focusKey || focusKey === e.key) &&
          ["local", "remote", "request", "ack", "received", "conflict"].includes(e.kind),
      )
      .slice(-128);
    const conflict = t.events[cursor]?.kind === "conflict";
    core.material.color.set(conflict ? "#ff9078" : "#61ebbd");
    const start = performance.now();
    const animate = () => {
      if (dead) return;
      const elapsed = performance.now() - start;
      let n = 0;
      for (const [i, e] of activity.entries()) {
        const track = tracks.find((l) => l.client === e.client);
        const progress =
          (elapsed - (i / activity.length) * 1200) / (1000 + Math.min(1200, e.durationMs ?? 0));
        if (!track || progress < 0 || progress > 1) continue;
        const p = track.curve.getPoint(
          ["remote", "received", "ack"].includes(e.kind) ? progress : 1 - progress,
        );
        packets.setMatrixAt(n, matrix.makeTranslation(p.x, p.y, p.z));
        packets.setColorAt(n++, color.set(e.kind === "conflict" ? "#ff8065" : track.color));
      }
      packets.count = n;
      packets.instanceMatrix.needsUpdate = true;
      if (packets.instanceColor) packets.instanceColor.needsUpdate = true;
      core.rotation.y = elapsed * 0.0004;
      rings[1].rotation.y = 0.35 * Math.sin(elapsed * 0.002);
      if (conflict) rings[2].scale.setScalar(1 + 0.22 * Math.sin(elapsed * 0.008));
      renderer.render(scene, camera);
      if (elapsed < 3400 && !matchMedia("(prefers-reduced-motion: reduce)").matches)
        frame = requestAnimationFrame(animate);
    };
    animate();
  }
  controls.addEventListener("change", () => renderer.render(scene, camera));
  return {
    update,
    dispose() {
      dead = true;
      cancelAnimationFrame(frame);
      controls.dispose();
      size.disconnect();
      scene.traverse((item) => {
        if (item instanceof THREE.Mesh || item instanceof THREE.Line) {
          item.geometry.dispose();
          item.material.dispose();
        }
        if (item instanceof THREE.Sprite) item.material.dispose();
      });
      glow.dispose();
      packets.dispose();
      renderer.dispose();
      canvas.remove();
      legend.remove();
      focusControl.dispose();
      picker.remove();
    },
  };
}
