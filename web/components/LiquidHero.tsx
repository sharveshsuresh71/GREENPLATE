"use client";

import { useEffect, useRef, useState } from "react";

// Swap these for your own photos. Each needs CORS headers so WebGL can read it.
export const HERO_PHOTOS = [
  {
    src: "https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261221_074548_50dfb81b-caf3-4f79-824c-cf516f42071f.png&w=1050&q=85",
    alt: "A small figure on a cracked salt flat wearing an enormous pleated cape",
  },
  {
    src: "https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261221_074547_eeab1fd2-eaf5-4a92-ae5f-03829f1a32b6.png&w=1050&q=85",
    alt: "A black flower folded from pleated fabric",
  },
  {
    src: "https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261221_074546_75f93862-a7f3-41e4-9c46-5a70ae0194f9.png&w=1050&q=85",
    alt: "Profile portrait of a woman with sculptural braided hair",
  },
];

const WORD = "greenplate";
// Style cycle: sans italic, sans, serif, sans, sans italic, serif
const CYCLE = ["sans-it", "sans", "serif", "sans", "sans-it", "serif"];
const LETTERS = [...WORD].map((ch, i) => ({ ch, cls: CYCLE[i % CYCLE.length] }));

const LINKS = [
  { label: "Scan", href: "#scan" },
  { label: "Basket", href: "#results" },
  { label: "Swaps", href: "#results" },
  { label: "Impact", href: "#impact" },
  { label: "How it works", href: "#how" },
];

const VS = `#version 300 es
in vec2 aPos;
uniform vec4 uRect;
out vec2 vLocal;
void main(){
  vLocal = aPos;
  gl_Position = vec4(uRect.xy + aPos * uRect.zw, 0.0, 1.0);
}`;

const FS_RIPPLE = `#version 300 es
precision highp float;
in vec2 vLocal;
uniform float uStrength;
uniform float uRot;
out vec4 o;
void main(){
  float r = length(vLocal);
  if (r > 1.0) discard;
  float a = atan(vLocal.y, vLocal.x) + uRot;
  float rd = r * (1.0 + 0.07 * sin(3.0 * a) + 0.05 * sin(5.0 * a + 1.7));
  float fall = 1.0 - smoothstep(0.5, 1.0, rd);
  float m = mix(0.45, 1.0, smoothstep(0.0, 0.55, rd));
  o = vec4(uStrength * fall * m, 0.0, 0.0, 1.0);
}`;

const FS_SCENE = `#version 300 es
precision highp float;
uniform sampler2D uField;
uniform sampler2D uP0;
uniform sampler2D uP1;
uniform sampler2D uP2;
uniform vec2 uRes;
uniform float uDpr;
uniform float uScale;
uniform float uAspect;
uniform vec4 uRects[3];
out vec4 o;
const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);

vec2 cover(vec2 l, float rAspect){
  vec2 uv = l;
  if (rAspect > uAspect) uv.y = 0.5 + (l.y - 0.5) * (uAspect / rAspect);
  else uv.x = 0.5 + (l.x - 0.5) * (rAspect / uAspect);
  return uv;
}
float inside(vec2 q, vec4 R, float px){
  vec2 d = min(q - R.xy, R.xy + R.zw - q);
  return clamp(min(d.x, d.y) / max(px, 1e-4), 0.0, 1.0);
}
void main(){
  vec2 frag = gl_FragCoord.xy;
  vec2 p = vec2(frag.x, uRes.y - frag.y) / uDpr;
  float v = texture(uField, frag / uRes).r;
  float ang = 6.2831853 * v;
  vec2 q = p + vec2(sin(ang), cos(ang)) * v * 150.0 * uScale;
  float px = max(fwidth(q.x), fwidth(q.y));

  vec4 R0 = uRects[0]; vec4 R1 = uRects[1]; vec4 R2 = uRects[2];
  vec2 uv0 = cover((q - R0.xy) / R0.zw, R0.z / R0.w);
  vec2 uv1 = cover((q - R1.xy) / R1.zw, R1.z / R1.w);
  vec2 uv2 = cover((q - R2.xy) / R2.zw, R2.z / R2.w);

  float g0 = dot(textureGrad(uP0, uv0, dFdx(uv0), dFdy(uv0)).rgb, LUM);
  float g1 = dot(textureGrad(uP1, uv1, dFdx(uv1), dFdy(uv1)).rgb, LUM);
  float g2 = dot(textureGrad(uP2, uv2, dFdx(uv2), dFdy(uv2)).rgb, LUM);

  float c = g0 * inside(q, R0, px) + g1 * inside(q, R1, px) + g2 * inside(q, R2, px);
  o = vec4(vec3(c), 1.0);
}`;

type Box = { x: number; y: number; w: number; h: number };

function shader(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "compile");
  return s;
}

function link(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string) {
  const p = gl.createProgram()!;
  gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, fsSrc));
  gl.bindAttribLocation(p, 0, "aPos");
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
  return p;
}

type Ripple = { x: number; y: number; t0: number; rot0: number };
type Ctrl = { resize: () => void; startSweep: () => void; dispose: () => void };

function startGL(
  canvas: HTMLCanvasElement,
  hero: HTMLElement,
  imgs: HTMLImageElement[],
  onFirstFrame: () => void,
  onLost: () => void,
): Ctrl | null {
  const ctx = canvas.getContext("webgl2", { alpha: false, antialias: false, premultipliedAlpha: false });
  if (!ctx) return null;
  const gl: WebGL2RenderingContext = ctx;
  const hasFloat = !!gl.getExtension("EXT_color_buffer_float");

  let rp: WebGLProgram, sp: WebGLProgram, buf: WebGLBuffer;
  let textures: WebGLTexture[];
  try {
    rp = link(gl, VS, FS_RIPPLE);
    sp = link(gl, VS, FS_SCENE);
    textures = imgs.map((img) => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    });
    buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  } catch {
    // Usually a cross-origin photo without CORS headers; fall back to plain images.
    return null;
  }

  const uRectR = gl.getUniformLocation(rp, "uRect")!;
  const uStrength = gl.getUniformLocation(rp, "uStrength")!;
  const uRot = gl.getUniformLocation(rp, "uRot")!;
  const uRectS = gl.getUniformLocation(sp, "uRect")!;
  const uField = gl.getUniformLocation(sp, "uField")!;
  const uP = [0, 1, 2].map((i) => gl.getUniformLocation(sp, `uP${i}`)!);
  const uRes = gl.getUniformLocation(sp, "uRes")!;
  const uDpr = gl.getUniformLocation(sp, "uDpr")!;
  const uScale = gl.getUniformLocation(sp, "uScale")!;
  const uAspect = gl.getUniformLocation(sp, "uAspect")!;
  const uRects = gl.getUniformLocation(sp, "uRects")!;

  let fieldTex: WebGLTexture | null = null;
  let fbo: WebGLFramebuffer | null = null;
  let fw = 1, fh = 1, W = 1, H = 1, cw = 1, ch = 1, dpr = 1;

  function makeField(w: number, h: number) {
    if (fieldTex) gl.deleteTexture(fieldTex);
    if (fbo) gl.deleteFramebuffer(fbo);
    fieldTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, fieldTex);
    gl.texImage2D(
      gl.TEXTURE_2D, 0,
      hasFloat ? gl.RGBA16F : gl.RGBA, w, h, 0, gl.RGBA,
      hasFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fieldTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    fw = w;
    fh = h;
  }

  function boxes(): Box[] {
    const hr = hero.getBoundingClientRect();
    return imgs.map((img) => {
      const r = img.getBoundingClientRect();
      return { x: r.left - hr.left, y: r.top - hr.top, w: r.width, h: r.height };
    });
  }

  function resize() {
    const r = hero.getBoundingClientRect();
    cw = r.width;
    ch = r.height;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cw * dpr > 3000) dpr = 3000 / cw;
    W = Math.max(1, Math.round(cw * dpr));
    H = Math.max(1, Math.round(ch * dpr));
    canvas.width = W;
    canvas.height = H;
    makeField(Math.max(1, W >> 1), Math.max(1, H >> 1));
    kick();
  }

  // Ripple state
  let ripples: Ripple[] = [];
  let spawnN = 0;
  let lastDrop = 0;
  let lastPos: { x: number; y: number } | null = null;
  const SWEEP_DUR = 1.3;
  const SWEEP_STEPS = 30;
  let sweepStart = -1;
  let sweepSteps = 0;
  let rafId = 0;
  let shownOnce = false;

  function pushRipple(x: number, y: number, t: number) {
    if (ripples.length >= 160) ripples.shift();
    ripples.push({ x, y, t0: t, rot0: (spawnN++) * 2.4 });
  }

  function sweepPoint(s: number) {
    const b = boxes();
    const c = b.map((k) => ({ x: k.x + k.w / 2, y: k.y + k.h / 2 }));
    const pw = b[0].w, ph = b[0].h;
    const x0 = c[0].x - 0.3 * pw, x2 = c[2].x + 0.3 * pw;
    const u = 1 - s;
    const x = u * u * x0 + 2 * u * s * c[1].x + s * s * x2;
    const y = u * u * c[0].y + 2 * u * s * c[1].y + s * s * c[2].y + 0.22 * ph * Math.sin(6.8 * s);
    return { x, y };
  }

  function bindQuad() {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  function frame() {
    rafId = 0;
    const now = performance.now();
    const t = now / 1000;

    if (sweepStart >= 0) {
      const s = (t - sweepStart) / SWEEP_DUR;
      if (s >= 1) sweepStart = -1;
      const k = Math.min(SWEEP_STEPS, Math.floor(Math.max(0, s) * SWEEP_STEPS));
      while (sweepSteps < k) {
        sweepSteps++;
        const p = sweepPoint(sweepSteps / SWEEP_STEPS);
        pushRipple(p.x, p.y, t);
      }
    }

    ripples = ripples.filter((r) => t - r.t0 < 2.6);

    // Pass 1: ripple field
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, fw, fh);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (ripples.length) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(rp);
      bindQuad();
      const scale = Math.min(1.8, Math.max(0.45, (boxes()[0]?.h ?? 500) / 500));
      for (const r of ripples) {
        const age = t - r.t0;
        const diam = (600 - 410 * Math.exp(-age / 0.9)) * scale;
        const rad = diam / 2;
        const fade = 1 - smoothstep(2.0, 2.6, age);
        const strength = 0.5 * Math.exp(-age / 0.33) * fade;
        gl.uniform4f(uRectR, (r.x / cw) * 2 - 1, 1 - (r.y / ch) * 2, (rad / cw) * 2, (rad / ch) * 2);
        gl.uniform1f(uStrength, strength);
        gl.uniform1f(uRot, r.rot0 + 0.5 * age);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
      gl.disable(gl.BLEND);
    }

    // Pass 2: scene
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(sp);
    bindQuad();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fieldTex);
    gl.uniform1i(uField, 0);
    textures.forEach((tx, i) => {
      gl.activeTexture(gl.TEXTURE1 + i);
      gl.bindTexture(gl.TEXTURE_2D, tx);
      gl.uniform1i(uP[i], 1 + i);
    });
    const b = boxes();
    const rects = new Float32Array(12);
    b.forEach((k, i) => rects.set([k.x, k.y, k.w, k.h], i * 4));
    gl.uniform4f(uRectS, 0, 0, 1, 1);
    gl.uniform2f(uRes, W, H);
    gl.uniform1f(uDpr, dpr);
    gl.uniform1f(uScale, Math.min(1.8, Math.max(0.45, b[0].h / 500)));
    gl.uniform1f(uAspect, 1050 / 1406);
    gl.uniform4fv(uRects, rects);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    if (!shownOnce) {
      shownOnce = true;
      onFirstFrame();
    }

    // Rest: stop scheduling when nothing is moving
    if (ripples.length || sweepStart >= 0) kick();
  }

  function kick() {
    if (!rafId) rafId = requestAnimationFrame(frame);
  }

  function smoothstep(a: number, b: number, x: number) {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  // Pointer and touch input
  let lastTouchListener = false;
  const drop = (cx: number, cy: number) => {
    const hr = hero.getBoundingClientRect();
    const x = cx - hr.left;
    const y = cy - hr.top;
    if (lastPos && Math.hypot(x - lastPos.x, y - lastPos.y) <= 1) return;
    const now = performance.now();
    if (now - lastDrop < 15) return;
    lastDrop = now;
    lastPos = { x, y };
    pushRipple(x, y, now / 1000);
    kick();
  };
  const onPointer = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    drop(e.clientX, e.clientY);
  };
  const onTouch = (e: TouchEvent) => {
    const t = e.touches[0];
    if (t) drop(t.clientX, t.clientY);
  };
  const onLoss = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(rafId);
    onLost();
  };

  window.addEventListener("pointermove", onPointer, { passive: true });
  window.addEventListener("touchstart", onTouch, { passive: true });
  window.addEventListener("touchmove", onTouch, { passive: true });
  canvas.addEventListener("webglcontextlost", onLoss);
  void lastTouchListener;

  resize();
  kick();

  return {
    resize,
    startSweep: () => {
      sweepStart = performance.now() / 1000;
      sweepSteps = 0;
      kick();
    },
    dispose: () => {
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("touchstart", onTouch);
      window.removeEventListener("touchmove", onTouch);
      canvas.removeEventListener("webglcontextlost", onLoss);
      cancelAnimationFrame(rafId);
      (gl.getExtension("WEBGL_lose_context") as WEBGL_lose_context | null)?.loseContext();
    },
  };
}

export default function LiquidHero({ onCta }: { onCta: () => void }) {
  const heroRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRefs = useRef<(HTMLImageElement | null)[]>([]);
  const wmRef = useRef<HTMLDivElement>(null);
  const guideRef = useRef<SVGSVGElement>(null);
  const hl1 = useRef<SVGLineElement>(null);
  const hl2 = useRef<SVGLineElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [ready, setReady] = useState(false);
  const [glOn, setGlOn] = useState(false);
  const [active, setActive] = useState(0);

  // Move the active-row bar
  useEffect(() => {
    const list = listRef.current;
    const bar = barRef.current;
    if (!list || !bar) return;
    const row = list.querySelector("li")?.offsetHeight ?? 24;
    bar.style.height = `${row - 2}px`;
    bar.style.transform = `translateY(${active * row + 1}px)`;
  }, [active]);

  useEffect(() => {
    const hero = heroRef.current;
    const canvas = canvasRef.current;
    const wm = wmRef.current;
    if (!hero || !canvas || !wm) return;

    const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let cancelled = false;
    let ctrl: Ctrl | null = null;
    let sweepTimer: number | undefined;
    const imgs = imgRefs.current.filter((x): x is HTMLImageElement => !!x);

    // Keep the horizontal guides on the wordmark's baseline and x-height
    function placeGuides() {
      const w = wmRef.current;
      const g = guideRef.current;
      if (!w || !g) return;
      const fs = parseFloat(getComputedStyle(w).fontSize);
      const c = document.createElement("canvas").getContext("2d");
      if (!c) return;
      c.font = `400 ${fs}px "Inter Tight", Arial, sans-serif`;
      const m = c.measureText("l");
      const asc = m.fontBoundingBoxAscent ?? fs * 0.8;
      const desc = m.fontBoundingBoxDescent ?? fs * 0.2;
      const xh = c.measureText("x").actualBoundingBoxAscent ?? fs * 0.5;
      const wr = w.getBoundingClientRect();
      const gr = g.getBoundingClientRect();
      const unit = gr.height / 900;
      const baseline = wr.top + (fs - (asc + desc)) / 2 + asc;
      const toVb = (y: number) => (y - gr.top) / unit;
      hl1.current?.setAttribute("y1", String(toVb(baseline)));
      hl1.current?.setAttribute("y2", String(toVb(baseline)));
      hl2.current?.setAttribute("y1", String(toVb(baseline - xh)));
      hl2.current?.setAttribute("y2", String(toVb(baseline - xh)));
    }

    const ro = new ResizeObserver(() => {
      placeGuides();
      ctrl?.resize();
    });
    ro.observe(hero);

    const timeout = new Promise<void>((res) => setTimeout(res, 4000));
    const loaded = Promise.all([
      document.fonts.ready,
      ...imgs.map((img) => img.decode().catch(() => undefined)),
    ]).then(() => undefined);

    Promise.race([loaded, timeout]).then(() => {
      if (cancelled) return;
      setReady(true);
      placeGuides();
      if (isReduced) return;
      ctrl = startGL(
        canvas,
        hero,
        imgs,
        () => setGlOn(true),
        () => setGlOn(false),
      );
      if (ctrl) {
        sweepTimer = window.setTimeout(() => ctrl?.startSweep(), 900);
      }
    });

    return () => {
      cancelled = true;
      ro.disconnect();
      window.clearTimeout(sweepTimer);
      ctrl?.dispose();
    };
  }, []);

  return (
    <section
      ref={heroRef}
      className={`hero${ready ? " ready" : ""}${glOn ? " gl" : ""}`}
      aria-label="GreenPlate"
    >
      <div className="photos">
        {HERO_PHOTOS.map((p, i) => (
          <figure className="photo" key={i}>
            <img
              ref={(el) => {
                imgRefs.current[i] = el;
              }}
              src={p.src}
              alt={p.alt}
              crossOrigin="anonymous"
            />
          </figure>
        ))}
      </div>

      <canvas ref={canvasRef} aria-hidden="true" />

      <div className="wm" ref={wmRef} role="img" aria-label="greenplate">
        {LETTERS.map((l, i) => (
          <span
            key={i}
            className={l.cls}
            aria-hidden="true"
            style={{ "--i": i } as React.CSSProperties}
          >
            {l.ch}
          </span>
        ))}
      </div>

      <svg ref={guideRef} className="guides" viewBox="0 0 1440 900" aria-hidden="true">
        <circle cx="720" cy="450" r="507" style={{ opacity: 0.48 }} />
        <circle cx="720" cy="450" r="680" style={{ opacity: 0.24 }} />
        <line x1="720" y1="-200" x2="720" y2="1100" style={{ opacity: 0.18 }} />
        <line x1="-180" y1="-450" x2="1620" y2="1350" style={{ opacity: 0.18 }} />
        <line x1="1620" y1="-450" x2="-180" y2="1350" style={{ opacity: 0.18 }} />
        <line ref={hl1} x1="-200" x2="1640" y1="450" y2="450" style={{ opacity: 0.15 }} />
        <line ref={hl2} x1="-200" x2="1640" y1="450" y2="450" style={{ opacity: 0.15 }} />
      </svg>

      <nav className="t tl" aria-label="Sections">
        <ul>
          <li><a href="#top">Home</a></li>
          <li><a href="#how">How it works</a></li>
          <li><a href="#scoring">Scoring</a></li>
          <li><a href="#results">Swaps</a></li>
          <li><a href="#scan">Scan</a></li>
        </ul>
      </nav>

      <div className="t tc fx" style={{ "--i": 0 } as React.CSSProperties}>
        <p>Score your groceries</p>
        <p>for a lighter basket</p>
      </div>

      <nav className="t tr" aria-label="Data sources">
        <a className="fx" style={{ "--i": 1 } as React.CSSProperties} href="#how">Open Food Facts</a>
        <a className="fx" style={{ "--i": 2 } as React.CSSProperties} href="#how">Groq</a>
        <a className="fx" style={{ "--i": 3 } as React.CSSProperties} href="#how">Gemini</a>
      </nav>

      <ul className="list t" ref={listRef} onMouseLeave={() => setActive(0)}>
        <div className="bar" ref={barRef} />
        {LINKS.map((l, i) => (
          <li key={l.label}>
            <a
              href={l.href}
              className="fx"
              style={{ "--i": 4 + i } as React.CSSProperties}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(0)}
            >
              {l.label}
              <svg viewBox="0 0 11 11" aria-hidden="true">
                <path d="M1 10L10 1M3 1h7v7" />
              </svg>
            </a>
          </li>
        ))}
      </ul>

      <p className="t bl fx" style={{ "--i": 9 } as React.CSSProperties}>All rights reserved</p>
      <p className="t br fx" style={{ "--i": 10 } as React.CSSProperties}>GreenPlate © 2026</p>

      <div className="contact t fx" style={{ "--i": 11 } as React.CSSProperties}>
        <button className="cta" onClick={onCta}>Scan a receipt</button>
        <p className="ready-line">Upload a photo to score your basket</p>
      </div>
    </section>
  );
}
