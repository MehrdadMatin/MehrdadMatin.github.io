// Draws moving silk behind the header and footer, over a still picture of the same silk (img/silk-*.webp).
// If the drawing can't start, the picture stays.
const VERTEX = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }';
const FRAGMENT = `
precision highp float;
uniform vec2 size;
uniform float time, seed;
uniform vec2 pointer;
uniform vec3 threads[6];

float wave(vec2 p, float f, float s) {
  return (sin(f * dot(p, vec2(.80, .60)) + s * 1.7) + sin(f * 1.31 * dot(p, vec2(-.45, .89)) + s * 2.3)
        + sin(f * .77 * dot(p, vec2(.97, -.24)) + s * 3.1) + sin(f * 1.13 * dot(p, vec2(.20, .98)) + s * 4.7)) * .25;
}

// How far the cloth is lifted at a point, with the slow drift that carries the folds.
float cloth(vec2 p, out vec2 drift) {
  float a = wave(p, 6.3, seed + time * .05);
  float b = wave(p + vec2(.18, -.14) * a, 10.7, seed + 4. - time * .04);
  float c = wave(p + vec2(.10, .12) * b, 19., seed + 9.);
  drift = vec2(a, b);
  float q = p.y * 2.6 + 1.05 * a + .62 * b + .1 * c;
  float h = .05 * sin(5.0 * q) + .022 * sin(10.7 * q + 2.2 * b) + .005 * sin(25. * q + 3. * a);
  float d = distance(p, pointer);
  h += .010 * exp(-d * d * 26.) * sin(d * 26. - time * 1.6);
  return h * (.5 + .5 * smoothstep(-.7, .6, wave(p, 5., seed + 2.)));
}

vec3 dye(float t) {
  t = clamp(t, 0., .999) * 5.;
  vec3 c = threads[0];
  for (int i = 0; i < 5; i++) c = mix(c, threads[i + 1], smoothstep(0., 1., t - float(i)));
  return c;
}

vec2 place(vec2 px) {
  vec2 p = px / max(size.x, size.y);
  return vec2(p.x * .85 + p.y * .52, -p.x * .52 + p.y * .85) * .95;
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec2 p = place(px), drift, unused;
  float e = .0012, h = cloth(p, drift);
  vec3 n = normalize(vec3(h - cloth(p + vec2(e, 0.), unused), h - cloth(p + vec2(0., e), unused), e));
  vec3 light = normalize(vec3(-.45, -.6, .66));
  float lit = max(dot(n, light), 0.), gloss = max(dot(n, normalize(light + vec3(0., 0., 1.))), 0.);
  vec3 colour = dye(.5 + .44 * wave(p, 3.5, seed + 6. + time * .03) + .22 * drift.y);

  // Eight-pointed stars, woven in faintly and carried by the folds.
  vec2 w = (p + .1 * drift + .5 * h) * 15.;
  vec2 f = abs(w - floor(w + .5));
  float star = min(max(f.x, f.y), (f.x + f.y) / 1.4142) - .3;
  float weave = ((1. - smoothstep(.01, .045, abs(star))) + .6 * (1. - smoothstep(.006, .04, abs(star + .1)))) * .28;

  colour *= 1. + .5 * weave;
  float sheen = pow(gloss, 7.), spark = pow(gloss, 26.) * (1. + weave);
  vec3 c = colour * (.13 + .87 * pow(lit, 1.9)) + sheen * colour * .75 + spark * (.6 * colour + .12);
  c = pow(1. - exp(-1.35 * c), vec3(1.12));
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) * .012;
  gl_FragColor = vec4(c, 1.);
}`;

const still = matchMedia('(prefers-reduced-motion: reduce)');

// Gets a canvas ready to draw. Gives back nothing if the graphics card isn't ready.
async function weave(canvas) {
  const gl = canvas.getContext('webgl', { antialias: false, powerPreference: 'low-power' });
  if (!gl || gl.isContextLost()) return;

  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  // A first visit can take a moment to prepare. Wait without freezing the page, where the browser allows it.
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  while (parallel && !gl.isContextLost() && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) {
    await new Promise((done) => setTimeout(done, 30));
  }
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const at = (name) => gl.getUniformLocation(program, name);
  const size = at('size'), time = at('time'), point = at('pointer');
  gl.uniform1f(at('seed'), Number(canvas.dataset.silk));

  const style = getComputedStyle(document.documentElement);
  gl.uniform3fv(at('threads'), [1, 2, 3, 4, 5, 6].flatMap((i) => {
    const hex = style.getPropertyValue(`--silk-${i}`).trim();
    return [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255);
  }));

  return (clock, pointer) => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(size, canvas.width, canvas.height);
    gl.uniform1f(time, clock);
    gl.uniform2f(point, pointer[0], pointer[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}

function start(canvas) {
  const goal = [-9, -9];
  const pointer = [-9, -9];
  const waits = [300, 1000, 3000, 8000];
  let draw, loading = false, visible = false, frame = 0, last = 0, clock = 0;

  async function load() {
    if (draw || loading) return;
    loading = true;
    draw = await weave(canvas);
    loading = false;
    if (!draw) {
      if (waits.length) setTimeout(load, waits.shift());
      return;
    }
    resize();
    canvas.classList.add('ready');
    play();
  }

  function resize() {
    if (!draw || !canvas.clientWidth) return;
    // Silk is soft, so it is drawn at a modest size to stay light on phones.
    const scale = Math.min(devicePixelRatio, 1.5, 1500 / canvas.clientWidth);
    canvas.width = Math.round(canvas.clientWidth * scale);
    canvas.height = Math.round(canvas.clientHeight * scale);
    draw(clock, pointer);
  }

  function tick(now) {
    frame = 0;
    play();
    if (!draw || now - last < 32) return;
    clock += Math.min(now - last, 100) / 1000;
    last = now;
    for (const i of [0, 1]) pointer[i] += (goal[i] - pointer[i]) * .08;
    draw(clock, pointer);
  }

  function play() {
    if (draw && !frame && visible && !still.matches) frame = requestAnimationFrame(tick);
  }

  canvas.parentElement.addEventListener('pointermove', (event) => {
    const box = canvas.getBoundingClientRect();
    const longest = Math.max(box.width, box.height);
    const x = (event.clientX - box.left) / longest, y = (event.clientY - box.top) / longest;
    goal[0] = (x * .85 + y * .52) * .95;
    goal[1] = (-x * .52 + y * .85) * .95;
    if (pointer[0] < -5) pointer.splice(0, 2, ...goal);
  });

  // Browsers take the graphics card away at times, such as after sleep. Show the picture, then pick up again.
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    draw = undefined;
    canvas.classList.remove('ready');
  });
  canvas.addEventListener('webglcontextrestored', load);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });

  still.addEventListener('change', play);
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver((entries) => { visible = entries.at(-1).isIntersecting; play(); }).observe(canvas);
  load();
}

document.querySelectorAll('canvas[data-silk]').forEach(start);
