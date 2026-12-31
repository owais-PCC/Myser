// Slow, folded light in four colours: from deep (behind text) to light (top right).
#include <flutter/runtime_effect.glsl>
precision highp float;

uniform vec2 size;
uniform float time;
uniform vec3 deep;
uniform vec3 body;
uniform vec3 glow;
uniform vec3 light;
out vec4 color;

void main() {
  vec2 at = FlutterFragCoord().xy;
  vec2 uv = at / size;
  vec2 q = (at - 0.5 * size) / max(size.x, 1.0) * 2.1;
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
  // A little grain, so that smooth areas show no bands.
  c += (fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.022;
  color = vec4(clamp(c, 0.0, 1.0), 1.0);
}
