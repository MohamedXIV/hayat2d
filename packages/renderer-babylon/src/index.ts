import {
  Camera,
  Color3,
  Color4,
  Constants,
  Effect,
  Engine,
  FreeCamera,
  Mesh,
  MeshBuilder,
  RawTexture,
  RenderTargetTexture,
  Scene,
  ShaderMaterial,
  Texture,
  Vector2,
  Vector3,
  VertexData,
} from '@babylonjs/core';
import type {
  DrawItemSnapshot,
  DrawListSnapshot,
  TextureSnapshot,
} from '@hayat2d/sdk';
import {
  convertStraightSrgbToLinearPremulFloat32,
  convertStraightSrgbToLinearPremulHalfFloat,
  unpremultiplyLinearToStraightSrgbU8,
} from './colorPipeline';

export * from './colorPipeline';

export type ViewportBackdrop =
  | 'checker-dark'
  | 'checker-light'
  | 'dark-neutral'
  | 'light-neutral'
  | 'transparent';

export interface OverlayOptions {
  showWireframe: boolean;
  showVertices: boolean;
  opacity: number;
  wireframeColorHex: string;
  vertexColorHex: string;
}

export interface RendererDiagnostics {
  webGLVersion: number;
  rendererString: string;
  vendorString: string;
  isSoftwareWebGL: boolean;
  rightHandedSystem: boolean;
  textureFormat: 'RGBA32F' | 'RGBA16F';
  fboFormat: 'RGBA32F' | 'RGBA16F' | 'RGBA8_FALLBACK';
  extColorBufferFloat: boolean;
  extColorBufferHalfFloat: boolean;
  extTextureFloatLinear: boolean;
  uvOrientation: 'top-left-invertY-false';
  blendEquation: 'ONE, ONE_MINUS_SRC_ALPHA (linear premultiplied)';
  presentationEncoding: 'single-pass-iec61966-srgb';
}

const ARTWORK_LAYER_MASK = 0x1;
const PRESENT_LAYER_MASK = 0x2;

const ARTWORK_VERTEX_SHADER = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 worldViewProjection;
varying vec2 vUV;
void main(void) {
  gl_Position = worldViewProjection * vec4(position, 1.0);
  vUV = uv;
}
`;

const ARTWORK_FRAGMENT_SHADER = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uTexture;
uniform vec3 uLinearTint;
uniform float uOpacity;
void main(void) {
  // Texture stores linear-sRGB premultiplied RGBA (uploaded with invertY = false).
  // Linear tint scales RGB; linear coverage opacity scales both premultiplied RGB and alpha.
  vec4 texPremul = texture2D(uTexture, vUV);
  gl_FragColor = vec4(texPremul.rgb * uLinearTint * uOpacity, texPremul.a * uOpacity);
}
`;

const PRESENT_VERTEX_SHADER = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
varying vec2 vScreenUV;
void main(void) {
  gl_Position = vec4(position.xy, 0.0, 1.0);
  vScreenUV = uv;
}
`;

const PRESENT_FRAGMENT_SHADER = `
precision highp float;
varying vec2 vScreenUV;
uniform sampler2D uLinearTarget;
uniform vec2 uViewportSize;
uniform int uBackdropMode; // 0=checker-dark, 1=checker-light, 2=dark-neutral, 3=light-neutral, 4=transparent

float linearToSrgbChannel(float c) {
  float x = clamp(c, 0.0, 1.0);
  return x <= 0.0031308 ? x * 12.92 : 1.055 * pow(x, 1.0 / 2.4) - 0.055;
}

vec3 linearToSrgb(vec3 rgb) {
  return vec3(
    linearToSrgbChannel(rgb.r),
    linearToSrgbChannel(rgb.g),
    linearToSrgbChannel(rgb.b)
  );
}

void main(void) {
  vec4 fgPremul = texture2D(uLinearTarget, vScreenUV);

  if (uBackdropMode == 4) {
    // Transparent canvas presentation: unpremultiply linear RGB, encode sRGB once, re-premultiply for canvas alpha mode.
    float a = clamp(fgPremul.a, 0.0, 1.0);
    if (a <= 1e-6) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0);
      return;
    }
    vec3 straightSrgb = linearToSrgb(fgPremul.rgb / a);
    gl_FragColor = vec4(straightSrgb * a, a);
    return;
  }

  vec3 bgLinear = vec3(0.015, 0.025, 0.055);
  if (uBackdropMode == 0 || uBackdropMode == 1) {
    vec2 cell = floor(gl_FragCoord.xy / 16.0);
    float checker = mod(cell.x + cell.y, 2.0);
    if (uBackdropMode == 0) {
      // Dark neutral checkerboard in linear space
      bgLinear = mix(vec3(0.016, 0.022, 0.042), vec3(0.032, 0.042, 0.075), checker);
    } else {
      // Light neutral checkerboard in linear space
      bgLinear = mix(vec3(0.66, 0.72, 0.78), vec3(0.88, 0.91, 0.94), checker);
    }
  } else if (uBackdropMode == 2) {
    bgLinear = vec3(0.015, 0.022, 0.040);
  } else if (uBackdropMode == 3) {
    bgLinear = vec3(0.84, 0.88, 0.92);
  }

  // Canonical source-over in linear premultiplied space over opaque backdrop (ad = 1.0)
  vec3 compLinear = fgPremul.rgb + bgLinear * (1.0 - fgPremul.a);
  // Single sRGB encoding at presentation boundary
  gl_FragColor = vec4(linearToSrgb(compLinear), 1.0);
}
`;

const OVERLAY_VERTEX_SHADER = `
precision highp float;
attribute vec3 position;
uniform mat4 worldViewProjection;
void main(void) {
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`;

const OVERLAY_FRAGMENT_SHADER = `
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
void main(void) {
  gl_FragColor = vec4(uColor * uOpacity, uOpacity);
}
`;

let shadersRegistered = false;
function ensureShadersRegistered(): void {
  if (shadersRegistered) return;
  Effect.ShadersStore['hayatArtworkVertexShader'] = ARTWORK_VERTEX_SHADER;
  Effect.ShadersStore['hayatArtworkFragmentShader'] = ARTWORK_FRAGMENT_SHADER;
  Effect.ShadersStore['hayatPresentVertexShader'] = PRESENT_VERTEX_SHADER;
  Effect.ShadersStore['hayatPresentFragmentShader'] = PRESENT_FRAGMENT_SHADER;
  Effect.ShadersStore['hayatOverlayVertexShader'] = OVERLAY_VERTEX_SHADER;
  Effect.ShadersStore['hayatOverlayFragmentShader'] = OVERLAY_FRAGMENT_SHADER;
  shadersRegistered = true;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [0.22, 0.85, 0.82];
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

function backdropToModeInt(backdrop: ViewportBackdrop): number {
  switch (backdrop) {
    case 'checker-dark':
      return 0;
    case 'checker-light':
      return 1;
    case 'dark-neutral':
      return 2;
    case 'light-neutral':
      return 3;
    case 'transparent':
      return 4;
  }
}

/**
 * Orthographic WebGL2-first Babylon.js adapter consuming real Rust/WASM DrawLists.
 * Does not reimplement geometry deformation, transform math, or draw ordering.
 */
export class BabylonDrawListRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly artworkCamera: FreeCamera;
  private readonly presentCamera: FreeCamera;
  private linearTarget: RenderTargetTexture;
  private readonly presentQuad: Mesh;
  private readonly presentMaterial: ShaderMaterial;

  private readonly textures = new Map<number, RawTexture>();
  private readonly artworkMeshes: Mesh[] = [];
  private readonly artworkMaterials: ShaderMaterial[] = [];
  private overlayMeshes: Mesh[] = [];
  private overlayMaterials: ShaderMaterial[] = [];

  private readonly useFloat32Texture: boolean;
  private readonly fboTextureType: number;
  private readonly diagnostics: RendererDiagnostics;

  private backdrop: ViewportBackdrop = 'checker-dark';
  private overlay: OverlayOptions = {
    showWireframe: true,
    showVertices: true,
    opacity: 0.85,
    wireframeColorHex: '#38D9D2',
    vertexColorHex: '#FFD166',
  };
  private viewHalfHeight = 1.65;
  private lastDrawList: DrawListSnapshot | null = null;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    ensureShadersRegistered();
    this.canvas = canvas;

    this.engine = new Engine(
      canvas,
      false,
      {
        alpha: true,
        premultipliedAlpha: true,
        preserveDrawingBuffer: true,
        antialias: false,
        stencil: false,
        depth: false,
      },
      false
    );
    this.engine.setHardwareScalingLevel(1);

    const gl = this.engine._gl as WebGL2RenderingContext;
    const extColorBufferFloat = Boolean(gl.getExtension('EXT_color_buffer_float'));
    const extColorBufferHalfFloat = Boolean(gl.getExtension('EXT_color_buffer_half_float'));
    const extTextureFloatLinear = Boolean(gl.getExtension('OES_texture_float_linear'));

    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererString = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    const vendorString = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL))
      : String(gl.getParameter(gl.VENDOR));

    const isSoftwareWebGL = /swiftshader|llvmpipe|software|mesa offscreen/i.test(
      rendererString
    );

    this.useFloat32Texture = extTextureFloatLinear;
    if (extColorBufferFloat) {
      this.fboTextureType = Constants.TEXTURETYPE_FLOAT;
    } else if (extColorBufferHalfFloat) {
      this.fboTextureType = Constants.TEXTURETYPE_HALF_FLOAT;
    } else {
      this.fboTextureType = Constants.TEXTURETYPE_UNSIGNED_BYTE;
    }

    this.diagnostics = {
      webGLVersion: this.engine.webGLVersion,
      rendererString,
      vendorString,
      isSoftwareWebGL,
      rightHandedSystem: true,
      textureFormat: this.useFloat32Texture ? 'RGBA32F' : 'RGBA16F',
      fboFormat:
        this.fboTextureType === Constants.TEXTURETYPE_FLOAT
          ? 'RGBA32F'
          : this.fboTextureType === Constants.TEXTURETYPE_HALF_FLOAT
            ? 'RGBA16F'
            : 'RGBA8_FALLBACK',
      extColorBufferFloat,
      extColorBufferHalfFloat,
      extTextureFloatLinear,
      uvOrientation: 'top-left-invertY-false',
      blendEquation: 'ONE, ONE_MINUS_SRC_ALPHA (linear premultiplied)',
      presentationEncoding: 'single-pass-iec61966-srgb',
    };

    this.scene = new Scene(this.engine);
    this.scene.useRightHandedSystem = true;
    this.scene.clearColor = new Color4(0, 0, 0, 0);
    this.scene.autoClear = true;
    this.scene.autoClearDepthAndStencil = false;
    this.scene.imageProcessingConfiguration.isEnabled = false;

    // Canonical right-handed orthographic camera (+X right, +Y up, +Z toward viewer)
    this.artworkCamera = new FreeCamera(
      'hayat-artwork-camera',
      new Vector3(0, 0, 10),
      this.scene
    );
    this.artworkCamera.setTarget(Vector3.Zero());
    this.artworkCamera.upVector = new Vector3(0, 1, 0);
    this.artworkCamera.mode = Camera.ORTHOGRAPHIC_CAMERA;
    this.artworkCamera.minZ = 0.1;
    this.artworkCamera.maxZ = 100;
    this.artworkCamera.layerMask = ARTWORK_LAYER_MASK;

    // Presentation & overlay camera shares identical orthographic frustum
    this.presentCamera = new FreeCamera(
      'hayat-present-camera',
      new Vector3(0, 0, 10),
      this.scene
    );
    this.presentCamera.setTarget(Vector3.Zero());
    this.presentCamera.upVector = new Vector3(0, 1, 0);
    this.presentCamera.mode = Camera.ORTHOGRAPHIC_CAMERA;
    this.presentCamera.minZ = 0.1;
    this.presentCamera.maxZ = 100;
    this.presentCamera.layerMask = PRESENT_LAYER_MASK;
    this.scene.activeCamera = this.presentCamera;

    this.linearTarget = this.createLinearRenderTarget(
      Math.max(1, this.engine.getRenderWidth()),
      Math.max(1, this.engine.getRenderHeight())
    );
    this.scene.customRenderTargets.push(this.linearTarget);

    // Fullscreen presentation quad (NDC -1..1) reading linear premultiplied FBO
    this.presentQuad = new Mesh('hayat-present-quad', this.scene);
    const quadData = new VertexData();
    quadData.positions = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
    quadData.uvs = [0, 0, 1, 0, 1, 1, 0, 1];
    quadData.indices = [0, 1, 2, 0, 2, 3];
    quadData.applyToMesh(this.presentQuad);
    this.presentQuad.layerMask = PRESENT_LAYER_MASK;
    this.presentQuad.alwaysSelectAsActiveMesh = true;
    this.presentQuad.renderingGroupId = 0;

    this.presentMaterial = new ShaderMaterial(
      'hayat-present-mat',
      this.scene,
      { vertex: 'hayatPresent', fragment: 'hayatPresent' },
      {
        attributes: ['position', 'uv'],
        uniforms: ['uViewportSize', 'uBackdropMode'],
        samplers: ['uLinearTarget'],
        needAlphaBlending: false,
      }
    );
    this.presentMaterial.backFaceCulling = false;
    this.presentMaterial.disableDepthWrite = true;
    this.presentMaterial.depthFunction = Constants.ALWAYS;
    this.presentMaterial.setTexture('uLinearTarget', this.linearTarget);
    this.presentMaterial.setInt('uBackdropMode', backdropToModeInt(this.backdrop));
    this.presentQuad.material = this.presentMaterial;

    this.updateOrthoFrustum();
  }

  private createLinearRenderTarget(width: number, height: number): RenderTargetTexture {
    const rtt = new RenderTargetTexture(
      'hayat-linear-fbo',
      { width, height },
      this.scene,
      false,
      true,
      this.fboTextureType,
      false,
      Texture.NEAREST_SAMPLINGMODE,
      false,
      false
    );
    rtt.activeCamera = this.artworkCamera;
    rtt.clearColor = new Color4(0, 0, 0, 0);
    rtt.renderList = [];
    rtt.wrapU = Texture.CLAMP_ADDRESSMODE;
    rtt.wrapV = Texture.CLAMP_ADDRESSMODE;
    return rtt;
  }

  getDiagnostics(): RendererDiagnostics {
    return { ...this.diagnostics };
  }

  setViewHalfHeight(halfHeight: number): void {
    this.viewHalfHeight = Math.max(0.25, Math.min(20, halfHeight));
    this.updateOrthoFrustum();
    this.renderFrame();
  }

  setBackdrop(backdrop: ViewportBackdrop): void {
    this.backdrop = backdrop;
    this.presentMaterial.setInt('uBackdropMode', backdropToModeInt(backdrop));
    this.renderFrame();
  }

  setOverlayOptions(next: Partial<OverlayOptions>): void {
    this.overlay = { ...this.overlay, ...next };
    if (this.lastDrawList) {
      this.rebuildOverlayMeshes(this.lastDrawList);
    }
    this.renderFrame();
  }

  resize(): void {
    if (this.disposed) return;
    this.engine.resize();
    const width = Math.max(1, this.engine.getRenderWidth());
    const height = Math.max(1, this.engine.getRenderHeight());
    if (
      this.linearTarget.getSize().width !== width ||
      this.linearTarget.getSize().height !== height
    ) {
      const oldList = this.linearTarget.renderList ? [...this.linearTarget.renderList] : [];
      this.scene.customRenderTargets = [];
      this.linearTarget.dispose();
      this.linearTarget = this.createLinearRenderTarget(width, height);
      this.linearTarget.renderList = oldList;
      this.scene.customRenderTargets.push(this.linearTarget);
      this.presentMaterial.setTexture('uLinearTarget', this.linearTarget);
    }
    this.updateOrthoFrustum();
    this.renderFrame();
  }

  private updateOrthoFrustum(): void {
    const width = Math.max(1, this.engine.getRenderWidth());
    const height = Math.max(1, this.engine.getRenderHeight());
    const aspect = width / height;
    const halfH = this.viewHalfHeight;
    const halfW = halfH * aspect;

    for (const cam of [this.artworkCamera, this.presentCamera]) {
      cam.orthoLeft = -halfW;
      cam.orthoRight = halfW;
      cam.orthoBottom = -halfH;
      cam.orthoTop = halfH;
    }
    this.presentMaterial.setVector2('uViewportSize', new Vector2(width, height));
  }

  /**
   * Uploads a straight-alpha 8-bit sRGB texture from hayat-core into a linear premultiplied
   * GPU texture with invertY = false so canonical top-left UVs map without double-flipping.
   */
  uploadTexture(texture: TextureSnapshot): void {
    const existing = this.textures.get(texture.textureId);
    if (existing) {
      existing.dispose();
    }

    const gpuData = this.useFloat32Texture
      ? convertStraightSrgbToLinearPremulFloat32(texture.straightSrgbRgba)
      : convertStraightSrgbToLinearPremulHalfFloat(texture.straightSrgbRgba);

    const rawTex = RawTexture.CreateRGBATexture(
      gpuData,
      texture.width,
      texture.height,
      this.scene,
      false, // generateMipMaps = false
      false, // invertY = false -> row 0 (top) maps to V=0 (canonical top-left UV!)
      Texture.BILINEAR_SAMPLINGMODE,
      this.useFloat32Texture
        ? Constants.TEXTURETYPE_FLOAT
        : Constants.TEXTURETYPE_HALF_FLOAT
    );
    rawTex.wrapU = Texture.CLAMP_ADDRESSMODE;
    rawTex.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.textures.set(texture.textureId, rawTex);
  }

  /**
   * Consumes an evaluated Rust/WASM DrawList directly without duplicating math in JS.
   */
  applyDrawList(drawList: DrawListSnapshot): void {
    this.lastDrawList = drawList;
    this.clearArtworkMeshes();

    const rttList: Mesh[] = [];

    drawList.items.forEach((item, idx) => {
      const mesh = this.createMeshFromDrawItem(item, idx);
      const tex = this.textures.get(item.textureId);
      if (!tex) {
        throw new Error(
          `Texture ${item.textureId} must be uploaded before applying draw item for node ${item.nodeId}`
        );
      }

      const mat = new ShaderMaterial(
        `hayat-artwork-mat-${item.nodeId}-${idx}`,
        this.scene,
        { vertex: 'hayatArtwork', fragment: 'hayatArtwork' },
        {
          attributes: ['position', 'uv'],
          uniforms: ['worldViewProjection', 'uLinearTint', 'uOpacity'],
          samplers: ['uTexture'],
          needAlphaBlending: true,
        }
      );
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      mat.depthFunction = Constants.ALWAYS;
      mat.alphaMode = Constants.ALPHA_PREMULTIPLIED_PORTERDUFF;
      mat.setTexture('uTexture', tex);
      mat.setColor3(
        'uLinearTint',
        new Color3(item.linearTint[0], item.linearTint[1], item.linearTint[2])
      );
      mat.setFloat('uOpacity', item.opacity);

      mesh.material = mat;
      mesh.layerMask = ARTWORK_LAYER_MASK;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.alphaIndex = idx;

      this.artworkMeshes.push(mesh);
      this.artworkMaterials.push(mat);
      rttList.push(mesh);
    });

    this.linearTarget.renderList = rttList;
    this.rebuildOverlayMeshes(drawList);
    this.renderFrame();
  }

  private createMeshFromDrawItem(item: DrawItemSnapshot, idx: number): Mesh {
    const mesh = new Mesh(`hayat-node-${item.nodeId}-${idx}`, this.scene);
    const positions3d = new Float32Array(item.vertexCount * 3);
    for (let v = 0; v < item.vertexCount; v++) {
      positions3d[v * 3] = item.positions[v * 2];
      positions3d[v * 3 + 1] = item.positions[v * 2 + 1];
      positions3d[v * 3 + 2] = 0;
    }

    const vertexData = new VertexData();
    vertexData.positions = positions3d;
    vertexData.uvs = item.uvs;
    vertexData.indices = item.indices;
    vertexData.applyToMesh(mesh, true);
    return mesh;
  }

  private rebuildOverlayMeshes(drawList: DrawListSnapshot): void {
    for (const m of this.overlayMeshes) m.dispose();
    for (const mat of this.overlayMaterials) mat.dispose();
    this.overlayMeshes = [];
    this.overlayMaterials = [];

    if (!this.overlay.showWireframe && !this.overlay.showVertices) {
      return;
    }

    const [wr, wg, wb] = hexToRgbTuple(this.overlay.wireframeColorHex);
    const [vr, vg, vb] = hexToRgbTuple(this.overlay.vertexColorHex);

    if (this.overlay.showWireframe) {
      const lines: Vector3[][] = [];
      for (const item of drawList.items) {
        for (let t = 0; t + 2 < item.indices.length; t += 3) {
          const i0 = item.indices[t];
          const i1 = item.indices[t + 1];
          const i2 = item.indices[t + 2];
          const p0 = new Vector3(item.positions[i0 * 2], item.positions[i0 * 2 + 1], 0.1);
          const p1 = new Vector3(item.positions[i1 * 2], item.positions[i1 * 2 + 1], 0.1);
          const p2 = new Vector3(item.positions[i2 * 2], item.positions[i2 * 2 + 1], 0.1);
          lines.push([p0, p1, p2, p0]);
        }
      }
      if (lines.length > 0) {
        const lineSystem = MeshBuilder.CreateLineSystem(
          'hayat-wireframe-overlay',
          { lines },
          this.scene
        );
        lineSystem.color = new Color3(wr, wg, wb);
        lineSystem.alpha = this.overlay.opacity;
        lineSystem.layerMask = PRESENT_LAYER_MASK;
        lineSystem.renderingGroupId = 1;
        lineSystem.alwaysSelectAsActiveMesh = true;
        this.overlayMeshes.push(lineSystem);
      }
    }

    if (this.overlay.showVertices) {
      const mat = new ShaderMaterial(
        'hayat-vertex-overlay-mat',
        this.scene,
        { vertex: 'hayatOverlay', fragment: 'hayatOverlay' },
        {
          attributes: ['position'],
          uniforms: ['worldViewProjection', 'uColor', 'uOpacity'],
          needAlphaBlending: true,
        }
      );
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      mat.depthFunction = Constants.ALWAYS;
      mat.alphaMode = Constants.ALPHA_PREMULTIPLIED_PORTERDUFF;
      mat.setColor3('uColor', new Color3(vr, vg, vb));
      mat.setFloat('uOpacity', this.overlay.opacity);
      this.overlayMaterials.push(mat);

      const handleSize = this.viewHalfHeight * 0.022;
      for (const item of drawList.items) {
        for (let v = 0; v < item.vertexCount; v++) {
          const vx = item.positions[v * 2];
          const vy = item.positions[v * 2 + 1];
          const marker = new Mesh(`hayat-vtx-${item.nodeId}-${v}`, this.scene);
          const vd = new VertexData();
          vd.positions = [
            vx - handleSize, vy - handleSize, 0.2,
            vx + handleSize, vy - handleSize, 0.2,
            vx + handleSize, vy + handleSize, 0.2,
            vx - handleSize, vy + handleSize, 0.2,
          ];
          vd.indices = [0, 1, 2, 0, 2, 3];
          vd.applyToMesh(marker);
          marker.material = mat;
          marker.layerMask = PRESENT_LAYER_MASK;
          marker.renderingGroupId = 1;
          marker.alwaysSelectAsActiveMesh = true;
          this.overlayMeshes.push(marker);
        }
      }
    }
  }

  renderFrame(): void {
    if (this.disposed) return;
    this.scene.render();
  }

  /**
   * Projects canonical world XY coordinates into top-left canvas pixel coordinates
   * matching the orthographic camera frustum.
   */
  worldToCanvasPixel(worldX: number, worldY: number): { x: number; y: number } {
    const width = this.engine.getRenderWidth();
    const height = this.engine.getRenderHeight();
    const left = this.artworkCamera.orthoLeft ?? -1;
    const right = this.artworkCamera.orthoRight ?? 1;
    const bottom = this.artworkCamera.orthoBottom ?? -1;
    const top = this.artworkCamera.orthoTop ?? 1;

    const u = (worldX - left) / (right - left);
    const vFromBottom = (worldY - bottom) / (top - bottom);
    const x = Math.min(width - 1, Math.max(0, Math.floor(u * width)));
    const y = Math.min(height - 1, Math.max(0, Math.floor((1 - vFromBottom) * height)));
    return { x, y };
  }

  /**
   * Reads a single presentation pixel (sRGB 8-bit RGBA) from the visible canvas framebuffer.
   * Coordinates use top-left origin (x right, y down).
   */
  readPresentationPixel(x: number, y: number): [number, number, number, number] {
    this.renderFrame();
    const gl = this.engine._gl as WebGL2RenderingContext;
    const height = this.engine.getRenderHeight();
    const glY = height - 1 - y;
    const pixel = new Uint8Array(4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(x, glY, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return [pixel[0], pixel[1], pixel[2], pixel[3]];
  }

  /**
   * Reads a single pixel directly from the linear premultiplied offscreen FBO (before sRGB presentation).
   * Returns both the raw linear premultiplied RGBA and the straight 8-bit sRGB PNG export representation.
   */
  readLinearTargetPixel(x: number, y: number): {
    linearPremul: [number, number, number, number];
    straightSrgbExport: [number, number, number, number];
  } {
    this.renderFrame();
    const gl = this.engine._gl as WebGL2RenderingContext;
    const height = this.engine.getRenderHeight();
    const glY = height - 1 - y;

    const rtWrapper = this.linearTarget.renderTarget as unknown as {
      _framebuffer?: WebGLFramebuffer | null;
    } | null;
    const fb = rtWrapper?._framebuffer ?? null;

    let linearPremul: [number, number, number, number];
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    if (
      this.fboTextureType === Constants.TEXTURETYPE_FLOAT ||
      this.fboTextureType === Constants.TEXTURETYPE_HALF_FLOAT
    ) {
      const floatPx = new Float32Array(4);
      gl.readPixels(x, glY, 1, 1, gl.RGBA, gl.FLOAT, floatPx);
      linearPremul = [floatPx[0], floatPx[1], floatPx[2], floatPx[3]];
    } else {
      const bytePx = new Uint8Array(4);
      gl.readPixels(x, glY, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, bytePx);
      linearPremul = [
        bytePx[0] / 255,
        bytePx[1] / 255,
        bytePx[2] / 255,
        bytePx[3] / 255,
      ];
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    return {
      linearPremul,
      straightSrgbExport: unpremultiplyLinearToStraightSrgbU8(linearPremul),
    };
  }

  private clearArtworkMeshes(): void {
    for (const m of this.artworkMeshes) m.dispose();
    for (const mat of this.artworkMaterials) mat.dispose();
    this.artworkMeshes.length = 0;
    this.artworkMaterials.length = 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearArtworkMeshes();
    for (const m of this.overlayMeshes) m.dispose();
    for (const mat of this.overlayMaterials) mat.dispose();
    for (const tex of this.textures.values()) tex.dispose();
    this.textures.clear();
    this.presentQuad.dispose();
    this.presentMaterial.dispose();
    this.linearTarget.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
