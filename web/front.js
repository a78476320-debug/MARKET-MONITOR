'use strict';
// The front page: a corner of the Earth at night with North America on it, and beside it the words Market Portal, a greeting above them and the two indexes below.
// All of it is made of dots. The globe keeps still, and so do the letters until the pointer parts them; only the dots of the o are always afloat.
// app.js starts it, and hears nothing more from it: frontPage.show() and hide() as people come and go, tell(indexes, greeting) when there is something new to say.
{
const $ = s => document.querySelector(s), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (t, a = 0, b = 1) => t < a ? a : t > b ? b : t, rad = d => d * Math.PI / 180;
const move = (d, n) => { const s = Math.abs(d).toFixed(n); return (+s ? d > 0 ? '+' : '−' : '') + s + '%' };   // a move that rounds to nothing has no sign
const gold = d => { const s = move(d, 2)[0], v = s === '+' ? '--up' : s === '−' ? '--down' : '--quiet'; return getComputedStyle(document.documentElement).getPropertyValue(v).trim() };

// ---- the globe: the lights of North America as satellites see them, and under them the land in rows of faint dots ----
// globe.bin holds only the part that shows. Its lights come in two lots, those that also glow and the rest, each from south to north: a light is its step east in
// 1/28800 of a turn and a byte for its size (5 bits) and place in the strip (3). The land is a lattice of dots, stored as run lengths of sea and land, then half a
// byte of brightness for each dot, from the height of the ground.
const GLOBE = {glow: 1510, lights: 62969, land: 33176, step: .0045}, UNIT = .004, EYE = 4, LIMB = EYE / Math.sqrt(EYE * EYE - 1);   // we stand EYE radii from its middle
const LEFT = .165, BELOW = .125;                                                // how much of the globe shows to the left of its middle and below it, in radii. The file has a little more
const TURN = ((lat, lon, x, y, lean) => {                                       // how the Earth is turned: this place sits at (x, y) from the middle of the globe, with north `lean` left of up. Where each axis of the Earth ends up
  const [a, b, c, d, e, f] = [Math.sin(lat), Math.cos(lat), Math.sin(lon), Math.cos(lon), Math.sin(lean), Math.cos(lean)], s = Math.hypot(x, y), co = Math.sqrt(1 - s * s), u = -y / s, v = x / s;
  return [[d, -a * c, b * c], [0, b, a], [-c, -a * d, b * d]].flatMap(([east, north, out]) => { const p = east * f - north * e, q = east * e + north * f, k = (u * p + v * q) * (1 - co); return [p * co + v * out * s + u * k, q * co - u * out * s + v * k, out * co + (u * q - v * p) * s] });
})(rad(43), rad(-99), .33, .365, rad(6));
let dots = new Int16Array(0);                                                   // for each light, then for each dot of land: where it is on the globe (3) and its size
function unpack(data) {
  const {lights, land, step} = GLOBE, up = 32767, turn = 2 * Math.PI, sizes = Int16Array.from({length: 32}, (_, i) => .00011 * (.00105 / .00011) ** (i / 31) / UNIT * up); let i = 0, q = 0; dots = new Int16Array(4 * (lights + land));
  const num = () => { let b = data[i++], v = b & 127; if (b > 127) { b = data[i++]; v += (b & 127) << 7; if (b > 127) v += data[i++] << 14 } return v };
  for (let s = 0; s < 3600; s++) {   // 1800 strips of the lights that glow, then 1800 of the others
    const lat = n => (s % 1800 + n) / 1800 * Math.PI - Math.PI / 2, around = turn / Math.max(1, Math.round(28800 * Math.cos(lat(.5)))), last = q + 4 * num();
    for (let east = 0; q < last; q += 4) { east += num(); const b = data[i++], y = lat(((b >> 5) + .5) / 8), c = Math.cos(y) * up, a = east * around; dots[q] = c * Math.sin(a); dots[q + 1] = Math.sin(y) * up; dots[q + 2] = c * Math.cos(a); dots[q + 3] = sizes[b & 31] }
  }
  for (let row = 0, rows = Math.round(Math.PI / (step * .93)); row < rows; row++) {
    const lat = (row + .5) * Math.PI / rows - Math.PI / 2, y = Math.sin(lat) * up, c = Math.cos(lat), n = Math.max(1, Math.round(turn * c / (step * 1.075))), next = turn / n, lon = row % 2 * .5 * next - Math.PI;
    for (let j = 0, on = false; j < n; on = !on) { const end = j + num(); if (on) for (; j < end; j++, q += 4) { const a = lon + j * next; dots[q] = c * up * Math.sin(a); dots[q + 1] = y; dots[q + 2] = c * up * Math.cos(a) } j = end }
  }
  for (let k = 0; k < land; k++) dots[4 * (lights + k) + 3] = step * (.135 + .26 * (data[i + (k >> 1)] >> (k & 1) * 4 & 15) / 15) / UNIT * up;
}

// ---- where everything goes ----
let earth = $('#earth'), sheet = $('#words'), TYPE, indexes = [], greeting = '';   // the two canvases; the letter shapes; and what the small lines say: [name, % move today] twice, and a few words above
let W = 0, H = 0, wide = 0, high = 0, dpr = 1, reach = 0, small = [0, 0];       // the window in screen pixels and in CSS pixels. The rest is all in screen pixels
const ball = {x: 0, y: 0, r: 0, top: 0}, box = {x: 0, y: 0, w: 1, h: 1}, cut = document.createElement('canvas'), pen = cut.getContext('2d', {willReadFrequently: true});   // the globe, in its own canvas, which starts at `top`; the words, and their exact shapes
let ring = {x: 0, y: 0, h: 0, r: 0, sway: 0}, M = 0, cell = 1, seats = new Float32Array(0), luck = seats, push = seats, pace = seats, shift = seats, loose = [];
// the words are M dots: x, y, how far one must reach to fill its share of the letters (0: it is loose), its size when loose, its colour (3) and a spare; four random numbers each; how far and how fast the pointer has pushed them; where that leaves them; and which ones are loose
const spell = text => { let x = 0; const all = [...text].map((c, i, a) => { const [step, l, r, d] = TYPE.signs[c], at = x; x += step + (TYPE.kern[c + a[i + 1]] || 0); return {d, at, l: at + l, r: at + r} }); return {all, l: all[0].l, r: all[all.length - 1].r} };
function measure() {
  const {cap, lead, smallCap} = TYPE, lines = indexes.map(([n, d]) => ({...spell(n + '  ' + move(d, 2)), from: n.length, d})), hello = spell(greeting), long = Math.max(lines.reduce((a, t) => a + t.r - t.l, 0), hello.r - hello.l);   // `long`: the longer of the two small lines
  const size = T => Math.min(Math.max(15.5, T * .035), (T - 24) / long * 1000), gap = T => Math.max(30, T * .084), tall = T => (cap + lead) / TYPE.wide * T + 2 * (gap(T) + size(T) * smallCap / 1000);   // T: how wide the words are
  const upright = high > wide * 1.12, short = high < 460, head = short ? 62 : 76, foot = upright ? 56 : short ? 50 : 84, room = high - head - foot; let T, x, y, r, under = 0;   // room for the search bar above and the small print below
  if (upright) {   // the words above, the globe under them
    const edge = wide < 700 ? 24 : wide * .12; T = wide - 2 * edge; const free = room - tall(T), pad = clamp(free * .07, 12, 44);
    x = edge; r = Math.max(40, Math.min(wide * .845, (free - 2 * pad) / (1 + BELOW))); y = head + (free - r * (1 + BELOW)) / 2; under = foot;
  } else {         // the words on the right, the globe as big as fits beside them
    const edge = Math.max(24, wide * .05); T = Math.min(wide * .532, 1290); while (T > 110 && tall(T) > room) T *= .985;
    x = wide - edge - T; y = head + (room - tall(T)) * .4; r = Math.max(40, Math.min((x - clamp(wide * .022, 14, 56)) / (1 + LEFT), (high - head) / (1 + BELOW)));
  }
  document.body.classList.toggle('upright', upright); Object.assign($('#note').style, upright ? {left: '', width: ''} : {left: x + 'px', width: T + 'px'});
  const w = Math.ceil(r * (1 + LEFT) * 1.02 * dpr), h = Math.min(H, Math.ceil((r * (1 + BELOW) * 1.02 + under) * dpr)); ball.r = r * dpr; ball.x = LEFT * ball.r; ball.y = h - (BELOW * r + under) * dpr; ball.top = H - h;
  earth.width = w; earth.height = h; Object.assign(earth.style, {width: w / dpr + 'px', height: h / dpr + 'px'});

  // cut the words and the small lines out exactly, on a hidden canvas, then share them out between the dots
  const k = Math.round(cap * T * dpr / TYPE.wide) / cap, s = Math.round(size(T) * dpr * smallCap / 1000) / smallCap, left = Math.round(x * dpr);   // whole pixels, so flat edges are perfectly sharp
  const y0 = Math.round(y * dpr) + Math.round(smallCap * s), y1 = y0 + Math.round(gap(T) * dpr) + Math.round(cap * k), y2 = y1 + Math.round(lead * k), y3 = y2 + Math.round(gap(T) * dpr) + Math.round(smallCap * s);
  box.x = left - 3; box.y = y0 - Math.ceil(smallCap * s * 1.3); box.w = Math.ceil(TYPE.wide * k) + 6; box.h = y3 + Math.ceil(280 * s) - box.y; cut.width = box.w; cut.height = box.h; reach = Math.max(54, T * .134) * dpr; small = [y0 + Math.ceil(280 * s), y3 - Math.round(smallCap * s) - 2];   // above the first and below the second the letters are small, and so is the gap the pointer makes
  const put = (d, x, y, s, colour = '#fff') => { pen.fillStyle = colour; pen.setTransform(s, 0, 0, s, x - box.x, y - box.y); pen.fill(new Path2D(d)) }, tints = [];
  TYPE.words.forEach((d, i) => put(d, left, i ? y2 : y1, k)); put(TYPE.o, left, y2, k); const [ox, oy, oh, out] = TYPE.ring, sway = .075 * out * k; ring = {x: left + ox * k - box.x, y: y2 + oy * k - box.y, h: oh * k + 2, r: out * k - 1.7 * sway, sway};   // the o: its middle, its half height, how far out its dots sit, and how far they float from there
  for (const g of hello.all) put(g.d, left - hello.l * s + g.at * s, y0, s);
  lines.forEach((t, i) => { const x = i ? left + TYPE.wide * k - t.r * s : left - t.l * s, c = gold(t.d); t.all.forEach((g, j) => put(g.d, x + g.at * s, y3, s, j > t.from ? c : '#fff')); tints.push([x + t.all[t.from + 1].at * s - box.x, x + t.r * s + 2 - box.x, c.match(/\w\w/g).map(v => parseInt(v, 16) / 255)]) });

  const px = pen.getImageData(0, 0, box.w, box.h).data, bw = box.w, bh = box.h; let ink = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 127) ink++;
  cell = Math.sqrt(ink / (clamp(T * 12.5, 7000, 12000) * .866)); const row = cell * .866, cols = Math.ceil(bw / cell) + 3, cells = cols * (Math.ceil(bh / row) + 2), whose = new Int32Array(bw * bh), sx = new Float64Array(cells), sy = new Float64Array(cells), sw = new Float64Array(cells);
  for (let y = 0, p = 0; y < bh; y++) for (let x = 0; x < bw; x++, p++) {      // a honeycomb over the letters: every pixel of ink belongs to its nearest cell
    const a = px[4 * p + 3]; if (!a) continue; let near = 1e9, best = 0; const r0 = Math.floor(y / row);
    for (let r = r0; r < r0 + 2; r++) { const half = (r & 1) * .5, c = Math.round(x / cell - half), dx = (c + half) * cell - x, dy = r * row - y, d = dx * dx + dy * dy; if (d < near) { near = d; best = r * cols + c + 1 } }
    whose[p] = best + 1; sx[best] += a * x; sy[best] += a * y; sw[best] += a;
  }
  const far = new Float64Array(cells); for (let c = 0; c < cells; c++) if (sw[c]) { sx[c] /= sw[c]; sy[c] /= sw[c] }
  for (let y = 0, p = 0; y < bh; y++) for (let x = 0; x < bw; x++, p++) { const c = whose[p] - 1; if (c >= 0) { const d = (x - sx[c]) ** 2 + (y - sy[c]) ** 2; if (d > far[c]) far[c] = d } }
  let s7 = 7; const dice = () => (s7 = s7 * 16807 % 2147483647) / 2147483647, all = [], own = []; loose = [];             // the same dice every time, so the words always look the same
  for (let c = 0; c < cells; c++) if (sw[c]) {
    const size = cell * Math.sqrt(Math.min(1, sw[c] / (255 * cell * row))), x = sx[c] - ring.x, y = sy[c] - ring.y, inO = Math.hypot(x, y) < ring.h, [, , tint] = sy[c] + box.y > small[1] && tints.find(([a, b]) => sx[c] >= a && sx[c] <= b) || [0, 0, [1, 1, 1]];
    for (let more = inO && dice() < .35 ? 2 : 1; more--;) {   // the o is a ring of loose dots, each pushed out from the middle, the bigger the further; and there are a few more of them
      const u = dice(), a = x + (more ? dice() - .5 : 0) * cell, b = y + (more ? dice() - .5 : 0) * cell, g = ring.r * (.35 + .53 * u * u), d = Math.hypot(a, b) || .01, out = inO ? Math.sqrt(g * g + d * d * (1 - g * g / ring.r / ring.r)) / d : 1;
      if (inO) loose.push(own.length / 4); all.push(box.x + ring.x + a * out + .5, box.y + ring.y + b * out + .5, inO ? 0 : Math.sqrt(far[c]) + 1.5, size * (.3 + .32 * u * u), ...tint, 0); own.push(u, dice(), dice(), dice());
    }
  }
  M = own.length / 4; seats = Float32Array.from(all); luck = Float32Array.from(own); push = new Float32Array(2 * M); pace = new Float32Array(2 * M); shift = new Float32Array(2 * M);
  pen.setTransform(1, 0, 0, 1, 0, 0); pen.clearRect(ring.x - ring.h, ring.y - ring.h, 2 * ring.h, 2 * ring.h);
}

// ---- what moves: the dots of the o float, and the letters break into dots around the pointer and close again behind it ----
const mouse = {x: 0, y: 0, on: false}, lens = {x: 0, y: 0, on: 0, to: 0, tx: 0, ty: 0};   // the lens: lights under the cursor swell a little
let clock = 0, parted = false;
function float() {   // each loose dot drifts around its own place, on slow swings of its own that never quite repeat
  for (const k of loose) {
    const a = luck[4 * k + 1], b = luck[4 * k + 2], c = luck[4 * k + 3], far = calm ? 0 : ring.sway * (.45 + .4 * luck[4 * k] ** 2);
    shift[2 * k] = push[2 * k] + far * (Math.sin(clock * (.42 + .36 * a) + 6.28 * b) + .6 * Math.sin(clock * (.23 + .3 * c) + 6.28 * a)); shift[2 * k + 1] = push[2 * k + 1] + far * (Math.sin(clock * (.4 + .36 * b) + 6.28 * c) + .6 * Math.sin(clock * (.25 + .3 * a) + 6.28 * b));
  }
}
function part(dt) {
  if (!mouse.on && !parted) return false; parted = false;
  for (let k = 0; k < M; k++) {
    let tx = 0, ty = 0; if (mouse.on) { const x = seats[8 * k] - mouse.x, y = seats[8 * k + 1] - mouse.y, q = Math.hypot(x, y) || .01, R = seats[8 * k + 1] < small[0] || seats[8 * k + 1] > small[1] ? reach * .45 : reach; if (q < R) { const gap = R * (.35 + .53 * luck[4 * k] ** 2), to = Math.sqrt(gap * gap + q * q * (1 - gap * gap / R / R)); tx = x / q * (to - q); ty = y / q * (to - q) } }
    const a = 2 * k, b = a + 1; if (!tx && !ty && !push[a] && !push[b]) continue; parted = true;
    pace[a] += ((tx - push[a]) * 130 - pace[a] * 15) * dt; pace[b] += ((ty - push[b]) * 130 - pace[b] * 15) * dt; push[a] += pace[a] * dt; push[b] += pace[b] * dt;
    if (!tx && !ty && Math.hypot(push[a], push[b]) < .06 && Math.hypot(pace[a], pace[b]) < 2) push[a] = push[b] = pace[a] = pace[b] = 0; shift[a] = push[a]; shift[b] = push[b];
  }
  return parted;
}
function shine(dt) {
  const {on, x, y} = lens; if (!lens.to && !on) return false; lens.on = !lens.to && on < .004 ? 0 : on + (lens.to - on) * (1 - Math.exp(-dt / .16)); lens.x += (lens.tx - x) * (1 - Math.exp(-dt / .07)); lens.y += (lens.ty - y) * (1 - Math.exp(-dt / .07));
  return Math.abs(lens.on - on) > .0005 || Math.hypot(lens.x - x, lens.y - y) > .05;   // once it rests, so does the globe
}

// ---- drawing with the graphics card ----
const f1 = v => v.toFixed(5), SPACE = `precision highp float; uniform vec4 ball; uniform vec2 scr; const vec3 MOON = vec3(.156, .834, .529);
float facing(vec3 p) { return dot(p, normalize(vec3(0., 0., ball.w) - p)); }
vec4 spotted(vec2 at) { return vec4(at.x / scr.x * 2. - 1., 1. - at.y / scr.y * 2., 0., 1.); }
`;
// the dark body of the globe: a fine line of moonlight along its edge, with the faintest glow just outside it, sets it off from the black page
const BALL = [SPACE + `attribute vec2 corner; void main() { gl_Position = spotted(ball.xy + corner * ball.z * ${f1(LIMB * 1.07)}); }`, SPACE + `void main() {
  vec2 at = vec2(gl_FragCoord.x, scr.y - gl_FragCoord.y), o = (at - ball.xy) / ball.z * vec2(1., -1.); float R = ball.z * ${f1(LIMB)}, d = length(at - ball.xy) / R, inside = clamp((1. - d) * R + .5, 0., 1.);
  vec3 ray = vec3(o, -ball.w); float a = dot(ray, ray), b = ball.w * ball.w; vec3 p = vec3(0., 0., ball.w) + ray * (b - sqrt(max(b * b - a * (b - 1.), 0.))) / a;   // the spot on the globe behind this pixel
  if (d > 1.) p = vec3(normalize(o) * ${f1(Math.sqrt(1 - 1 / EYE / EYE))}, ${f1(1 / EYE)});
  float lit = smoothstep(-.75, .95, dot(p, MOON)), edge = 1. - max(facing(p), 0.), sea = .022 + .05 * lit * lit, away = max(d - 1., 0.), deep = max(1. - d, 0.) * R, line = max(1.3, R * .0032), rim = (.2 + .6 * lit) * exp(-deep / line) + (.03 + .08 * lit) * pow(edge, 7.) + .035 * lit * pow(edge, 2.), haze = (.03 + .1 * lit) * exp(-130. * away) * (1. - smoothstep(.01, .05, away));
  float v = mix(haze, sea + rim, inside);
  gl_FragColor = vec4(vec3(v + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255. * min(1., v * 255.)), 1.);   // a trace of grain, so the dark tones never show steps
}`, 'corner'];
// what shines on it. kind 0: the lights, 1: the glow of the biggest, 2: the land
const SPOTS = [SPACE + `attribute vec4 spot; uniform mat3 turn; uniform vec4 lens; uniform float kind; varying vec2 at, look; varying vec3 squash;
void main() {
  vec3 p = turn * spot.xyz; vec2 g = p.xy * vec2(1., -1.) * ball.w / (ball.w - p.z) * ball.z; at = ball.xy + g; float face = facing(p), r = face > 0. ? spot.w * ${f1(UNIT)} * ball.w / (ball.w - p.z) * ball.z : 0.;
  float lum = kind < 1.5 ? smoothstep(.09, .42, face) : .27 * (.55 + .75 * max(dot(p, MOON), 0.)) * smoothstep(.06, .36, face);   // everything fades out just before the edge, so the outline stays clean
  r *= 1. + .7 * lens.z * smoothstep(1., 0., length(at - lens.xy) / lens.w); if (kind < 1.5) r *= 1.18; if (kind == 1.) { r *= 9.; lum *= .06; }
  squash = vec3(normalize(g + 1e-4), max(face, .1)); look = vec2(r, lum); gl_Position = r < .05 || lum < .004 ? vec4(9., 9., 9., 1.) : spotted(at); gl_PointSize = 2. * r + 3.;
}`, SPACE + `uniform float kind; varying vec2 at, look; varying vec3 squash;
void main() {
  vec2 o = vec2(gl_FragCoord.x, scr.y - gl_FragCoord.y) - at; float a = dot(o, squash.xy), r = look.x, ink; vec2 q = vec2(a / squash.z, length(o - a * squash.xy)); float f = length(q), g = length(vec2(q.x / squash.z, q.y)) / max(f, .001);   // dots near the edge of the globe are seen at a slant
  if (kind == 1.) { ink = max(0., 1. - f / r); ink *= ink * ink; } else ink = pow(clamp((r - f) / max(g, 1.) + .5, 0., 1.) * min(1., 4. * r * r * squash.z), .6);
  gl_FragColor = vec4(vec3(ink * look.y), 1.);
}`, 'spot'];
// the words: each dot fills its share of the letters, trimmed to their edge, and turns into a small round one when it leaves its place. The dots of the o are always round
const WORDS = [SPACE + `attribute vec4 seat, tint; attribute vec2 shift; uniform float cell; varying vec2 at; varying vec4 piece; varying vec3 ink;
void main() {
  float full = seat.z > 0. ? 1. - smoothstep(0., 1.5, length(shift) / cell) : 0., r = mix(seat.w, seat.z, full); at = seat.xy + shift; piece = vec4(seat.xy, full, r); ink = tint.rgb; gl_Position = spotted(at); gl_PointSize = 2. * r + 3.;
}`, SPACE + `uniform sampler2D cut; uniform vec4 box; varying vec2 at; varying vec4 piece; varying vec3 ink;
void main() {
  vec2 o = vec2(gl_FragCoord.x, scr.y - gl_FragCoord.y) - at; float a = clamp(piece.w - length(o) + .5, 0., 1.) * min(1., 4. * piece.w * piece.w);
  if (piece.z > 0.) a *= clamp((texture2D(cut, (piece.xy + o * piece.z - box.xy) / box.zw).a - .5) / piece.z + .5, 0., 1.);
  gl_FragColor = vec4(ink * a, a);
}`, 'seat', 'tint', 'shift'];
function card(canvas, alpha, ...programs) {   // the graphics card, ready to draw on this canvas, or null
  const gl = canvas.getContext('webgl', {antialias: false, alpha}), store = {}; if (!gl) return null;
  const made = programs.map(([vertex, fragment, ...names]) => {
    const prog = gl.createProgram(), u = {}; for (const [kind, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) { const s = gl.createShader(kind); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(prog, s) }
    names.forEach((n, i) => gl.bindAttribLocation(prog, i, n)); gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    for (let i = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i--;) { const n = gl.getActiveUniform(prog, i).name; u[n] = gl.getUniformLocation(prog, n) } return {prog, u};
  });
  if (!made.every(Boolean)) return null; gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.clearColor(0, 0, 0, alpha ? 0 : 1);
  const bind = n => gl.bindBuffer(gl.ARRAY_BUFFER, store[n] ||= gl.createBuffer());
  return {gl, made, fill(n, data, how = gl.STATIC_DRAW) { bind(n); gl.bufferData(gl.ARRAY_BUFFER, data, how) },
    use({prog, u}, ...feeds) { gl.useProgram(prog); gl.uniform2f(u.scr, canvas.width, canvas.height); if (u.ball) gl.uniform4f(u.ball, ball.x, ball.y, ball.r / LIMB, EYE); for (let i = 0; i < 3; i++) if (feeds[i]) { const [n, size, type, stride, from] = feeds[i]; bind(n); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, type, type !== gl.FLOAT, stride, from) } else gl.disableVertexAttribArray(i); return u }};
}
function drawnGlobe() {
  const c = card(earth, false, BALL, SPOTS); if (!c) return null; const {gl, made: [body, spots]} = c; c.fill('quad', new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])); c.fill('dots', dots);
  return {draw() {
    gl.viewport(0, 0, earth.width, earth.height); gl.clear(gl.COLOR_BUFFER_BIT); c.use(body, ['quad', 2, gl.FLOAT, 0, 0]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    const u = c.use(spots, ['dots', 4, gl.SHORT, 0, 0]); gl.uniformMatrix3fv(u.turn, false, TURN); gl.uniform4f(u.lens, lens.x, lens.y, lens.on, ball.r * .26); for (const [kind, first, count] of [[2, GLOBE.lights, GLOBE.land], [1, 0, GLOBE.glow], [0, 0, GLOBE.lights]]) { gl.uniform1f(u.kind, kind); gl.drawArrays(gl.POINTS, first, count) }
  }};
}
function drawnWords() {
  const c = card(sheet, true, WORDS); if (!c) return null; const {gl, made: [words]} = c, most = gl.getExtension('EXT_blend_minmax'); if (most) gl.blendEquation(most.MAX_EXT);   // where dots overlap the brighter one counts, so edges never build up
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  return {fresh() { gl.texImage2D(gl.TEXTURE_2D, 0, gl.ALPHA, gl.ALPHA, gl.UNSIGNED_BYTE, cut); c.fill('seats', seats) }, draw() {
    gl.viewport(0, 0, W, H); gl.clear(gl.COLOR_BUFFER_BIT); c.fill('shift', shift, gl.DYNAMIC_DRAW); const u = c.use(words, ['seats', 4, gl.FLOAT, 32, 0], ['seats', 4, gl.FLOAT, 32, 16], ['shift', 2, gl.FLOAT, 0, 0]);
    gl.uniform1f(u.cell, cell); gl.uniform4f(u.box, box.x, box.y, box.w, box.h); gl.drawArrays(gl.POINTS, 0, M);
  }};
}

// ---- and without one: a simpler globe, and words that don't part ----
function plainGlobe() {
  const g = earth.getContext('2d'), m = TURN; return {draw() {
    const scale = ball.r / LIMB; g.clearRect(0, 0, earth.width, earth.height); g.fillStyle = '#0d0d0d'; g.strokeStyle = '#8a8a8a'; g.lineWidth = 1.2 * dpr; g.beginPath(); g.arc(ball.x, ball.y, ball.r, 0, 6.283); g.fill(); g.stroke(); g.fillStyle = '#fff';
    for (const [first, last, light, big] of [[GLOBE.lights, GLOBE.lights + GLOBE.land, .15, 2], [0, GLOBE.lights, .9, 1.5]]) {
      g.globalAlpha = light; g.beginPath();
      for (let q = 4 * first; q < 4 * last; q += 4) { const a = dots[q] / 32767, b = dots[q + 1] / 32767, c = dots[q + 2] / 32767, z = m[2] * a + m[5] * b + m[8] * c; if (z < .34) continue; const s = EYE / (EYE - z) * scale, r = dots[q + 3] / 32767 * UNIT * s * big; g.rect(ball.x + (m[0] * a + m[3] * b + m[6] * c) * s - r, ball.y - (m[1] * a + m[4] * b + m[7] * c) * s - r, 2 * r, 2 * r) }
      g.fill();
    } g.globalAlpha = 1;
  }};
}
function plainWords() {
  const g = sheet.getContext('2d'); return {fresh() {}, draw() { g.clearRect(0, 0, W, H); g.drawImage(cut, box.x, box.y); g.fillStyle = '#fff'; g.beginPath(); for (const k of loose) { const x = seats[8 * k] + shift[2 * k], y = seats[8 * k + 1] + shift[2 * k + 1], r = seats[8 * k + 3]; g.moveTo(x + r, y); g.arc(x, y, r, 0, 6.283) } g.fill() }};
}
let globe = null, words = null;
function set(canvas, drawn, plain, then) {   // the way to draw on this canvas, set up again if the graphics card drops it
  const way = drawn(canvas); if (!way) { const fresh = canvas.cloneNode(); canvas.replaceWith(fresh); canvas === earth ? earth = fresh : sheet = fresh; return plain() }   // a canvas that tried one way can't be used the other way
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); way.draw = () => {} }, {once: true}); canvas.addEventListener('webglcontextrestored', () => then(set(canvas, drawn, plain, then)), {once: true}); return way;
}

// ---- running ----
let here = false, running = false, was = 0, last = 0, stale = true, size = [0, 0, 0, 0];
function frame(now) {
  if (!here || $('#card').open) { running = false; return }                     // a chart is open over it
  const dt = clamp((now - was) / 1000, 0, .034), lit = shine(dt), busy = part(dt); was = now; clock += dt;
  if (lit) globe?.draw(); if (busy || now - last > 30) { float(); words.draw(); last = now }   // the o is so slow that 30 pictures a second are plenty
  if (lit || busy || !calm) requestAnimationFrame(frame); else running = false;
}
const wake = () => { if (!running && words) { running = true; requestAnimationFrame(t => { was = t; frame(t) }) } };
function set_out() {   // everything afresh, for this window and these words
  [W, H, wide, high] = size; dpr = W / wide; if (sheet.width !== W || sheet.height !== H) { sheet.width = W; sheet.height = H } stale = false; measure(); words.fresh(); float(); words.draw(); globe?.draw(); wake();
}
const fit = (...now) => { if (!now[0] || !now[1] || now.every((v, i) => v === size[i])) return; size = now; if (here) set_out(); else stale = true };
const watch = new ResizeObserver(([e]) => { const b = e.devicePixelContentBoxSize?.[0], {width, height} = e.contentRect, w = width * devicePixelRatio, h = height * devicePixelRatio; b && Math.abs(b.inlineSize - w) < 2 && Math.abs(b.blockSize - h) < 2 ? fit(b.inlineSize, b.blockSize, width, height) : fit(Math.round(w), Math.round(h), width, height) });   // the exact number of screen pixels, so nothing is ever stretched

const point = (e, on) => {
  if (calm || !here) return; const x = e.clientX * dpr, y = e.clientY * dpr; mouse.x = x; mouse.y = y; mouse.on = on;
  lens.to = +(on && e.pointerType === 'mouse' && Math.hypot(x - ball.x, y - ball.top - ball.y) < ball.r); if (lens.to) { lens.tx = x; lens.ty = y - ball.top; if (lens.on < .05) { lens.x = lens.tx; lens.y = lens.ty } } wake();
}, onPage = e => !e.target.closest?.('header,dialog,#note a');
addEventListener('pointermove', e => point(e, onPage(e))); addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') point(e, onPage(e)) });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { if (e.pointerType !== 'mouse') point(e, false) }); document.documentElement.addEventListener('pointerleave', e => point(e, false)); $('#card').addEventListener('close', wake);

// ---- what app.js can ask for ----
let ready = null;
const get = async (url, how) => { const r = await fetch(url); if (!r.ok) throw Error(url + ': ' + r.status); return r[how]() };
self.frontPage = {
  async show() {
    here = true;
    ready ??= get('type.json', 'json').then(type => {
      TYPE = type; words = set(sheet, drawnWords, plainWords, w => { words = w; words.fresh(); words.draw() }); try { watch.observe(sheet, {box: 'device-pixel-content-box'}) } catch { watch.observe(sheet) } document.body.classList.add('worded');
      get('globe.bin', 'arrayBuffer').then(data => { unpack(new Uint8Array(data)); globe = set(earth, drawnGlobe, plainGlobe, g => { globe = g; globe.draw() }); if (size[0]) set_out(); document.body.classList.add('lit') }).catch(e => console.warn('No globe:', e));   // the words don't wait for it, and do without it if need be
    });
    await ready; if (here && size[0]) { if (stale) set_out(); else wake() }
  },
  hide() { here = mouse.on = false; lens.to = 0 },
  tell(what, hello = greeting) {   // the lines on screen are made of dots; #today is for screen readers
    const old = JSON.stringify([indexes, greeting]); indexes = what; greeting = hello; $('#today').textContent = greeting + (/[.?!]$/.test(greeting) ? ' ' : '. ') + indexes.map(([n, d]) => n + ' ' + move(d, 2)).join(', ');
    if (old !== JSON.stringify([indexes, greeting])) { stale = true; if (here && size[0]) set_out() }
  },
  // the rest is only for checking it
  ball, box, cut, mouse, lens, GLOBE, LEFT, BELOW, TURN, get M() { return M }, get cell() { return cell }, get dots() { return dots }, get seats() { return seats }, get shift() { return shift }, get push() { return push }, get loose() { return loose }, get ring() { return ring }, get small() { return small }, get clock() { return clock }, get lit() { return !!globe }, moving: () => running, parted: () => parted,
  redraw() { float(); words.draw(); globe?.draw() }, freeze(t, quiet) { frame = () => { running = false }; clock = t; quiet ? float() : this.redraw() },
};
}
