import { useEffect, useRef } from 'react';
import { cn } from '@/lib/cn';

/** The same light as on the phone: mobile/shaders/light.frag. Keep the two alike. */
const LIGHT = `precision highp float;
uniform vec2 size;
uniform float time;
const vec3 deep = vec3(0.020, 0.165, 0.133), body = vec3(0.047, 0.420, 0.302), glow = vec3(0.208, 0.753, 0.533), light = vec3(0.914, 0.965, 0.643);
void main() {
  vec2 at = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec2 uv = at / size;
  vec2 q = (at - 0.5 * size) / max(min(size.x, size.y * 1.6), 1.0) * 2.1;
  float t = time * 0.22;
  for (int i = 1; i < 5; i++) {
    float n = float(i);
    q += vec2(sin(q.y * 1.15 * n + t * 1.3 + n * 1.7), cos(q.x * 1.05 * n - t + n * 2.3)) * (0.52 / n);
  }
  float fold = 0.5 + 0.5 * sin(q.x * 1.5 + q.y * 1.1);
  float wave = 0.5 + 0.5 * sin(q.y * 1.7 - q.x * 0.8 + t);
  float near = smoothstep(0.25, 1.15, uv.x * 0.85 + (1.0 - uv.y) * 0.75 - 0.15);
  vec3 c = mix(deep, body, smoothstep(0.05, 0.95, fold) * (0.45 + 0.55 * near));
  c = mix(c, glow, smoothstep(0.3, 1.0, wave) * near);
  c = mix(c, light, pow(fold * wave, 2.2) * near);
  c += (fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.022;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;
/** Seconds until it comes to rest. */
const REST = 20;

/** Draws the light on the canvas until the returned function is called. Without WebGL the gradient behind it stays. */
function shine(canvas: HTMLCanvasElement): (() => void) | undefined {
  const gl = canvas.getContext('webgl', { antialias: false, powerPreference: 'low-power' });
  if (!gl) return;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }'], [gl.FRAGMENT_SHADER, LIGHT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, 'p');
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'p'), 2, gl.FLOAT, false, 0, 0);
  const [size, time] = [gl.getUniformLocation(program, 'size'), gl.getUniformLocation(program, 'time')];

  let at = 7; // a moment that looks good when it never moves
  const draw = () => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(size, canvas.width, canvas.height);
    gl.uniform1f(time, at);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    canvas.style.opacity = '1';
  };
  const resize = new ResizeObserver(() => {
    // It is soft, so three quarters of the size is plenty.
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * 0.75));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * 0.75));
    draw();
  });
  resize.observe(canvas);

  let frame = 0;
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let last = performance.now();
    let shown = 0;
    const move = (now: number) => {
      const passed = Math.min((now - last) / 1000, 0.1);
      last = now;
      shown += passed;
      at += passed * Math.min(1, (REST - shown) / 4); // slows down over the last seconds
      draw();
      if (shown < REST) frame = requestAnimationFrame(move);
    };
    frame = requestAnimationFrame(move);
  }
  return () => {
    cancelAnimationFrame(frame);
    resize.disconnect();
  };
}

/** Slow, drifting light to put behind white text. It has no meaning, so it is hidden from screen readers. */
export function Light({ className }: { className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => shine(canvas.current!), []);
  return (
    <div aria-hidden className={cn('absolute inset-0 -z-10 overflow-hidden bg-[radial-gradient(120%_120%_at_90%_0%,#35c088_0%,#0c6b4d_45%,#052a22_100%)]', className)}>
      <canvas ref={canvas} className="size-full opacity-0 transition-opacity duration-500" />
    </div>
  );
}
