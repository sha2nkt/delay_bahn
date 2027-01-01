// New Year greeting for the homepage: a red DelayBahn train pulls in carrying
// the greeting, the platform sign turns from 2026 (late) to 2027 (on time),
// fireworks go up behind it, and the train leaves. Loaded by app.js only while
// the greeting runs. Clicks pass through; the first click, key or scroll sends
// it away early.
(() => {
  const TEXT = { de: "Frohes neues Jahr", en: "Happy New Year" };
  const SIGN = { de: ["+365 Tage", "pünktlich"], en: ["+365 days", "on time"] };
  const RED = [253, 28, 23], GOLD = [222, 160, 24], GREEN = [42, 114, 48], INK = [40, 45, 55];
  // burst time (s), x and y as a share of the viewport, radius factor, kind, colours
  const SHELLS = [
    [2.35, 0.23, 0.21, 1.00, "peony", RED, GOLD],
    [2.60, 0.78, 0.18, 1.05, "ring", GOLD, RED],
    [2.90, 0.50, 0.13, 0.85, "peony", GREEN, GOLD],
    [3.15, 0.13, 0.74, 0.75, "peony", GOLD, INK],
    [3.35, 0.87, 0.72, 0.80, "ring", RED, INK],
    [3.60, 0.34, 0.17, 1.15, "willow", GOLD, RED],
    [3.70, 0.67, 0.15, 1.15, "willow", GOLD, RED],
    [3.95, 0.50, 0.80, 0.90, "peony", RED, GOLD],
  ];
  const RISE = 0.7;          // seconds a rocket climbs before it bursts
  const ARRIVE_AT = 0.45, ARRIVE = 1.7;   // the train pulls in
  const FLIP_AT = 2.2;       // the sign turns to the new year
  const DEPART_AT = 4.5, DEPART = 1.15;   // and the train pulls out
  const LEAVE_AT = 5.35;     // the veil starts to fade
  const CSS = `
.new-year { position: fixed; inset: 0; z-index: 1000; pointer-events: none; overflow: hidden;
  opacity: 0; transition: opacity .4s ease; background: rgba(240,243,245,.97);
  font-size: clamp(18px, 6.4vw, 56px); }
.new-year.is-on { opacity: 1; }
.new-year.is-leaving { opacity: 0; transition-duration: .7s; }
.new-year canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.ny-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.ny-scene { position: absolute; left: 0; right: 0; top: 46%; transform: translateY(-50%);
  display: flex; flex-direction: column; align-items: center; }

/* the platform sign: a card and a badge, as on the results list */
.ny-sign { position: relative; margin-bottom: .6em; font-size: max(20px, .64em); perspective: 600px;
  opacity: 0; animation: ny-drop .5s cubic-bezier(.2,.8,.2,1) .25s forwards; }
.ny-face { display: flex; align-items: center; justify-content: center; gap: .6em; padding: .5em .85em;
  background: #fff; border-radius: 10px; box-shadow: 0 1px 4px rgba(0,0,0,.12);
  font-weight: 800; line-height: 1.2; white-space: nowrap; color: var(--text);
  font-variant-numeric: tabular-nums; backface-visibility: hidden; }
.ny-face b { padding: .2em .7em; border-radius: 1em; font-size: .82em; font-weight: 700; color: #fff; }
.ny-old b { background: var(--red); }
.ny-new b { background: var(--green); }
.ny-old { transition: transform .26s ease-in; }
.ny-new { position: absolute; inset: 0; transform: rotateX(90deg);
  transition: transform .4s cubic-bezier(.2,.9,.3,1.25) .26s; }
.ny-flipped .ny-old { transform: rotateX(-90deg); }
.ny-flipped .ny-new { transform: rotateX(0); }

/* the train */
/* the script moves the train frame by frame, and it stays out of a layer of
   its own: phone browsers do not paint a layer that a CSS animation brings in
   from fully off screen until it stops */
.ny-train { position: relative; display: flex; align-items: flex-end; gap: .14em;
  width: max-content; padding-bottom: .2em; transform: translateX(-100vw); }
.ny-car { position: relative; display: flex; align-items: center; height: 1.7em; padding: 0 .5em;
  border-radius: .2em; color: #fff; font-weight: 800; line-height: 1; letter-spacing: -.01em;
  background: linear-gradient(var(--brand-red) 0 80%, var(--brand-red-dark) 80%); }
.ny-stopped .ny-car { animation: ny-buff .6s ease-out; }
.ny-car:first-child { border-top-left-radius: .7em; }
.ny-car.ny-lead { border-top-right-radius: 0; border-bottom-right-radius: 0; }
/* two bogies a car */
.ny-car::after, .ny-nose::after { content: ""; position: absolute; left: .4em; right: .4em; bottom: -.2em; height: .32em;
  background:
    radial-gradient(circle at .16em 50%, var(--text) .15em, transparent .16em),
    radial-gradient(circle at .52em 50%, var(--text) .15em, transparent .16em),
    radial-gradient(circle at calc(100% - .52em) 50%, var(--text) .15em, transparent .16em),
    radial-gradient(circle at calc(100% - .16em) 50%, var(--text) .15em, transparent .16em); }
.ny-car + .ny-car::before { content: ""; position: absolute; left: -.14em; top: 64%; width: .14em; height: .09em;
  background: var(--text); }
.ny-nose { position: relative; width: 1.5em; height: 1.7em; margin-left: -.14em; }
.ny-nose svg { display: block; width: 100%; height: 100%; }
.ny-nose::after { left: .25em; right: .55em;
  background:
    radial-gradient(circle at calc(100% - .52em) 50%, var(--text) .15em, transparent .16em),
    radial-gradient(circle at calc(100% - .16em) 50%, var(--text) .15em, transparent .16em); }

/* the rail: the route glyph above the homepage headline, drawn long */
.ny-rail { width: min(92%, 1180px); height: 9px; margin-top: -1px; transform: scaleX(0);
  background:
    radial-gradient(circle at 4.5px 50%, var(--brand-red) 4px, transparent 4.5px),
    radial-gradient(circle at calc(100% - 4.5px) 50%, var(--brand-red) 4px, transparent 4.5px),
    linear-gradient(var(--brand-red), var(--brand-red)) 50% 50% / calc(100% - 9px) 3px;
  background-repeat: no-repeat;
  animation: ny-rail .7s cubic-bezier(.2,.8,.2,1) .1s forwards; }

@keyframes ny-drop { from { opacity: 0; transform: translateY(-.5em); } to { opacity: 1; transform: none; } }
@keyframes ny-buff { 0%, 100% { transform: translateX(0); } 40% { transform: translateX(var(--b)); } }
@keyframes ny-rail { to { transform: scaleX(1); } }
@media (prefers-reduced-motion: reduce) {
  .ny-sign, .ny-rail, .ny-stopped .ny-car { animation: none; }
  .ny-old, .ny-new { transition: none; }
  .ny-sign { opacity: 1; }
  .ny-rail { transform: none; }
}`;
  const NOSE = `<svg viewBox="0 0 30 34" preserveAspectRatio="none" aria-hidden="true" focusable="false">
<path fill="var(--brand-red)" d="M0 0H8C18 0 26.5 11 29.4 24 30 26.6 30 27.2 30 27.2H0Z"/>
<path fill="var(--brand-red-dark)" d="M0 27.2H30V30Q30 34 26 34H0Z"/>
<path fill="var(--text)" d="M9 4.2C15.5 5 20.6 10.6 23 17H11Q9 17 9 15Z"/>
<circle fill="#ffe7a3" cx="27" cy="24.2" r="1.4"/></svg>`;

  const lang = document.documentElement.lang === "en" ? "en" : "de";
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // fixed seed: the show is composed, not left to chance
  let seed = 2027;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };

  const make = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };

  function build() {
    const style = make("style", "", CSS);
    const el = make("div", "new-year");
    const canvas = make("canvas");
    canvas.setAttribute("aria-hidden", "true");
    const scene = make("div", "ny-scene");
    scene.setAttribute("aria-hidden", "true");

    const sign = make("div", "ny-sign");
    [["ny-old", "2026", SIGN[lang][0]], ["ny-new", "2027", SIGN[lang][1]]].forEach(([cls, year, state]) => {
      const face = make("div", `ny-face ${cls}`);
      face.append(make("span", "", year), make("b", "", state));
      sign.append(face);
    });

    const train = make("div", "ny-train");
    const words = TEXT[lang].split(" ");
    words.forEach((word, i) => {
      const car = make("span", "ny-car", word);
      // on the stop the cars run up against the one ahead, the last one furthest
      car.style.setProperty("--b", `${((words.length - i) * 0.035).toFixed(3)}em`);
      if (i === words.length - 1) car.classList.add("ny-lead");
      train.append(car);
    });
    const nose = make("span", "ny-nose");
    nose.innerHTML = NOSE;
    train.append(nose);

    scene.append(sign, train, make("div", "ny-rail"));
    el.append(style, canvas, make("p", "ny-sr", TEXT[lang]), scene);
    return { el, canvas, sign, train };
  }

  // where the train stands at time t, in vw from its stop: hard braking in, a slow start out
  const trainAt = (t) => {
    if (t < ARRIVE_AT) return -100;
    if (t < ARRIVE_AT + ARRIVE) return -100 * (1 - (t - ARRIVE_AT) / ARRIVE) ** 4;
    if (t < DEPART_AT) return 0;
    return 100 * Math.min(1, (t - DEPART_AT) / DEPART) ** 3;
  };

  function fireworks(canvas) {
    const ctx = canvas.getContext("2d");
    let W = 0, H = 0, unit = 1;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      unit = Math.min(W, H * 0.8);
    };
    resize();
    window.addEventListener("resize", resize);

    const rockets = SHELLS.map(([at, x, y, size, kind, c1, c2]) => ({
      at, x, y, size, kind, c1, c2, sway: (rand() - 0.5) * 0.1, done: false,
    }));
    const sparks = [];
    const flashes = [];
    // a narrow screen pulls the shells in from the edges
    const across = (x) => (0.5 + (x - 0.5) * (W < 600 ? 0.72 : 1)) * W;

    const spark = (x, y, angle, speed, o) => sparks.push({
      x, y, mx: x, my: y, tx: x, ty: y,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, age: 0, ...o,
    });

    const burst = (s) => {
      const cx = across(s.x), cy = s.y * H;
      const radius = unit * 0.3 * s.size;
      const willow = s.kind === "willow", ring = s.kind === "ring";
      const drag = willow ? 1.6 : 2.5;
      const dense = Math.min(1.2, Math.max(0.6, unit / 560));
      const count = Math.round((willow ? 120 : ring ? 84 : 170) * dense);
      for (let n = 0; n < count; n++) {
        const angle = ring ? (n / count) * Math.PI * 2 : rand() * Math.PI * 2;
        // sqrt spreads a peony evenly over the disc of a sphere seen head-on
        const reach = ring ? 0.97 + rand() * 0.06 : Math.sqrt(rand()) * (0.62 + rand() * 0.42);
        spark(cx, cy, angle, radius * drag * reach, {
          drag, gravity: unit * (willow ? 0.34 : 0.15),
          life: (willow ? 2.1 : 1.45) * (0.75 + rand() * 0.5),
          width: (willow ? 1.5 : 2) * (0.75 + rand() * 0.6),
          tail: willow ? 0.16 : 0.07,
          colour: rand() < (willow ? 0.25 : 0.3) ? s.c2 : s.c1,
          twinkle: rand() < (willow ? 0.8 : 0.45) ? 18 + rand() * 24 : 0,
        });
      }
      if (ring) {
        for (let n = 0; n < Math.round(46 * dense); n++) {
          spark(cx, cy, rand() * Math.PI * 2, radius * drag * 0.4 * Math.sqrt(rand()), {
            drag, gravity: unit * 0.12, life: 1 + rand() * 0.5, width: 1.8, tail: 0.06,
            colour: s.c2, twinkle: 30,
          });
        }
      }
      flashes.push({ x: cx, y: cy, radius: radius * 1.15, age: 0, colour: s.c1 });
    };

    const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
    // a streak: solid head, lighter tail
    const streak = (p, colour, alpha, width) => {
      ctx.lineWidth = width * 0.8;
      ctx.strokeStyle = rgba(colour, alpha * 0.4);
      ctx.beginPath(); ctx.moveTo(p.tx, p.ty); ctx.lineTo(p.mx, p.my); ctx.stroke();
      ctx.lineWidth = width;
      ctx.strokeStyle = rgba(colour, alpha);
      ctx.beginPath(); ctx.moveTo(p.mx, p.my); ctx.lineTo(p.x, p.y); ctx.stroke();
    };
    // the two tail points chase the head, the far one more slowly
    const trail = (p, dt, tail) => {
      const near = 1 - Math.exp(-dt / tail), far = 1 - Math.exp(-dt / (tail * 2.2));
      p.mx += (p.x - p.mx) * near; p.my += (p.y - p.my) * near;
      p.tx += (p.x - p.tx) * far; p.ty += (p.y - p.ty) * far;
    };

    return {
      step(t, dt) {
        ctx.clearRect(0, 0, W, H);
        ctx.lineCap = "round";

        for (const r of rockets) {
          if (r.done || t < r.at - RISE) continue;
          if (t >= r.at) { r.done = true; burst(r); continue; }
          const k = (t - (r.at - RISE)) / RISE;
          const ease = 1 - (1 - k) ** 3;
          const x = across(r.x + r.sway * (1 - ease));
          const y = H + 12 + (r.y * H - H - 12) * ease;
          if (!r.head) r.head = { x, y, mx: x, my: y, tx: x, ty: y };
          r.head.x = x; r.head.y = y;
          trail(r.head, dt, 0.05);
          streak(r.head, r.c1, 0.85 * (1 - k * 0.5), 1.9);
        }

        for (let n = flashes.length - 1; n >= 0; n--) {
          const f = flashes[n];
          f.age += dt;
          const k = f.age / 0.28;
          if (k >= 1) { flashes.splice(n, 1); continue; }
          const glow = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.radius * (0.35 + k * 0.65));
          glow.addColorStop(0, rgba(f.colour, 0.22 * (1 - k)));
          glow.addColorStop(1, rgba(f.colour, 0));
          ctx.fillStyle = glow;
          ctx.beginPath(); ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2); ctx.fill();
        }

        for (let n = sparks.length - 1; n >= 0; n--) {
          const p = sparks[n];
          p.age += dt;
          if (p.age >= p.life) { sparks.splice(n, 1); continue; }
          const slow = Math.exp(-p.drag * dt);
          p.vx *= slow; p.vy = p.vy * slow + p.gravity * dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
          trail(p, dt, p.tail);
          const k = p.age / p.life;
          let alpha = k < 0.5 ? 1 : 1 - (k - 0.5) / 0.5;
          // embers flicker as they die
          if (p.twinkle && k > 0.45) alpha *= 0.4 + 0.6 * Math.abs(Math.sin(p.age * p.twinkle));
          streak(p, p.colour, alpha, p.width * (1 - k * 0.45));
        }
      },
      stop() { window.removeEventListener("resize", resize); },
    };
  }

  function play() {
    const { el, canvas, sign, train } = build();
    document.body.append(el);
    const show = reduced ? null : fireworks(canvas);
    if (reduced) {
      train.style.transform = "none";
      sign.classList.add("ny-flipped");
    }
    let t = 0, last = 0, frame = 0, leaving = false;

    const leave = (fast) => {
      if (leaving) return;
      leaving = true;
      if (fast) el.style.transitionDuration = ".3s";
      el.classList.add("is-leaving");
      setTimeout(() => { cancelAnimationFrame(frame); show?.stop(); el.remove(); stopListening(); }, fast ? 320 : 720);
    };
    const dismiss = () => leave(true);
    const EVENTS = ["pointerdown", "keydown", "wheel", "touchmove"];
    const stopListening = () => EVENTS.forEach((name) => window.removeEventListener(name, dismiss));
    EVENTS.forEach((name) => window.addEventListener(name, dismiss, { passive: true }));

    const tick = (now) => {
      // a clamped step keeps the show in order after a stalled frame
      const dt = last ? Math.min((now - last) / 1000, 0.034) : 0;
      last = now;
      t += dt;
      if (show) {
        // one clock for train, sign and fireworks, so a busy page load cannot pull them apart
        train.style.transform = `translateX(${trainAt(t).toFixed(3)}vw)`;
        if (t >= ARRIVE_AT + ARRIVE - 0.15) train.classList.add("ny-stopped");
        if (t >= FLIP_AT) sign.classList.add("ny-flipped");
        show.step(t, dt);
      }
      if (t >= (reduced ? 3 : LEAVE_AT)) leave(false);
      if (!leaving || show) frame = requestAnimationFrame(tick);
    };
    requestAnimationFrame(() => { el.classList.add("is-on"); frame = requestAnimationFrame(tick); });
  }

  // a launch announcement, if one is up, goes first
  const dialog = document.querySelector("dialog[open]");
  if (dialog) dialog.addEventListener("close", play, { once: true });
  else play();
})();
