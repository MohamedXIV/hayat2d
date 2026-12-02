import {
  Camera,
  Color3,
  Color4,
  Constants,
  Effect,
  Engine,
  FreeCamera,
  Mesh,
  RawTexture,
  RenderTargetTexture,
  Scene,
  ShaderMaterial,
  Texture,
  Vector2,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import type {
  BlendMode,
  DrawItemSnapshot,
  DrawListSnapshot,
  MaskMode,
  TextureSnapshot,
} from '@hayat2d/sdk';
import {
  convertLinearPremulBufferToTopLeftStraightSrgb,
  convertStraightSrgbToLinearPremulFloat32,
  convertStraightSrgbToLinearPremulHalfFloat,
  getLinearPremulBlendFactors,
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
  /** When set, draws wireframe/vertex overlays only for the selected part so multi-part rigs stay crisp. */
  selectedNodeId?: number | null;
  /** Optional hovered or actively dragged vertex index on the selected part for direct sculpting. */
  activeVertexIndex?: number | null;
  activeVertexColorHex?: string;
}

export interface WarpCageOverlayOptions {
  cols: number;
  rows: number;
  pointsWorld: [number, number][];
  activeHandleIndex?: number | null;
  lineColorHex?: string;
  handleColorHex?: string;
  activeHandleColorHex?: string;
  opacity?: number;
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
  supportedBlendModes: readonly BlendMode[];
  stencilMasking: boolean;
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

const MASK_WRITE_FRAGMENT_SHADER = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uTexture;
uniform float uMaskThreshold;
void main(void) {
  vec4 texPremul = texture2D(uTexture, vUV);
  if (texPremul.a < uMaskThreshold) {
    discard;
  }
  gl_FragColor = vec4(1.0);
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
  Effect.ShadersStore['hayatMaskWriteVertexShader'] = ARTWORK_VERTEX_SHADER;
  Effect.ShadersStore['hayatMaskWriteFragmentShader'] = MASK_WRITE_FRAGMENT_SHADER;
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
  private readonly artworkEntries: {
    nodeId: number;
    textureId: number;
    blendMode: BlendMode;
    maskMode: MaskMode;
    maskThreshold: number;
    maskSourceIds: number[];
    vertexCount: number;
    indexCount: number;
    indices: Uint32Array;
    mesh: Mesh;
    material: ShaderMaterial;
    positions3d: Float32Array;
  }[] = [];
  private readonly maskOnlyEntries: {
    nodeId: number;
    textureId: number;
    vertexCount: number;
    indexCount: number;
    indices: Uint32Array;
    mesh: Mesh;
    positions3d: Float32Array;
  }[] = [];
  private readonly maskSourceLookup = new Map<number, { mesh: Mesh; textureId: number }>();
  private readonly maskWriteMaterial: ShaderMaterial;
  private pendingGlStateApplier: (() => void) | null = null;
  private wireframeSlot: {
    mesh: Mesh;
    positions: Float32Array;
    vertexCount: number;
    indexCount: number;
  } | null = null;
  private verticesSlot: {
    mesh: Mesh;
    positions: Float32Array;
    vertexCount: number;
    indexCount: number;
  } | null = null;
  private activeVertexSlot: {
    mesh: Mesh;
    positions: Float32Array;
    vertexCount: number;
    indexCount: number;
  } | null = null;
  private warpCageLinesSlot: {
    mesh: Mesh;
    positions: Float32Array;
    vertexCount: number;
    indexCount: number;
  } | null = null;
  private warpCageHandlesSlot: {
    mesh: Mesh;
    positions: Float32Array;
    vertexCount: number;
    indexCount: number;
  } | null = null;
  private activeWarpHandleSlot: {
    mesh: Mesh;
    positions: Float32Array;
    vertexCount: number;
    indexCount: number;
  } | null = null;
  private overlaySlotAllocations = 0;
  private readonly wireframeOverlayMat: ShaderMaterial;
  private readonly vertexOverlayMat: ShaderMaterial;
  private readonly activeVertexOverlayMat: ShaderMaterial;
  private readonly warpLineOverlayMat: ShaderMaterial;
  private readonly warpHandleOverlayMat: ShaderMaterial;
  private readonly activeWarpHandleOverlayMat: ShaderMaterial;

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
  private warpCageOverlay: WarpCageOverlayOptions | null = null;
  private viewHalfHeight = 1.65;
  private viewCenterX = 0;
  private viewCenterY = 0;
  private lastDrawList: DrawListSnapshot | null = null;
  private disposed = false;
  private pendingReadyRender = false;
  private rafId: number | null = null;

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
        stencil: true,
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
      supportedBlendModes: ['normal', 'multiply', 'screen', 'additive'],
      stencilMasking: true,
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
    this.presentMaterial.onCompiled = () => this.requestRender();
    this.presentQuad.material = this.presentMaterial;

    // Persistent pre-compiled overlay ShaderMaterials (never recompiled during slider scrubs)
    this.wireframeOverlayMat = new ShaderMaterial(
      'hayat-wireframe-overlay-mat',
      this.scene,
      { vertex: 'hayatOverlay', fragment: 'hayatOverlay' },
      {
        attributes: ['position'],
        uniforms: ['worldViewProjection', 'uColor', 'uOpacity'],
        needAlphaBlending: true,
      }
    );
    this.wireframeOverlayMat.backFaceCulling = false;
    this.wireframeOverlayMat.disableDepthWrite = true;
    this.wireframeOverlayMat.depthFunction = Constants.ALWAYS;
    this.wireframeOverlayMat.alphaMode = Constants.ALPHA_PREMULTIPLIED_PORTERDUFF;
    this.wireframeOverlayMat.fillMode = Constants.MATERIAL_LineListDrawMode;
    this.wireframeOverlayMat.onCompiled = () => this.requestRender();

    this.vertexOverlayMat = new ShaderMaterial(
      'hayat-vertex-overlay-mat',
      this.scene,
      { vertex: 'hayatOverlay', fragment: 'hayatOverlay' },
      {
        attributes: ['position'],
        uniforms: ['worldViewProjection', 'uColor', 'uOpacity'],
        needAlphaBlending: true,
      }
    );
    this.vertexOverlayMat.backFaceCulling = false;
    this.vertexOverlayMat.disableDepthWrite = true;
    this.vertexOverlayMat.depthFunction = Constants.ALWAYS;
    this.vertexOverlayMat.alphaMode = Constants.ALPHA_PREMULTIPLIED_PORTERDUFF;
    this.vertexOverlayMat.onCompiled = () => this.requestRender();

    this.activeVertexOverlayMat = new ShaderMaterial(
      'hayat-active-vertex-overlay-mat',
      this.scene,
      { vertex: 'hayatOverlay', fragment: 'hayatOverlay' },
      {
        attributes: ['position'],
        uniforms: ['worldViewProjection', 'uColor', 'uOpacity'],
        needAlphaBlending: true,
      }
    );
    this.activeVertexOverlayMat.backFaceCulling = false;
    this.activeVertexOverlayMat.disableDepthWrite = true;
    this.activeVertexOverlayMat.depthFunction = Constants.ALWAYS;
    this.activeVertexOverlayMat.alphaMode = Constants.ALPHA_PREMULTIPLIED_PORTERDUFF;
    this.activeVertexOverlayMat.onCompiled = () => this.requestRender();

    // Persistent pre-compiled Warp Deformer cage overlay ShaderMaterials (Slice 10)
    this.warpLineOverlayMat = new ShaderMaterial(
      'hayat-warp-line-overlay-mat',
      this.scene,
      { vertex: 'hayatOverlay', fragment: 'hayatOverlay' },
      {
        attributes: ['position'],
        uniforms: ['worldViewProjection', 'uColor', 'uOpacity'],
        needAlphaBlending: true,
      }
    );
    this.warpLineOverlayMat.backFaceCulling = false;
    this.warpLineOverlayMat.disableDepthWrite = true;
    this.warpLineOverlayMat.depthFunction = Constants.ALWAYS;
    this.warpLineOverlayMat.alphaMode = Constants.ALPHA_PREMULTIPLIED_PORTERDUFF;
    this.warpLineOverlayMat.fillMode = Constants.MATERIAL_LineListDrawMode;
    this.warpLineOverlayMat.onCompiled = () => this.requestRender();

    this.warpHandleOverlayMat = new ShaderMaterial(
      'hayat-warp-handle-overlay-mat',
      this.scene,
      { vertex: 'hayatOverlay', fragment: 'hayatOverlay' },
      {
        attributes: ['position'],
        uniforms: ['worldViewProjection', 'uColor', 'uOpacity'],
        needAlphaBlending: true,
      }
    );
    this.warpHandleOverlayMat.backFaceCulling = false;
    this.warpHandleOverlayMat.disableDepthWrite = true;
    this.warpHandleOverlayMat.depthFunction = Constants.ALWAYS;
    this.warpHandleOverlayMat.alphaMode = Constants.ALPHA_PREMULTIPLIED_PORTERDUFF;
    this.warpHandleOverlayMat.onCompiled = () => this.requestRender();

    this.activeWarpHandleOverlayMat = new ShaderMaterial(
      'hayat-active-warp-handle-overlay-mat',
      this.scene,
      { vertex: 'hayatOverlay', fragment: 'hayatOverlay' },
      {
        attributes: ['position'],
        uniforms: ['worldViewProjection', 'uColor', 'uOpacity'],
        needAlphaBlending: true,
      }
    );
    this.activeWarpHandleOverlayMat.backFaceCulling = false;
    this.activeWarpHandleOverlayMat.disableDepthWrite = true;
    this.activeWarpHandleOverlayMat.depthFunction = Constants.ALWAYS;
    this.activeWarpHandleOverlayMat.alphaMode = Constants.ALPHA_PREMULTIPLIED_PORTERDUFF;
    this.activeWarpHandleOverlayMat.onCompiled = () => this.requestRender();

    // Persistent stencil mask-write ShaderMaterial (alpha threshold discard, no color output)
    this.maskWriteMaterial = new ShaderMaterial(
      'hayat-mask-write-mat',
      this.scene,
      { vertex: 'hayatMaskWrite', fragment: 'hayatMaskWrite' },
      {
        attributes: ['position', 'uv'],
        uniforms: ['worldViewProjection', 'uMaskThreshold'],
        samplers: ['uTexture'],
        needAlphaBlending: false,
      }
    );
    this.maskWriteMaterial.backFaceCulling = false;
    this.maskWriteMaterial.disableDepthWrite = true;
    this.maskWriteMaterial.depthFunction = Constants.ALWAYS;
    this.maskWriteMaterial.onCompiled = () => this.requestRender();
    this.maskWriteMaterial.onBind = () => {
      if (this.pendingGlStateApplier) {
        this.pendingGlStateApplier();
      }
    };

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
      true,
      true
    );
    rtt.activeCamera = this.artworkCamera;
    rtt.clearColor = new Color4(0, 0, 0, 0);
    rtt.renderList = [];
    rtt.wrapU = Texture.CLAMP_ADDRESSMODE;
    rtt.wrapV = Texture.CLAMP_ADDRESSMODE;
    rtt.customRenderFunction = () => {
      this.renderArtworkPassToLinearTarget();
    };
    return rtt;
  }

  /**
   * Renders all visible artwork DrawItems in strict Rust/WASM DrawList back-to-front order
   * into the linear floating-point FBO, executing per-item WebGL2 stencil passes (Mask /
   * DodgeMask from visible or hidden mask-only sources) and exact linear-space premultiplied
   * blend factors (Normal, Multiply, Screen, Additive).
   */
  private renderArtworkPassToLinearTarget(): void {
    const gl = this.engine._gl as WebGL2RenderingContext;
    const applyBlendMode = (blendMode: BlendMode): void => {
      const f = getLinearPremulBlendFactors(blendMode);
      gl.enable(gl.BLEND);
      gl.blendEquationSeparate(gl.FUNC_ADD, gl.FUNC_ADD);
      gl.blendFuncSeparate(f.srcRgb, f.dstRgb, f.srcAlpha, f.dstAlpha);
    };

    for (const entry of this.artworkEntries) {
      const subMesh = entry.mesh.subMeshes?.[0];
      if (!subMesh) continue;

      const resolvedSources: { mesh: Mesh; textureId: number }[] = [];
      if (entry.maskMode !== 'none' && entry.maskSourceIds.length > 0) {
        for (const sourceId of entry.maskSourceIds) {
          const source = this.maskSourceLookup.get(sourceId);
          if (source && this.textures.has(source.textureId)) {
            resolvedSources.push(source);
          }
        }
      }

      const maskingActive = resolvedSources.length > 0;
      if (maskingActive) {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilMask(0xff);
        gl.clearStencil(0);
        gl.clear(gl.STENCIL_BUFFER_BIT);

        let allMasksReady = true;
        for (const source of resolvedSources) {
          const srcSubMesh = source.mesh.subMeshes?.[0];
          const srcTex = this.textures.get(source.textureId);
          if (!srcSubMesh || !srcTex) continue;

          const prevMat = source.mesh.material;
          source.mesh.material = this.maskWriteMaterial;
          this.maskWriteMaterial.setTexture('uTexture', srcTex);
          this.maskWriteMaterial.setFloat('uMaskThreshold', entry.maskThreshold);
          this.scene.resetCachedMaterial();

          if (!this.maskWriteMaterial.isReady(source.mesh, false)) {
            allMasksReady = false;
            source.mesh.material = prevMat;
            continue;
          }

          this.pendingGlStateApplier = () => {
            gl.enable(gl.STENCIL_TEST);
            gl.disable(gl.BLEND);
            gl.colorMask(false, false, false, false);
            gl.stencilMask(0xff);
            gl.stencilFunc(gl.ALWAYS, 1, 0xff);
            gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
          };
          source.mesh.render(srcSubMesh, false);
          this.pendingGlStateApplier = null;
          source.mesh.material = prevMat;
        }

        if (!allMasksReady) {
          gl.colorMask(true, true, true, true);
          gl.disable(gl.STENCIL_TEST);
          gl.stencilMask(0xff);
          continue;
        }

        const passRef = entry.maskMode === 'mask' ? 1 : 0;
        this.pendingGlStateApplier = () => {
          gl.colorMask(true, true, true, true);
          gl.enable(gl.STENCIL_TEST);
          gl.stencilMask(0x00);
          gl.stencilFunc(gl.EQUAL, passRef, 0xff);
          gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
          applyBlendMode(entry.blendMode);
        };
        this.scene.resetCachedMaterial();
        entry.mesh.render(subMesh, false);
        this.pendingGlStateApplier = null;

        gl.disable(gl.STENCIL_TEST);
        gl.stencilMask(0xff);
      } else {
        this.pendingGlStateApplier = () => {
          gl.colorMask(true, true, true, true);
          gl.disable(gl.STENCIL_TEST);
          applyBlendMode(entry.blendMode);
        };
        this.scene.resetCachedMaterial();
        entry.mesh.render(subMesh, false);
        this.pendingGlStateApplier = null;
      }
    }

    // Restore canonical GL state and invalidate Babylon's state cache so presentation & overlays
    // never inherit custom blend factors or stencil state.
    gl.colorMask(true, true, true, true);
    gl.disable(gl.STENCIL_TEST);
    gl.stencilMask(0xff);
    gl.blendEquationSeparate(gl.FUNC_ADD, gl.FUNC_ADD);
    this.engine.wipeCaches(true);
  }

  getDiagnostics(): RendererDiagnostics {
    return { ...this.diagnostics };
  }

  getOverlaySlotStats(): {
    allocations: number;
    wireframeVisible: boolean;
    verticesVisible: boolean;
    activeVertexVisible: boolean;
    warpCageVisible: boolean;
    warpHandlesVisible: boolean;
  } {
    return {
      allocations: this.overlaySlotAllocations,
      wireframeVisible: Boolean(this.wireframeSlot?.mesh.isVisible),
      verticesVisible: Boolean(this.verticesSlot?.mesh.isVisible),
      activeVertexVisible: Boolean(this.activeVertexSlot?.mesh.isVisible),
      warpCageVisible: Boolean(this.warpCageLinesSlot?.mesh.isVisible),
      warpHandlesVisible: Boolean(this.warpCageHandlesSlot?.mesh.isVisible),
    };
  }

  getViewHalfHeight(): number {
    return this.viewHalfHeight;
  }

  setViewHalfHeight(halfHeight: number): void {
    this.viewHalfHeight = Math.max(0.25, Math.min(20, halfHeight));
    this.updateOrthoFrustum();
    let allocatedOverlay = false;
    if (this.lastDrawList) {
      allocatedOverlay = this.rebuildOverlayMeshes(this.lastDrawList);
    }
    allocatedOverlay = this.rebuildWarpCageMeshes() || allocatedOverlay;
    this.renderFrame();
    if (allocatedOverlay) {
      this.scheduleRenderWhenReady();
    }
  }

  getViewCenter(): { x: number; y: number } {
    return { x: this.viewCenterX, y: this.viewCenterY };
  }

  setViewCenter(x: number, y: number): void {
    this.viewCenterX = Math.max(-25, Math.min(25, x));
    this.viewCenterY = Math.max(-25, Math.min(25, y));
    this.updateOrthoFrustum();
    this.renderFrame();
  }

  panByScreenDelta(deltaPxX: number, deltaPxY: number): void {
    const height = Math.max(1, this.engine.getRenderHeight());
    const worldPerPixel = (this.viewHalfHeight * 2) / height;
    this.setViewCenter(
      this.viewCenterX - deltaPxX * worldPerPixel,
      this.viewCenterY + deltaPxY * worldPerPixel
    );
  }

  resetView(defaultHalfHeight = 1.65): void {
    this.viewHalfHeight = defaultHalfHeight;
    this.viewCenterX = 0;
    this.viewCenterY = 0;
    this.updateOrthoFrustum();
    let allocatedOverlay = false;
    if (this.lastDrawList) {
      allocatedOverlay = this.rebuildOverlayMeshes(this.lastDrawList);
    }
    allocatedOverlay = this.rebuildWarpCageMeshes() || allocatedOverlay;
    this.renderFrame();
    if (allocatedOverlay) {
      this.scheduleRenderWhenReady();
    }
  }

  setBackdrop(backdrop: ViewportBackdrop): void {
    this.backdrop = backdrop;
    this.presentMaterial.setInt('uBackdropMode', backdropToModeInt(backdrop));
    this.renderFrame();
  }

  setOverlayOptions(next: Partial<OverlayOptions>): void {
    this.overlay = { ...this.overlay, ...next };
    let allocatedOverlay = false;
    if (this.lastDrawList) {
      allocatedOverlay = this.rebuildOverlayMeshes(this.lastDrawList);
    }
    this.renderFrame();
    if (allocatedOverlay) {
      this.scheduleRenderWhenReady();
    }
  }

  setWarpCageOverlay(cage: WarpCageOverlayOptions | null): void {
    this.warpCageOverlay = cage;
    const allocatedOverlay = this.rebuildWarpCageMeshes();
    this.renderFrame();
    if (allocatedOverlay) {
      this.scheduleRenderWhenReady();
    }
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
      cam.orthoLeft = this.viewCenterX - halfW;
      cam.orthoRight = this.viewCenterX + halfW;
      cam.orthoBottom = this.viewCenterY - halfH;
      cam.orthoTop = this.viewCenterY + halfH;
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

  hasTexture(textureId: number): boolean {
    return this.textures.has(textureId);
  }

  clearTextures(): void {
    for (const tex of this.textures.values()) tex.dispose();
    this.textures.clear();
  }

  /**
   * Consumes an evaluated Rust/WASM DrawList directly without duplicating math in JS.
   * Reuses existing Meshes and compiled ShaderMaterials in-place when topology matches so
   * parameter/transform edits never trigger async WebGL2 shader recompilation or flicker.
   */
  applyDrawList(drawList: DrawListSnapshot): void {
    this.lastDrawList = drawList;
    const maskOnlyItems = drawList.maskOnlyItems ?? [];

    const canReuse =
      this.artworkEntries.length === drawList.items.length &&
      drawList.items.every((item, idx) => {
        const entry = this.artworkEntries[idx];
        if (
          entry.nodeId !== item.nodeId ||
          entry.vertexCount !== item.vertexCount ||
          entry.indexCount !== item.indexCount
        ) {
          return false;
        }
        for (let k = 0; k < item.indexCount; k++) {
          if (entry.indices[k] !== item.indices[k]) return false;
        }
        return true;
      });

    if (canReuse) {
      for (let idx = 0; idx < drawList.items.length; idx++) {
        const item = drawList.items[idx];
        const entry = this.artworkEntries[idx];
        const tex = this.textures.get(item.textureId);
        if (!tex) {
          throw new Error(
            `Texture ${item.textureId} must be uploaded before applying draw item for node ${item.nodeId}`
          );
        }

        const pos3d = entry.positions3d;
        for (let v = 0; v < item.vertexCount; v++) {
          pos3d[v * 3] = item.positions[v * 2];
          pos3d[v * 3 + 1] = item.positions[v * 2 + 1];
          pos3d[v * 3 + 2] = 0;
        }
        entry.mesh.updateVerticesData(VertexBuffer.PositionKind, pos3d, false, false);
        entry.mesh.updateVerticesData(VertexBuffer.UVKind, item.uvs, false, false);
        entry.mesh.refreshBoundingInfo();
        entry.mesh.alphaIndex = idx;

        entry.textureId = item.textureId;
        entry.blendMode = item.blendMode ?? 'normal';
        entry.maskMode = item.maskMode ?? 'none';
        entry.maskThreshold = item.maskThreshold ?? 0.5;
        entry.maskSourceIds = [...(item.maskSourceIds ?? [])];

        entry.material.setTexture('uTexture', tex);
        entry.material.setColor3(
          'uLinearTint',
          new Color3(item.linearTint[0], item.linearTint[1], item.linearTint[2])
        );
        entry.material.setFloat('uOpacity', item.opacity);
      }

      const rebuiltMaskOnly = this.syncMaskOnlyMeshes(maskOnlyItems);
      this.rebuildMaskSourceLookup();
      const allocatedOverlay = this.rebuildOverlayMeshes(drawList);
      this.renderFrame();
      if (allocatedOverlay || rebuiltMaskOnly) {
        this.scheduleRenderWhenReady();
      }
      return;
    }

    this.clearArtworkMeshes();
    const rttList: Mesh[] = [];

    drawList.items.forEach((item, idx) => {
      const { mesh, positions3d } = this.createMeshFromDrawItem(item, idx);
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
      mat.onCompiled = () => this.requestRender();
      mat.onBind = () => {
        if (this.pendingGlStateApplier) {
          this.pendingGlStateApplier();
        }
      };

      mesh.material = mat;
      mesh.layerMask = ARTWORK_LAYER_MASK;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.alphaIndex = idx;

      this.artworkEntries.push({
        nodeId: item.nodeId,
        textureId: item.textureId,
        blendMode: item.blendMode ?? 'normal',
        maskMode: item.maskMode ?? 'none',
        maskThreshold: item.maskThreshold ?? 0.5,
        maskSourceIds: [...(item.maskSourceIds ?? [])],
        vertexCount: item.vertexCount,
        indexCount: item.indexCount,
        indices: new Uint32Array(item.indices),
        mesh,
        material: mat,
        positions3d,
      });
      rttList.push(mesh);
    });

    this.syncMaskOnlyMeshes(maskOnlyItems);
    this.rebuildMaskSourceLookup();
    this.linearTarget.renderList = rttList;
    this.rebuildOverlayMeshes(drawList);
    this.renderFrame();
    this.scheduleRenderWhenReady();
  }

  private syncMaskOnlyMeshes(items: DrawItemSnapshot[]): boolean {
    const canReuse =
      this.maskOnlyEntries.length === items.length &&
      items.every((item, idx) => {
        const entry = this.maskOnlyEntries[idx];
        if (
          entry.nodeId !== item.nodeId ||
          entry.vertexCount !== item.vertexCount ||
          entry.indexCount !== item.indexCount
        ) {
          return false;
        }
        for (let k = 0; k < item.indexCount; k++) {
          if (entry.indices[k] !== item.indices[k]) return false;
        }
        return true;
      });

    if (canReuse) {
      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        const entry = this.maskOnlyEntries[idx];
        const pos3d = entry.positions3d;
        for (let v = 0; v < item.vertexCount; v++) {
          pos3d[v * 3] = item.positions[v * 2];
          pos3d[v * 3 + 1] = item.positions[v * 2 + 1];
          pos3d[v * 3 + 2] = 0;
        }
        entry.mesh.updateVerticesData(VertexBuffer.PositionKind, pos3d, false, false);
        entry.mesh.updateVerticesData(VertexBuffer.UVKind, item.uvs, false, false);
        entry.mesh.refreshBoundingInfo();
        entry.textureId = item.textureId;
      }
      return false;
    }

    this.clearMaskOnlyMeshes();
    items.forEach((item, idx) => {
      const { mesh, positions3d } = this.createMeshFromDrawItem(item, 10000 + idx);
      mesh.material = this.maskWriteMaterial;
      mesh.layerMask = ARTWORK_LAYER_MASK;
      mesh.alwaysSelectAsActiveMesh = false;
      this.maskOnlyEntries.push({
        nodeId: item.nodeId,
        textureId: item.textureId,
        vertexCount: item.vertexCount,
        indexCount: item.indexCount,
        indices: new Uint32Array(item.indices),
        mesh,
        positions3d,
      });
    });
    return items.length > 0;
  }

  private rebuildMaskSourceLookup(): void {
    this.maskSourceLookup.clear();
    for (const entry of this.artworkEntries) {
      this.maskSourceLookup.set(entry.nodeId, {
        mesh: entry.mesh,
        textureId: entry.textureId,
      });
    }
    for (const entry of this.maskOnlyEntries) {
      this.maskSourceLookup.set(entry.nodeId, {
        mesh: entry.mesh,
        textureId: entry.textureId,
      });
    }
  }

  private requestRender(): void {
    if (this.disposed || this.rafId !== null) return;
    if (typeof requestAnimationFrame === 'function') {
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        if (!this.disposed) {
          this.renderFrame();
        }
      });
    }
  }

  private scheduleRenderWhenReady(): void {
    if (this.disposed || this.pendingReadyRender) return;
    this.pendingReadyRender = true;
    this.scene.executeWhenReady(() => {
      this.pendingReadyRender = false;
      this.requestRender();
    });
  }

  private createMeshFromDrawItem(
    item: DrawItemSnapshot,
    idx: number
  ): { mesh: Mesh; positions3d: Float32Array } {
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
    return { mesh, positions3d };
  }

  private createOverlaySlot(
    name: string,
    positions: Float32Array,
    indices: Uint32Array,
    material: ShaderMaterial
  ): {
    mesh: Mesh;
    positions: Float32Array;
    vertexCount: number;
    indexCount: number;
  } {
    const mesh = new Mesh(name, this.scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.applyToMesh(mesh, true);
    mesh.material = material;
    mesh.layerMask = PRESENT_LAYER_MASK;
    mesh.renderingGroupId = 1;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.isVisible = true;
    this.overlaySlotAllocations += 1;
    return {
      mesh,
      positions,
      vertexCount: positions.length / 3,
      indexCount: indices.length,
    };
  }

  private hideOverlaySlot(
    slot: {
      mesh: Mesh;
      positions: Float32Array;
      vertexCount: number;
      indexCount: number;
    } | null
  ): void {
    if (slot) {
      slot.mesh.isVisible = false;
    }
  }

  /**
   * Updates persistent GPU overlay mesh slots in-place via `updateVerticesData` so dragging
   * parameter sliders, sculpting vertices, or zooming never disposes/recreates Babylon meshes
   * or causes single-frame shader readiness flicker. Returns true only when a slot mesh had to
   * be newly allocated (e.g. first enable or topology count change).
   */
  private rebuildOverlayMeshes(drawList: DrawListSnapshot): boolean {
    if (!this.overlay.showWireframe && !this.overlay.showVertices) {
      this.hideOverlaySlot(this.wireframeSlot);
      this.hideOverlaySlot(this.verticesSlot);
      this.hideOverlaySlot(this.activeVertexSlot);
      return false;
    }

    let allocatedAny = false;
    const [wr, wg, wb] = hexToRgbTuple(this.overlay.wireframeColorHex);
    const [vr, vg, vb] = hexToRgbTuple(this.overlay.vertexColorHex);
    const overlayItems =
      this.overlay.selectedNodeId != null
        ? drawList.items.filter((item) => item.nodeId === this.overlay.selectedNodeId)
        : drawList.items;

    // 1. Wireframe overlay slot
    if (this.overlay.showWireframe) {
      let totalTriangles = 0;
      for (const item of overlayItems) {
        totalTriangles += Math.floor(item.indices.length / 3);
      }
      const vertexCount = totalTriangles * 3;
      const indexCount = totalTriangles * 6;

      if (indexCount > 0) {
        this.wireframeOverlayMat.setColor3('uColor', new Color3(wr, wg, wb));
        this.wireframeOverlayMat.setFloat('uOpacity', this.overlay.opacity);

        const canReuse =
          this.wireframeSlot !== null &&
          this.wireframeSlot.vertexCount === vertexCount &&
          this.wireframeSlot.indexCount === indexCount;

        const positions = canReuse
          ? this.wireframeSlot!.positions
          : new Float32Array(vertexCount * 3);

        let pOffset = 0;
        for (const item of overlayItems) {
          for (let t = 0; t + 2 < item.indices.length; t += 3) {
            const i0 = item.indices[t];
            const i1 = item.indices[t + 1];
            const i2 = item.indices[t + 2];
            positions[pOffset++] = item.positions[i0 * 2];
            positions[pOffset++] = item.positions[i0 * 2 + 1];
            positions[pOffset++] = 0.1;
            positions[pOffset++] = item.positions[i1 * 2];
            positions[pOffset++] = item.positions[i1 * 2 + 1];
            positions[pOffset++] = 0.1;
            positions[pOffset++] = item.positions[i2 * 2];
            positions[pOffset++] = item.positions[i2 * 2 + 1];
            positions[pOffset++] = 0.1;
          }
        }

        if (canReuse) {
          this.wireframeSlot!.mesh.updateVerticesData(
            VertexBuffer.PositionKind,
            positions,
            false,
            false
          );
          this.wireframeSlot!.mesh.isVisible = true;
        } else {
          if (this.wireframeSlot) {
            this.wireframeSlot.mesh.dispose();
          }
          const indices = new Uint32Array(indexCount);
          let iOffset = 0;
          for (let tri = 0; tri < totalTriangles; tri++) {
            const base = tri * 3;
            indices[iOffset++] = base;
            indices[iOffset++] = base + 1;
            indices[iOffset++] = base + 1;
            indices[iOffset++] = base + 2;
            indices[iOffset++] = base + 2;
            indices[iOffset++] = base;
          }
          this.wireframeSlot = this.createOverlaySlot(
            'hayat-wireframe-overlay',
            positions,
            indices,
            this.wireframeOverlayMat
          );
          allocatedAny = true;
        }
      } else {
        this.hideOverlaySlot(this.wireframeSlot);
      }
    } else {
      this.hideOverlaySlot(this.wireframeSlot);
    }

    // 2. Vertices & Active Vertex overlay slots
    // Always include ALL vertex handles in `verticesSlot` so hovering/dragging an active vertex
    // never changes `verticesSlot` vertex count or triggers reallocation; `activeVertexSlot`
    // draws directly on top at z = 0.25 with a larger coral highlight quad.
    if (this.overlay.showVertices) {
      let totalVerts = 0;
      for (const item of overlayItems) {
        totalVerts += item.vertexCount;
      }

      const handleSize = this.viewHalfHeight * 0.011;
      const activeHandleSize = this.viewHalfHeight * 0.02;
      const activeIdx = this.overlay.activeVertexIndex ?? null;

      if (totalVerts > 0) {
        this.vertexOverlayMat.setColor3('uColor', new Color3(vr, vg, vb));
        this.vertexOverlayMat.setFloat('uOpacity', this.overlay.opacity);

        const quadVertCount = totalVerts * 4;
        const quadIndexCount = totalVerts * 6;
        const canReuseVerts =
          this.verticesSlot !== null &&
          this.verticesSlot.vertexCount === quadVertCount &&
          this.verticesSlot.indexCount === quadIndexCount;

        const vtxPositions = canReuseVerts
          ? this.verticesSlot!.positions
          : new Float32Array(quadVertCount * 3);

        let vOffset = 0;
        let activeCoords: [number, number] | null = null;
        for (const item of overlayItems) {
          for (let v = 0; v < item.vertexCount; v++) {
            const vx = item.positions[v * 2];
            const vy = item.positions[v * 2 + 1];
            if (activeIdx !== null && v === activeIdx && activeCoords === null) {
              activeCoords = [vx, vy];
            }
            vtxPositions[vOffset++] = vx - handleSize;
            vtxPositions[vOffset++] = vy - handleSize;
            vtxPositions[vOffset++] = 0.2;
            vtxPositions[vOffset++] = vx + handleSize;
            vtxPositions[vOffset++] = vy - handleSize;
            vtxPositions[vOffset++] = 0.2;
            vtxPositions[vOffset++] = vx + handleSize;
            vtxPositions[vOffset++] = vy + handleSize;
            vtxPositions[vOffset++] = 0.2;
            vtxPositions[vOffset++] = vx - handleSize;
            vtxPositions[vOffset++] = vy + handleSize;
            vtxPositions[vOffset++] = 0.2;
          }
        }

        if (canReuseVerts) {
          this.verticesSlot!.mesh.updateVerticesData(
            VertexBuffer.PositionKind,
            vtxPositions,
            false,
            false
          );
          this.verticesSlot!.mesh.isVisible = true;
        } else {
          if (this.verticesSlot) {
            this.verticesSlot.mesh.dispose();
          }
          const vtxIndices = new Uint32Array(quadIndexCount);
          let iOffset = 0;
          for (let q = 0; q < totalVerts; q++) {
            const base = q * 4;
            vtxIndices[iOffset++] = base;
            vtxIndices[iOffset++] = base + 1;
            vtxIndices[iOffset++] = base + 2;
            vtxIndices[iOffset++] = base;
            vtxIndices[iOffset++] = base + 2;
            vtxIndices[iOffset++] = base + 3;
          }
          this.verticesSlot = this.createOverlaySlot(
            'hayat-vertices-overlay',
            vtxPositions,
            vtxIndices,
            this.vertexOverlayMat
          );
          allocatedAny = true;
        }

        if (activeCoords !== null) {
          const [ax, ay] = activeCoords;
          const [ar, ag, ab] = hexToRgbTuple(this.overlay.activeVertexColorHex ?? '#FF6B78');
          this.activeVertexOverlayMat.setColor3('uColor', new Color3(ar, ag, ab));
          this.activeVertexOverlayMat.setFloat('uOpacity', 1.0);

          const canReuseActive = this.activeVertexSlot !== null;
          const activePositions = canReuseActive
            ? this.activeVertexSlot!.positions
            : new Float32Array(12);

          activePositions[0] = ax - activeHandleSize;
          activePositions[1] = ay - activeHandleSize;
          activePositions[2] = 0.25;
          activePositions[3] = ax + activeHandleSize;
          activePositions[4] = ay - activeHandleSize;
          activePositions[5] = 0.25;
          activePositions[6] = ax + activeHandleSize;
          activePositions[7] = ay + activeHandleSize;
          activePositions[8] = 0.25;
          activePositions[9] = ax - activeHandleSize;
          activePositions[10] = ay + activeHandleSize;
          activePositions[11] = 0.25;

          if (canReuseActive) {
            this.activeVertexSlot!.mesh.updateVerticesData(
              VertexBuffer.PositionKind,
              activePositions,
              false,
              false
            );
            this.activeVertexSlot!.mesh.isVisible = true;
          } else {
            const activeIndices = new Uint32Array([0, 1, 2, 0, 2, 3]);
            this.activeVertexSlot = this.createOverlaySlot(
              'hayat-active-vertex-overlay',
              activePositions,
              activeIndices,
              this.activeVertexOverlayMat
            );
            allocatedAny = true;
          }
        } else {
          this.hideOverlaySlot(this.activeVertexSlot);
        }
      } else {
        this.hideOverlaySlot(this.verticesSlot);
        this.hideOverlaySlot(this.activeVertexSlot);
      }
    } else {
      this.hideOverlaySlot(this.verticesSlot);
      this.hideOverlaySlot(this.activeVertexSlot);
    }

    return allocatedAny;
  }

  private rebuildWarpCageMeshes(): boolean {
    const cage = this.warpCageOverlay;
    if (
      !cage ||
      cage.cols < 2 ||
      cage.rows < 2 ||
      cage.pointsWorld.length !== cage.cols * cage.rows
    ) {
      this.hideOverlaySlot(this.warpCageLinesSlot);
      this.hideOverlaySlot(this.warpCageHandlesSlot);
      this.hideOverlaySlot(this.activeWarpHandleSlot);
      return false;
    }

    let allocatedAny = false;
    const { cols, rows, pointsWorld } = cage;
    const opacity = cage.opacity ?? 0.92;
    const [lr, lg, lb] = hexToRgbTuple(cage.lineColorHex ?? '#9B72F2');
    const [hr, hg, hb] = hexToRgbTuple(cage.handleColorHex ?? '#C4A5FF');
    const [ar, ag, ab] = hexToRgbTuple(cage.activeHandleColorHex ?? '#FF6B78');

    // 1. Warp lattice grid lines (z = 0.30)
    const vertexCount = cols * rows;
    const segmentCount = rows * (cols - 1) + (rows - 1) * cols;
    const lineIndexCount = segmentCount * 2;
    this.warpLineOverlayMat.setColor3('uColor', new Color3(lr, lg, lb));
    this.warpLineOverlayMat.setFloat('uOpacity', opacity);

    const canReuseLines =
      this.warpCageLinesSlot !== null &&
      this.warpCageLinesSlot.vertexCount === vertexCount &&
      this.warpCageLinesSlot.indexCount === lineIndexCount;
    const linePositions = canReuseLines
      ? this.warpCageLinesSlot!.positions
      : new Float32Array(vertexCount * 3);

    for (let i = 0; i < vertexCount; i++) {
      const [px, py] = pointsWorld[i];
      linePositions[i * 3] = px;
      linePositions[i * 3 + 1] = py;
      linePositions[i * 3 + 2] = 0.3;
    }

    if (canReuseLines) {
      this.warpCageLinesSlot!.mesh.updateVerticesData(
        VertexBuffer.PositionKind,
        linePositions,
        false,
        false
      );
      this.warpCageLinesSlot!.mesh.isVisible = true;
    } else {
      if (this.warpCageLinesSlot) {
        this.warpCageLinesSlot.mesh.dispose();
      }
      const lineIndices = new Uint32Array(lineIndexCount);
      let idx = 0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols - 1; c++) {
          const i0 = r * cols + c;
          lineIndices[idx++] = i0;
          lineIndices[idx++] = i0 + 1;
        }
      }
      for (let r = 0; r < rows - 1; r++) {
        for (let c = 0; c < cols; c++) {
          const i0 = r * cols + c;
          lineIndices[idx++] = i0;
          lineIndices[idx++] = i0 + cols;
        }
      }
      this.warpCageLinesSlot = this.createOverlaySlot(
        'hayat-warp-cage-lines-overlay',
        linePositions,
        lineIndices,
        this.warpLineOverlayMat
      );
      allocatedAny = true;
    }

    // 2. Warp control point handles (z = 0.34)
    const handleSize = this.viewHalfHeight * 0.017;
    const activeHandleSize = this.viewHalfHeight * 0.026;
    const quadVertCount = vertexCount * 4;
    const quadIndexCount = vertexCount * 6;
    this.warpHandleOverlayMat.setColor3('uColor', new Color3(hr, hg, hb));
    this.warpHandleOverlayMat.setFloat('uOpacity', 0.95);

    const canReuseHandles =
      this.warpCageHandlesSlot !== null &&
      this.warpCageHandlesSlot.vertexCount === quadVertCount &&
      this.warpCageHandlesSlot.indexCount === quadIndexCount;
    const handlePositions = canReuseHandles
      ? this.warpCageHandlesSlot!.positions
      : new Float32Array(quadVertCount * 3);

    let hOffset = 0;
    for (let i = 0; i < vertexCount; i++) {
      const [hx, hy] = pointsWorld[i];
      handlePositions[hOffset++] = hx - handleSize;
      handlePositions[hOffset++] = hy - handleSize;
      handlePositions[hOffset++] = 0.34;
      handlePositions[hOffset++] = hx + handleSize;
      handlePositions[hOffset++] = hy - handleSize;
      handlePositions[hOffset++] = 0.34;
      handlePositions[hOffset++] = hx + handleSize;
      handlePositions[hOffset++] = hy + handleSize;
      handlePositions[hOffset++] = 0.34;
      handlePositions[hOffset++] = hx - handleSize;
      handlePositions[hOffset++] = hy + handleSize;
      handlePositions[hOffset++] = 0.34;
    }

    if (canReuseHandles) {
      this.warpCageHandlesSlot!.mesh.updateVerticesData(
        VertexBuffer.PositionKind,
        handlePositions,
        false,
        false
      );
      this.warpCageHandlesSlot!.mesh.isVisible = true;
    } else {
      if (this.warpCageHandlesSlot) {
        this.warpCageHandlesSlot.mesh.dispose();
      }
      const handleIndices = new Uint32Array(quadIndexCount);
      let hi = 0;
      for (let q = 0; q < vertexCount; q++) {
        const base = q * 4;
        handleIndices[hi++] = base;
        handleIndices[hi++] = base + 1;
        handleIndices[hi++] = base + 2;
        handleIndices[hi++] = base;
        handleIndices[hi++] = base + 2;
        handleIndices[hi++] = base + 3;
      }
      this.warpCageHandlesSlot = this.createOverlaySlot(
        'hayat-warp-cage-handles-overlay',
        handlePositions,
        handleIndices,
        this.warpHandleOverlayMat
      );
      allocatedAny = true;
    }

    // 3. Active hovered/dragged warp handle highlight (z = 0.38)
    const activeIdx = cage.activeHandleIndex ?? null;
    if (activeIdx !== null && activeIdx >= 0 && activeIdx < vertexCount) {
      const [ax, ay] = pointsWorld[activeIdx];
      this.activeWarpHandleOverlayMat.setColor3('uColor', new Color3(ar, ag, ab));
      this.activeWarpHandleOverlayMat.setFloat('uOpacity', 1.0);

      const canReuseActive = this.activeWarpHandleSlot !== null;
      const activePositions = canReuseActive
        ? this.activeWarpHandleSlot!.positions
        : new Float32Array(12);

      activePositions[0] = ax - activeHandleSize;
      activePositions[1] = ay - activeHandleSize;
      activePositions[2] = 0.38;
      activePositions[3] = ax + activeHandleSize;
      activePositions[4] = ay - activeHandleSize;
      activePositions[5] = 0.38;
      activePositions[6] = ax + activeHandleSize;
      activePositions[7] = ay + activeHandleSize;
      activePositions[8] = 0.38;
      activePositions[9] = ax - activeHandleSize;
      activePositions[10] = ay + activeHandleSize;
      activePositions[11] = 0.38;

      if (canReuseActive) {
        this.activeWarpHandleSlot!.mesh.updateVerticesData(
          VertexBuffer.PositionKind,
          activePositions,
          false,
          false
        );
        this.activeWarpHandleSlot!.mesh.isVisible = true;
      } else {
        const activeIndices = new Uint32Array([0, 1, 2, 0, 2, 3]);
        this.activeWarpHandleSlot = this.createOverlaySlot(
          'hayat-active-warp-handle-overlay',
          activePositions,
          activeIndices,
          this.activeWarpHandleOverlayMat
        );
        allocatedAny = true;
      }
    } else {
      this.hideOverlaySlot(this.activeWarpHandleSlot);
    }

    return allocatedAny;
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
   * Inverse of `worldToCanvasPixel`: unprojects top-left render pixel coordinates
   * into canonical Y-up world coordinates using the orthographic camera frustum.
   */
  canvasPixelToWorld(pixelX: number, pixelY: number): { x: number; y: number } | null {
    const width = this.engine.getRenderWidth();
    const height = this.engine.getRenderHeight();
    if (width <= 0 || height <= 0) return null;
    const left = this.artworkCamera.orthoLeft ?? -1;
    const right = this.artworkCamera.orthoRight ?? 1;
    const bottom = this.artworkCamera.orthoBottom ?? -1;
    const top = this.artworkCamera.orthoTop ?? 1;

    const u = pixelX / width;
    const vFromBottom = 1 - pixelY / height;
    return {
      x: left + u * (right - left),
      y: bottom + vFromBottom * (top - bottom),
    };
  }

  /**
   * Unprojects CSS canvas-local pointer offsets (`clientX - rect.left`, `clientY - rect.top`)
   * into canonical Y-up world coordinates independently of display pixel density.
   */
  canvasOffsetToWorld(offsetX: number, offsetY: number): { x: number; y: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const left = this.artworkCamera.orthoLeft ?? -1;
    const right = this.artworkCamera.orthoRight ?? 1;
    const bottom = this.artworkCamera.orthoBottom ?? -1;
    const top = this.artworkCamera.orthoTop ?? 1;

    const u = offsetX / rect.width;
    const vFromBottom = 1 - offsetY / rect.height;
    return {
      x: left + u * (right - left),
      y: bottom + vFromBottom * (top - bottom),
    };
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

  /**
   * Captures the entire offscreen linear-premultiplied artwork FBO (free of editor overlays
   * and checkerboard backdrops) as a canonical top-left straight-alpha 8-bit sRGB RGBA buffer
   * ready for halo-free transparent PNG and sprite sheet export.
   */
  captureLinearRgbaFrame(): {
    width: number;
    height: number;
    straightSrgbRgba: Uint8ClampedArray;
  } {
    this.renderFrame();
    const gl = this.engine._gl as WebGL2RenderingContext;
    const size = this.linearTarget.getSize();
    const width = Math.max(1, size.width);
    const height = Math.max(1, size.height);

    const rtWrapper = this.linearTarget.renderTarget as unknown as {
      _framebuffer?: WebGLFramebuffer | null;
    } | null;
    const fb = rtWrapper?._framebuffer ?? null;

    const isFloat =
      this.fboTextureType === Constants.TEXTURETYPE_FLOAT ||
      this.fboTextureType === Constants.TEXTURETYPE_HALF_FLOAT;

    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    let rawBuf: Float32Array | Uint8Array;
    if (isFloat) {
      const floatBuf = new Float32Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, floatBuf);
      rawBuf = floatBuf;
    } else {
      const byteBuf = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, byteBuf);
      rawBuf = byteBuf;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    return {
      width,
      height,
      straightSrgbRgba: convertLinearPremulBufferToTopLeftStraightSrgb(
        rawBuf,
        width,
        height,
        isFloat
      ),
    };
  }

  private clearArtworkMeshes(): void {
    for (const entry of this.artworkEntries) {
      entry.mesh.dispose();
      entry.material.dispose();
    }
    this.artworkEntries.length = 0;
    this.maskSourceLookup.clear();
  }

  private clearMaskOnlyMeshes(): void {
    for (const entry of this.maskOnlyEntries) {
      entry.mesh.dispose();
    }
    this.maskOnlyEntries.length = 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.clearArtworkMeshes();
    this.clearMaskOnlyMeshes();
    this.maskWriteMaterial.dispose();
    this.wireframeSlot?.mesh.dispose();
    this.wireframeSlot = null;
    this.verticesSlot?.mesh.dispose();
    this.verticesSlot = null;
    this.activeVertexSlot?.mesh.dispose();
    this.activeVertexSlot = null;
    this.warpCageLinesSlot?.mesh.dispose();
    this.warpCageLinesSlot = null;
    this.warpCageHandlesSlot?.mesh.dispose();
    this.warpCageHandlesSlot = null;
    this.activeWarpHandleSlot?.mesh.dispose();
    this.activeWarpHandleSlot = null;
    this.wireframeOverlayMat.dispose();
    this.vertexOverlayMat.dispose();
    this.activeVertexOverlayMat.dispose();
    this.warpLineOverlayMat.dispose();
    this.warpHandleOverlayMat.dispose();
    this.activeWarpHandleOverlayMat.dispose();
    this.clearTextures();
    this.presentQuad.dispose();
    this.presentMaterial.dispose();
    this.linearTarget.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
