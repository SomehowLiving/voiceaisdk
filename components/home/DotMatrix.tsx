"use client";

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";

export type Paint = (ctx: CanvasRenderingContext2D, width: number, height: number, time: number) => void;

export type DotConfig = {
  cell: number;
  fill: number;
  dot: "square" | "round";
  glow: number;
  ground: [number, number, number];
};

export const DOTS: DotConfig = { cell: 13, fill: 0.62, dot: "square", glow: 0.4, ground: [0.043, 0.043, 0.047] };

const VERTEX = `#version 300 es
in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D src;
uniform vec2 res;
uniform float cell;
uniform float fill;
uniform float square;
uniform float glow;
uniform vec3 ground;
out vec4 outColor;

float bayer(vec2 c) {
  ivec2 i = ivec2(mod(c, 4.0));
  int k = i.x + i.y * 4;
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return float(m[k]) / 16.0 - 0.47;
}

vec3 halftone(vec2 px, float pitch) {
  vec2 id = floor(px / pitch);
  vec2 centre = (id + 0.5) * pitch;
  vec3 c = texture(src, centre / res).rgb;
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  float tone = smoothstep(0.065, 0.8, lum);
  float level = clamp(floor(pow(tone, 0.8) * 4.6 + bayer(id) * 0.95 + 0.15), 0.0, 4.0);
  float size = level == 0.0 ? 0.0 : (0.3 + level * 0.175) * fill;
  float peak = max(max(c.r, c.g), max(c.b, 0.001));
  vec3 ink = c / peak * mix(0.45, 1.0, tone);
  ink = floor(ink * 7.0 + 0.5) / 7.0;
  vec2 q = abs(px - centre);
  float half_ = pitch * size * 0.5;
  float d = square > 0.5 ? max(q.x, q.y) : length(q);
  float a = smoothstep(half_ + 0.6, half_ - 0.6, d);
  vec3 under = ground + c * mix(0.1 * tone * tone, 0.75 * tone, glow);
  return mix(under, ink, a);
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, res.y - gl_FragCoord.y);
  outColor = vec4(halftone(px, cell), 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createRenderer(canvas: HTMLCanvasElement, dots: DotConfig) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, premultipliedAlpha: false });
  if (!gl) return null;
  const vs = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  const fail = () => {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (program) gl.deleteProgram(program);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return null;
  };
  if (!vs || !fs || !program) return fail();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return fail();
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const u = {
    res: gl.getUniformLocation(program, "res"),
    cell: gl.getUniformLocation(program, "cell"),
    fill: gl.getUniformLocation(program, "fill"),
    square: gl.getUniformLocation(program, "square"),
    glow: gl.getUniformLocation(program, "glow"),
    ground: gl.getUniformLocation(program, "ground"),
  };
  gl.uniform1f(u.fill, dots.fill);
  gl.uniform1f(u.square, dots.dot === "square" ? 1 : 0);
  gl.uniform1f(u.glow, dots.glow);
  gl.uniform3f(u.ground, dots.ground[0], dots.ground[1], dots.ground[2]);
  return {
    resize(w: number, h: number, dpr: number) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
      gl.uniform2f(u.res, w, h);
      const shrink = w / dpr < 640 ? 0.68 : 1;
      gl.uniform1f(u.cell, dots.cell * shrink * dpr);
    },
    render(source: HTMLCanvasElement) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

const REDUCED = "(prefers-reduced-motion: reduce)";
const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(REDUCED);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

export function DotMatrix({
  paint,
  dots = DOTS,
  fps = 30,
  stillAt = 0,
  className,
}: {
  paint: Paint;
  dots?: DotConfig;
  fps?: number;
  stillAt?: number;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const paintRef = useRef(paint);
  useLayoutEffect(() => {
    paintRef.current = paint;
  });
  const reduced = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const makeCanvas = () => {
      const c = document.createElement("canvas");
      c.setAttribute("aria-hidden", "true");
      c.style.cssText = "display:block;width:100%;height:100%";
      el.appendChild(c);
      return c;
    };
    let canvas = makeCanvas();
    const scene = document.createElement("canvas");
    const sctx = scene.getContext("2d");
    if (!sctx) {
      canvas.remove();
      return;
    }
    let renderer = createRenderer(canvas, dots);
    if (!renderer && !canvas.getContext("2d")) {
      canvas.remove();
      canvas = makeCanvas();
    }
    let lost = false;
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      const k = Math.min(1, 640 / Math.max(w, h));
      scene.width = Math.max(1, Math.round(w * k));
      scene.height = Math.max(1, Math.round(h * k));
      if (renderer) renderer.resize(w, h, dpr);
      else {
        canvas.width = scene.width;
        canvas.height = scene.height;
      }
    };
    const frame = (t: number) => {
      if (lost) return;
      paintRef.current(sctx, scene.width, scene.height, t);
      if (renderer) renderer.render(scene);
      else canvas.getContext("2d")?.drawImage(scene, 0, 0);
    };
    const onLost = (e: Event) => {
      e.preventDefault();
      lost = true;
    };
    const onRestored = () => {
      lost = false;
      renderer = createRenderer(canvas, dots);
      resize();
      if (reduced) frame(stillAt);
    };
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    resize();
    const ro = new ResizeObserver(() => {
      resize();
      if (reduced) frame(stillAt);
    });
    ro.observe(el);

    if (reduced) {
      frame(stillAt);
      return () => {
        ro.disconnect();
        canvas.removeEventListener("webglcontextlost", onLost);
        canvas.removeEventListener("webglcontextrestored", onRestored);
        renderer?.dispose();
        canvas.remove();
      };
    }

    frame(stillAt);
    let time = stillAt;
    let last = 0;
    let acc = 1;
    let raf = 0;
    let visible = false;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      time += dt;
      acc += dt;
      if (acc >= 1 / fps) {
        acc %= 1 / fps;
        frame(time);
      }
    };
    const update = () => {
      const run = visible && !document.hidden;
      if (run && !raf) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      } else if (!run && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };
    const io = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false;
      update();
    });
    io.observe(el);
    document.addEventListener("visibilitychange", update);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", update);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      ro.disconnect();
      io.disconnect();
      renderer?.dispose();
      canvas.remove();
    };
  }, [dots, fps, stillAt, reduced]);

  return <div ref={host} className={className} aria-hidden="true" />;
}
