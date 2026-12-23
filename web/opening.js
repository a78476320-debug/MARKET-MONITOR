'use strict';
// The opening: a globe of the Earth at night, made of dots. Tapped, its lights fly into the words Market Monitor, a greeting above them and the two indexes below.
// app.js starts it, and hears nothing more from it: opening.show(globe?) and opening.hide() as people come and go, opening.tell(indexes, greeting) when there is something new to say.
{
const $ = s => document.querySelector(s), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (t, a = 0, b = 1) => t < a ? a : t > b ? b : t, rad = d => d * Math.PI / 180;
const move = (d, n) => { const s = Math.abs(d).toFixed(n); return (+s ? d > 0 ? '+' : '−' : '') + s + '%' };   // a move that rounds to nothing has no sign

// Seconds. The globe turns until it is tapped; then its lights leave, the ones around the finger first, and run into the words.
const SWEEP = .24, STRAY = .09, FLIGHT = .8, DONE = SWEEP + STRAY + FLIGHT, DUSK = 1.1;                        // the ripple's way across, how much the lights differ, their flight; and how long the lights take to come on at the start
const SPEED = .14, LAT = rad(23), LEAN = rad(14), EYE = 4, LIMB = EYE / Math.sqrt(EYE * EYE - 1);              // how fast it turns, how far north we look from, how it leans, how far away we stand

// ---- the globe: the lights of the world as satellites see them, the brightest being the US stocks, and under them the land in rows of faint dots ----
// globe.bin holds them in lots, from south to north. A light is its step east in 1/14400 of a turn and a byte for its size (5 bits) and place in the strip (3).
// The land is a lattice of dots, stored as run lengths of sea and land, then half a byte of brightness for each dot, from the height of the ground.
const GLOBE = {stocks: 5438, lights: 131648, land: 100908, step: .006}, UNIT = .004;
let TYPE, N = 0, LAND = 0, dots = new Int16Array(0);                           // the letter shapes; how many lights and land dots; for each dot, where it is on the globe (3) and its size
function unpack(data) {
  N = GLOBE.lights; LAND = GLOBE.land; dots = new Int16Array(4 * (N + LAND));
  const up = 32767, turnOnce = 2 * Math.PI, step = GLOBE.step, sizes = Int16Array.from({length: 32}, (_, i) => .00018 * (.002 / .00018) ** (i / 31) / UNIT * up); let i = 0, q = 0;
  const num = () => { let b = data[i++], v = b & 127; if (b > 127) { b = data[i++]; v += (b & 127) << 7; if (b > 127) v += data[i++] << 14 } return v };
  for (let s = 0; s < 1800; s++) {   // 900 strips of the stocks, then 900 of all the other lights
    const lat = n => (s % 900 + n) / 900 * Math.PI - Math.PI / 2, around = turnOnce / Math.max(1, Math.round(14400 * Math.cos(lat(.5)))), last = q + 4 * num();
    for (let east = 0; q < last; q += 4) { east += num(); const b = data[i++], y = lat(((b >> 5) + .5) / 8), c = Math.cos(y) * up, a = east * around; dots[q] = c * Math.sin(a); dots[q + 1] = Math.sin(y) * up; dots[q + 2] = c * Math.cos(a); dots[q + 3] = sizes[b & 31] }
  }
  for (let row = 0, rows = Math.round(Math.PI / (step * .93)); row < rows; row++) {
    const lat = (row + .5) * Math.PI / rows - Math.PI / 2, y = Math.sin(lat) * up, c = Math.cos(lat), n = Math.max(1, Math.round(turnOnce * c / (step * 1.075))), next = turnOnce / n, lon = row % 2 * .5 * next - Math.PI;
    for (let j = 0, land = false; j < n; land = !land) { const end = j + num(); if (land) for (; j < end; j++, q += 4) { const a = lon + j * next; dots[q] = c * up * Math.sin(a); dots[q + 1] = y; dots[q + 2] = c * up * Math.cos(a) } j = end }
  }
  for (let k = 0; k < LAND; k++) dots[4 * (N + k) + 3] = step * (.135 + .26 * (data[i + (k >> 1)] >> (k & 1) * 4 & 15) / 15) / UNIT * up;
}
let lon = rad(calm ? -88 : -34), tilt = LAT, spin = calm ? 0 : 1.1, age = calm ? 9 : 0;   // it arrives with a spin and settles over the Americas
const turn = () => { const a = Math.sin(lon), b = Math.cos(lon), c = Math.sin(tilt), d = Math.cos(tilt), e = Math.sin(LEAN), f = Math.cos(LEAN); return [b * f - a * c * e, -b * e - a * c * f, a * d, d * e, d * f, c, -a * f - b * c * e, a * e - b * c * f, b * d] };
const dusk = () => { const u = clamp(age / DUSK), e = u * u * (3 - 2 * u), a = (e - .5) * Math.PI; return [Math.cos(a) * Math.cos(LEAN), -Math.cos(a) * Math.sin(LEAN), Math.sin(a), .3 * e] };   // the lights come on from the east, along the globe's own axis

// ---- where everything is, in screen pixels ----
let indexes = [], greeting = '';                                               // what the small lines say: [name, % move today] twice, and a few words above
let canvas = $('#sky'), W = 0, H = 0, wide = 0, high = 0, dpr = 1, reach = 0, small = [0, 0]; const ball = {x: 0, y: 0, r: 0}, box = {x: 0, y: 0, w: 1, h: 1}, cut = document.createElement('canvas'), pen = cut.getContext('2d', {willReadFrequently: true});
let ring = {x: 0, y: 0, h: 0, r: 0}, M = 0, cell = 1, seats = new Float32Array(0), own = seats, line = new Int32Array(0);   // the words are M seats: x, y, how far a dot must reach to fill its share of the letters (0: it stays a loose dot), its size when loose; a random number each; and all of them in order
function measure() {
  const head = 84, foot = high < 460 ? 12 : 32, r = Math.max(40, Math.min(wide * .46, (high - head - foot) / 2)), y = Math.max(head + r, Math.min(high / 2, high - foot - r));
  ball.x = W / 2; ball.y = y * dpr; ball.r = r * dpr; Object.assign($('#globe').style, {left: wide / 2 - r + 'px', top: y - r + 'px', width: 2 * r + 'px', height: 2 * r + 'px'});
  high < 460 ? letters(66, 34) : letters(84, 84);                              // room for the search bar above and the small print below
}
const spell = text => { let x = 0; const all = [...text].map((c, i, a) => { const [step, l, r, d] = TYPE.signs[c], at = x; x += step + (TYPE.kern[c + a[i + 1]] || 0); return {d, at, l: at + l, r: at + r} }); return {all, l: all[0].l, r: all[all.length - 1].r} };
function letters(head, foot) {   // cut the words and the index line out exactly, on a hidden canvas, then share them out between the dots
  const {cap, lead, smallCap} = TYPE, room = high - head - foot, lines = indexes.map(([n, d]) => spell(n + '  ' + move(d, 2))), hello = spell(greeting), long = Math.max(lines.reduce((a, t) => a + t.r - t.l, 0), hello.r - hello.l);   // `long`: the longer of the two small lines
  const size = T => Math.min(Math.max(15.5, T * .03), (T - 24) / long * 1000), gap = T => Math.max(30, T * .072), tall = T => (cap + lead) / TYPE.wide * T + 2 * (gap(T) + size(T) * smallCap / 1000);
  let T = Math.max(120, Math.min(wide < 700 ? wide - 48 : wide * .62, 1500)); while (T > 120 && tall(T) > room) T *= .985;
  const k = Math.round(cap * T * dpr / TYPE.wide) / cap, s = Math.round(size(T) * dpr * smallCap / 1000) / smallCap, left = Math.round((W - TYPE.wide * k) / 2);   // whole pixels, so flat edges are perfectly sharp
  const y0 = Math.round((head + Math.max(0, room - tall(T)) / 2) * dpr) + Math.round(smallCap * s), y1 = y0 + Math.round(gap(T) * dpr) + Math.round(cap * k), y2 = y1 + Math.round(lead * k), y3 = y2 + Math.round(gap(T) * dpr) + Math.round(smallCap * s);
  box.x = left - 3; box.y = y0 - Math.ceil(smallCap * s * 1.3); box.w = Math.ceil(TYPE.wide * k) + 6; box.h = y3 + Math.ceil(280 * s) - box.y; cut.width = box.w; cut.height = box.h; reach = Math.max(54, T * .115) * dpr; small = [y0 + Math.ceil(280 * s), y3 - Math.round(smallCap * s) - 2];   // above the first and below the second the letters are small, and so is the gap the pointer makes
  const put = (d, x, y, s) => { pen.setTransform(s, 0, 0, s, x - box.x, y - box.y); pen.fill(new Path2D(d)) };
  pen.fillStyle = '#fff'; TYPE.words.forEach((d, i) => put(d, left, i ? y2 : y1, k)); put(TYPE.o, left, y2, k); const [ox, oy, oh, out] = TYPE.ring; ring = {x: left + ox * k - box.x, y: y2 + oy * k - box.y, h: oh * k + 2, r: out * k};   // the first o: its middle, its half height, how far out its dots go
  for (const g of hello.all) put(g.d, left - hello.l * s + g.at * s, y0, s);
  lines.forEach((t, i) => { const x = i ? left + TYPE.wide * k - t.r * s : left - t.l * s; for (const g of t.all) put(g.d, x + g.at * s, y3, s) });

  const px = pen.getImageData(0, 0, box.w, box.h).data, bw = box.w, bh = box.h; let ink = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 127) ink++;
  cell = Math.sqrt(ink / (clamp(T * 11, 7000, 12000) * .866)); const row = cell * .866, cols = Math.ceil(bw / cell) + 3, cells = cols * (Math.ceil(bh / row) + 2), whose = new Int32Array(bw * bh), sx = new Float64Array(cells), sy = new Float64Array(cells), sw = new Float64Array(cells);
  for (let y = 0, p = 0; y < bh; y++) for (let x = 0; x < bw; x++, p++) {      // a honeycomb over the letters: every pixel of ink belongs to its nearest cell
    const a = px[4 * p + 3]; if (!a) continue; let near = 1e9, best = 0; const r0 = Math.floor(y / row);
    for (let r = r0; r < r0 + 2; r++) { const half = (r & 1) * .5, c = Math.round(x / cell - half), dx = (c + half) * cell - x, dy = r * row - y, d = dx * dx + dy * dy; if (d < near) { near = d; best = r * cols + c + 1 } }
    whose[p] = best + 1; sx[best] += a * x; sy[best] += a * y; sw[best] += a;
  }
  const far = new Float64Array(cells); for (let c = 0; c < cells; c++) if (sw[c]) { sx[c] /= sw[c]; sy[c] /= sw[c] }
  for (let y = 0, p = 0; y < bh; y++) for (let x = 0; x < bw; x++, p++) { const c = whose[p] - 1; if (c >= 0) { const d = (x - sx[c]) ** 2 + (y - sy[c]) ** 2; if (d > far[c]) far[c] = d } }
  let s7 = 7; const dice = () => (s7 = s7 * 16807 % 2147483647) / 2147483647, all = [], luck = [];                   // the same dice every time, so the words always look the same
  for (let c = 0; c < cells; c++) if (sw[c]) {
    const size = cell * Math.sqrt(Math.min(1, sw[c] / (255 * cell * row))), x = sx[c] - ring.x, y = sy[c] - ring.y, inO = Math.hypot(x, y) < ring.h;
    for (let more = inO && dice() < .35 ? 2 : 1; more--;) {   // the first o is a ring of loose dots, each pushed out from the middle, the bigger the further; and there are a few more of them
      const u = dice(), a = x + (more ? dice() - .5 : 0) * cell, b = y + (more ? dice() - .5 : 0) * cell, g = ring.r * (.35 + .53 * u * u), d = Math.hypot(a, b) || .01, push = inO ? Math.sqrt(g * g + d * d * (1 - g * g / ring.r / ring.r)) / d : 1;
      all.push(box.x + ring.x + a * push + .5, box.y + ring.y + b * push + .5, inO ? 0 : Math.sqrt(far[c]) + 1.5, size * (.3 + .32 * u * u)); luck.push(u);
    }
  }
  M = luck.length; seats = Float32Array.from(all); own = Float32Array.from(luck);
  pen.setTransform(1, 0, 0, 1, 0, 0); pen.clearRect(ring.x - ring.h, ring.y - ring.h, 2 * ring.h, 2 * ring.h); line = inOrder(M, seats, 4, box.w * .05);
}

// ---- who goes where: every light we can see heads for the words; the first to reach each seat stays there ----
let go = new Float32Array(0), push = go, pace = go, aim = new Uint16Array(0), tap = [0, 0, 0];               // for each seat, the light that takes it, and how far and how fast the pointer has pushed it; for each light, where it is heading; where the finger was
function inOrder(n, at, step, blur) {   // dots at (x, y): cut into upright slices with the same number in each, and in every slice from top to bottom. The globe and the words are paired up this way, so nobody has to cross the crowd; the slices are blurred, so they never show
  const all = new Int32Array(n), out = new Int32Array(n), xs = new Float32Array(n), ys = new Float32Array(n), count = new Int32Array(4097), slices = 90; for (let i = 0; i < n; i++) { all[i] = i; xs[i] = at[i * step] + (Math.random() - .5) * blur; ys[i] = at[i * step + 1] }
  const sort = (from, to, v) => { let lo = 1e9, hi = -1e9; for (let i = from; i < to; i++) { const a = v[all[i]]; if (a < lo) lo = a; if (a > hi) hi = a } const f = 4095 / (hi - lo || 1); count.fill(0); for (let i = from; i < to; i++) count[((v[all[i]] - lo) * f | 0) + 1]++; for (let i = 1; i < 4097; i++) count[i] += count[i - 1]; for (let i = from; i < to; i++) out[from + count[(v[all[i]] - lo) * f | 0]++] = all[i]; all.set(out.subarray(from, to), from) };
  sort(0, n, xs); for (let s = 0; s < slices; s++) sort(Math.round(s * n / slices), Math.round((s + 1) * n / slices), ys); return all;
}
function choose(x, y) {   // the ripple starts at the finger
  const m = turn(), seen = new Int32Array(N), at = new Float32Array(2 * N); let V = 0;
  for (let k = 0, q = 0; k < N; k++, q += 4) { const a = dots[q] / 32767, b = dots[q + 1] / 32767, c = dots[q + 2] / 32767, z = m[2] * a + m[5] * b + m[8] * c; if (z < .28) continue; const s = EYE / (EYE - z); at[2 * V] = (m[0] * a + m[3] * b + m[6] * c) * s; at[2 * V + 1] = -(m[1] * a + m[4] * b + m[7] * c) * s; seen[V++] = k }
  const from = inOrder(V, at, 2, .1); aim = new Uint16Array(2 * N).fill(65535); go = new Float32Array(8 * M); push = new Float32Array(2 * M); pace = new Float32Array(2 * M); tap = [x, y, SWEEP / (Math.hypot(x - ball.x, y - ball.y) + ball.r)];
  for (let i = 0; i < V; i++) { const k = 2 * seen[from[i]], j = 4 * line[Math.floor(i * M / V)]; aim[k] = seats[j] / W * 65534; aim[k + 1] = seats[j + 1] / H * 65534 }
  for (let i = 0; i < M; i++) { const j = 4 * line[i], q = 2 * j, k = V ? 4 * seen[from[Math.floor(i * V / M)]] : 0; for (let n = 0; n < 3; n++) go[q + n] = V ? dots[k + n] / 32767 : 0; for (let n = 0; n < 4; n++) go[q + 4 + n] = seats[j + n] }
  show.fill('aim', aim); show.fill('go', go); show.fill('push', push);
}

// ---- the pointer: the letters break into dots around it, and close again behind it ----
const mouse = {x: 0, y: 0, on: false};
function part(dt) {
  let busy = false;
  for (let k = 0; k < M; k++) {
    let tx = 0, ty = 0; if (mouse.on) { const x = go[8 * k + 4] - mouse.x, y = go[8 * k + 5] - mouse.y, q = Math.hypot(x, y) || .01, R = go[8 * k + 5] < small[0] || go[8 * k + 5] > small[1] ? reach * .45 : reach; if (q < R) { const gap = R * (.35 + .53 * own[k] ** 2), to = Math.sqrt(gap * gap + q * q * (1 - gap * gap / R / R)); tx = x / q * (to - q); ty = y / q * (to - q) } }
    const a = 2 * k, b = a + 1; if (!tx && !ty && !push[a] && !push[b]) continue;
    pace[a] += ((tx - push[a]) * 130 - pace[a] * 15) * dt; pace[b] += ((ty - push[b]) * 130 - pace[b] * 15) * dt; push[a] += pace[a] * dt; push[b] += pace[b] * dt;
    if (!tx && !ty && Math.hypot(push[a], push[b]) < .06 && Math.hypot(pace[a], pace[b]) < 2) push[a] = push[b] = pace[a] = pace[b] = 0; else if (Math.hypot(tx - push[a], ty - push[b]) > .05 || Math.hypot(pace[a], pace[b]) > 1) busy = true;
  }
  show.fill('push', push, true); return busy;
}

// ---- drawing: the graphics card moves every dot; without one, a simpler globe on a plain canvas ----
const f1 = v => v.toFixed(5), SHARED = `precision highp float; uniform vec4 ball, dusk; uniform vec3 tap; uniform vec2 scr, mid; uniform float since, cell; uniform mat3 turn; const vec3 MOON = vec3(-.58, .69, .43);
float ripple(vec2 at) { return since < 0. ? 9. : length(at - tap.xy) * tap.z - since; }   // seconds until the ripple from the finger gets here
float facing(vec3 p) { return dot(p, normalize(vec3(0., 0., ball.w) - p)); }
float awake(vec3 p) { return dot(p, dusk.xyz) + dusk.w; }
`, FLYING = SHARED + `
float dice(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
vec2 onto(vec3 p) { return ball.xy + p.xy * vec2(1., -1.) * ball.w / (ball.w - p.z) * ball.z; }   // where a spot on the globe is on the screen
float way(float left) { float t = pow(clamp(-left / ${f1(FLIGHT)}, 0., 1.), .78); return t < .5 ? 4. * t * t * t : 1. - 4. * (1. - t) * (1. - t) * (1. - t); }   // how far along its flight a dot is, 0 to 1
vec2 fly(vec2 a, vec2 b, float e) { if (e >= 1.) return b; float c = .14 * sin(3.14159 * e); vec2 q = mix(a, b, e) - mid; return mid + vec2(q.x * cos(c) - q.y * sin(c), q.x * sin(c) + q.y * cos(c)); }
vec4 spotted(vec2 at) { return vec4(at.x / scr.x * 2. - 1., 1. - at.y / scr.y * 2., 0., 1.); }
`;
// the dark body of the globe: a fine line of moonlight along its edge, with the faintest glow just outside it, sets it off from the black page
const BALL = [SHARED + `attribute vec2 corner; void main() { vec2 p = (ball.xy + corner * ball.z * ${f1(LIMB * 1.07)}) / scr; gl_Position = vec4(p.x * 2. - 1., 1. - p.y * 2., 0., 1.); }`, SHARED + `void main() {
  vec2 at = vec2(gl_FragCoord.x, scr.y - gl_FragCoord.y), o = (at - ball.xy) / ball.z * vec2(1., -1.); float R = ball.z * ${f1(LIMB)}, d = length(at - ball.xy) / R, inside = clamp((1. - d) * R + .5, 0., 1.);
  vec3 ray = vec3(o, -ball.w); float a = dot(ray, ray), b = ball.w * ball.w; vec3 p = vec3(0., 0., ball.w) + ray * (b - sqrt(max(b * b - a * (b - 1.), 0.))) / a;   // the spot on the globe behind this pixel
  if (d > 1.) p = vec3(normalize(o) * ${f1(Math.sqrt(1 - 1 / EYE / EYE))}, ${f1(1 / EYE)});
  float lit = smoothstep(-.75, .95, dot(p, MOON)), edge = 1. - max(facing(p), 0.), sea = .022 + .05 * lit * lit, away = max(d - 1., 0.), deep = max(1. - d, 0.) * R, line = max(1.3, R * .0042), rim = (.2 + .6 * lit) * exp(-deep / line) + (.03 + .08 * lit) * pow(edge, 7.) + .035 * lit * pow(edge, 2.), haze = (.03 + .1 * lit) * exp(-130. * away) * (1. - smoothstep(.01, .05, away));
  float v = mix(haze, sea + rim, inside) * smoothstep(0., .3, awake(p)) * smoothstep(-.16, 0., ripple(at));
  gl_FragColor = vec4(vec3(v + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255. * min(1., v * 255.)), 1.);   // a trace of grain, so the dark tones never show steps
}`];
// what shines on it. kind 0: the lights, which fly off to the words, 1: the glow of the biggest, 2: the land
const SPOTS = [FLYING + `attribute vec4 spot; attribute vec2 aim; uniform vec4 lens; uniform float kind, spark; varying vec2 at, look; varying vec3 squash;
void main() {
  vec3 p = turn * spot.xyz; vec2 home = onto(p), g = home - ball.xy; float face = facing(p), own = dice(spot.xyz), left = ripple(home) + ${f1(STRAY)} * own, e = kind < .5 && aim.x < 1. ? way(left) : 0.;
  float r = face > 0. ? spot.w * ${f1(UNIT)} * ball.w / (ball.w - p.z) * ball.z : 0., lum = kind < 1.5 ? smoothstep(.09, .42, face) : .27 * (.55 + .75 * max(dot(p, MOON), 0.)) * smoothstep(.06, .36, face);   // everything fades out just before the edge, so the outline stays clean
  r *= smoothstep(.1, .3, awake(p) - .15 * own) * (1. + .7 * lens.z * smoothstep(1., 0., length(home - lens.xy) / lens.w)); if (kind < 1.5) r *= 1.18; if (kind == 1.) { r *= 9.; lum *= .06; }
  if (kind > .5 || aim.x >= 1.) r *= smoothstep(-.08, 0., left);
  else if (since >= 0.) { r = mix(r, spark * (.55 + .9 * own * own), smoothstep(0., .14, e)) * (1. - smoothstep(.86, 1., e)); lum = mix(lum, 1., smoothstep(0., .1, e)); }
  at = e > 0. ? fly(home, aim * scr + (vec2(dice(spot.yzx), dice(spot.zxy)) - .5) * cell, e) : home; squash = vec3(normalize(g + 1e-4), mix(max(face, .1), 1., smoothstep(0., .2, e)));
  look = vec2(r, lum); gl_Position = r < .05 || lum < .004 ? vec4(9., 9., 9., 1.) : spotted(at); gl_PointSize = 2. * r + 3.;
}`, SHARED + `uniform float kind; varying vec2 at, look; varying vec3 squash;
void main() {
  vec2 o = vec2(gl_FragCoord.x, scr.y - gl_FragCoord.y) - at; float a = dot(o, squash.xy), r = look.x, ink; vec2 q = vec2(a / squash.z, length(o - a * squash.xy)); float f = length(q), g = length(vec2(q.x / squash.z, q.y)) / max(f, .001);   // dots near the edge of the globe are seen at a slant
  if (kind == 1.) { ink = max(0., 1. - f / r); ink *= ink * ink; } else ink = pow(clamp((r - f) / max(g, 1.) + .5, 0., 1.) * min(1., 4. * r * r * squash.z), .6);
  gl_FragColor = vec4(vec3(ink * look.y), 1.);
}`];
// the dots that stay: loose and round on the way, then trimmed to the letter's edge, except in the o
const WORDS = [FLYING + `attribute vec4 from, seat; attribute vec2 push; varying vec2 at; varying vec4 piece;
void main() {
  vec2 home = onto(turn * from.xyz); float e = way(ripple(home) + ${f1(STRAY)} * dice(from.xyz)), full = seat.z > 0. ? smoothstep(.93, 1., e) * (1. - smoothstep(0., 1.5, length(push) / cell)) : 0., r = mix(seat.w * smoothstep(0., .3, e), seat.z, full);
  at = fly(home, seat.xy, e) + push; piece = vec4(seat.xy, full, r); gl_Position = r < .1 ? vec4(9., 9., 9., 1.) : spotted(at); gl_PointSize = 2. * r + 3.;
}`, SHARED + `uniform sampler2D cut; uniform vec4 box; varying vec2 at; varying vec4 piece;
void main() {
  vec2 o = vec2(gl_FragCoord.x, scr.y - gl_FragCoord.y) - at; float ink = clamp(piece.w - length(o) + .5, 0., 1.) * min(1., 4. * piece.w * piece.w);
  if (piece.z > 0.) ink *= clamp((texture2D(cut, (piece.xy + o * piece.z - box.xy) / box.zw).a - .5) / piece.z + .5, 0., 1.);
  gl_FragColor = vec4(vec3(ink), 1.);
}`];
function card() {
  const gl = canvas.getContext('webgl', {antialias: false, alpha: false}); if (!gl) return null; const most = gl.getExtension('EXT_blend_minmax');
  const program = ([vertex, fragment], names) => {
    const prog = gl.createProgram(), u = {}; for (const [kind, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) { const s = gl.createShader(kind); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(prog, s) }
    names.forEach((n, i) => gl.bindAttribLocation(prog, i, n)); gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    for (let i = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i--;) { const n = gl.getActiveUniform(prog, i).name; u[n] = gl.getUniformLocation(prog, n) } return {prog, u};
  };
  const body = program(BALL, ['corner']), spots = program(SPOTS, ['spot', 'aim']), words = program(WORDS, ['from', 'seat', 'push']); if (!body || !spots || !words) return null;
  const store = {}, bind = n => gl.bindBuffer(gl.ARRAY_BUFFER, store[n] ||= gl.createBuffer());
  const feed = (...all) => { for (let i = 0; i < 3; i++) { if (!all[i]) { gl.disableVertexAttribArray(i); gl.vertexAttrib4f(i, 1, 1, 0, 0); continue } const [n, size, type, stride, o] = all[i]; bind(n); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, type, type !== gl.FLOAT, stride, o) } };
  const use = ({prog, u}) => {
    gl.useProgram(prog); gl.uniform4f(u.ball, ball.x, ball.y, ball.r / LIMB, EYE); gl.uniform4fv(u.dusk, dusk()); gl.uniform3fv(u.tap, tap); gl.uniform2f(u.scr, W, H); gl.uniform2f(u.mid, W / 2, box.y + box.h / 2); gl.uniform1f(u.since, since); gl.uniform1f(u.cell, cell); gl.uniformMatrix3fv(u.turn, false, turn());
    if (u.lens) { gl.uniform4f(u.lens, lens.x, lens.y, lens.on, ball.r * .3); gl.uniform1f(u.spark, .62 * Math.max(1, dpr * .8)) } if (u.box) gl.uniform4f(u.box, box.x, box.y, box.w, box.h); return u;
  };
  bind('quad'); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.clearColor(0, 0, 0, 1);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  return {
    fill(n, data, again) { bind(n); again ? gl.bufferSubData(gl.ARRAY_BUFFER, 0, data) : gl.bufferData(gl.ARRAY_BUFFER, data, n === 'push' ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW) },
    letters() { gl.texImage2D(gl.TEXTURE_2D, 0, gl.ALPHA, gl.ALPHA, gl.UNSIGNED_BYTE, cut) },
    draw() {
      gl.viewport(0, 0, W, H); gl.clear(gl.COLOR_BUFFER_BIT); gl.blendEquation(gl.FUNC_ADD);
      if (since < DONE) {
        if (since < SWEEP + .16) { use(body); feed(['quad', 2, gl.FLOAT, 0, 0]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4) }
        const u = use(spots); feed(['dots', 4, gl.SHORT, 0, 0], since < 0 ? null : ['aim', 2, gl.UNSIGNED_SHORT, 0, 0]); for (const [kind, first, count] of [[2, N, LAND], [1, 0, GLOBE.stocks], [0, 0, N]]) if (!kind || since < SWEEP + STRAY + .1) { gl.uniform1f(u.kind, kind); gl.drawArrays(gl.POINTS, first, count) }
      }
      if (since < 0) return; use(words); if (most) gl.blendEquation(most.MAX_EXT);   // where dots overlap the brighter one counts, so edges never build up
      feed(['go', 4, gl.FLOAT, 32, 0], ['go', 4, gl.FLOAT, 32, 16], ['push', 2, gl.FLOAT, 0, 0]); gl.drawArrays(gl.POINTS, 0, M);
    },
  };
}
function plain() {
  const g = canvas.getContext('2d');
  return {fill() {}, letters() {}, draw() {
    g.clearRect(0, 0, W, H); const gone = clamp(since / .5), m = turn(), scale = ball.r / LIMB, there = (1 - gone) * clamp(age / DUSK); g.fillStyle = g.strokeStyle = '#fff';
    if (gone) { g.globalAlpha = gone; g.drawImage(cut, box.x, box.y); g.beginPath(); for (let q = 0; q < 4 * M; q += 4) if (!seats[q + 2]) { g.moveTo(seats[q] + seats[q + 3], seats[q + 1]); g.arc(seats[q], seats[q + 1], seats[q + 3], 0, 6.283) } g.fill(); g.globalAlpha = 1 } if (gone >= 1) return;
    g.globalAlpha = there * .35; g.lineWidth = dpr; g.beginPath(); g.arc(ball.x, ball.y, ball.r, 0, 6.283); g.stroke();
    for (const [first, last, step, light, big] of [[N, N + LAND, 4, .2, 2], [0, GLOBE.stocks, 1, 1, 1.18], [GLOBE.stocks, N, 3, 1, 1.9]]) {   // fewer dots than on a graphics card, so they are a little bigger
      g.globalAlpha = there * light; g.beginPath();
      for (let k = first; k < last; k += step) { const q = 4 * k, a = dots[q] / 32767, b = dots[q + 1] / 32767, c = dots[q + 2] / 32767, z = m[2] * a + m[5] * b + m[8] * c; if (z < .34) continue; const s = EYE / (EYE - z) * scale, r = dots[q + 3] / 32767 * UNIT * s * big; g.rect(ball.x + (m[0] * a + m[3] * b + m[6] * c) * s - r, ball.y - (m[1] * a + m[4] * b + m[7] * c) * s - r, 2 * r, 2 * r) }
      g.fill();
    } g.globalAlpha = 1;
  }};
}
let show = null;
function begin() {
  show = card(); if (!show) { const fresh = canvas.cloneNode(); canvas.replaceWith(fresh); canvas = fresh; show = plain(); return }   // a canvas that tried one way can't be used the other way
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); show = {fill() {}, letters() {}, draw() {}} }, {once: true}); canvas.addEventListener('webglcontextrestored', () => { begin(); show.letters(); show.fill('aim', aim); show.fill('go', go); show.fill('push', push); show.draw() }, {once: true});
  show.fill('dots', dots);
}

// ---- running: turning, then flying, then still except around the pointer ----
const lens = {x: 0, y: 0, on: 0, to: 0, tx: 0, ty: 0};                                // the dots under the cursor swell a little
let since = -1, flying = false, was = 0, running = false, grab = null, here = false, news = false;   // since: seconds since the tap, below 0 before it. here: is the opening showing? news: the small lines changed in mid-flight
function frame(now) {
  if (!here) { running = false; return }
  const dt = clamp((now - was) / 1000, 0, .034); was = now; let busy = !calm;
  if (since < DONE) {
    if (since < 0) age += dt; if (!grab?.moved && !calm) { spin += (SPEED - spin) * (1 - Math.exp(-dt / .9)); lon -= spin * dt; tilt += (LAT - tilt) * (1 - Math.exp(-dt / 1.2)) }
    lens.on += (lens.to - lens.on) * (1 - Math.exp(-dt / .16)); lens.x += (lens.tx - lens.x) * (1 - Math.exp(-dt / .07)); lens.y += (lens.ty - lens.y) * (1 - Math.exp(-dt / .07));
    if (flying) { since += dt; if (since > DONE * .8) document.body.classList.add('formed'); if (since >= DONE) { since = DONE; flying = false; age = 9; if (news) { news = false; again() } } }
  } else busy = part(dt);
  show.draw(); if (busy) requestAnimationFrame(frame); else running = false;
}
const wake = () => { if (!running) { running = true; requestAnimationFrame(t => { was = t; frame(t) }) } };
function open(x, y) { if (since >= 0) return; choose(x, y); grab = null; lens.to = 0; document.body.classList.add('opened'); since = calm ? DONE : 0; flying = !calm; if (calm) document.body.classList.add('formed'); wake() }

const globe = $('#globe'); let dismiss = false;
globe.onpointerdown = e => { dismiss = $('#pages').classList.contains('open') || !$('#hits').hidden; grab = {x: e.clientX, y: e.clientY, moved: false}; globe.setPointerCapture(e.pointerId) };   // if a list is open, this tap only closes it
globe.onpointerleave = () => { lens.to = 0 };
globe.onpointermove = e => {   // a real globe can be spun
  if (e.pointerType === 'mouse' && !calm) { lens.tx = e.clientX * dpr; lens.ty = e.clientY * dpr; if (!lens.to && lens.on < .05) { lens.x = lens.tx; lens.y = lens.ty } lens.to = 1 }
  if (!grab) return; const x = e.clientX, y = e.clientY; if (!grab.moved && Math.hypot(x - grab.x, y - grab.y) < (e.pointerType === 'mouse' ? 5 : 10)) return;
  if (!grab.moved) { grab = {x, y, t: e.timeStamp, moved: true}; globe.style.cursor = 'grabbing'; return } const by = (x - grab.x) * dpr / ball.r, dt = Math.max(.008, (e.timeStamp - grab.t) / 1000); lon -= by; tilt = clamp(tilt + (y - grab.y) * dpr / ball.r, -1.2, 1.2); spin = clamp(spin * .7 + by / dt * .3, -4, 4); grab = {x, y, t: e.timeStamp, moved: true}; if (calm) { spin = 0; wake() }
};
globe.onpointerup = globe.onpointercancel = e => { if (grab?.moved) dismiss = true; if (e.timeStamp - grab?.t > 80) spin = 0; grab = null; globe.style.cursor = '' };
globe.onclick = e => { if (dismiss) return void (dismiss = false); const key = !e.detail; open(key ? ball.x : e.clientX * dpr, key ? ball.y : e.clientY * dpr) };
addEventListener('keydown', e => { if (!e.defaultPrevented && here && since < 0 && document.activeElement === document.body && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(ball.x, ball.y) } });

const touch = (e, on) => { if (calm || !here || since < DONE) return; mouse.x = e.clientX * dpr; mouse.y = e.clientY * dpr; mouse.on = on; wake() }, onWords = e => !e.target.closest?.('header,dialog,#note a');
addEventListener('pointermove', e => touch(e, onWords(e))); addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') touch(e, onWords(e)) });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { if (e.pointerType !== 'mouse') touch(e, false) }); document.documentElement.addEventListener('pointerleave', e => touch(e, false));

let size = [0, 0, 0, 0];
const again = () => { measure(); show.letters(); if (since >= 0) { since = DONE; flying = false; document.body.classList.add('opened', 'formed'); choose(ball.x, ball.y) } show.draw(); wake() };   // set everything out afresh
const resize = () => { [W, H, wide, high] = size; canvas.width = W; canvas.height = H; dpr = W / wide; again() };
const fit = (...now) => { if (!now[0] || !now[1] || now.every((v, i) => v === size[i])) return; size = now; if (here) resize() };
const watch = new ResizeObserver(([e]) => { const b = e.devicePixelContentBoxSize?.[0], {width, height} = e.contentRect, w = width * devicePixelRatio, h = height * devicePixelRatio; b && Math.abs(b.inlineSize - w) < 2 && Math.abs(b.blockSize - h) < 2 ? fit(b.inlineSize, b.blockSize, width, height) : fit(Math.round(w), Math.round(h), width, height) });   // the exact number of screen pixels, so nothing is ever stretched

// ---- what app.js can ask for ----
let ready = null;
const get = async (url, how) => { const r = await fetch(url); if (!r.ok) throw Error(url + ': ' + r.status); return r[how]() };
self.opening = {
  async show(globe) {   // with the globe when the site is opened; later, or if the globe can't be loaded, just the words
    here = true;
    ready ??= Promise.all([get('type.json', 'json'), globe ? get('globe.bin', 'arrayBuffer').catch(() => null) : null]).then(([type, data]) => {
      TYPE = type; if (data) unpack(new Uint8Array(data)); else since = DONE;
      begin(); try { watch.observe(canvas, {box: 'device-pixel-content-box'}) } catch { watch.observe(canvas) }
    });
    await ready; if (here && size[0]) { if (size[0] !== W || size[1] !== H) resize(); else { show.draw(); wake() } }
  },
  hide() { here = mouse.on = false; if (show && since < DONE) { since = DONE; flying = false; age = 9; W = 0 } },   // W = 0: set it all out again on the way back
  tell(what, words = greeting) {   // the lines on screen are made of dots; #today is for screen readers
    const old = JSON.stringify([indexes, greeting]); indexes = what; greeting = words; $('#today').textContent = greeting + (/[.?!]$/.test(greeting) ? ' ' : '. ') + indexes.map(([n, d]) => n + ' ' + move(d, 2)).join(', ');
    if (!W || old === JSON.stringify([indexes, greeting])) return; if (!here) W = 0; else if (flying) news = true; else again();
  },
  // the rest is only for checking it
  DONE, ball, box, cut, mouse, lens, get N() { return N }, get LAND() { return LAND }, get dots() { return dots }, get M() { return M }, get cell() { return cell }, get go() { return go }, get push() { return push }, get aim() { return aim }, get seats() { return seats }, get ring() { return ring }, get small() { return small }, get age() { return age }, get since() { return since }, get lon() { return lon }, get tilt() { return tilt }, get spin() { return spin }, moving: () => running, redraw: () => show.draw(),
  freeze: (a, s, old = 9) => { frame = () => {}; running = true; lon = a; spin = 0; tilt = LAT; age = old; if (s >= 0 && since < 0) choose(ball.x, ball.y); since = s; show.draw() },
};
}
