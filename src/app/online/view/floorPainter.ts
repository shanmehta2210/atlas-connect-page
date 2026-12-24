/**
 * The floor of a lit scene as Atlas's own picture shows it: the map image with Atlas's steps for light done to every pixel of it (its composite shader,
 * AGPL-3.0: the light in linear colour, the toe that deepens dark colours, the cool grey of a low ambient light, and the party's memory where nobody looks
 * now, only a little lighter and more colourful than Atlas's, `REMEMBERED`). A 2D canvas can multiply and grey, but not deepen a colour by its own weakest
 * channel, which is what makes a dark floor rich instead of dull. Painted on the graphics card, once per change of the light or of what is remembered, and
 * kept as a picture: a frame only draws it. The tokens on it are lit by two pictures laid over all that is drawn, `shade` multiplied and `lift` in
 * soft light, which together do to white and to a middle grey just what the steps do; the floor is handed out as what they turn into the right picture.
 */
import { REMEMBERED } from './lampLight';
import type { SurfaceImage } from './ViewSurface';

/** The painted floor's long side at most: more than a screen shows, and what every phone's graphics card can hold. */
export const FLOOR_MAX_SIDE = 4096;

export interface FloorPaint {
  image: SurfaceImage;
  /** Where the image lies, as `imageMatrix` takes it, in shares of the map: its unit square itself unless Atlas turned or shifted it. */
  matrix: readonly [number, number, number, number, number, number];
  /** The light over the whole map (`LightPicture`), and a stamp that is another when it is. */
  light: { data: Float32Array; width: number; height: number; ambient: number; ambients: Float32Array | null; stamp: object };
  /** White where the floor is only remembered; null where the party keeps no memory. */
  past: HTMLCanvasElement | null;
  /** The least a sense that sees in the dark shows; 0 without one. */
  beyond: number;
}

export interface PaintedFloor {
  floor: HTMLCanvasElement;
  /** Laid over the floor and the tokens on it, over the whole map: multiplied with, then in soft light. */
  shade: HTMLCanvasElement;
  lift: HTMLCanvasElement;
}

export interface FloorPainter {
  /** The floor lit, or null where it cannot be painted. Good until the next call. */
  paint(paint: FloorPaint): PaintedFloor | null;
  dispose(): void;
}

const VERTEX = `#version 300 es
in vec2 aCorner;
uniform mat3 uMatrix;
out vec2 vImage;
out vec2 vMap;
void main() {
  vImage = aCorner;
  vMap = (uMatrix * vec3(aCorner, 1.0)).xy;
  gl_Position = vec4(aCorner.x * 2.0 - 1.0, 1.0 - aCorner.y * 2.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vImage;
in vec2 vMap;
out vec4 finalColor;
uniform sampler2D uImage;
uniform sampler2D uLight;
uniform sampler2D uAmbients;
uniform sampler2D uShade;
uniform sampler2D uLift;
uniform sampler2D uPast;
uniform float uAmbient;
uniform float uZones;
uniform float uMemory;
uniform float uBeyond;
// What is painted: 0 the shade, 1 the lift, 2 the floor.
uniform float uPart;
// The grey the lift is right for: a token's art is mostly about as light.
const float GREY = 0.5;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const float PURKINJE = 0.55;
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-6)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 neutral(vec3 color, float ambient) {
  const float start = 0.8 - 0.04;
  const float desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b));
  float offset = (x < 0.08 ? x - 6.25 * x * x : 0.04) * (1.0 - smoothstep(0.35, 1.0, ambient));
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < start) return color;
  const float d = 1.0 - start;
  float newPeak = 1.0 - d * d / (peak + d - start);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(color, vec3(newPeak), g);
}
// What the light at this place makes of a colour, both linear.
vec3 litAs(vec3 albedo, vec4 light, float ambient, float past) {
  float level = max(dot(light.rgb, LUMA), 1e-4);
  // A lamp is toned at its bright level and the result scaled back, so its dim range keeps its share; what is no lamp's own light turns cool and grey.
  float lift = 1.0 + max(light.a - max(level - ambient, 0.0), 0.0) / level;
  vec3 lit = neutral(albedo * light.rgb * lift, ambient) / lift;
  float night = (1.0 - smoothstep(0.03, 0.35, level)) * PURKINJE * clamp(ambient / level, 0.0, 1.0);
  lit = mix(lit, vec3(dot(lit, LUMA)) * vec3(0.86, 0.96, 1.18), night);
  vec3 greyed = mix(albedo, vec3(dot(albedo, LUMA)), ${REMEMBERED.greyed.toFixed(3)});
  if (uBeyond > 0.0) lit = mix(lit, greyed * uBeyond, smoothstep(-0.02, 0.02, dot(greyed * uBeyond - lit, LUMA)));
  if (uMemory < 0.5) return lit;
  vec3 memory = greyed * ${REMEMBERED.light.toFixed(3)};
  float lacking = max(dot(memory - lit, LUMA), 0.0) / max(dot(memory, LUMA), 1e-5);
  return mix(lit + memory * lacking, memory, past);
}
// The canvas's soft-light: how far it can take a tone up, and what it makes of one at a strength from -1 (darker) to 1 (lighter).
vec3 topOf(vec3 b) { return mix(((16.0 * b - 12.0) * b + 4.0) * b, sqrt(b), step(0.25, b)) - b; }
vec3 softened(vec3 b, vec3 by) { return b + by * mix(b * (1.0 - b), topOf(b), step(0.0, by)); }
void main() {
  vec4 light = texture(uLight, vMap);
  float ambient = uZones > 0.5 ? texture(uAmbients, vMap).r : uAmbient;
  float past = texture(uPast, vMap).r;
  vec3 shade = max(texture(uShade, vMap).rgb, vec3(1.0 / 255.0));
  if (uPart < 0.5) {
    finalColor = vec4(clamp(toSrgb(litAs(vec3(1.0), light, ambient, past)), 0.0, 1.0), 1.0);
  } else if (uPart < 1.5) {
    vec3 grey = GREY * shade;
    vec3 off = toSrgb(litAs(toLinear(vec3(GREY)), light, ambient, past)) - grey;
    finalColor = vec4(0.5 + 0.5 * clamp(off / max(mix(grey * (1.0 - grey), topOf(grey), step(0.0, off)), vec3(1e-3)), -1.0, 1.0), 1.0);
  } else {
    vec4 texel = texture(uImage, vImage);
    vec3 lit = clamp(toSrgb(litAs(toLinear(texel.rgb), light, ambient, past)), 0.0, 1.0);
    vec3 by = texture(uLift, vMap).rgb * 2.0 - 1.0;
    // The tone the two layers over it turn into the lit one, looked for by halves.
    vec3 low = vec3(0.0);
    vec3 high = vec3(1.0);
    for (int i = 0; i < 10; i++) {
      vec3 middle = 0.5 * (low + high);
      vec3 under = step(softened(middle, by), lit);
      low = mix(low, middle, under);
      high = mix(middle, high, under);
    }
    finalColor = vec4(min(0.5 * (low + high) / shade, 1.0), 1.0) * texel.a;
  }
}`;

const UNIFORMS = ['uMatrix', 'uImage', 'uLight', 'uAmbients', 'uShade', 'uLift', 'uPast', 'uAmbient', 'uZones', 'uMemory', 'uBeyond', 'uPart'] as const;
type Where = Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
const TEXTURES = ['uImage', 'uLight', 'uAmbients', 'uShade', 'uLift', 'uPast'] as const;

const sizeOf = (image: SurfaceImage): { width: number; height: number } => ('naturalWidth' in image ? { width: image.naturalWidth, height: image.naturalHeight } : { width: image.width, height: image.height });

/** A painter on a canvas made by `makeCanvas`, or null where WebGL 2 is not there: the light is then only laid over the map. `onRestore`: a lost context came back. */
export function createFloorPainter(makeCanvas: () => HTMLCanvasElement, onRestore: () => void = () => undefined): FloorPainter | null {
  let canvas: HTMLCanvasElement;
  let made: WebGL2RenderingContext | null;
  let kept: CanvasRenderingContext2D | null;
  let keptShade: CanvasRenderingContext2D | null;
  let keptLift: CanvasRenderingContext2D | null;
  try {
    canvas = makeCanvas();
    made = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
    // The picture is kept on a plain canvas: drawing that costs a frame less than drawing a WebGL one.
    kept = made ? makeCanvas().getContext('2d') : null;
    keptShade = made ? makeCanvas().getContext('2d') : null;
    keptLift = made ? makeCanvas().getContext('2d') : null;
  } catch {
    return null;
  }
  if (!made || !kept || !keptShade || !keptLift) return null;
  const gl = made;
  const output = kept;
  const shade = keptShade;
  const lift = keptLift;
  let where: Where | null = null;
  let program: WebGLProgram | null = null;
  let textures: Record<(typeof TEXTURES)[number], WebGLTexture | null> | null = null;
  let held: { image: SurfaceImage | null; light: object | null } = { image: null, light: null };
  let broken = false;
  let lost = false;

  const onLost = (event: Event): void => {
    event.preventDefault();
    lost = true;
    program = null;
    where = null;
    textures = null;
    held = { image: null, light: null };
  };
  const onRestored = (): void => {
    lost = false;
    onRestore();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  function compile(type: number, source: string): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    console.error('[Atlas online] the floor shader did not compile', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }

  function build(): boolean {
    const vertex = compile(gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl.FRAGMENT_SHADER, FRAGMENT);
    const linked = gl.createProgram();
    if (!vertex || !fragment || !linked) return false;
    gl.attachShader(linked, vertex);
    gl.attachShader(linked, fragment);
    gl.bindAttribLocation(linked, 0, 'aCorner');
    gl.linkProgram(linked);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(linked, gl.LINK_STATUS)) {
      console.error('[Atlas online] the floor program did not link', gl.getProgramInfoLog(linked));
      return false;
    }
    gl.useProgram(linked);
    program = linked;
    where = Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(linked, name)])) as Where;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    textures = Object.fromEntries(TEXTURES.map((name, unit) => {
      const texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      for (const [key, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]] as const) gl.texParameteri(gl.TEXTURE_2D, key, value);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      gl.uniform1i(where![name], unit);
      return [name, texture];
    })) as typeof textures;
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    return true;
  }

  const at = (name: (typeof TEXTURES)[number]): void => {
    gl.activeTexture(gl.TEXTURE0 + TEXTURES.indexOf(name));
    gl.bindTexture(gl.TEXTURE_2D, textures![name]);
  };

  return {
    paint({ image, matrix: [a, b, c, d, e, f], light, past, beyond }): PaintedFloor | null {
      if (broken || lost || gl.isContextLost()) return null;
      const natural = sizeOf(image);
      if (!(natural.width > 0) || !(natural.height > 0)) return null;
      try {
        if (!program && !build()) {
          broken = true;
          return null;
        }
        const most = Math.min(FLOOR_MAX_SIDE, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);
        const scale = Math.min(1, most / Math.max(natural.width, natural.height));
        const width = Math.max(1, Math.round(natural.width * scale));
        const height = Math.max(1, Math.round(natural.height * scale));
        if (held.image !== image) {
          // A larger image than the card takes is drawn smaller first.
          const source = scale < 1 ? smaller(image, width, height) : image;
          at('uImage');
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
          held.image = image;
        }
        if (held.light !== light.stamp) {
          at('uLight');
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, light.width, light.height, 0, gl.RGBA, gl.FLOAT, light.data);
          if (light.ambients) {
            at('uAmbients');
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, light.width, light.height, 0, gl.RED, gl.FLOAT, light.ambients);
          }
          held.light = light.stamp;
        }
        if (past) {
          at('uPast');
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, past);
        }
        const uniforms = where!;
        gl.uniform1f(uniforms.uAmbient, light.ambient);
        gl.uniform1f(uniforms.uZones, light.ambients ? 1 : 0);
        gl.uniform1f(uniforms.uMemory, past ? 1 : 0);
        gl.uniform1f(uniforms.uBeyond, beyond);
        gl.uniformMatrix3fv(uniforms.uMatrix, false, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
        for (const [part, name, to] of [[0, 'uShade', shade], [1, 'uLift', lift]] as const) {
          gl.uniform1f(uniforms.uPart, part);
          draw(light.width, light.height, to);
          at(name);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, to.canvas);
        }
        gl.uniform1f(uniforms.uPart, 2);
        gl.uniformMatrix3fv(uniforms.uMatrix, false, [a, b, 0, c, d, 0, e, f, 1]);
        draw(width, height, output);
        if (gl.getError() !== gl.NO_ERROR) {
          broken = true;
          return null;
        }
        return { floor: output.canvas, shade: shade.canvas, lift: lift.canvas };
      } catch (error) {
        console.error('[Atlas online] the floor could not be painted', error);
        broken = true;
        return null;
      }
    },
    dispose(): void {
      broken = true;
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      for (const surface of [canvas, output.canvas, shade.canvas, lift.canvas]) {
        surface.width = 0;
        surface.height = 0;
      }
    },
  };

  /** Runs the shader over the whole canvas at this size, and keeps the picture on `to`. */
  function draw(width: number, height: number, to: CanvasRenderingContext2D): void {
    for (const surface of [canvas, to.canvas]) {
      if (surface.width !== width) surface.width = width;
      if (surface.height !== height) surface.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    to.globalCompositeOperation = 'copy';
    to.drawImage(canvas, 0, 0);
  }

  function smaller(image: SurfaceImage, width: number, height: number): HTMLCanvasElement {
    const sheet = makeCanvas();
    sheet.width = width;
    sheet.height = height;
    sheet.getContext('2d')?.drawImage(image, 0, 0, width, height);
    return sheet;
  }
}
