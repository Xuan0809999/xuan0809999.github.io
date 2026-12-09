/* Classic-script renderer. Mesh positions and face normals are in world space. */
const materialNumber = new Map();

function registerMaterial(id, inks) {
  for (const ink of inks.split(" ")) materialNumber.set(ink, id);
}

registerMaterial(1, "96c6b3 76b8ae 63aaa8 8ac1b5 c5dcbf");
registerMaterial(2, "d4bd92 b39f79 e9d3a1");
registerMaterial(3, "b7c68d bbc992 b6c78f bfcc95 b6bc86");
registerMaterial(4, "267f7a 409c90 1d605e");
registerMaterial(5, "30575e 83a7a4 416b70 638b88 759f99 9ab7a9 518583 517575 638989");
registerMaterial(6, "dfdac3 ece4c9 aeb9b2 aa9673 bdaa82 83918a");
registerMaterial(7, "fbeac3 efa344 f5c985 ffd28a ffc079");
registerMaterial(8, "a94630 ff744c");
registerMaterial(10, "355d52 416c59 4c765d 61866a");
// Deliberately overrides the glass registration of 638989.
registerMaterial(9, "638989 588284");

function shadedBuffer(mesh) {
  const count = mesh.data.length / 6;
  const result = new Float32Array(count * 10);
  for (let v = 0; v < count; v++) {
    const i = v * 6;
    const j = Math.floor(v / 3) * 7;
    const k = v * 10;
    result[k] = mesh.data[i];
    result[k + 1] = mesh.data[i + 1];
    result[k + 2] = mesh.data[i + 2];
    result[k + 3] = mesh.faces[j];
    result[k + 4] = mesh.faces[j + 1];
    result[k + 5] = mesh.faces[j + 2];
    result[k + 6] = mesh.faces[j + 3];
    result[k + 7] = mesh.faces[j + 4];
    result[k + 8] = mesh.faces[j + 5];
    result[k + 9] = mesh.faces[j + 6];
  }
  return result;
}

function eveningFace(rgb, material, sun, up) {
  if (material === 7) return [1, 0.72 + 0.13 * rgb[1], 0.46];
  if (material === 8) return [Math.min(1, rgb[0] * 1.18), rgb[1] * 0.75, rgb[2] * 0.75];
  if (material === 9) return [0.91, 0.60, 0.31];
  if (material === 1) return [0.065 + rgb[0] * 0.22, 0.12 + rgb[1] * 0.22, 0.19 + rgb[2] * 0.22];
  const rim = material === 4 ? 0.065 : 0;
  return [
    rgb[0] * (0.225 + 0.105 * up + 0.52 * sun) + rim * 0.4,
    rgb[1] * (0.295 + 0.115 * up + 0.266 * sun) + rim,
    rgb[2] * (0.46 + 0.12 * up + 0.19 * sun) + rim
  ];
}

function lakePainter(gl, canvas, scene) {
  const derivatives = !!gl.getExtension("OES_standard_derivatives");
  const lightTransform = `
    vec3 lightCoord(vec3 p) {
      return vec3(dot(p, vec3(-0.412, 0.0, 0.911)) / 91.0,
                  dot(p, vec3(0.298, 0.945, 0.135)) / 89.0,
                 -dot(p, vec3(-0.861, 0.328, -0.389)) / 138.0);
    }
  `;

  // Shared HDR sky and display transform keep the background, fog and water coherent.
  const atmosphere = `
    uniform float time;
    uniform float mood;
    uniform vec2 viewport;
    uniform sampler2D grain;
    const float PI = 3.14159265359;

    float hash21(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    float noiseAt(vec2 p) {
      return texture2D(grain, (p + 0.5) / 128.0).r;
    }

    vec3 skyColor(vec3 ray, float mood) {
      float dusk = clamp(mood, 0.0, 1.0);
      float aurora = clamp(mood - 1.0, 0.0, 1.0);
      vec3 sun = normalize(vec3(-0.861, 0.328, -0.389));
      float elevation = clamp(ray.y, 0.0, 1.0);
      float sunward = max(dot(ray, sun), 0.0);
      float horizon = exp(-elevation * 5.0);
      vec3 warmHorizon = mix(vec3(1.0, 0.815686, 0.607843),
                             vec3(0.968627, 0.639216, 0.423529),
                             pow(sunward, 4.0) * 0.7);
      vec3 azure = mix(vec3(0.454902, 0.658824, 0.788235),
                       vec3(0.290196, 0.525490, 0.709804), elevation);
      vec3 golden = pow(mix(azure, warmHorizon, horizon), vec3(2.2)) * 0.92;
      float disc = smoothstep(0.99954, 0.99987, sunward);
      float corona = exp(-(1.0 - sunward) * 250.0);
      float halo = exp(-(1.0 - sunward) * 24.0);
      golden += vec3(1.0, 0.64, 0.29) * (disc * 5.0 + corona * 0.52 + halo * 0.12);

      vec2 cloudUV = ray.xz / (max(ray.y, 0.0) + 0.28);
      cloudUV = cloudUV * vec2(3.8, 13.0) + vec2(time * 0.012, time * 0.004);
      float clouds = noiseAt(cloudUV) * 0.57 + noiseAt(cloudUV * 2.13) * 0.28
                   + noiseAt(cloudUV * 5.1) * 0.15;
      float cloudMask = smoothstep(0.57, 0.77, clouds)
                      * smoothstep(0.025, 0.20, ray.y)
                      * (1.0 - smoothstep(0.70, 0.97, ray.y));
      golden = mix(golden, vec3(0.94, 0.84, 0.66), cloudMask * 0.42);

      vec3 twilight = mix(vec3(0.077, 0.104, 0.185), vec3(0.45, 0.31, 0.39), horizon);
      twilight = pow(twilight, vec3(2.2)) * 1.15;
      float ember = exp(-abs(ray.y - 0.045) * 13.0) * pow(sunward, 5.0);
      twilight += vec3(0.34, 0.078, 0.018) * ember;
      twilight += vec3(0.12, 0.055, 0.028) * corona * 0.30;
      twilight = mix(twilight, vec3(0.10, 0.094, 0.16), cloudMask * 0.20);
      vec3 moon = normalize(vec3(0.35, 0.72, -0.49));
      vec3 moonCover = normalize(moon + vec3(0.012, 0.002, 0.009));
      float moonDisc = smoothstep(0.99958, 0.99983, dot(ray, moon));
      float moonCut = smoothstep(0.99957, 0.99982, dot(ray, moonCover));
      float moonHalo = exp(-(1.0 - max(dot(ray, moon), 0.0)) * 600.0);
      twilight += vec3(0.72, 0.82, 1.0) * (moonDisc * (1.0 - moonCut) * 1.6 + moonHalo * 0.013);
      vec3 sky = mix(golden, twilight, dusk);
      if (aurora > 0.0) {
        vec3 night = mix(vec3(0.003, 0.005, 0.022), vec3(0.014, 0.024, 0.065), horizon);
        // Three smooth curtain layers; no ray marching or extra texture fetches.
        float azimuth = atan(ray.z, ray.x + 0.00001);
        vec3 phase = azimuth * vec3(2.0, 3.0, 5.0) + time * vec3(0.045, -0.033, 0.025);
        vec3 baseHeight = vec3(0.055, 0.13, 0.22) + sin(phase) * vec3(0.045, 0.055, 0.045);
        vec3 height = vec3(elevation) - baseHeight;
        vec3 curtains = smoothstep(vec3(-0.025), vec3(0.045), height)
                      * exp(-max(height, vec3(0.0)) * vec3(7.0, 6.0, 5.0));
        vec3 folds = 0.55 + 0.45 * sin(phase * vec3(13.0, 11.0, 9.0) + sin(phase * 2.0));
        curtains *= folds * folds;
        float altitude = smoothstep(0.01, 0.06, ray.y) * (1.0 - smoothstep(0.68, 1.0, elevation));
        vec3 green = vec3(0.203922, 0.960784, 0.658824);
        vec3 cyan = vec3(0.133333, 0.827451, 0.933333);
        vec3 violet = vec3(0.658824, 0.333333, 0.968627);
        night += (green * curtains.x + cyan * curtains.y + violet * curtains.z) * altitude * 0.90;
        night += horizon * vec3(0.04, 0.14, 0.12);
        // Direction-based grid fixes star positions while brightness gently twinkles.
        vec2 starUV = ray.xz / (1.0 + abs(ray.y)) * 210.0;
        vec2 cell = floor(starUV);
        float seed = hash21(cell);
        vec2 center = vec2(hash21(cell + 17.1), hash21(cell + 53.7)) * 0.6 + 0.2;
        float star = 1.0 - smoothstep(0.025, 0.11, length(fract(starUV) - center));
        float twinkle = 0.75 + 0.25 * sin(time * (0.6 + seed) + seed * 61.0);
        night += vec3(0.72, 0.85, 1.0) * star * step(0.88, seed) * twinkle
               * smoothstep(0.02, 0.20, ray.y) * 1.8;
        sky = mix(sky, night, aurora);
      }
      return sky;
    }

    vec3 acesFilmic(vec3 x) {
      return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    }

    // RGBM stores linear HDR in the WebGL1 RGBA reflection target. Decode before
    // lighting water so reflections do not receive exposure and gamma twice.
    vec4 encodeReflection(vec3 hdr) {
      hdr = clamp(hdr, 0.0, 6.0);
      float scale = max(max(hdr.r, hdr.g), hdr.b) / 6.0;
      scale = ceil(clamp(scale, 1.0 / 255.0, 1.0) * 255.0) / 255.0;
      return vec4(hdr / (scale * 6.0), scale);
    }

    vec3 decodeReflection(vec4 encoded) {
      return encoded.rgb * (encoded.a * 6.0);
    }

    vec4 finishColor(vec3 hdr, float mirrorPass) {
      float dusk = clamp(mood, 0.0, 1.0);
      if (mirrorPass > 0.5) return encodeReflection(hdr);
      vec2 ndc = gl_FragCoord.xy / viewport * 2.0 - 1.0;
      vec3 col = acesFilmic(max(hdr, vec3(0.0)) * mix(1.0, 1.12, dusk));
      col *= 1.0 - 0.14 * dot(ndc, ndc);
      return vec4(pow(max(col, vec3(0.0)), vec3(1.0 / 2.2)), 1.0);
    }
  `;

  const vertexSource = `
    precision highp float;
    attribute vec3 p, n, ink;
    attribute float mat;
    uniform vec3 eye, look, right, up;
    uniform vec2 lens;
    uniform float mirrored;
    varying vec3 wp, normal, rgb, lightPoint;
    varying float surface, dist;
    ${lightTransform}
    void main() {
      vec3 point = p;
      point.y = mix(p.y, 0.19 - p.y, mirrored);
      vec3 d = point - eye;
      dist = dot(d, look);
      gl_Position = vec4(dot(d, right) * lens.x, dot(d, up) * lens.y,
                         dist * 1.00401 - 0.802, dist);
      wp = p;
      normal = n;
      rgb = ink;
      surface = mat;
      lightPoint = lightCoord(p);
    }
  `;

  const fragmentSource = `${derivatives ? "#extension GL_OES_standard_derivatives : enable\n#define HAS_DERIVATIVES\n" : ""}
    precision highp float;
    uniform vec3 eye;
    uniform float mirrored, actor, boost, braking, lampCount;
    uniform vec4 driver, nearLamps, activeBeacon;
    uniform vec2 shadowTexel;
    uniform sampler2D shadowMap, mirrorMap;
    varying vec3 wp, normal, rgb, lightPoint;
    varying float surface, dist;
    ${atmosphere}

    float shadowTap(vec2 uv, float depth) {
      vec2 encoded = texture2D(shadowMap, uv).rg;
      float storedDepth = encoded.x + encoded.y / 255.0;
      return step(depth, storedDepth);
    }

    float softShadow(vec3 N, vec3 sun) {
      vec3 q = lightPoint * 0.5 + 0.5;
      if (q.x <= 0.0 || q.x >= 1.0 || q.y <= 0.0 || q.y >= 1.0 || q.z <= 0.0 || q.z >= 1.0) return 1.0;
      float cosine = clamp(dot(N, sun), 0.0, 1.0);
      float slope = sqrt(max(1.0 - cosine * cosine, 0.0)) / max(cosine, 0.20);
      float depth = q.z - (0.00013 + 0.00023 * min(slope, 3.0));
      float angle = hash21(floor(wp.xz * 96.0)) * 6.28318530718;
      float c = cos(angle), s = sin(angle);
      mat2 rotation = mat2(c, s, -s, c);
      vec2 radius = shadowTexel * (1.45 + 0.35 * (1.0 - cosine));
      float visibility = 0.0;
      visibility += shadowTap(q.xy + (rotation * vec2(-0.942016, -0.399062)) * radius, depth);
      visibility += shadowTap(q.xy + (rotation * vec2( 0.945586, -0.768907)) * radius, depth);
      visibility += shadowTap(q.xy + (rotation * vec2(-0.094184, -0.929389)) * radius, depth);
      visibility += shadowTap(q.xy + (rotation * vec2( 0.344959,  0.293878)) * radius, depth);
      visibility += shadowTap(q.xy + (rotation * vec2(-0.915886,  0.457714)) * radius, depth);
      visibility += shadowTap(q.xy + (rotation * vec2(-0.815442, -0.879125)) * radius, depth);
      visibility += shadowTap(q.xy + (rotation * vec2(-0.382775,  0.276768)) * radius, depth);
      visibility += shadowTap(q.xy + (rotation * vec2( 0.974844,  0.756484)) * radius, depth);
      visibility += shadowTap(q.xy + (rotation * vec2( 0.443233, -0.975116)) * radius, depth);
      visibility += shadowTap(q.xy + (rotation * vec2( 0.537430, -0.473734)) * radius, depth);
      visibility += shadowTap(q.xy + (rotation * vec2(-0.264969, -0.418930)) * radius, depth);
      visibility += shadowTap(q.xy + (rotation * vec2( 0.791975,  0.190901)) * radius, depth);
      visibility += shadowTap(q.xy + (rotation * vec2(-0.241888,  0.997065)) * radius, depth);
      visibility += shadowTap(q.xy + (rotation * vec2(-0.814100,  0.914376)) * radius, depth);
      visibility += shadowTap(q.xy + (rotation * vec2( 0.199841,  0.786414)) * radius, depth);
      visibility += shadowTap(q.xy + (rotation * vec2( 0.143832, -0.141008)) * radius, depth);
      float edge = min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y));
      float fade = smoothstep(0.012, 0.075, edge) * smoothstep(0.0, 0.035, min(q.z, 1.0 - q.z));
      return mix(1.0, visibility / 16.0, fade);
    }

    vec2 carSpace(vec2 p) {
      float c = cos(driver.z), s = sin(driver.z);
      return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    }

    float wheelContact(vec2 p, vec2 center, float width) {
      vec2 delta = (p - center) / vec2(width, width * 1.30);
      return exp(-dot(delta, delta) * 2.0);
    }

    float vehicleOcclusion(vec3 sun) {
      float height = max(driver.w - wp.y, 0.0);
      vec2 q = carSpace(wp.xz - driver.xy);
      vec2 projected = wp.xz - driver.xy + sun.xz * (height + 0.53) / max(sun.y, 0.20);
      vec2 body = carSpace(projected) / vec2(1.02 + height * 0.25, 1.72 + height * 0.3);
      float bodyShadow = (1.0 - smoothstep(0.48, 1.45, length(body))) * 0.34;
      float width = 0.27 + min(height, 2.0) * 0.13;
      float wheels = wheelContact(q, vec2(-0.79, -1.12), width)
                   + wheelContact(q, vec2( 0.79, -1.12), width)
                   + wheelContact(q, vec2(-0.79,  1.12), width)
                   + wheelContact(q, vec2( 0.79,  1.12), width);
      float contact = wheels * 0.48 * exp(-height * 2.4);
      return clamp(1.0 - bodyShadow * exp(-height * 0.22) - contact, 0.24, 1.0);
    }

    float lampPool(vec2 lamp) {
      vec2 d = wp.xz - lamp;
      return exp(-dot(d, d) / 8.0) / (1.0 + max(wp.y, 0.0) * 0.7);
    }

    float headlightBeam(vec2 q, float offset) {
      float aurora = clamp(mood - 1.0, 0.0, 1.0);
      float reach = q.y - 1.45;
      float width = 0.22 + max(reach, 0.0) * 0.19;
      float lateral = (q.x - offset) / width;
      return exp(-lateral * lateral * 2.1) * smoothstep(0.0, 0.5, reach)
           * (1.0 - smoothstep(5.0 + aurora * 3.0, 10.0 + aurora * 8.0, reach)) / (1.0 + max(reach, 0.0) * 0.23);
    }

    float clearcoatGGX(vec3 N, vec3 V, vec3 L) {
      vec3 sum = V + L;
      vec3 H = sum / max(length(sum), 0.0001);
      float nh = max(dot(N, H), 0.0);
      float nv = max(dot(N, V), 0.001);
      float nl = max(dot(N, L), 0.001);
      float vh = max(dot(V, H), 0.0);
      float a = 0.18 * 0.18;
      float a2 = a * a;
      float d = nh * nh * (a2 - 1.0) + 1.0;
      float distribution = a2 / max(PI * d * d, 0.000001);
      float k = (1.18 * 1.18) / 8.0;
      float geometry = (nv / (nv * (1.0 - k) + k)) * (nl / (nl * (1.0 - k) + k));
      float fresnel = 0.045 + 0.955 * pow(1.0 - vh, 5.0);
      return min(distribution * geometry * fresnel / (4.0 * nv * nl), 6.0);
    }

    vec3 waterColor(vec3 V, vec3 sun, vec3 sunColor) {
      float dusk = clamp(mood, 0.0, 1.0);
      float aurora = clamp(mood - 1.0, 0.0, 1.0);
      float t = time;
      float rippleAtten = 1.0 - smoothstep(12.0, 58.0, dist);
      float waveA = sin(wp.x * 0.62 + wp.z * 0.36 + t * 0.82);
      float waveB = sin(wp.x * -0.37 + wp.z * 0.95 - t * 0.63);
      float waveC = sin(wp.x * 1.45 + wp.z * 1.15 + t * 1.07) * rippleAtten;
      vec2 flow = wp.xz * 1.35 + vec2(t * 0.11, -t * 0.08);
      vec2 organic = (vec2(noiseAt(flow), noiseAt(flow + vec2(41.7, 17.3))) - 0.5) * rippleAtten;
      vec3 W = normalize(vec3(waveA * (0.022 + 0.018 * rippleAtten) + waveC * 0.012 + organic.x * 0.045,
                              1.0, waveB * (0.022 + 0.018 * rippleAtten) - waveC * 0.010 + organic.y * 0.045));
      vec3 R = reflect(-V, W);
      float fresnel = 0.035 + 0.965 * pow(1.0 - max(dot(W, V), 0.0), 5.0);
      vec2 uv = gl_FragCoord.xy / viewport;
      vec2 reflectedUV = clamp(uv + W.xz * 0.022, vec2(0.002), vec2(0.998));
      vec3 planar = decodeReflection(texture2D(mirrorMap, reflectedUV));
      float edge = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
      vec3 reflected = mix(skyColor(R, mood), planar, smoothstep(0.0, 0.045, edge) * 0.86);
      float angle = atan(wp.z / 26.0, wp.x / 39.0);
      float coast = length(wp.xz / vec2(39.0, 26.0))
                  / (1.0 + 0.052 * sin(angle * 3.0 + 0.35) + 0.039 * cos(angle * 5.0 - 0.65));
      float shallow = smoothstep(0.62, 1.0, coast);
      vec3 deep = mix(vec3(0.018, 0.145, 0.19), vec3(0.012, 0.040, 0.085), dusk);
      vec3 coastal = mix(vec3(0.035, 0.40, 0.34), vec3(0.021, 0.14, 0.18), dusk);
      deep = mix(deep, vec3(0.002, 0.008, 0.022), aurora);
      coastal = mix(coastal, vec3(0.006, 0.025, 0.042), aurora);
      vec3 water = mix(deep, coastal, shallow * 0.78);
      water *= 0.96 + 0.04 * waveA * waveB;
      water = mix(water, reflected, clamp(0.26 + aurora * 0.20 + fresnel * 0.68, 0.0, 0.96));
      float glints = pow(max(dot(R, sun), 0.0), 72.0);
      glints *= 0.72 + 0.28 * noiseAt(wp.xz * 3.5 + vec2(t * 0.28)) * rippleAtten;
      water += sunColor * glints * mix(1.35, 0.18, dusk) * (1.0 - aurora * 0.85);
      float foamDistance = abs(coast - 0.992 + 0.004 * sin(angle * 13.0 + t * 0.85));
      float foam = (1.0 - smoothstep(0.002, 0.015, foamDistance))
                 * smoothstep(0.22, 0.68, noiseAt(wp.xz * 2.4 + vec2(t * 0.12)));
      water = mix(water, mix(vec3(0.67, 0.79, 0.65), vec3(0.18, 0.27, 0.35), dusk) * (1.0 - aurora * 0.65), foam * 0.50);
      return water;
    }

    void main() {
      float kind = floor(surface + 0.5);
      float dusk = clamp(mood, 0.0, 1.0);
      float aurora = clamp(mood - 1.0, 0.0, 1.0);
      if (mirrored > 0.5 && (kind == 1.0 || wp.y < 0.20)) discard;
      if (kind == 10.0 && mirrored < 0.5) {
        vec3 target = vec3(driver.x, driver.w + 0.85, driver.y);
        vec3 segment = target - eye;
        float segmentLength2 = max(dot(segment, segment), 0.001);
        float along = dot(wp - eye, segment) / segmentLength2;
        vec3 nearest = eye + segment * clamp(along, 0.0, 1.0);
        float corridor = 1.0 - smoothstep(1.25, 2.65, length(wp - nearest));
        float between = smoothstep(0.02, 0.12, along) * (1.0 - smoothstep(0.86, 1.0, along));
        float cutaway = corridor * between * 0.90;
        if (hash21(floor(gl_FragCoord.xy)) < cutaway) discard;
      }

      vec3 N = normalize(normal);
      vec3 viewEye = vec3(eye.x, mix(eye.y, 0.19 - eye.y, mirrored), eye.z);
      vec3 V = normalize(viewEye - wp);
      vec3 sun = normalize(vec3(-0.861, 0.328, -0.389));
      vec3 sunColor = mix(vec3(1.65, 1.10, 0.60), vec3(0.40, 0.19, 0.15), dusk);
      sunColor = mix(sunColor, vec3(0.035, 0.06, 0.12), aurora);
      vec3 base = pow(clamp(rgb, 0.0, 1.0), vec3(2.2));
      float terrain = 0.0;
      if (kind == 2.0 || kind == 3.0) {
        terrain = noiseAt(wp.xz * 2.3) * 0.48 + noiseAt(wp.xz * 14.7) * 0.33
                + noiseAt(wp.xz * 71.0) * 0.19;
        base *= 0.88 + terrain * 0.24;
        if (kind == 3.0) {
          float tips = smoothstep(0.58, 0.86, noiseAt(wp.xz * 29.0));
          base += vec3(0.035, 0.022, 0.005) * tips * max(N.y, 0.0) * (1.0 - dusk * 0.65) * (1.0 - aurora * 0.8);
        }
      }

      float hemisphere = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 ambientSky = mix(vec3(0.67, 0.74, 0.78), vec3(0.20, 0.29, 0.51), dusk);
      vec3 ambientGround = mix(vec3(0.30, 0.22, 0.13), vec3(0.075, 0.075, 0.12), dusk);
      ambientSky = mix(ambientSky, vec3(0.055, 0.095, 0.19), aurora);
      ambientGround = mix(ambientGround, vec3(0.012, 0.018, 0.04), aurora);
      vec3 ambient = mix(ambientGround, ambientSky, hemisphere);
      float visibility = softShadow(N, sun);
      float ndl = max(dot(N, sun), 0.0);
      float groundAO = 1.0;
      if (actor < 0.5 && (kind == 2.0 || kind == 3.0 || kind == 6.0)) {
        float crease = 0.0;
        #ifdef HAS_DERIVATIVES
          crease = length(dFdx(N)) + length(dFdy(N));
        #endif
        groundAO -= clamp((1.0 - max(N.y, 0.0)) * 0.085 + crease * 0.35
                         + max(0.48 - terrain, 0.0) * 0.045, 0.0, 0.18);
      }
      float contact = 1.0;
      if (actor < 0.5 && wp.y < 0.26 && kind != 1.0) contact = vehicleOcclusion(sun);
      vec3 col = base * (ambient * groundAO + sunColor * ndl * visibility) * contact;

      if (kind == 4.0) {
        vec3 H = normalize(V + sun);
        float broad = pow(max(dot(N, H), 0.0), 22.0) * 0.23;
        float coat = clearcoatGGX(N, V, sun) * 0.55;
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 reflectedSky = skyColor(reflect(-V, N), mood);
        col += sunColor * (broad + coat) * ndl * visibility;
        col += reflectedSky * (0.035 + fresnel * 0.42);
        float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * (0.3 + 0.7 * max(dot(N, sun), 0.0));
        col += mix(vec3(0.27, 0.14, 0.045), vec3(0.07, 0.12, 0.22), dusk) * rim;
      } else if (kind == 5.0) {
        vec3 R = reflect(-V, N);
        float fresnel = 0.10 + 0.70 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        col = mix(col, skyColor(R, mood), fresnel);
        col += sunColor * pow(max(dot(R, sun), 0.0), 180.0) * visibility * 1.4;
      } else if (kind == 7.0) {
        vec3 light = vec3(1.0, 0.60 + rgb.g * 0.13, 0.24);
        col = mix(col, light * mix(0.75, 2.4, dusk) * (1.0 + aurora * 0.45), mix(0.68, 0.96, dusk));
        col += light * (0.08 + boost * 0.06);
      } else if (kind == 8.0) {
        vec3 ember = mix(vec3(0.82, 0.075, 0.022), vec3(1.0, 0.025, 0.008), braking);
        col = mix(col, ember, 0.76) + ember * (0.22 + dusk * 0.34 + aurora * 0.65 + braking * 1.5);
        col += vec3(0.16, 0.045, 0.004) * boost;
      } else if (kind == 9.0) {
        vec3 daytime = mix(col, skyColor(reflect(-V, N), mood) * vec3(0.68, 0.86, 1.0), 0.32);
        vec3 cozy = vec3(1.55, 0.67, 0.17) * (0.94 + noiseAt(wp.xz * 0.16) * 0.12);
        col = mix(daytime + vec3(0.025, 0.018, 0.009), cozy, dusk) + cozy * aurora * 0.50;
      } else if (kind == 1.0) {
        col = waterColor(V, sun, sunColor);
      }

      if (actor < 0.5 && kind != 1.0 && wp.y < 0.55) {
        float pools = 0.0;
        if (lampCount > 0.5) pools += lampPool(nearLamps.xy);
        if (lampCount > 1.5) pools += lampPool(nearLamps.zw);
        vec2 q = carSpace(wp.xz - driver.xy);
        float beams = headlightBeam(q, -0.59) + headlightBeam(q, 0.59);
        vec3 bounce = base * 0.55 + vec3(0.15);
        col += bounce * vec3(1.0, 0.52, 0.15) * pools * mix(0.08, 1.15, dusk) * (1.0 + aurora * 0.70);
        col += bounce * vec3(1.0, 0.77, 0.41) * beams * mix(0.035, 1.35, dusk) * (1.0 + aurora * 0.85)
             * (1.0 + boost * 0.08) * max(N.y, 0.0);
      }

      if (activeBeacon.w > 0.01 && actor < 0.5 && kind != 1.0 && mirrored < 0.5 && wp.y < 0.45) {
        float radial = length(wp.xz - activeBeacon.xy);
        float pulse = 0.5 + 0.5 * sin(time * 2.7);
        float radius = max(activeBeacon.z, 0.05) * (0.98 + pulse * 0.04);
        float outerDistance = abs(radial - radius);
        float innerDistance = abs(radial - radius * 0.79);
        float rings = 1.0 - smoothstep(0.035, 0.105, outerDistance);
        rings += (1.0 - smoothstep(0.025, 0.080, innerDistance)) * 0.76;
        float glow = exp(-outerDistance * 6.0) * 0.22 + exp(-innerDistance * 8.0) * 0.13;
        float floorHalo = exp(-radial * radial / max(radius * radius * 0.75, 0.01)) * 0.16;
        float fade = (1.0 - smoothstep(35.0, 105.0, max(dist, 0.0))) * clamp(activeBeacon.w, 0.0, 1.0);
        col += vec3(1.65, 0.65, 0.10) * (rings + glow + floorHalo) * fade * (0.70 + pulse * 0.30);
      }

      vec3 ray = normalize(wp - viewEye);
      float haze = 1.0 - exp(-max(dist - 10.0, 0.0) * mix(0.0065, 0.0105, dusk));
      col = mix(col, skyColor(ray, mood), clamp(haze, 0.0, 0.86));
      gl_FragColor = finishColor(col, mirrored);
    }
  `;

  const skyVertex = `
    precision highp float;
    attribute vec2 position;
    varying vec2 screen;
    void main() {
      screen = position;
      gl_Position = vec4(position, 0.999999, 1.0);
    }
  `;
  const skyFragment = `
    precision highp float;
    uniform vec3 look, right, up;
    uniform vec2 lens;
    uniform float mirrored;
    varying vec2 screen;
    ${atmosphere}
    void main() {
      vec3 ray = normalize(look + right * (screen.x / lens.x) + up * (screen.y / lens.y));
      ray.y = mix(ray.y, -ray.y, mirrored);
      gl_FragColor = finishColor(skyColor(ray, mood), mirrored);
    }
  `;
  const shadowVertex = `
    precision highp float;
    attribute vec3 p;
    varying float height;
    ${lightTransform}
    void main() {
      height = p.y;
      gl_Position = vec4(lightCoord(p), 1.0);
    }
  `;
  const shadowFragment = `
    precision highp float;
    varying float height;
    void main() {
      if (height < 0.20) discard;
      float z = clamp(gl_FragCoord.z, 0.0, 1.0 - 1.0 / 65025.0);
      gl_FragColor = vec4(floor(z * 255.0) / 255.0, fract(z * 255.0), 0.0, 1.0);
    }
  `;

  const resources = { programs: [], buffers: [], textures: [], framebuffers: [], renderbuffers: [] };
  function releaseResources() {
    resources.programs.forEach(p => gl.deleteProgram(p));
    resources.buffers.forEach(b => gl.deleteBuffer(b));
    resources.textures.forEach(t => gl.deleteTexture(t));
    resources.framebuffers.forEach(f => gl.deleteFramebuffer(f));
    resources.renderbuffers.forEach(r => gl.deleteRenderbuffer(r));
  }
  function compile(type, source) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("Unable to allocate a renderer shader.");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error("Lake renderer shader compilation failed: " + message);
    }
    return shader;
  }
  function program(vertex, fragment, attributes, uniforms) {
    const vs = compile(gl.VERTEX_SHADER, vertex);
    let fs;
    let handle;
    try {
      fs = compile(gl.FRAGMENT_SHADER, fragment);
      handle = gl.createProgram();
      if (!handle) throw new Error("Unable to allocate a renderer program.");
      resources.programs.push(handle);
      gl.attachShader(handle, vs);
      gl.attachShader(handle, fs);
      gl.linkProgram(handle);
      if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
        throw new Error("Lake renderer program linking failed: " + gl.getProgramInfoLog(handle));
      }
      const result = { handle, attributes: {}, uniforms: {} };
      attributes.forEach(name => { result.attributes[name] = gl.getAttribLocation(handle, name); });
      uniforms.forEach(name => { result.uniforms[name] = gl.getUniformLocation(handle, name); });
      return result;
    } finally {
      gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
    }
  }
  function target(width, height, filter) {
    const texture = gl.createTexture();
    const framebuffer = gl.createFramebuffer();
    const depth = gl.createRenderbuffer();
    if (texture) resources.textures.push(texture);
    if (framebuffer) resources.framebuffers.push(framebuffer);
    if (depth) resources.renderbuffers.push(depth);
    if (!texture || !framebuffer || !depth) throw new Error("Unable to allocate a renderer target.");
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error("Lake renderer framebuffer is incomplete (" + width + "x" + height + ").");
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return { texture, framebuffer, width, height };
  }
  function packMeshes(value) {
    if (!value) return new Float32Array(0);
    if (value.data && value.faces) return shadedBuffer(value);
    if (value.mesh) return packMeshes(value.mesh);
    const list = Array.isArray(value) ? value : value.meshes;
    if (!Array.isArray(list)) throw new TypeError("Expected a mesh with data and faces, or an array of meshes.");
    const chunks = list.map(packMeshes);
    const packed = new Float32Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    let offset = 0;
    chunks.forEach(chunk => { packed.set(chunk, offset); offset += chunk.length; });
    return packed;
  }
  function makeBuffer(data, usage) {
    const buffer = gl.createBuffer();
    if (!buffer) throw new Error("Unable to allocate a renderer buffer.");
    resources.buffers.push(buffer);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    return { buffer, count: data.length / 10, capacity: data.byteLength };
  }
  const enabledAttributes = [];
  function resetAttributes() {
    enabledAttributes.forEach(location => gl.disableVertexAttribArray(location));
    enabledAttributes.length = 0;
  }
  function attribute(location, size, stride, offset) {
    if (location < 0) return;
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
    enabledAttributes.push(location);
  }
  function drawMesh(shader, mesh) {
    if (!mesh.count) return;
    resetAttributes();
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    attribute(shader.attributes.p, 3, 40, 0);
    if (shader.attributes.n !== undefined) attribute(shader.attributes.n, 3, 40, 12);
    if (shader.attributes.ink !== undefined) attribute(shader.attributes.ink, 3, 40, 24);
    if (shader.attributes.mat !== undefined) attribute(shader.attributes.mat, 1, 40, 36);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }
  function vec3(value, fallback) {
    if (!value) return fallback;
    return typeof value.length === "number" ? [value[0], value[1], value[2]] : [value.x, value.y, value.z];
  }
  function normalized(v, fallback) {
    const length = Math.hypot(v[0], v[1], v[2]);
    return length > 0.000001 ? v.map(x => x / length) : fallback;
  }
  function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function cameraFrame(camera, width, height) {
    const eye = vec3(camera.eye || camera.position, [camera.x ?? 0, camera.y ?? 14, camera.z ?? 22]);
    const targetPoint = vec3(camera.target, [0, 0, 0]);
    const look = normalized(vec3(camera.look || camera.forward, targetPoint.map((v, i) => v - eye[i])), [0, 0, -1]);
    const right = normalized(vec3(camera.right, cross(look, [0, 1, 0])), [1, 0, 0]);
    const up = normalized(vec3(camera.up, cross(right, look)), [0, 1, 0]);
    const focal = typeof camera.scale === "number" ? camera.scale : (typeof camera.lens === "number" ? camera.lens : 1.8);
    const aspect = typeof camera.aspect === "number" ? camera.aspect : (width / height);
    let lens = [focal / aspect, focal];
    if (camera.lens && typeof camera.lens !== "number") {
      lens = typeof camera.lens.length === "number" ? [camera.lens[0], camera.lens[1]] : [camera.lens.x, camera.lens.y];
    }
    return { eye, look, right, up, lens };
  }
  function bindTexture(unit, texture) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
  }
  function cameraUniforms(shader, frame) {
    const u = shader.uniforms;
    if (u.eye != null) gl.uniform3fv(u.eye, frame.eye);
    gl.uniform3fv(u.look, frame.look);
    gl.uniform3fv(u.right, frame.right);
    gl.uniform3fv(u.up, frame.up);
    gl.uniform2fv(u.lens, frame.lens);
  }

  let mainProgram, skyProgram, shadowProgram, shadow, mirror, grainTexture, terrainBuffer, actorBuffer, screenBuffer;
  try {
    mainProgram = program(vertexSource, fragmentSource, ["p", "n", "ink", "mat"], [
      "eye", "look", "right", "up", "lens", "mirrored", "actor", "time", "mood", "boost", "braking",
      "driver", "nearLamps", "lampCount", "activeBeacon", "viewport", "shadowTexel", "shadowMap", "mirrorMap", "grain"
    ]);
    skyProgram = program(skyVertex, skyFragment, ["position"], [
      "look", "right", "up", "lens", "mirrored", "time", "mood", "viewport", "grain"
    ]);
    shadowProgram = program(shadowVertex, shadowFragment, ["p"], []);
    const size = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 2048);
    gl.activeTexture(gl.TEXTURE0);
    shadow = target(size, size, gl.NEAREST);
    mirror = target(576, 352, gl.LINEAR);

    const noise = new Uint8Array(128 * 128);
    let seed = 0x6d2b79f5;
    for (let i = 0; i < noise.length; i++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      noise[i] = seed >>> 24;
    }
    grainTexture = gl.createTexture();
    if (!grainTexture) throw new Error("Unable to allocate the grain texture.");
    resources.textures.push(grainTexture);
    gl.bindTexture(gl.TEXTURE_2D, grainTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, 128, 128, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, noise);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);

    terrainBuffer = makeBuffer(packMeshes(scene), gl.STATIC_DRAW);
    actorBuffer = makeBuffer(new Float32Array(0), gl.DYNAMIC_DRAW);
    screenBuffer = makeBuffer(new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.disable(gl.DITHER); // Packed depth must not be perturbed by color dithering.
    gl.colorMask(true, true, true, true);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthRange(0, 1);
    gl.depthMask(true);
    gl.clearDepth(1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadow.framebuffer);
    gl.viewport(0, 0, shadow.width, shadow.height);
    gl.clearColor(1, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(shadowProgram.handle);
    drawMesh(shadowProgram, terrainBuffer); // Static terrain is shadow-rendered only once.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    resetAttributes();
  } catch (error) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    resetAttributes();
    releaseResources();
    throw error;
  }

  return {
    kind: "WebGL",
    render(camera, actors, time, car, extras) {
      if (gl.isContextLost()) return;
      extras = extras || {};
      const mood = extras.mood ?? 0;
      const boost = extras.boost ?? 0;
      const braking = extras.braking ?? 0;
      const activeBeacon = extras.activeBeacon || [0, 0, 0, 0];
      const blend = Math.max(0, Math.min(2, mood));
      car = car || { x: 0, z: 0, h: 0, y: 0 };
      const driver = [car.x ?? 0, car.z ?? 0, car.h ?? 0, car.y ?? 0];
      const lamps = (typeof stops3 !== "undefined" ? stops3 : []).map(s => [
        s.x + (s.bx - s.x) * 0.48, s.z + (s.bz - s.z) * 0.48
      ]);
      lamps.sort((a, b) => (a[0] - driver[0]) ** 2 + (a[1] - driver[1]) ** 2
                           - (b[0] - driver[0]) ** 2 - (b[1] - driver[1]) ** 2);
      const nearLamps = lamps.length ? [...lamps[0], ...(lamps[1] || lamps[0])] : [0, 0, 0, 0];
      const width = Math.max(1, canvas.width);
      const height = Math.max(1, canvas.height);
      const frame = cameraFrame(camera || {}, width, height);
      const packedActors = packMeshes(actors);
      gl.bindBuffer(gl.ARRAY_BUFFER, actorBuffer.buffer);
      if (packedActors.byteLength > actorBuffer.capacity) {
        actorBuffer.capacity = Math.max(packedActors.byteLength, actorBuffer.capacity * 2, 4096);
        gl.bufferData(gl.ARRAY_BUFFER, actorBuffer.capacity, gl.DYNAMIC_DRAW);
      }
      if (packedActors.length) gl.bufferSubData(gl.ARRAY_BUFFER, 0, packedActors);
      actorBuffer.count = packedActors.length / 10;

      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.disable(gl.DITHER);
      gl.colorMask(true, true, true, true);
      gl.depthRange(0, 1);
      gl.depthFunc(gl.LESS);
      gl.clearDepth(1);
      bindTexture(0, shadow.texture);
      bindTexture(2, grainTexture);

      function drawPass(mirrored, destination, passWidth, passHeight) {
        // Never sample an attached reflection texture, even in a discarded branch.
        bindTexture(1, mirrored ? grainTexture : mirror.texture);
        gl.bindFramebuffer(gl.FRAMEBUFFER, destination);
        gl.viewport(0, 0, passWidth, passHeight);
        gl.depthMask(true);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

        gl.disable(gl.DEPTH_TEST);
        gl.depthMask(false);
        gl.useProgram(skyProgram.handle);
        cameraUniforms(skyProgram, frame);
        const sky = skyProgram.uniforms;
        gl.uniform1f(sky.mirrored, mirrored);
        gl.uniform1f(sky.time, time || 0);
        gl.uniform1f(sky.mood, blend);
        gl.uniform2f(sky.viewport, passWidth, passHeight);
        gl.uniform1i(sky.grain, 2);
        resetAttributes();
        gl.bindBuffer(gl.ARRAY_BUFFER, screenBuffer.buffer);
        attribute(skyProgram.attributes.position, 2, 8, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        gl.useProgram(mainProgram.handle);
        cameraUniforms(mainProgram, frame);
        const u = mainProgram.uniforms;
        gl.uniform1f(u.mirrored, mirrored);
        gl.uniform1f(u.time, time || 0);
        gl.uniform1f(u.mood, blend);
        gl.uniform1f(u.boost, Math.max(0, Math.min(1, boost)));
        gl.uniform1f(u.braking, Math.max(0, Math.min(1, braking)));
        gl.uniform4fv(u.driver, driver);
        gl.uniform4fv(u.nearLamps, nearLamps);
        gl.uniform1f(u.lampCount, Math.min(lamps.length, 2));
        gl.uniform4fv(u.activeBeacon, activeBeacon);
        gl.uniform2f(u.viewport, passWidth, passHeight);
        gl.uniform2f(u.shadowTexel, 1 / shadow.width, 1 / shadow.height);
        gl.uniform1i(u.shadowMap, 0);
        gl.uniform1i(u.mirrorMap, 1);
        gl.uniform1i(u.grain, 2);
        gl.uniform1f(u.actor, 0);
        drawMesh(mainProgram, terrainBuffer);
        gl.uniform1f(u.actor, 1);
        drawMesh(mainProgram, actorBuffer);
      }

      drawPass(1, mirror.framebuffer, mirror.width, mirror.height);
      drawPass(0, null, width, height);
      resetAttributes();
      gl.activeTexture(gl.TEXTURE0);
    }
  };
}
