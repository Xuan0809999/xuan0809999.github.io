/* Classic-script play props and effects; no imports or AudioContext creation.
 * Coordinates: Y up, heading 0 toward +Z; prop y is its upright base.
 * Mesh contract: box(x,y,z,w,h,d,hex), taper(x,y,z,r0,r1,h,hex,sides),
 * with primitive y at its base. project(x,y,z,camera,w,h) returns {x,y,scale}
 * or [x,y,scale]; a two-argument projector may accept a point and camera.
 * References: github.com/schteppe/cannon.js (impulse mechanics),
 * github.com/mdn/webaudio-examples (native oscillator/noise envelopes).
 */
(function (root) {
  "use strict";

  var props = [];
  var particles = [];
  var skidMarks = [];
  var fireflies = [], fireworks = [];
  var skidSamples = new WeakMap();
  var emitterSamples = new WeakMap();
  var audioStates = new WeakMap();
  var fxClock = 0;
  var propClock = 0, knocked = 0, combo = 0, lastHit = -Infinity, boostFx = 0;
  function playScore() { return {knocked: knocked, total: props.length, combo: propClock - lastHit <= 2.5 ? combo : 0}; }
  function countHit(p) {
    if (p.knocked) return;
    p.knocked = true; knocked++;
    combo = propClock - lastHit <= 2.5 ? combo + 1 : 1; lastHit = propClock;
  }
  function resetPlayProps() {
    props.forEach(function (p) { Object.assign(p, p.home); p.knocked = false; });
    knocked = combo = propClock = 0; lastHit = -Infinity; clearPlayFx();
    return playScore();
  }
  var MAX_PARTICLES = 600;
  var MAX_SKIDS = 640;
  var TAU = Math.PI * 2;

  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function number(n, fallback) { return Number.isFinite(n) ? n : fallback; }
  function random(lo, hi) { return lo + Math.random() * (hi - lo); }
  function color(hex) {
    var s = String(hex || "ffd28a").replace(/^#/, "");
    return /^[0-9a-f]{6}$/i.test(s) || /^[0-9a-f]{3}$/i.test(s) ? "#" + s : "#ffd28a";
  }
  function appendParticle(p) {
    if (particles.length >= MAX_PARTICLES) particles.shift();
    particles.push(p);
  }

  function initPlayProps(onRoad, yawPoint) {
    if (typeof onRoad !== "function") throw new TypeError("onRoad must return [x, z].");
    props = [];
    fireflies.length=fireworks.length=0;
    particles.length = 0;
    skidMarks.length = 0;
    skidSamples = new WeakMap();
    emitterSamples = new WeakMap();
    fxClock = 0;

    // Deriving the frame from the road avoids depending on yawPoint's signature.
    function frame(a) {
      var center = onRoad(a);
      var before = onRoad(a - 0.002);
      var after = onRoad(a + 0.002);
      var dx = after[0] - before[0], dz = after[1] - before[1];
      var length = Math.hypot(dx, dz);
      if (!Number.isFinite(center[0]) || !Number.isFinite(center[1])) {
        throw new TypeError("onRoad must return finite coordinates.");
      }
      return { x: center[0], z: center[1], tx: length > 1e-6 ? dx / length : 0,
        tz: length > 1e-6 ? dz / length : 1 };
    }
    function add(type, f, side, along, y) {
      var sizes = { crate: [0.28, 0.28, 1], cone: [0.30, 0.36, 0.55],
        bollard: [0.22, 0.40, 0.8], buoy: [0.32, 0.30, 0.65] };
      var s = sizes[type];
      props.push({
        id: props.length, type: type,
        x: f.x + f.tz * side + f.tx * along,
        y: y, z: f.z - f.tx * side + f.tz * along,
        vx: 0, vy: 0, vz: 0, spin: Math.atan2(f.tx, f.tz),
        rx: 0, rz: 0, vrx: 0, vrz: 0,
        radius: s[0], halfH: s[1], mass: s[2], restY: 0, hitCooldown: 0, sleeping: true
      });
    }
    [0.72, 3.85].forEach(function (a, index) {
      var f = frame(a), side = index ? -4.5 : 4.5;
      for (var level = 0; level < 3; level++) {
        for (var i = 0; i < 3 - level; i++) {
          add("crate", f, side, (i - (2 - level) / 2) * 0.56, level * 0.56);
        }
      }
    });
    [1.12, 4.24].forEach(function (a, index) {
      var f = frame(a), side = index ? -4.1 : 4.1;
      for (var row = 0; row < 3; row++) {
        for (var i = 0; i <= row; i++) {
          add("cone", f, side + (index ? -1 : 1) * row * 0.78,
            (i - row / 2) * 0.9, 0);
        }
      }
    });
    [1.47, 1.54, 2.9, 3.1, 4.7, 5.82].forEach(function (a, i) {
      add("cone", frame(a), (i % 2 ? -1 : 1) * 3.65, 0, 0);
    });
    for (var b = 0; b < 10; b++) {
      add("bollard", frame(2.02 + b * 0.055), b % 2 ? -5.1 : -4.1, 0, 0);
    }
    for (var u = 0; u < 8; u++) {
      add("buoy", frame(5.02 + u * 0.07), 5.0 + (u % 2) * 0.7, 0, 0);
    }
    // Follow road arc length from the actual start; keep the navigation centre clear.
    var startA = Math.round(1.35 / TAU * 280) * TAU / 280, a = startA, distance = 0, prev = onRoad(a);
    while (distance < 16 && a < startA + 1) {
      a += 0.002; var next = onRoad(a); distance += Math.hypot(next[0]-prev[0], next[1]-prev[1]); prev = next;
    }
    var opening = frame(a);
    for (var row = 0; row < 3; row++) for (var col = 0; col <= row; col++)
      add("cone", opening, 3.4 + (col-row/2)*0.9, row*1.0, 0);
    props.forEach(function (p) { p.home = Object.assign({}, p); p.knocked = false; });
    knocked = combo = propClock = 0; lastHit = -Infinity;
    return props;
  }

  function groundContact(p) {
    if (p.y > p.restY) return;
    p.y = p.restY;
    if (p.vy < 0) {
      var restitution = p.type === "crate" ? 0.38 : p.type === "buoy" ? 0.48 : 0.42;
      p.vy = p.vy < -1.0 ? -p.vy * restitution : 0;
    }
  }

  function collidePair(a, b, audioRig, soundOn, audible) {
    var dx = b.x - a.x, dz = b.z - a.z;
    var dy = b.y + b.halfH - a.y - a.halfH;
    var overlapY = a.halfH + b.halfH - Math.abs(dy);
    if (overlapY <= 0) return;
    var r = a.radius + b.radius;
    var d2 = dx * dx + dz * dz;
    if (d2 >= r * r) return;
    var d = Math.sqrt(d2);
    var overlapR = r - d, nx = 0, ny = 0, nz = 0, penetration;
    // Flat vertical contacts support the 3-2-1 stacks; side contacts scatter them.
    if (overlapY < overlapR) {
      ny = dy >= 0 ? 1 : -1;
      penetration = overlapY;
    } else {
      nx = d > 1e-7 ? dx / d : (a.id < b.id ? 1 : -1);
      nz = d > 1e-7 ? dz / d : 0;
      penetration = overlapR;
    }
    var ia = 1 / a.mass, ib = 1 / b.mass, inverseMass = ia + ib;
    var correction = Math.max(0, penetration - 0.0005) * 0.85 / inverseMass;
    a.x -= nx * correction * ia; a.y -= ny * correction * ia; a.z -= nz * correction * ia;
    b.x += nx * correction * ib; b.y += ny * correction * ib; b.z += nz * correction * ib;
    var rvx = b.vx - a.vx, rvy = b.vy - a.vy, rvz = b.vz - a.vz;
    var normalSpeed = rvx * nx + rvy * ny + rvz * nz;
    if (normalSpeed >= 0) return;
    var impulse = -(1 + (normalSpeed < -1 ? 0.3 : 0)) * normalSpeed / inverseMass;
    var jx = nx * impulse, jy = ny * impulse, jz = nz * impulse;
    var tx = rvx - normalSpeed * nx, ty = rvy - normalSpeed * ny;
    var tz = rvz - normalSpeed * nz, tangent = Math.hypot(tx, ty, tz);
    if (tangent > 1e-7) {
      var friction = Math.min(tangent / inverseMass, impulse * 0.32) / tangent;
      jx -= tx * friction; jy -= ty * friction; jz -= tz * friction;
    }
    a.vx -= jx * ia; a.vy -= jy * ia; a.vz -= jz * ia;
    b.vx += jx * ib; b.vy += jy * ib; b.vz += jz * ib;
    if (normalSpeed < -1 && (a.knocked || b.knocked)) { countHit(a); countHit(b); }
    if (normalSpeed < -0.8) {
      a.vrx -= jz * ia * 0.5; a.vrz += jx * ia * 0.5;
      b.vrx += jz * ib * 0.5; b.vrz -= jx * ib * 0.5;
    }
    if (audible && normalSpeed < -2.5 && a.hitCooldown <= 0 && b.hitCooldown <= 0) {
      playPropClack(audioRig, soundOn, a.type, -normalSpeed / 10, combo);
      emitImpactSparks((a.x + b.x) / 2, (a.y + b.y) / 2 + a.halfH,
        (a.z + b.z) / 2, -normalSpeed / 10, "ffd28a");
      a.hitCooldown = b.hitCooldown = 0.1;
    }
  }

  function bounceBarrier(p, barrier) {
    if (!barrier) return;
    var bottom = number(barrier.y, 0);
    var height = number(barrier.height, number(barrier.h, 1.2));
    if (p.y >= bottom + height || p.y + 2 * p.halfH <= bottom) return;
    var nx, nz, penetration, dx, dz, distance, radius;
    if (Number.isFinite(barrier.ax) && Number.isFinite(barrier.az) &&
        Number.isFinite(barrier.bx) && Number.isFinite(barrier.bz)) {
      var sx = barrier.bx - barrier.ax, sz = barrier.bz - barrier.az;
      var len2 = sx * sx + sz * sz;
      var t = len2 > 0 ? clamp(((p.x - barrier.ax) * sx +
        (p.z - barrier.az) * sz) / len2, 0, 1) : 0;
      dx = p.x - barrier.ax - sx * t; dz = p.z - barrier.az - sz * t;
      distance = Math.hypot(dx, dz);
      radius = p.radius + number(barrier.radius, number(barrier.r, 0.12));
      if (distance >= radius) return;
      nx = distance > 1e-7 ? dx / distance : (len2 > 0 ? -sz / Math.sqrt(len2) : 1);
      nz = distance > 1e-7 ? dz / distance : (len2 > 0 ? sx / Math.sqrt(len2) : 0);
      penetration = radius - distance;
    } else if (Number.isFinite(barrier.x) && Number.isFinite(barrier.z)) {
      dx = p.x - barrier.x; dz = p.z - barrier.z;
      var width = number(barrier.w, number(barrier.width, 0));
      var depth = number(barrier.d, number(barrier.depth, 0));
      if (width > 0 && depth > 0) {
        var yaw = number(barrier.yaw, number(barrier.spin, 0));
        var c = Math.cos(yaw), s = Math.sin(yaw);
        var lx = dx * c - dz * s, lz = dx * s + dz * c;
        var ox = lx - clamp(lx, -width / 2, width / 2);
        var oz = lz - clamp(lz, -depth / 2, depth / 2);
        distance = Math.hypot(ox, oz);
        if (distance >= p.radius) return;
        if (distance > 1e-7) {
          ox /= distance; oz /= distance; penetration = p.radius - distance;
        } else {
          var gapX = width / 2 - Math.abs(lx), gapZ = depth / 2 - Math.abs(lz);
          if (gapX < gapZ) { ox = lx < 0 ? -1 : 1; oz = 0; penetration = p.radius + gapX; }
          else { ox = 0; oz = lz < 0 ? -1 : 1; penetration = p.radius + gapZ; }
        }
        nx = ox * c + oz * s; nz = -ox * s + oz * c;
      } else {
        radius = p.radius + number(barrier.radius, number(barrier.r, 0.5));
        distance = Math.hypot(dx, dz);
        if (distance >= radius) return;
        nx = distance > 1e-7 ? dx / distance : 1;
        nz = distance > 1e-7 ? dz / distance : 0;
        penetration = radius - distance;
      }
    } else return;
    p.x += nx * penetration; p.z += nz * penetration;
    var vn = p.vx * nx + p.vz * nz;
    if (vn < 0) {
      p.vx -= 1.45 * vn * nx; p.vz -= 1.45 * vn * nz;
      p.vrx -= vn * nz * 0.25; p.vrz += vn * nx * 0.25;
    }
  }

  function waterContact(p, oldX, oldZ, onWater) {
    if (typeof onWater !== "function" || p.y > p.restY + 0.3 ||
        !onWater(p.x, p.z)) return;
    if (p.type === "buoy") {
      p.vx *= 0.98; p.vz *= 0.98;
      return;
    }
    var e = 0.15;
    var nx = Number(!!onWater(p.x - e, p.z)) - Number(!!onWater(p.x + e, p.z));
    var nz = Number(!!onWater(p.x, p.z - e)) - Number(!!onWater(p.x, p.z + e));
    var length = Math.hypot(nx, nz);
    if (length < 1e-7) {
      nx = oldX - p.x; nz = oldZ - p.z; length = Math.hypot(nx, nz);
    }
    if (length < 1e-7) return;
    nx /= length; nz /= length;
    if (!onWater(oldX, oldZ)) { p.x = oldX; p.z = oldZ; }
    else { p.x += nx * 0.04; p.z += nz * 0.04; }
    var vn = p.vx * nx + p.vz * nz;
    if (vn < 0) {
      p.vx -= 1.48 * vn * nx; p.vz -= 1.48 * vn * nz;
      p.vy = Math.max(p.vy, Math.min(1.6, -vn * 0.15));
    }
  }

  function wakeCluster(origin) {
    origin.sleeping = false;
    for (var i = 0; i < props.length; i++) {
      var q = props[i];
      if (!q.sleeping) continue;
      if (Math.hypot(q.x - origin.x, q.z - origin.z) < 1.35) q.sleeping = false;
    }
  }

  function stepPlayProps(dt, car, onWater, barriers, audioRig, soundOn) {
    if (!Number.isFinite(dt) || dt <= 0) return playScore();
    dt = Math.min(dt, 0.1); propClock += dt;
    var steps = Math.max(1, Math.ceil(dt * 60)), h = dt / steps;
    var walls = Array.isArray(barriers) ? barriers : [];
    var heading = car ? number(car.h, 0) : 0;
    var speed = car ? number(car.v, 0) : 0;
    var forwardX = Math.sin(heading) * (speed < 0 ? -1 : 1);
    var forwardZ = Math.cos(heading) * (speed < 0 ? -1 : 1);
    for (var step = 0; step < steps; step++) {
      for (var i = 0; i < props.length; i++) {
        var p = props[i];
        p.hitCooldown = Math.max(0, p.hitCooldown - h);
        if (car && Math.abs(speed) > 0.15 && p.hitCooldown <= 0 &&
            number(car.y, 0) < p.y + 1.5 &&
            number(car.y, 0) + 1.5 > p.y) {
          var dx = p.x - car.x, dz = p.z - car.z;
          var distance = Math.hypot(dx, dz), reach = 1.35 + p.radius;
          if (distance < reach) {
            var nx = distance > 1e-6 ? dx / distance : forwardX;
            var nz = distance > 1e-6 ? dz / distance : forwardZ;
            var kick = clamp(Math.abs(speed) * 0.44 + 0.7, 0.8, 11) / p.mass;
            p.vx += nx * kick + forwardX * kick * 0.65;
            p.vz += nz * kick + forwardZ * kick * 0.65;
            p.vy += Math.min(6, 0.7 + kick * 0.27);
            p.vrx += nz * kick * 0.8; p.vrz -= nx * kick * 0.8;
            p.hitCooldown = 0.24;
            countHit(p);
            wakeCluster(p);
            playPropClack(audioRig, soundOn, p.type, kick / 12, combo);
            emitImpactSparks(p.x, p.y + p.halfH, p.z, kick / 12,
              p.type === "crate" ? "c7a77b" : "ffd28a");
          }
        }
        if (p.sleeping) continue;
        var oldX = p.x, oldZ = p.z;
        var grounded = p.y <= p.restY + 0.015 && p.vy <= 0;
        p.vy -= 15.5 * h;
        var drag = Math.exp(-(grounded ? 3.8 : 0.32) * h);
        p.vx *= drag; p.vz *= drag;
        var horizontalSpeed = Math.hypot(p.vx, p.vz);
        if (horizontalSpeed > 32) {
          p.vx *= 32 / horizontalSpeed; p.vz *= 32 / horizontalSpeed;
        }
        p.x += p.vx * h; p.y += p.vy * h; p.z += p.vz * h;
        var damping = Math.exp(-(grounded ? 7 : 1.5) * h);
        p.vrx = clamp(p.vrx * damping, -18, 18);
        p.vrz = clamp(p.vrz * damping, -18, 18);
        p.rx = (p.rx + p.vrx * h) % TAU;
        p.rz = (p.rz + p.vrz * h) % TAU;
        p.spin = (p.spin + (p.vrx - p.vrz) * h * 0.16) % TAU;
        if (grounded) {
          // Settle into a stable face instead of freezing at an arbitrary tilt.
          var settle = 1 - Math.exp(-5 * h);
          var snapX = Math.round(p.rx / (Math.PI / 2)) * Math.PI / 2;
          var snapZ = Math.round(p.rz / (Math.PI / 2)) * Math.PI / 2;
          p.rx += (snapX - p.rx) * settle;
          p.rz += (snapZ - p.rz) * settle;
        }
        groundContact(p);
        waterContact(p, oldX, oldZ, onWater);
        for (var wall = 0; wall < walls.length; wall++) bounceBarrier(p, walls[wall]);
        if (p.y <= p.restY + 0.01 && p.hitCooldown <= 0 &&
            Math.abs(p.vx) + Math.abs(p.vy) + Math.abs(p.vz) + Math.abs(p.vrx) + Math.abs(p.vrz) < 0.025) {
          p.vx = p.vy = p.vz = p.vrx = p.vrz = 0;
          p.sleeping = true;
        }
      }
      // Upright cylinder proxies keep these small arcade props inexpensive.
      for (var pass = 0; pass < 2; pass++) {
        for (var a = 0; a < props.length; a++) {
          var pa = props[a];
          for (var b = a + 1; b < props.length; b++) {
            var pb = props[b];
            if (pa.sleeping && pb.sleeping) continue;
            var rSum = pa.radius + pb.radius;
            if (Math.abs(pa.x - pb.x) > rSum || Math.abs(pa.z - pb.z) > rSum) continue;
            if (pa.sleeping || pb.sleeping) { pa.sleeping = false; pb.sleeping = false; }
            collidePair(pa, pb, audioRig, soundOn, pass === 0);
          }
        }
        for (var g = 0; g < props.length; g++) {
          if (!props[g].sleeping) groundContact(props[g]);
        }
      }
      for (var j = 0; j < props.length; j++) {
        if (props[j].sleeping) continue;
        for (var k = 0; k < walls.length; k++) bounceBarrier(props[j], walls[k]);
      }
    }
    return playScore();
  }

  function drawPlayProps(m, list, clock) {
    if (!m || typeof m.at !== "function") return;
    (list || props).forEach(function (p) {
      m.at(p.x, p.y + p.halfH, p.z, p.spin, function () {
        var base = -p.halfH;
        if (p.type === "crate") {
          m.box(0, base, 0, 0.56, 0.56, 0.56, "aa9673");
          [-0.21, 0.21].forEach(function (offset) {
            m.box(offset, base - 0.004, 0, 0.055, 0.568, 0.575, "796554");
            m.box(0, base + 0.252 + offset, 0, 0.575, 0.05, 0.575, "796554");
          });
        } else if (p.type === "cone") {
          m.box(0, base, 0, 0.60, 0.07, 0.60, "8d794f");
          m.taper(0, base + 0.07, 0, 0.245, 0.035, 0.65, "ff744c", 10);
          m.taper(0, base + 0.38, 0, 0.148, 0.108, 0.12, "ece4c9", 10);
        } else if (p.type === "bollard") {
          m.taper(0, base, 0, 0.22, 0.22, 0.10, "8d794f", 10);
          m.taper(0, base + 0.10, 0, 0.16, 0.14, 0.53, "ece4c9", 10);
          m.taper(0, base + 0.63, 0, 0.18, 0.12, 0.17, "efa344", 10);
        } else if (p.type === "buoy") {
          m.taper(0, base, 0, 0.20, 0.32, 0.18, "409c90", 12);
          m.taper(0, base + 0.18, 0, 0.32, 0.32, 0.14, "ffd28a", 12);
          m.taper(0, base + 0.32, 0, 0.32, 0.10, 0.28, "409c90", 12);
        }
      }, p.rx, p.rz);
    });
  }

  function groundHeight(car, bridgeH) {
    return number(typeof bridgeH === "function" ? bridgeH(car.x, car.z) : bridgeH, 0);
  }
  function rearWheels(car, ground) {
    var s = Math.sin(number(car.h, 0)), c = Math.cos(number(car.h, 0));
    var x = car.x - s * 1.05, z = car.z - c * 1.05;
    return [{ x: x - c * 0.72, y: ground + 0.025, z: z + s * 0.72 },
      { x: x + c * 0.72, y: ground + 0.025, z: z - s * 0.72 }];
  }

  function recordSkidMark(car, roadDist, boostActive, bridgeH) {
    if (!car) return;
    var ground = groundHeight(car, bridgeH), speed = Math.abs(number(car.v, 0));
    var sliding = Math.abs(number(car.steer, 0)) > 0.35 && speed > 8;
    var braking = !!car.brake && speed > 4.5;
    if (Math.abs(number(car.y, 0) - ground) > 0.18 ||
        !(sliding || braking || boostActive)) {
      skidSamples.delete(car);
      return;
    }
    var wheels = rearWheels(car, ground), last = skidSamples.get(car);
    if (last) {
      var distance = Math.hypot(wheels[0].x - last.wheels[0].x,
        wheels[0].z - last.wheels[0].z);
      if (distance < 0.045 && fxClock - last.time < 0.2) return;
      if (distance >= 0.045 && distance < 3.2 &&
          fxClock - last.time < 0.3 && Math.abs(ground - last.ground) < 0.3) {
        for (var i = 0; i < 2; i++) {
          if (skidMarks.length >= MAX_SKIDS) skidMarks.shift();
          skidMarks.push({ a: last.wheels[i], b: wheels[i], age: 0, life: 9,
            color: Math.abs(number(roadDist, 0)) > 3.5 ? "#77613d" : "#342f2a",
            alpha: boostActive ? 0.48 : 0.34 });
        }
      }
    }
    skidSamples.set(car, { wheels: wheels, ground: ground, time: fxClock });
  }

  function emitImpactSparks(x, y, z, intensity, hex) {
    if (![x, y, z].every(Number.isFinite)) return;
    intensity = clamp(number(intensity, 0.5), 0, 2.5);
    if (intensity <= 0) return;
    var count = Math.round(7 + intensity * 10), tint = color(hex);
    for (var i = 0; i < count; i++) {
      var angle = random(0, TAU), speed = random(1, 3 + intensity * 4);
      var life = random(0.22, 0.6);
      appendParticle({ kind: "spark", x: x, y: y, z: z,
        vx: Math.cos(angle) * speed, vy: random(1, 3.5 + intensity),
        vz: Math.sin(angle) * speed, age: 0, life: life,
        size: random(0.025, 0.065), color: tint, floor: 0 });
    }
  }

  function emitParticles(car, roadDist, boostActive, landedSpeed, bridgeH) {
    if (!car) return;
    var ground = groundHeight(car, bridgeH);
    var speed = Math.abs(number(car.v, 0));
    var onGround = Math.abs(number(car.y, 0) - ground) < 0.2;
    var state = emitterSamples.get(car);
    if (!state) {
      state = { time: fxClock - 1 / 60, dust: 0, turbo: 0, landing: false };
      emitterSamples.set(car, state);
    }
    var elapsed = clamp(fxClock - state.time, 0, 0.1);
    state.time = fxClock;
    var wheels = rearWheels(car, ground), h = number(car.h, 0);
    var sx = Math.sin(h), sz = Math.cos(h);
    var offroad = Math.abs(number(roadDist, 0)) > 3.5;
    var dusty = onGround && offroad && speed > 2;
    state.dust = dusty ? state.dust + elapsed * Math.min(60, speed * 3) : 0;
    while (state.dust >= 1) {
      state.dust--;
      var wheel = wheels[Math.random() < 0.5 ? 0 : 1];
      appendParticle({ kind: "dust", x: wheel.x + random(-0.12, 0.12),
        y: ground + 0.10, z: wheel.z + random(-0.12, 0.12),
        vx: -sx * car.v * 0.08 + random(-0.7, 0.7), vy: random(0.4, 1.1),
        vz: -sz * car.v * 0.08 + random(-0.7, 0.7), age: 0, life: random(0.5, 0.95),
        size: random(0.08, 0.18), color: Math.abs(roadDist) > 5 ? "#a6a16a" : "#c5ac79",
        floor: ground });
    }
    boostFx += ((boostActive ? 1 : 0) - boostFx) * (1-Math.exp(-elapsed*8));
    state.turbo = boostActive ? state.turbo + elapsed * 90 : 0;
    while (state.turbo >= 1) {
      state.turbo--;
      [-0.53, 0.53].forEach(function (side) {
        appendParticle({kind:"flame", x:car.x-sx*1.75+sz*side, y:number(car.y,ground)+0.40,
          z:car.z-sz*1.75-sx*side, vx:-sx*random(5,10), vy:random(-0.15,0.3), vz:-sz*random(5,10),
          age:0, life:random(0.12,0.27), size:random(0.07,0.14), color:Math.random()<0.5?"#64dfff":"#ab72ff", floor:ground});
      });
    }
    var slip = Math.abs(number(car.vx,0)*sz-number(car.vz,0)*sx);
    state.drift = onGround && speed>8 && (slip>2 || Math.abs(number(car.steer,0))>.55) ? (state.drift||0)+elapsed*22 : 0;
    if (state.drift>=1) {
      state.drift%=1;
      wheels.forEach(function(wheel) { emitImpactSparks(wheel.x,wheel.y,wheel.z,0.45,"ffb52e"); });
    }
    if (landedSpeed > 1.5 && !state.landing) {
      emitImpactSparks(car.x, ground+0.08, car.z, Math.min(1.5,landedSpeed/5), "ffd36a");
      appendParticle({ kind: "ring", x: car.x, y: ground + 0.04, z: car.z,
        vx: 0, vy: 0, vz: 0, age: 0, life: 0.6,
        size: clamp(landedSpeed * 0.32, 1.2, 4), color: "#e6d9ad", floor: ground });
    }
    state.landing = landedSpeed > 1.5;
  }

  function launchFireworks(x, z, count, audioRig, soundOn) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    syncSound(audioRig, soundOn);
    count = clamp(Math.floor(number(count, 5)), 0, 12);
    var delay = 0;
    for (var i=0;i<count && fireworks.length<20;i++) {
      fireworks.push({kind:'firework',x:x+random(-4,4),y:.3,z:z+random(-4,4),top:random(16,26),
        vx:0,vy:12,vz:0,age:0,life:1,size:.085,color:'#fff0bc',
        delay:delay,rig:audioRig,sound:!!soundOn,trail:0,tint:['#48efad','#ffd27c','#ff83ba','#8bdfff'][i%4]});
      delay += random(.15,.25);
    }
  }
  function stepNightFx(dt, moodNow, car) {
    if (number(moodNow,0)>.55 && car && Number.isFinite(car.x) && Number.isFinite(car.z)) {
      while(fireflies.length<36) {
        var i=fireflies.length,a=random(0,TAU),r=random(3,14);
        fireflies.push({kind:'firefly',x:0,y:0,z:0,bx:i<18?car.x+Math.cos(a)*r:Math.cos(a)*40,
          bz:i<18?car.z+Math.sin(a)*r:Math.sin(a)*27,phase:random(0,TAU),
          age:0,life:1,size:.055,fade:0,color:i%2?'#e5f783':'#ffd580'});
      }
      fireflies.forEach(function(p,i) {
        if(i<18) {
          var follow=1-Math.exp(-.65*dt),a=p.phase,r=5+i*.5;
          p.bx+=(car.x+Math.cos(a)*r-p.bx)*follow;
          p.bz+=(car.z+Math.sin(a)*r-p.bz)*follow;
        }
        p.x=p.bx+Math.sin(fxClock*.35+p.phase)*.65;p.z=p.bz+Math.cos(fxClock*.28+p.phase)*.65;
        p.y=1.1+Math.sin(fxClock*.7+p.phase)*.65;
        p.fade+=(clamp((moodNow-.55)*4,0,1)-p.fade)*(1-Math.exp(-3*dt));
        p.glow=(.18+.82*Math.pow(.5+.5*Math.sin(fxClock*1.7+p.phase),2))*p.fade;
      });
    } else fireflies.length=0;
    for(var j=fireworks.length-1;j>=0;j--) {
      var f=fireworks[j],flightDt=dt-Math.max(0,f.delay);f.delay-=dt;if(f.delay>0)continue;
      flightDt=Math.max(0,flightDt);
      f.y=Math.min(f.top,f.y+12*flightDt);f.trail+=flightDt;
      if(f.trail>=.035) {
        f.trail%=.035;
        appendParticle({kind:'firework',x:f.x,y:f.y,z:f.z,vx:random(-.15,.15),vy:-1,vz:random(-.15,.15),
          age:0,life:.65,size:.045,color:'#ffd580',floor:0});
      }
      if(f.y<f.top)continue;
      for(var n=0;n<64;n++) {
        var az=random(0,TAU),up=random(-1,1),radial=Math.sqrt(1-up*up),speed=random(3,7);
        appendParticle({kind:'firework',x:f.x,y:f.y,z:f.z,vx:Math.cos(az)*radial*speed,
          vy:up*speed,vz:Math.sin(az)*radial*speed,age:0,life:random(1.5,2.6),size:random(.035,.075),color:f.tint,floor:0});
      }
      var state=f.rig&&f.rig.ctx&&audioStates.get(f.rig.ctx);
      if(f.sound && (!state || state.enabled))playFireworkBurst(f.rig,true);fireworks.splice(j,1);
    }
  }
  function stepPlayFx(dt, moodNow, car) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt, 0.1);
    fxClock += dt;
    stepNightFx(dt, moodNow, car);
    var write = 0;
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      if (p.kind !== "ring") {
        var drag = Math.exp(-(p.kind === "dust" ? 2.5 : 0.6) * dt);
        p.vx *= drag; p.vz *= drag;
        if (p.kind === "firework") p.vy *= drag;
        p.vy -= (p.kind === "flame" ? 0 : p.kind === "dust" ? 1.0 : p.kind === "firework" ? 2.8 : 9.5) * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < p.floor + 0.02) {
          p.y = p.floor + 0.02; p.vy = Math.max(0, -p.vy * 0.2);
          p.vx *= 0.7; p.vz *= 0.7;
        }
      }
      particles[write++] = p;
    }
    particles.length = write;
    write = 0;
    for (var j = 0; j < skidMarks.length; j++) {
      var mark = skidMarks[j]; mark.age += dt;
      if (mark.age < mark.life) skidMarks[write++] = mark;
    }
    skidMarks.length = write;
    return playScore();
  }

  function drawPlayFx(ctx, layer, camera, project, w, h, quiet) {
    var canvas = layer && typeof layer.getContext === "function" ? layer : null;
    if (!ctx && canvas) ctx = canvas.getContext("2d");
    if (!ctx && typeof document !== "undefined") {
      canvas = document.getElementById("tyre-dust");
      if (canvas) ctx = canvas.getContext("2d");
    }
    if (!ctx || typeof project !== "function") return;
    canvas = canvas || ctx.canvas;
    w = number(w, canvas ? canvas.width : 0);
    h = number(h, canvas ? canvas.height : 0);
    if (w <= 0 || h <= 0) return;
    function screen(x, y, z) {
      var p;
      if (project.length > 0 && project.length <= 2) {
        var point = [x, y, z]; point.x = x; point.y = y; point.z = z;
        p = project(point, camera, w, h);
      } else p = project(x, y, z, camera, w, h);
      if (!p || p.visible === false || p.behind === true) return null;
      var px = number(p.x, p[0]), py = number(p.y, p[1]);
      var scale = number(p.scale, number(p.s, number(p[2], 1)));
      var depth = number(p.depth, number(p.z, 1));
      if (!Number.isFinite(px) || !Number.isFinite(py) || scale <= 0 || depth <= 0) return null;
      return { x: px, y: py, scale: scale, depth: depth };
    }
    function line(a, b, tint, alpha, width) {
      if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) > Math.max(w, h) * 2) return;
      ctx.globalAlpha = alpha; ctx.strokeStyle = tint;
      ctx.lineWidth = clamp(width, 0.5, 18);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.save();
    try {
      // Clear the entire overlay even if its caller left a DPR transform installed.
      if (typeof ctx.setTransform === "function") ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas ? canvas.width : w, canvas ? canvas.height : h);
      if (canvas && typeof ctx.setTransform === "function") {
        ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
      }
      ctx.globalCompositeOperation = "source-over"; ctx.lineCap = "round";
      for (var i = 0; i < skidMarks.length; i++) {
        var mark = skidMarks[i];
        var a = screen(mark.a.x, mark.a.y, mark.a.z);
        var b = screen(mark.b.x, mark.b.y, mark.b.z);
        var fade = clamp((mark.life - mark.age) / 2, 0, 1);
        if (a && b) line(a, b, mark.color, mark.alpha * fade, (a.scale + b.scale) * 0.065);
      }
      if (!quiet && boostFx > 0.02) {
        for (var ray=0;ray<28;ray++) {
          var angle=ray*TAU/28, phase=(fxClock*1.8+ray*0.618)%1;
          var radius=0.72+phase*0.35, cx=w/2, cy=h/2;
          line({x:cx+Math.cos(angle)*w*radius*.64,y:cy+Math.sin(angle)*h*radius*.64},
            {x:cx+Math.cos(angle)*w*(radius+.14)*.64,y:cy+Math.sin(angle)*h*(radius+.14)*.64},
            "#aedfff",boostFx*(1-phase)*.24,1+phase);
        }
      }
      var visible = [];
      var drawnParticles = particles.concat(fireflies, fireworks.filter(function(f) { return f.delay <= 0; }));
      for (var j = 0; j < drawnParticles.length; j++) {
        var p = drawnParticles[j];
        if (quiet && (p.kind === "spark" || p.kind === "flame")) continue;
        var projected = screen(p.x, p.y, p.z);
        if (projected) visible.push({ p: p, screen: projected });
      }
      visible.sort(function (a, b) { return b.screen.depth - a.screen.depth; });
      for (var k = 0; k < visible.length; k++) {
        var item = visible[k], particle = item.p, s = item.screen;
        var age = particle.age / particle.life;
        var alpha = (1 - age) * (quiet ? 0.4 : 1);
        if (particle.kind === "ring") {
          var radius = 0.35 + particle.size * age;
          var previous = null;
          for (var n = 0; n <= 24; n++) {
            var angle = n / 24 * TAU;
            var next = screen(particle.x + Math.cos(angle) * radius, particle.y,
              particle.z + Math.sin(angle) * radius);
            line(previous, next, particle.color, alpha * 0.45, s.scale * 0.035);
            previous = next;
          }
        } else {
          if (s.x < -80 || s.y < -80 || s.x > w + 80 || s.y > h + 80) continue;
          ctx.globalCompositeOperation = (particle.kind === "spark" || particle.kind === "flame") ? "lighter" : "source-over";
          ctx.globalAlpha = alpha * (particle.kind === "dust" ? 0.27 : 0.85);
          if(particle.kind==='firefly'||particle.kind==='firework') {
            var glowSize=clamp(particle.size*s.scale,1,8);
            var sparkle=particle.kind==='firework'?.65+.35*Math.pow(Math.sin(fxClock*22+particle.x*3+particle.z),2):1;
            ctx.globalCompositeOperation='lighter';
            ctx.globalAlpha=(particle.kind==='firefly'?particle.glow:alpha*sparkle)*(quiet?.35:1);
            var halo=ctx.createRadialGradient(s.x,s.y,0,s.x,s.y,glowSize*5);
            halo.addColorStop(0,particle.color);halo.addColorStop(.2,particle.color+'99');halo.addColorStop(1,particle.color+'00');
            ctx.fillStyle=halo;ctx.beginPath();ctx.arc(s.x,s.y,glowSize*5,0,TAU);ctx.fill();
            if(particle.kind==='firework') {
              var tail=screen(particle.x-particle.vx*.14,particle.y-particle.vy*.14,particle.z-particle.vz*.14);
              line(tail,s,particle.color,alpha*sparkle*.6,glowSize);
              line({x:s.x-glowSize*2,y:s.y},{x:s.x+glowSize*2,y:s.y},particle.color,alpha*sparkle*.65,.7);
              line({x:s.x,y:s.y-glowSize*2},{x:s.x,y:s.y+glowSize*2},particle.color,alpha*sparkle*.65,.7);
            }
          }
          ctx.fillStyle = particle.color;
          var size = clamp(particle.size * s.scale * (particle.kind === "dust" ? 1 + age * 2 : 1), 0.7, 42);
          ctx.beginPath(); ctx.arc(s.x, s.y, size, 0, TAU); ctx.fill();
          ctx.globalCompositeOperation = "source-over";
        }
      }
    } finally { ctx.restore(); }
  }

  function audioState(rig) {
    var ctx = rig.ctx, state = audioStates.get(ctx);
    if (!state) {
      state = { hornAt: -Infinity, clackAt: -Infinity, boost: null, noise: null, enabled: true, voices: new Set(), drift: null };
      audioStates.set(ctx, state);
    }
    return state;
  }
  function audioOutput(rig) {
    var output = rig.sfxGain || rig.masterGain || rig.master || rig.gain;
    return output && typeof output.connect === "function" &&
      (!output.context || output.context === rig.ctx) ? output : rig.ctx.destination;
  }
  function noiseBuffer(ctx, state) {
    if (!state.noise) {
      var buffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate)), ctx.sampleRate);
      var samples = buffer.getChannelData(0);
      for (var i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      state.noise = buffer;
    }
    return state.noise;
  }
  function envelope(param, now, peak, end) {
    param.setValueAtTime(0, now);
    param.linearRampToValueAtTime(peak, now + 0.008);
    param.exponentialRampToValueAtTime(0.0001, end - 0.01);
    param.linearRampToValueAtTime(0, end);
  }
  function syncSound(rig, soundOn) {
    if(!(rig&&rig.ctx))return false;
    var state=audioState(rig),now=rig.ctx.currentTime;state.enabled=!!soundOn;
    if(!soundOn) {
      state.voices.forEach(function(v) {
        v.nodes.forEach(function(n){if(n.gain){n.gain.cancelScheduledValues(now);n.gain.setValueAtTime(0,now);}n.disconnect();});
        v.sources.forEach(function(n){try{n.stop(now);}catch(e){}n.disconnect();});
      });
      state.voices.clear();state.drift=null;
      if(state.boost){state.boost.gain.gain.cancelScheduledValues(now);state.boost.gain.gain.setValueAtTime(0,now);state.boost.active=false;}
    }
    return !!soundOn && rig.ctx.state!=='closed' && rig.ctx.state!=='suspended';
  }
  function cleanupOnEnd(sources, nodes, state) {
    var voice={sources:sources,nodes:nodes};if(state)state.voices.add(voice);
    var remaining = sources.length;
    sources.forEach(function (source) {
      source.onended = function () {
        source.disconnect();
        if (--remaining === 0) { nodes.forEach(function (node) { node.disconnect(); }); if(state)state.voices.delete(voice); }
      };
    });
  }

  function playHorn(audioRig, soundOn) {
    if (!syncSound(audioRig, soundOn)) return;
    var ctx = audioRig.ctx;
    if (ctx.state === "closed" || ctx.state === "suspended") return;
    var state = audioState(audioRig), now = ctx.currentTime;
    if (now - state.hornAt < 0.25) return;
    state.hornAt = now;
    var gain = ctx.createGain(), end = now + 0.22;
    gain.connect(audioOutput(audioRig));
    envelope(gain.gain, now, 0.065, end);
    var sources = [392, 493.88].map(function (frequency) {
      var osc = ctx.createOscillator(); osc.type = "triangle";
      osc.frequency.setValueAtTime(frequency, now);
      osc.frequency.linearRampToValueAtTime(frequency * 1.018, now + 0.12);
      osc.connect(gain);
      return osc;
    });
    cleanupOnEnd(sources, [gain], state);
    sources.forEach(function (osc) { osc.start(now); osc.stop(end + 0.01); });
  }

  function updateBoostAudio(audioRig, soundOn, boostActive) {
    if (!(audioRig && audioRig.ctx)) return;
    syncSound(audioRig, soundOn);
    var ctx = audioRig.ctx, existing = audioStates.get(ctx);
    if (ctx.state === "closed") return;
    var now = ctx.currentTime;
    // A mute call must silence an existing loop before any early return.
    if (!soundOn || !boostActive || ctx.state === "suspended") {
      if (existing && existing.boost) {
        existing.boost.gain.gain.cancelScheduledValues(now);
        existing.boost.gain.gain.setValueAtTime(0, now);
        existing.boost.active = false;
      }
      return;
    }
    var state = audioState(audioRig);
    if (!state.boost) {
      var source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
      var gain = ctx.createGain();
      source.buffer = noiseBuffer(ctx, state); source.loop = true;
      filter.type = "lowpass"; filter.frequency.setValueAtTime(950, now);
      filter.Q.setValueAtTime(0.6, now);
      gain.gain.setValueAtTime(0, now);
      source.connect(filter); filter.connect(gain); gain.connect(audioOutput(audioRig));
      source.start(now);
      state.boost = { source: source, filter: filter, gain: gain, active: false };
    }
    if (!state.boost.active) {
      state.boost.gain.gain.cancelScheduledValues(now);
      state.boost.gain.gain.setTargetAtTime(0.085, now, 0.08);
      state.boost.filter.frequency.setTargetAtTime(1650, now, 0.16);
      state.boost.active = true;
    }
  }

  function playPropClack(audioRig, soundOn, type, intensity, combo) {
    if (!syncSound(audioRig, soundOn)) return;
    var ctx = audioRig.ctx;
    if (ctx.state === "closed" || ctx.state === "suspended") return;
    intensity = clamp(number(intensity, 0.5), 0, 1.5);
    if (intensity <= 0) return;
    var state = audioState(audioRig), now = ctx.currentTime;
    if (now - state.clackAt < 0.045) return;
    state.clackAt = now;
    var wooden = type === "crate", end = now + (wooden ? 0.15 : 0.10);
    var tone = ctx.createOscillator(), noise = ctx.createBufferSource();
    var toneGain = ctx.createGain(), noiseGain = ctx.createGain();
    var filter = ctx.createBiquadFilter(), output = audioOutput(audioRig);
    tone.type = wooden ? "triangle" : "sine";
    tone.frequency.setValueAtTime(wooden?175:type==='buoy'?320:520,now);
    tone.frequency.exponentialRampToValueAtTime(wooden?65:130,end);
    envelope(toneGain.gain, now, 0.065 * intensity, end);
    envelope(noiseGain.gain, now, (wooden ? 0.085 : 0.045) * intensity, end);
    noise.buffer = noiseBuffer(ctx, state);
    filter.type = "lowpass"; filter.frequency.setValueAtTime(wooden ? 850 : 2100, now);
    tone.connect(toneGain); toneGain.connect(output);
    noise.connect(filter); filter.connect(noiseGain); noiseGain.connect(output);
    cleanupOnEnd([tone, noise], [toneGain, noiseGain, filter], state);
    tone.start(now); noise.start(now);
    tone.stop(end + 0.01); noise.stop(end + 0.01);
    if (number(combo,0) >= 1) {
      var note=ctx.createOscillator(),noteGain=ctx.createGain(),noteEnd=now+.28;
      note.type='triangle';
      note.frequency.setValueAtTime([523.25,587.33,659.25,783.99,880,1046.5][clamp(Math.floor(combo)-1,0,5)],now);
      envelope(noteGain.gain,now,.045*intensity,noteEnd);
      note.connect(noteGain);noteGain.connect(output);
      cleanupOnEnd([note],[noteGain],state);note.start(now);note.stop(noteEnd+.01);
    }
  }

  function playLowBurst(audioRig, soundOn, strength, firework) {
    if(!syncSound(audioRig,soundOn) || strength<=0)return;
    var ctx=audioRig.ctx,state=audioState(audioRig),now=ctx.currentTime;
    var end=now+(firework?.65:.22),tone=ctx.createOscillator(),noise=ctx.createBufferSource();
    var gain=ctx.createGain(),noiseGain=ctx.createGain(),filter=ctx.createBiquadFilter();
    tone.type='sine';tone.frequency.setValueAtTime(firework?95:125,now);
    tone.frequency.exponentialRampToValueAtTime(firework?28:42,end);
    noise.buffer=noiseBuffer(ctx,state);filter.type=firework?'highpass':'lowpass';
    filter.frequency.setValueAtTime(firework?2200:650,now);
    envelope(gain.gain,now,.13*strength,firework?now+.32:end);
    envelope(noiseGain.gain,now,(firework?.045:.09)*strength,firework?end:now+.13);
    tone.connect(gain);noise.connect(filter);filter.connect(noiseGain);
    gain.connect(audioOutput(audioRig));noiseGain.connect(audioOutput(audioRig));
    cleanupOnEnd([tone,noise],[gain,noiseGain,filter],state);
    tone.start(now);noise.start(now);tone.stop(end+.01);noise.stop(end+.01);
  }
  function playLandingThud(audioRig,soundOn,speed) {
    playLowBurst(audioRig,soundOn,clamp(Math.abs(number(speed,0))/8,0,1),false);
  }
  function playFireworkBurst(audioRig,soundOn) { playLowBurst(audioRig,soundOn,.7,true); }
  function updateDriftAudio(audioRig,soundOn,intensity) {
    if(!(audioRig&&audioRig.ctx))return;
    var ready=syncSound(audioRig,soundOn);
    var ctx=audioRig.ctx,state=audioState(audioRig),now=ctx.currentTime;
    intensity=clamp(number(intensity,0),0,1);
    if(!ready || intensity<=.05) {
      if(state.drift) {
        var drift=state.drift;state.drift=null;
        drift.gain.gain.cancelScheduledValues(now);
        drift.gain.gain.setValueAtTime(0,now);
        try{drift.source.stop(now);}catch(e){}
        drift.source.disconnect();drift.filter.disconnect();drift.gain.disconnect();
      }
      return;
    }
    if(!state.drift) {
      var source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
      source.buffer=noiseBuffer(ctx,state);source.loop=true;filter.type='bandpass';filter.Q.value=.8;
      gain.gain.setValueAtTime(0,now);source.connect(filter);filter.connect(gain);gain.connect(audioOutput(audioRig));
      cleanupOnEnd([source],[filter,gain],state);source.start(now);state.drift={source:source,filter:filter,gain:gain};
    }
    state.drift.gain.gain.cancelScheduledValues(now);
    state.drift.gain.gain.setTargetAtTime(intensity*.1,now,.045);
    state.drift.filter.frequency.cancelScheduledValues(now);
    state.drift.filter.frequency.setTargetAtTime(650+intensity*1400,now,.06);
  }
  function clearPlayFx() {
    fireflies.length=fireworks.length=0;
    boostFx = 0;
    particles.length = 0;
    skidMarks.length = 0;
    skidSamples = new WeakMap();
    emitterSamples = new WeakMap();
  }

  Object.assign(root, {
    resetPlayProps: resetPlayProps,
    initPlayProps: initPlayProps, stepPlayProps: stepPlayProps, drawPlayProps: drawPlayProps,
    recordSkidMark: recordSkidMark, emitParticles: emitParticles,
    emitImpactSparks: emitImpactSparks, stepPlayFx: stepPlayFx, drawPlayFx: drawPlayFx,
    launchFireworks: launchFireworks, playLandingThud: playLandingThud,
    updateDriftAudio: updateDriftAudio, playFireworkBurst: playFireworkBurst,
    clearPlayFx: clearPlayFx, playHorn: playHorn, updateBoostAudio: updateBoostAudio, playPropClack: playPropClack
  });
})(typeof window !== "undefined" ? window : globalThis);

