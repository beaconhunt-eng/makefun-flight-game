// render.js — drawing only: the world in, pixels out. A small pseudo-3D
// renderer on plain canvas 2D: the sky is a gradient, the ground is projected
// grid cells painted far to near with distance haze, and the aircraft, the
// rings, the strips and the instruments are drawn over it. No library, no
// image, no network — every pixel is computed here.

import { LOOK, WORLD } from './config.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';
export const SCREEN_DONE = 'done';

export const CAM_CHASE = 'chase';
export const CAM_COCKPIT = 'cockpit';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const NEAR = 0.5;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function fogged(rgb, fog) {
  const haze = hexToRgb(LOOK.haze);
  const r = Math.round(lerp(rgb[0], haze[0], fog));
  const g = Math.round(lerp(rgb[1], haze[1], fog));
  const b = Math.round(lerp(rgb[2], haze[2], fog));
  return `rgb(${r},${g},${b})`;
}

// Camera basis from yaw (heading), pitch and roll. Forward is (sin h * cos p,
// sin p, -cos h * cos p): heading 0 faces north (-z), pitch up is positive.
function cameraBasis(heading, pitch, roll) {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const ch = Math.cos(heading);
  const sh = Math.sin(heading);
  const F = { x: sh * cp, y: sp, z: -ch * cp };
  const R = { x: ch, y: 0, z: sh };
  const U = { x: -sh * sp, y: cp, z: ch * sp };
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  return {
    F,
    R: { x: R.x * cr - U.x * sr, y: R.y * cr - U.y * sr, z: R.z * cr - U.z * sr },
    U: { x: U.x * cr + R.x * sr, y: U.y * cr + R.y * sr, z: U.z * cr + R.z * sr },
  };
}

// Clip a polygon (camera-space points {x, y, z}) to the near plane z >= NEAR.
function clipNear(poly) {
  const out = [];
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const aIn = a.z >= NEAR;
    const bIn = b.z >= NEAR;
    if (aIn) out.push(a);
    if (aIn !== bIn) {
      const t = (NEAR - a.z) / (b.z - a.z);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: NEAR });
    }
  }
  return out;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const view = { w: 1280, h: 800, dpr: 1 };
  const fonts = new Map();

  function resize() {
    view.dpr = window.devicePixelRatio || 1;
    view.w = window.innerWidth;
    view.h = window.innerHeight;
    canvas.width = Math.round(view.w * view.dpr);
    canvas.height = Math.round(view.h * view.dpr);
    canvas.style.width = `${view.w}px`;
    canvas.style.height = `${view.h}px`;
  }

  function font(size, weight = 600) {
    const key = `${weight}:${size}`;
    if (!fonts.has(key)) fonts.set(key, `${weight} ${size}px ${FONT}`);
    return fonts.get(key);
  }

  function text(value, x, y, size, color, align = 'left', weight = 600) {
    ctx.font = font(size, weight);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(value, x, y);
  }

  function panel(x, y, w, h, alpha = 0.55) {
    ctx.fillStyle = `rgba(10, 18, 28, ${alpha})`;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
  }

  // ---- the 3D scene -------------------------------------------------------

  function makeCamera(plane, camera, time) {
    // Chase: just behind and above the tail, looking along the nose, rolling
    // with the plane. Cockpit: at the nose, same look direction.
    const back = camera === CAM_CHASE ? 9 : -1.5;
    const up = camera === CAM_CHASE ? 2.6 : 1.1;
    const fx = Math.sin(plane.heading);
    const fz = -Math.cos(plane.heading);
    const pos = {
      x: plane.x - fx * back,
      y: plane.y + up,
      z: plane.z - fz * back,
    };
    const pitch = plane.pitch * 0.85;
    const roll = plane.roll * (camera === CAM_CHASE ? 0.9 : 1);
    const basis = cameraBasis(plane.heading, pitch, roll);
    return { pos, basis, pitch, roll };
  }

  function project(cam, f, px, py, pz) {
    const dx = px - cam.pos.x;
    const dy = py - cam.pos.y;
    const dz = pz - cam.pos.z;
    return {
      x: dx * cam.basis.R.x + dy * cam.basis.R.y + dz * cam.basis.R.z,
      y: dx * cam.basis.U.x + dy * cam.basis.U.y + dz * cam.basis.U.z,
      z: dx * cam.basis.F.x + dy * cam.basis.F.y + dz * cam.basis.F.z,
    };
  }

  function toScreen(cam, f, p) {
    return { x: view.w / 2 + (f * p.x) / p.z, y: view.h / 2 - (f * p.y) / p.z, z: p.z };
  }

  function drawSky(cam, f, time) {
    const g = ctx.createLinearGradient(0, 0, 0, view.h);
    const pitchT = clamp(0.5 - cam.pitch * 0.9, 0.15, 0.85);
    g.addColorStop(0, LOOK.skyTop);
    g.addColorStop(pitchT, LOOK.skyMid);
    g.addColorStop(Math.min(1, pitchT + 0.25), LOOK.skyLow);
    g.addColorStop(1, LOOK.haze);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, view.w, view.h);
    // The sun: fixed in the west, low enough to light the valley.
    const sunDir = { x: -0.62, y: 0.34, z: -0.42 };
    const sd = {
      x: sunDir.x * cam.basis.R.x + sunDir.y * cam.basis.R.y + sunDir.z * cam.basis.R.z,
      y: sunDir.x * cam.basis.U.x + sunDir.y * cam.basis.U.y + sunDir.z * cam.basis.U.z,
      z: sunDir.x * cam.basis.F.x + sunDir.y * cam.basis.F.y + sunDir.z * cam.basis.F.z,
    };
    if (sd.z > 0.05) {
      const sx = view.w / 2 + (f * sd.x) / sd.z;
      const sy = view.h / 2 - (f * sd.y) / sd.z;
      const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, 130);
      glow.addColorStop(0, 'rgba(255, 243, 196, 0.95)');
      glow.addColorStop(0.25, 'rgba(255, 236, 170, 0.55)');
      glow.addColorStop(1, 'rgba(255, 236, 170, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(sx - 140, sy - 140, 280, 280);
      ctx.fillStyle = LOOK.sun;
      ctx.beginPath();
      ctx.arc(sx, sy, 26, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawTerrain(world, cam, f) {
    const items = [];
    const cell = WORLD.cell;
    const half = WORLD.half;
    const grid = world.gridSize;
    // Visible window around the camera, in cell indices.
    const cx = clamp(Math.floor((cam.pos.x + half) / cell), 0, grid - 1);
    const cz = clamp(Math.floor((cam.pos.z + half) / cell), 0, grid - 1);
    const reach = Math.ceil(WORLD.viewDistance / cell);
    for (let j = Math.max(0, cz - reach); j <= Math.min(grid - 1, cz + reach); j += 1) {
      for (let i = Math.max(0, cx - reach); i <= Math.min(grid - 1, cx + reach); i += 1) {
        const x0 = -half + i * cell;
        const z0 = -half + j * cell;
        const x1 = x0 + cell;
        const z1 = z0 + cell;
        const mx = (x0 + x1) / 2;
        const mz = (z0 + z1) / 2;
        const dx = mx - cam.pos.x;
        const dz = mz - cam.pos.z;
        const depth = dx * cam.basis.F.x + dz * cam.basis.F.z;
        if (depth < -120 || depth > WORLD.viewDistance) continue;
        const lateral = Math.abs(dx * cam.basis.R.x + dz * cam.basis.R.z);
        if (lateral > depth * 1.15 + 260) continue;
        const h00 = world.heights[j][i];
        const h10 = world.heights[j][i + 1];
        const h01 = world.heights[j + 1][i];
        const h11 = world.heights[j + 1][i + 1];
        // Slope shading: the sun is in the west, so west-facing slopes read
        // brighter and the hills get their form back.
        const dhdx = (h10 + h11 - h00 - h01) / (2 * cell);
        const dhdz = (h01 + h11 - h00 - h10) / (2 * cell);
        const invLen = 1 / Math.hypot(dhdx, 1, dhdz);
        const sunDot = (-dhdx * -0.752 + 0.412 + -dhdz * -0.51) * invLen;
        const shade = 0.84 + 0.16 * clamp(sunDot, 0, 1);
        items.push({
          depth,
          kind: 'ground',
          color: world.cellColor(i, j),
          shade,
          poly: [
            [x0, h00, z0], [x1, h10, z0], [x1, h11, z1], [x0, h01, z1],
          ],
        });
      }
    }
    items.sort((a, b) => b.depth - a.depth);
    for (const item of items) {
      const clipped = clipNear(item.poly.map(([x, y, z]) => project(cam, f, x, y, z)));
      if (clipped.length < 3) continue;
      const fog = clamp((item.depth - WORLD.fogNear) / (WORLD.fogFar - WORLD.fogNear), 0, 0.85);
      const base = hexToRgb(item.color);
      const shaded = [base[0] * item.shade, base[1] * item.shade, base[2] * item.shade];
      ctx.fillStyle = fogged(shaded, fog);
      ctx.beginPath();
      const first = toScreen(cam, f, clipped[0]);
      ctx.moveTo(first.x, first.y);
      for (let k = 1; k < clipped.length; k += 1) {
        const p = toScreen(cam, f, clipped[k]);
        ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawPoly(cam, f, points, fill, fog = 0) {
    const clipped = clipNear(points.map(([x, y, z]) => project(cam, f, x, y, z)));
    if (clipped.length < 3) return;
    ctx.fillStyle = fog > 0 ? fogged(hexToRgb(fill), fog) : fill;
    ctx.beginPath();
    const first = toScreen(cam, f, clipped[0]);
    ctx.moveTo(first.x, first.y);
    for (let k = 1; k < clipped.length; k += 1) {
      const p = toScreen(cam, f, clipped[k]);
      ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.fill();
  }

  function drawStripFeatures(world, cam, f, time) {
    // Runway ribbons with centre dashes and threshold bars.
    for (const strip of [world.homeStrip, world.farStrip]) {
      const along = { x: Math.sin(strip.heading), z: -Math.cos(strip.heading) };
      const across = { x: Math.cos(strip.heading), z: Math.sin(strip.heading) };
      const y = strip.elevation + 0.15;
      const halfL = strip.length / 2;
      const halfW = strip.width / 2;
      const corners = [
        [strip.x - along.x * halfL - across.x * halfW, y, strip.z - along.z * halfL - across.z * halfW],
        [strip.x + along.x * halfL - across.x * halfW, y, strip.z + along.z * halfL - across.z * halfW],
        [strip.x + along.x * halfL + across.x * halfW, y, strip.z + along.z * halfL + across.z * halfW],
        [strip.x - along.x * halfL + across.x * halfW, y, strip.z - along.z * halfL + across.z * halfW],
      ];
      drawPoly(cam, f, corners, LOOK.runway);
      // Centre dashes.
      for (let d = -halfL + 30; d < halfL - 20; d += 46) {
        const cx = strip.x + along.x * d;
        const cz = strip.z + along.z * d;
        drawPoly(cam, f, [
          [cx - along.x * 9 - across.x * 1.1, y + 0.05, cz - along.z * 9 - across.z * 1.1],
          [cx + along.x * 9 - across.x * 1.1, y + 0.05, cz + along.z * 9 - across.z * 1.1],
          [cx + along.x * 9 + across.x * 1.1, y + 0.05, cz + along.z * 9 + across.z * 1.1],
          [cx - along.x * 9 + across.x * 1.1, y + 0.05, cz - along.z * 9 + across.z * 1.1],
        ], LOOK.runwayMark);
      }
      // Threshold bars at both ends.
      for (const end of [-1, 1]) {
        const tx = strip.x + along.x * (end * (halfL - 12));
        const tz = strip.z + along.z * (end * (halfL - 12));
        drawPoly(cam, f, [
          [tx - across.x * 9, y + 0.05, tz - across.z * 9],
          [tx + across.x * 9, y + 0.05, tz + across.z * 9],
          [tx + across.x * 9 + along.x * 3, y + 0.05, tz + across.z * 9 + along.z * 3],
          [tx - across.x * 9 + along.x * 3, y + 0.05, tz - across.z * 9 + along.z * 3],
        ], LOOK.runwayMark);
      }
    }

    // The dirt road between the strips.
    const road = world.road;
    for (let i = 0; i < road.length - 1; i += 1) {
      const a = road[i];
      const b = road[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      const nx = (-dz / len) * 4;
      const nz = (dx / len) * 4;
      const yA = world.heightAt(a.x, a.z) + 0.3;
      const yB = world.heightAt(b.x, b.z) + 0.3;
      drawPoly(cam, f, [
        [a.x - nx, yA, a.z - nz], [b.x - nx, yB, b.z - nz],
        [b.x + nx, yB, b.z + nz], [a.x + nx, yA, a.z + nz],
      ], LOOK.road);
    }

    // Home hangar: a red-roofed box beside the strip.
    const hx = 90;
    const hz = 120;
    const hy = world.heightAt(hx, hz);
    drawBox(cam, f, hx, hy, hz, 34, 12, 24, 0.3, '#b5533c', '#e8dcc0');
    // Windsock on a pole by the home threshold.
    const wx = -32;
    const wz = -240;
    const wy = world.heightAt(wx, wz);
    const sockTop = project(cam, f, wx, wy + 9, wz);
    if (sockTop.z > NEAR) {
      const s = toScreen(cam, f, sockTop);
      const base = toScreen(cam, f, project(cam, f, wx, wy, wz));
      ctx.strokeStyle = '#e8e8e0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
      const flutter = Math.sin(time * 3) * 3;
      ctx.fillStyle = '#e86a2c';
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x + 22, s.y + 3 + flutter);
      ctx.lineTo(s.x + 22, s.y + 9 + flutter);
      ctx.lineTo(s.x, s.y + 7);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawBox(cam, f, x, y, z, w, h, d, rot, wall, roof) {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const corner = (lx, ly, lz) => {
      const rx = lx * c - lz * s;
      const rz = lx * s + lz * c;
      return [x + rx, y + ly, z + rz];
    };
    const hw = w / 2;
    const hd = d / 2;
    const top = [corner(-hw, h, -hd), corner(hw, h, -hd), corner(hw, h, hd), corner(-hw, h, hd)];
    const front = [corner(-hw, 0, hd), corner(hw, 0, hd), corner(hw, h, hd), corner(-hw, h, hd)];
    const side = [corner(hw, 0, -hd), corner(hw, 0, hd), corner(hw, h, hd), corner(hw, h, -hd)];
    drawPoly(cam, f, front, wall);
    drawPoly(cam, f, side, wall);
    drawPoly(cam, f, top, roof);
  }

  function drawClouds(world, cam, f, time) {
    const items = [];
    for (const cloud of world.clouds) {
      const p = project(cam, f, cloud.x, cloud.y, cloud.z);
      if (p.z < 20) continue;
      items.push({ p, cloud });
    }
    items.sort((a, b) => b.p.z - a.p.z);
    for (const { p, cloud } of items) {
      const s = toScreen(cam, f, p);
      const r = (f * cloud.s) / p.z;
      if (r < 4) continue;
      const g = ctx.createRadialGradient(s.x, s.y, r * 0.1, s.x, s.y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.85)');
      g.addColorStop(0.7, 'rgba(255,255,255,0.45)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(s.x, s.y, r, r * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(s.x - r * 0.45, s.y + r * 0.08, r * 0.55, r * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(s.x + r * 0.45, s.y + r * 0.06, r * 0.6, r * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawRings(mission, cam, f, time) {
    const rings = mission.state.rings;
    for (let i = 0; i < rings.length; i += 1) {
      const ring = rings[i];
      if (ring.passed) continue;
      const p = project(cam, f, ring.x, ring.y, ring.z);
      if (p.z < 5) continue;
      const s = toScreen(cam, f, p);
      // The ring is a circle facing the course; draw it as 16 projected points.
      const pts = [];
      const nx = Math.sin(ring.heading);
      const nz = -Math.cos(ring.heading);
      for (let k = 0; k <= 16; k += 1) {
        const a = (k / 16) * Math.PI * 2;
        const px = ring.x + Math.cos(a) * ring.r * nz;
        const py = ring.y + Math.sin(a) * ring.r;
        const pz = ring.z - Math.cos(a) * ring.r * nx;
        const q = project(cam, f, px, py, pz);
        if (q.z < NEAR) continue;
        pts.push(toScreen(cam, f, q));
      }
      if (pts.length < 4) continue;
      const next = i === mission.state.nextRing;
      const pulse = next ? 0.75 + 0.25 * Math.sin(time * 4) : 0.45;
      const color = next ? '#ffb02e' : '#7fb2dd';
      ctx.strokeStyle = color;
      ctx.globalAlpha = pulse * 0.35;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let k = 1; k < pts.length; k += 1) ctx.lineTo(pts[k].x, pts[k].y);
      ctx.closePath();
      ctx.stroke();
      ctx.globalAlpha = pulse;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (next && p.z < 1600) {
        const dist = Math.round(p.z);
        text(`RING ${i + 1} · ${dist} m`, s.x, s.y - (f * ring.r) / p.z - 14, 15, '#ffffff', 'center', 700);
      }
    }
  }

  function drawTreesAndBuildings(world, cam, f) {
    for (const tree of world.trees) {
      const dx = tree.x - cam.pos.x;
      const dz = tree.z - cam.pos.z;
      const depth = dx * cam.basis.F.x + dz * cam.basis.F.z;
      if (depth < 2 || depth > 900) continue;
      const lateral = Math.abs(dx * cam.basis.R.x + dz * cam.basis.R.z);
      if (lateral > depth * 1.1 + 100) continue;
      const gy = world.heightAt(tree.x, tree.z);
      const base = project(cam, f, tree.x, gy, tree.z);
      const top = project(cam, f, tree.x, gy + tree.h, tree.z);
      if (base.z < NEAR || top.z < NEAR) continue;
      const b = toScreen(cam, f, base);
      const t = toScreen(cam, f, top);
      const w = Math.max(2, (b.y - t.y) * 0.55);
      const fog = clamp((depth - WORLD.fogNear) / (WORLD.fogFar - WORLD.fogNear), 0, 0.85);
      ctx.fillStyle = fogged(hexToRgb('#2c5226'), fog);
      ctx.beginPath();
      ctx.moveTo(t.x, t.y);
      ctx.lineTo(b.x - w, b.y);
      ctx.lineTo(b.x + w, b.y);
      ctx.closePath();
      ctx.fill();
    }
    for (const bld of world.buildings) {
      const dx = bld.x - cam.pos.x;
      const dz = bld.z - cam.pos.z;
      const depth = dx * cam.basis.F.x + dz * cam.basis.F.z;
      if (depth < 2 || depth > 1800) continue;
      const by = world.heightAt(bld.x, bld.z);
      drawBox(cam, f, bld.x, by, bld.z, bld.w, bld.h, bld.d, 0.2, '#9aa0a3', '#6e7276');
    }
  }

  function drawPlaneShadow(world, plane, cam, f) {
    if (plane.onGround) return;
    const gy = world.heightAt(plane.x, plane.z);
    const alt = plane.y - gy;
    if (alt > 500) return;
    const p = project(cam, f, plane.x, gy + 0.4, plane.z);
    if (p.z < NEAR) return;
    const s = toScreen(cam, f, p);
    const r = clamp((f * 7) / p.z, 2, 90) * clamp(1 - alt / 500, 0.25, 1);
    ctx.fillStyle = `rgba(10, 20, 10, ${clamp(0.4 - alt / 1200, 0.08, 0.4)})`;
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, r, r * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---- the aircraft ---------------------------------------------------------

  function drawAircraftChase(plane, time) {
    // The Kestrel from behind, centred a little low, banking a touch with the
    // roll so the pilot feels the turn without the camera ever fighting them.
    const cx = view.w / 2;
    const cy = view.h * 0.6 + plane.pitch * 40;
    const s = Math.min(view.w, view.h) / 470;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(plane.roll * 0.22);
    ctx.scale(s, s);
    // Propeller blur and blades.
    const propAngle = time * 40;
    ctx.fillStyle = 'rgba(60, 60, 60, 0.1)';
    ctx.beginPath();
    ctx.ellipse(0, -6, 26, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(40, 40, 40, 0.5)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-Math.cos(propAngle) * 25, -6 - Math.sin(propAngle) * 25);
    ctx.lineTo(Math.cos(propAngle) * 25, -6 + Math.sin(propAngle) * 25);
    ctx.stroke();
    // Wings.
    ctx.fillStyle = '#e8e0c8';
    ctx.beginPath();
    ctx.moveTo(-118, 2);
    ctx.lineTo(-16, -8);
    ctx.lineTo(-14, 6);
    ctx.lineTo(-112, 14);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(118, 2);
    ctx.lineTo(16, -8);
    ctx.lineTo(14, 6);
    ctx.lineTo(112, 14);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c0392b';
    ctx.fillRect(-118, 2, 14, 12);
    ctx.fillRect(104, 2, 14, 12);
    // Tailplane and fin.
    ctx.fillStyle = '#d8cfae';
    ctx.beginPath();
    ctx.moveTo(-34, -16);
    ctx.lineTo(34, -16);
    ctx.lineTo(22, -26);
    ctx.lineTo(-22, -26);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c0392b';
    ctx.beginPath();
    ctx.moveTo(-8, -26);
    ctx.lineTo(8, -26);
    ctx.lineTo(4, -52);
    ctx.lineTo(-4, -52);
    ctx.closePath();
    ctx.fill();
    // Fuselage.
    ctx.fillStyle = '#f2ead8';
    ctx.beginPath();
    ctx.ellipse(0, -4, 17, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c0392b';
    ctx.fillRect(-17, -16, 34, 7);
    // Nav lights.
    ctx.fillStyle = '#ff2e2e';
    ctx.beginPath();
    ctx.arc(-116, 8, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2eff5e';
    ctx.beginPath();
    ctx.arc(116, 8, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, -52, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ---- instruments ----------------------------------------------------------

  function drawGauge(x, y, r, label, value, min, max, unit, ticks = 5) {
    ctx.fillStyle = '#10161f';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3a4552';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#e8eef2';
    for (let i = 0; i <= ticks; i += 1) {
      const a = Math.PI * 0.75 + (i / ticks) * Math.PI * 1.5;
      const v = min + ((max - min) * i) / ticks;
      const x1 = x + Math.cos(a) * (r - 5);
      const y1 = y + Math.sin(a) * (r - 5);
      const x2 = x + Math.cos(a) * (r - 13);
      const y2 = y + Math.sin(a) * (r - 13);
      ctx.strokeStyle = '#9fb2c0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      text(String(Math.round(v)), x + Math.cos(a) * (r - 24), y + Math.sin(a) * (r - 24) + 4, 10, '#9fb2c0', 'center', 500);
    }
    const frac = clamp((value - min) / (max - min), 0, 1);
    const a = Math.PI * 0.75 + frac * Math.PI * 1.5;
    ctx.strokeStyle = '#ffb02e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * (r - 16), y + Math.sin(a) * (r - 16));
    ctx.stroke();
    ctx.fillStyle = '#ffb02e';
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
    text(label, x, y + r + 16, 11, '#c8d4dc', 'center', 600);
    ctx.fillStyle = 'rgba(10, 18, 28, 0.8)';
    ctx.beginPath();
    ctx.roundRect(x - 26, y - 2, 52, 17, 4);
    ctx.fill();
    text(`${Math.round(value)}${unit}`, x, y + 11, 12, '#ffffff', 'center', 700);
  }

  function drawArtificialHorizon(x, y, r, pitch, roll) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#3a7bc2';
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.fillStyle = '#8a6a42';
    const dy = clamp(pitch, -0.5, 0.5) * r * 1.6;
    ctx.save();
    ctx.translate(x, y + dy);
    ctx.rotate(-roll);
    ctx.fillRect(-r, 0, r * 2, r);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-r, 0);
    ctx.lineTo(r, 0);
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = '#ffb02e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x - r * 0.45, y);
    ctx.lineTo(x - r * 0.12, y);
    ctx.moveTo(x + r * 0.12, y);
    ctx.lineTo(x + r * 0.45, y);
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = '#3a4552';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    text('ATT', x, y + r + 16, 11, '#c8d4dc', 'center', 600);
  }

  function drawCockpit(plane, mission, time) {
    // Glareshield and panel across the bottom third.
    const ph = view.h * 0.34;
    const py = view.h - ph;
    ctx.fillStyle = '#141a21';
    ctx.beginPath();
    ctx.moveTo(0, view.h);
    ctx.lineTo(0, py + 26);
    ctx.quadraticCurveTo(view.w / 2, py - 26, view.w, py + 26);
    ctx.lineTo(view.w, view.h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#232c36';
    ctx.fillRect(0, py + 8, view.w, 4);
    const r = Math.min(52, ph * 0.34);
    const gap = Math.min(150, view.w / 7.2);
    const cx0 = view.w / 2 - gap * 2.5;
    const cy = py + ph * 0.42;
    const spdKt = plane.groundSpeed * 1.944;
    const altFt = plane.y * 3.281;
    drawGauge(cx0, cy, r, 'AIRSPEED', spdKt, 0, 160, ' kt');
    drawGauge(cx0 + gap, cy, r, 'ALTITUDE', altFt, 0, 3000, ' ft');
    drawArtificialHorizon(cx0 + gap * 2, cy, r, plane.pitch, plane.roll);
    drawGauge(cx0 + gap * 3, cy, r, 'HEADING', ((plane.heading * 180) / Math.PI % 360 + 360) % 360, 0, 360, '°');
    drawGauge(cx0 + gap * 4, cy, r, 'FUEL', plane.fuel, 0, 100, '%');
    drawGauge(cx0 + gap * 5, cy, r, 'THROTTLE', plane.throttle * 100, 0, 100, '%');
    // Yoke.
    ctx.strokeStyle = '#3a4552';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(view.w / 2, view.h - 6, 46, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#5a6773';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(view.w / 2, view.h - 6);
    ctx.lineTo(view.w / 2, view.h - 52);
    ctx.stroke();
    text('KESTREL', view.w / 2, py + 26, 13, '#8fa2b0', 'center', 700);
  }

  // ---- HUD ------------------------------------------------------------------

  function drawHud(world, plane, mission, camera, time) {
    const altFt = Math.round(plane.y * 3.281);
    const spdKt = Math.round(plane.groundSpeed * 1.944);
    const hdg = Math.round(((plane.heading * 180) / Math.PI % 360 + 360) % 360);
    const vsFpm = Math.round(plane.verticalSpeed * 196.85);
    // Speed tape, top left.
    panel(16, 16, 132, 74);
    text('SPD', 28, 40, 12, '#8fa2b0', 'left', 700);
    text(`${spdKt}`, 28, 74, 30, '#ffffff', 'left', 800);
    text('KT', 108, 74, 14, '#8fa2b0', 'left', 600);
    // Altitude tape, top right.
    panel(view.w - 148, 16, 132, 74);
    text('ALT', view.w - 136, 40, 12, '#8fa2b0', 'left', 700);
    text(`${altFt}`, view.w - 136, 74, 30, '#ffffff', 'left', 800);
    text('FT', view.w - 28, 74, 14, '#8fa2b0', 'right', 600);
    // Compass strip, top centre.
    const cw = Math.min(420, view.w * 0.36);
    const cx = (view.w - cw) / 2;
    panel(cx, 16, cw, 44);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(cx, 16, cw, 44, 8);
    ctx.clip();
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    for (let d = -60; d <= 60; d += 15) {
      let deg = (hdg + d + 360) % 360;
      const x = cx + cw / 2 + (d / 60) * (cw / 2 - 12);
      const major = deg % 45 === 0;
      text(major ? dirs[Math.round(deg / 45) % 8] : String(deg), x, 48, major ? 15 : 11, major ? '#ffffff' : '#8fa2b0', 'center', major ? 800 : 500);
      ctx.fillStyle = major ? '#ffb02e' : '#5a6773';
      ctx.fillRect(x - 1, 20, 2, major ? 10 : 6);
    }
    ctx.restore();
    text(`${String(hdg).padStart(3, '0')}°`, view.w / 2, 76, 13, '#ffb02e', 'center', 700);
    // Throttle, fuel and damage, bottom left.
    panel(16, view.h - 140, 190, 124);
    text('THR', 28, view.h - 122, 11, '#8fa2b0', 'left', 700);
    ctx.fillStyle = '#232c36';
    ctx.fillRect(28, view.h - 113, 166, 10);
    ctx.fillStyle = plane.engineOut ? '#e5534b' : '#ffb02e';
    ctx.fillRect(28, view.h - 113, 166 * plane.throttle, 10);
    text('FUEL', 28, view.h - 92, 11, '#8fa2b0', 'left', 700);
    ctx.fillStyle = '#232c36';
    ctx.fillRect(28, view.h - 83, 166, 10);
    ctx.fillStyle = plane.fuel < 20 ? '#e5534b' : '#4fc3f7';
    ctx.fillRect(28, view.h - 83, 166 * (plane.fuel / 100), 10);
    text('DMG', 28, view.h - 62, 11, '#8fa2b0', 'left', 700);
    ctx.fillStyle = '#232c36';
    ctx.fillRect(28, view.h - 53, 166, 10);
    ctx.fillStyle = plane.damage > 60 ? '#e5534b' : '#7fae56';
    ctx.fillRect(28, view.h - 53, 166 * (plane.damage / 100), 10);
    // Flaps, gear and vertical speed, bottom right.
    panel(view.w - 206, view.h - 140, 190, 124);
    text(`FLAPS ${plane.flaps ? 'DOWN' : 'UP'}`, view.w - 194, view.h - 114, 13, plane.flaps ? '#ffb02e' : '#8fa2b0', 'left', 700);
    text(`GEAR ${plane.gearDown ? 'DOWN' : 'UP'}`, view.w - 194, view.h - 88, 13, plane.gearDown ? '#7fae56' : '#e5534b', 'left', 700);
    text(`V/S ${vsFpm >= 0 ? '+' : ''}${vsFpm} FPM`, view.w - 194, view.h - 62, 13, '#ffffff', 'left', 700);
    text(`CAM ${camera === CAM_CHASE ? 'CHASE [C]' : 'COCKPIT [C]'}`, view.w - 194, view.h - 36, 12, '#8fa2b0', 'left', 600);
    // Mission banner.
    const m = mission.state;
    const banner = `${m.def.short}  ·  SCORE ${m.score}  ·  ${Math.max(0, Math.ceil(m.timeLeft))}s`;
    const bw = Math.min(560, view.w * 0.5);
    panel((view.w - bw) / 2, 96, bw, 62);
    text(banner, view.w / 2, 122, 17, '#ffffff', 'center', 800);
    text(mission.objectiveText(), view.w / 2, 146, 14, '#c8d4dc', 'center', 600);
    // Warnings, centre.
    const warns = [];
    if (plane.stalled && !plane.onGround) warns.push('STALL');
    if (plane.fuel < 20) warns.push('LOW FUEL');
    if (plane.engineOut) warns.push('ENGINE OUT');
    if (plane.damage > 70) warns.push('AIRFRAME DAMAGE');
    if (!plane.onGround && plane.y - world.heightAt(plane.x, plane.z) < 25) warns.push('TERRAIN');
    if (warns.length > 0 && Math.floor(time * 3) % 2 === 0) {
      text(warns.join('  ·  '), view.w / 2, 196, 22, '#ff5a4e', 'center', 800);
    }
    // Flight-path marker.
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(view.w / 2, view.h * 0.5, 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(view.w / 2 - 16, view.h * 0.5);
    ctx.lineTo(view.w / 2 - 6, view.h * 0.5);
    ctx.moveTo(view.w / 2 + 6, view.h * 0.5);
    ctx.lineTo(view.w / 2 + 16, view.h * 0.5);
    ctx.moveTo(view.w / 2, view.h * 0.5 - 16);
    ctx.lineTo(view.w / 2, view.h * 0.5 - 6);
    ctx.stroke();
  }

  // ---- screens ---------------------------------------------------------------

  function drawTitlePanel(mission, best, time) {
    ctx.fillStyle = 'rgba(8, 14, 22, 0.58)';
    ctx.fillRect(0, 0, view.w, view.h);
    const cx = view.w / 2;
    text('TAILWIND', cx, 132, 84, '#ffffff', 'center', 800);
    text('A BUSH-PILOT COURIER  ·  FLY THE VALLEY, THREAD THE RINGS, MIND THE FUEL', cx, 168, 16, '#ffd98a', 'center', 700);
    const cards = mission.cards;
    const cw = Math.min(300, (view.w - 120) / 3);
    const gap = 24;
    const total = cw * 3 + gap * 2;
    const x0 = (view.w - total) / 2;
    const y0 = 216;
    const ch = 240;
    view.titleCards = [];
    for (let i = 0; i < cards.length; i += 1) {
      const card = cards[i];
      const x = x0 + i * (cw + gap);
      view.titleCards.push({ x, y: y0, w: cw, h: ch, index: i });
      const selected = mission.selected === i;
      ctx.fillStyle = selected ? 'rgba(255, 176, 46, 0.22)' : 'rgba(10, 18, 28, 0.66)';
      ctx.beginPath();
      ctx.roundRect(x, y0, cw, ch, 12);
      ctx.fill();
      ctx.strokeStyle = selected ? '#ffb02e' : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = selected ? 3 : 1;
      ctx.stroke();
      text(`${i + 1}`, x + 20, y0 + 40, 15, '#8fa2b0', 'left', 700);
      text(card.name.toUpperCase(), x + 20, y0 + 78, 24, '#ffffff', 'left', 800);
      const lines = wrapText(card.briefing, cw - 40, 15);
      for (let l = 0; l < Math.min(lines.length, 6); l += 1) {
        text(lines[l], x + 20, y0 + 112 + l * 20, 15, '#c8d4dc', 'left', 500);
      }
      text(card.tag, x + 20, y0 + ch - 22, 13, '#ffb02e', 'left', 700);
    }
    text('ARROWS fly  ·  W/S throttle  ·  F flaps  ·  G gear  ·  C camera  ·  P pause  ·  M mute', cx, y0 + ch + 52, 15, '#e8eef2', 'center', 600);
    text('Click a mission or press 1, 2, 3 — then Space to fly', cx, y0 + ch + 82, 16, '#ffd98a', 'center', 700);
    if (best > 0) text(`BEST SCORE ${best}`, cx, y0 + ch + 114, 15, '#8fa2b0', 'center', 700);
  }

  function wrapText(s, maxWidth, size) {
    ctx.font = font(size, 500);
    const words = s.split(' ');
    const lines = [];
    let line = '';
    for (const word of words) {
      const trial = line ? `${line} ${word}` : word;
      if (ctx.measureText(trial).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else line = trial;
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawCenterPanel(title, lines, prompt, accent = '#ffffff') {
    const w = Math.min(640, view.w - 60);
    const h = 120 + lines.length * 30 + 70;
    const x = (view.w - w) / 2;
    const y = (view.h - h) / 2;
    ctx.fillStyle = 'rgba(8, 14, 22, 0.72)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    text(title, view.w / 2, y + 62, 40, accent, 'center', 800);
    for (let i = 0; i < lines.length; i += 1) {
      text(lines[i], view.w / 2, y + 112 + i * 30, 18, '#e8eef2', 'center', 600);
    }
    text(prompt, view.w / 2, y + h - 30, 16, '#ffd98a', 'center', 700);
  }

  // ---- main draw --------------------------------------------------------------

  function draw(viewState) {
    const { world, plane, mission, screen, camera, time, best } = viewState;
    const f = (view.h / 2) / Math.tan((62 * Math.PI) / 360);
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    const cam = makeCamera(plane, camera, time);
    drawSky(cam, f, time);
    drawTerrain(world, cam, f);
    drawStripFeatures(world, cam, f, time);
    drawTreesAndBuildings(world, cam, f);
    drawClouds(world, cam, f, time);
    drawRings(mission, cam, f, time);
    drawPlaneShadow(world, plane, cam, f);
    if (camera === CAM_CHASE && screen !== SCREEN_TITLE) drawAircraftChase(plane, time);
    if (camera === CAM_CHASE && screen === SCREEN_TITLE) drawAircraftChase(plane, time);
    if (camera === CAM_COCKPIT && (screen === SCREEN_PLAY || screen === SCREEN_PAUSED)) {
      drawCockpit(plane, mission, time);
    }
    if (screen === SCREEN_PLAY || screen === SCREEN_PAUSED) {
      drawHud(world, plane, mission, camera, time);
    }
    if (screen === SCREEN_TITLE) {
      drawTitlePanel(mission, best, time);
    } else if (screen === SCREEN_PAUSED) {
      drawCenterPanel('PAUSED', ['The valley will wait for you.'], 'Press P or click to resume');
    } else if (screen === SCREEN_OVER) {
      const m = mission.state;
      drawCenterPanel('CRASHED', [m.reason, `Score ${m.score}`], 'Press Space or click to fly again', '#ff5a4e');
    } else if (screen === SCREEN_DONE) {
      const m = mission.state;
      const lines = [m.reason, `Score ${m.score}`];
      if (m.landing) lines.push(`Landing: ${m.landing.quality} pts · ${m.landing.vs.toFixed(1)} m/s down · ${m.landing.centre} m off centre`);
      if (m.ringsPassed > 0) lines.push(`Rings threaded: ${m.ringsPassed} of ${m.rings.length}`);
      drawCenterPanel('MISSION COMPLETE', lines, 'Press Space or click to fly again', '#7fd67f');
    }
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw, view };
}
