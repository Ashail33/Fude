/**
 * HD 3D overworld renderer (three.js). The map becomes a lit diorama: a
 * perspective camera tilted over the ground, extruded buildings, standing
 * pixel-art cards with real sun shadows, lantern point lights, bloom,
 * tilt-shift and the per-map colour grade. All art is the game's own pixel
 * art, upscaled 4× with Scale2x and rendered at device resolution.
 *
 * It extends the 2D Renderer so the world logic, sprite animation state,
 * footfall effects and camera springs are shared; small 2D effects (puffs,
 * quest markers, prompts, particles, the battle transition) are drawn on
 * the 2D canvas, now a transparent overlay, at positions projected through
 * the 3D camera.
 */
import * as THREE from 'three'
import { type SpriteId } from '../art'
import { animAt } from '../art'
import { PAL } from '../art/palette'
import { tileCanvas, tileFrame, tileVariant, type TileId } from '../art/tiles'
import { fxChosen, fxQuality, onFxQuality, QualityGovernor, touchDevice, type FxLevel } from '../fx/quality'
import { DIRS, WALK_SPEED, npcState, springStep, walkFrame, type World } from '../world/engine'
import { Renderer, safeSprite, wpos, type RenderInfo } from '../world/render'
import type { Entity, GameMap, Pt } from '../world/types'
import { Atlas } from './atlas'
import { ANCHOR, animateDyn, buildDiorama, voxDepth, VS, type Diorama, type TerrainUniforms } from './build'
import { Post } from './post'
import { voxelGeometry, voxelMaterial } from './voxel'
import { buildModel, hasModel, type Model } from './models/chars'
import { glbModel, glbReady } from './models/glb'
import { Mesher, toonMaterial } from './models/kit'
import { addProp } from './models/props'
import { propAsset, propTime, requestProps } from './models/propglb'
import { HdAtlas, requestTextures, texCount } from './hdtex'
import { buildCurtains, magicFx, type Curtain } from './fx3d'

const FOV = 30
const PITCH = (40 * Math.PI) / 180
/** >1 shows more of the map than the 2D view at the same scale. */
const ZOOM = 0.85
const ZOOM_MIN = 0.5
/** Camera views: the angled diorama, straight overhead, or through the mage's eyes. */
export type CamMode = 'iso' | 'top' | 'fp'
export const CAM_MODES: CamMode[] = ['iso', 'top', 'fp']
const PITCHES: Record<CamMode, number> = { iso: PITCH, top: (78 * Math.PI) / 180, fp: 0 }
const FP_FOV = 68
/** Eye height above the ground in first person (tiles). */
const FP_EYE = 1.15
const ZOOM_MAX = 1.9
const N_LIGHTS = 8
const REDUCED = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Whether this browser can run the 3D view. */
export function canRender3D(): boolean {
  try {
    const c = document.createElement('canvas')
    // Avoid loading the 3D world on a software renderer unless explicitly requested.
    return !!c.getContext('webgl2', { failIfMajorPerformanceCaveat: !fxChosen() })
  } catch {
    return false
  }
}

const DIR_YAW: Record<string, number> = { down: 0, right: Math.PI / 2, up: Math.PI, left: -Math.PI / 2 }

interface Card {
  mesh: THREE.Mesh
  /** Smooth character model (null → the mesh shows a prop or voxel fallback). */
  model: Model | null
  modelKey: string
  /** Current / target yaw (turn toward the facing direction). */
  yaw: number
  blob: THREE.Mesh | null
  seen: number
  ghost: boolean
}

function blobTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31)
  grad.addColorStop(0, 'rgba(20,10,30,0.75)')
  grad.addColorStop(0.6, 'rgba(20,10,30,0.35)')
  grad.addColorStop(1, 'rgba(20,10,30,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export class Renderer3D extends Renderer {
  gl: THREE.WebGLRenderer
  glCanvas: HTMLCanvasElement
  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 400)
  level: FxLevel
  private governor: QualityGovernor
  private unsubQ: () => void
  private post: Post | null = null
  private atlas = new Atlas(2, 2048)
  private uTime = { value: 0 }
  private cardMat: THREE.MeshLambertMaterial
  private groundMat: THREE.MeshLambertMaterial
  private skirt: THREE.Mesh
  private dio: Diorama | null = null
  private hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1)
  private sun = new THREE.DirectionalLight(0xffffff, 1)
  private points: THREE.PointLight[] = []
  private cards = new Map<object, Card>()
  private tileKeys = new WeakMap<Entity, object>()
  private voxMat: THREE.MeshLambertMaterial
  private ghostMat: THREE.MeshLambertMaterial
  private toonMat: THREE.MeshToonMaterial
  private ghostToon: THREE.MeshToonMaterial
  private propGeo = new Map<TileId, THREE.BufferGeometry | null>()
  /** HD wall/roof/cliff faces and their material. */
  private hd = new HdAtlas()
  /** Light curtains across the map's exits. */
  private curtains: Curtain[] = []
  private hdMat = new THREE.MeshLambertMaterial({ map: this.hd.tex, side: THREE.DoubleSide })
  /** Terrain shader inputs (filled per map by buildDiorama). */
  private terrainU: TerrainUniforms = { uTerrain: { value: 0 }, uIds: { value: null }, uLayers: { value: null }, uMapSize: { value: new THREE.Vector2(1, 1) } }
  private blobGeo: THREE.PlaneGeometry
  private blobMat: THREE.MeshBasicMaterial
  private frameNo = 0
  private cssW = 1
  private cssH = 1
  private dist = 20
  /** Visible ground around the camera target: far/near edge offsets and half widths. */
  private foot = { zTop: -8, zBot: 6, halfTop: 10, halfMid: 8 }
  private tgt = new THREE.Vector3()
  private v3 = new THREE.Vector3()
  private ray = new THREE.Raycaster()
  private ndc = new THREE.Vector2()
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  private lastT = 0
  private frameDt = 1 / 60
  private talkingTo: Entity | null = null
  /** Current camera view (saved). */
  camMode: CamMode = 'iso'
  /** Smoothed first-person look direction (yaw, radians). */
  private fpYaw = Math.PI
  /** Called when the WebGL context is lost. */
  onLost?: () => void

  constructor(canvas: HTMLCanvasElement) {
    super(canvas, false)
    const q = fxQuality()
    // phones and tablets start a step down unless the player chose 'high' themselves
    this.level = q === 'low' || (q === 'high' && !fxChosen() && touchDevice()) ? 2 : 3
    // The 3D view never goes below level 1 (no post-processing); it climbs back
    // up to the player's choice once loading hitches have passed.
    this.governor = new QualityGovernor(this.level, { threshold: 24, floor: 1 })
    this.governor.ceiling = q === 'low' ? 2 : 3
    this.unsubQ = onFxQuality((nq) => {
      if (nq !== 'high' && nq !== 'low') return
      const lv = nq === 'low' ? 2 : 3
      this.governor.reset(lv, lv)
      this.applyLevel(lv)
    })
    this.glCanvas = document.createElement('canvas')
    this.glCanvas.className = 'ow-canvas ow-3d'
    canvas.parentElement?.insertBefore(this.glCanvas, canvas)
    this.gl = new THREE.WebGLRenderer({ canvas: this.glCanvas, antialias: true, powerPreference: 'high-performance' })
    // phones drop the GPU context under memory pressure: let the overworld switch to 2D
    this.glCanvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      this.onLost?.()
    })
    this.gl.shadowMap.enabled = true
    this.gl.shadowMap.type = THREE.PCFShadowMap
    this.gl.outputColorSpace = THREE.SRGBColorSpace

    const uTime = this.uTime
    this.cardMat = new THREE.MeshLambertMaterial({ map: this.atlas.tex, alphaTest: 0.5, side: THREE.DoubleSide })
    this.cardMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uTime
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aSway;\nuniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vec4 swW = modelMatrix * vec4(transformed, 1.0);
          transformed.x += (sin(uTime * 1.3 + swW.x * 0.7 + swW.z * 0.45) * 0.8 + sin(uTime * 2.9 + swW.x * 1.9) * 0.25) * aSway;`,
        )
    }
    this.groundMat = new THREE.MeshLambertMaterial()
    this.groundMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uTime
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;')
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vWPos; uniform float uTime;
          float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
          float wetK = 0.0; vec3 glint = vec3(0.0);`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          {
            vec3 sc = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(1.0 / 2.2));
            if (sc.b > 0.34 && sc.b > sc.r + 0.2 && sc.b > sc.g + 0.06) {
              vec2 w = floor(vWPos.xz * 64.0) / 4.0;
              float sh = sin(w.x * 0.31 + w.y * 0.83 - uTime * 1.5) * sin(w.y * 0.47 - w.x * 0.12 + uTime * 0.8);
              diffuseColor.rgb += vec3(0.03, 0.05, 0.07) * smoothstep(0.5, 1.0, sh);
              float h = h21(floor(w));
              if (h > 0.985) glint = vec3(0.9, 0.95, 1.0) * smoothstep(0.6, 1.0, sin(uTime * (1.2 + h * 30.0) + h * 91.0)) * 0.8;
            }
          }`,
        )
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += glint;')
      // HD terrain: per-tile painted materials blended with soft, wavy edges;
      // the remaining pixel art (bridges, carpets…) is an overlay on top
      Object.assign(sh.uniforms, this.terrainU)
      sh.fragmentShader = sh.fragmentShader
        .replace(
          'float wetK = 0.0;',
          `uniform float uTerrain; uniform sampler2D uIds; uniform highp sampler2DArray uLayers; uniform vec2 uMapSize;
          float vn(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
          vec4 layerCol(vec4 id, vec2 p) {
            float L = floor(id.r * 255.0 + 0.5);
            float wat = floor(id.g * 255.0 + 0.5);
            if (wat > 0.5) {
              vec2 q = p * 0.35;
              vec3 a = texture(uLayers, vec3(q + vec2(uTime * 0.02, uTime * 0.012), L)).rgb;
              vec3 b = texture(uLayers, vec3(q * 1.37 + vec2(-uTime * 0.015, uTime * 0.018), L)).rgb;
              vec3 c = (a + b) * 0.5;
              return vec4(wat > 1.5 ? c * vec3(0.6, 0.7, 0.85) : c, 1.0);
            }
            return vec4(texture(uLayers, vec3(p * 0.5, L)).rgb, 0.0);
          }
          vec4 terrainCol(vec2 p) {
            vec2 q = p - 0.5;
            vec2 c = floor(q);
            vec2 f = q - c;
            float n = vn(p * 2.7) * 0.6 + vn(p * 6.3) * 0.4 - 0.5;
            vec2 w = smoothstep(0.22, 0.78, clamp(f + n * 0.45, 0.0, 1.0));
            ivec2 mx = ivec2(uMapSize) - 1;
            ivec2 a = clamp(ivec2(c), ivec2(0), mx);
            ivec2 b = clamp(ivec2(c) + 1, ivec2(0), mx);
            vec4 i00 = texelFetch(uIds, a, 0);
            vec4 i10 = texelFetch(uIds, ivec2(b.x, a.y), 0);
            vec4 i01 = texelFetch(uIds, ivec2(a.x, b.y), 0);
            vec4 i11 = texelFetch(uIds, b, 0);
            if (i00 == i10 && i00 == i01 && i00 == i11) return layerCol(i00, p);
            return layerCol(i00, p) * (1.0 - w.x) * (1.0 - w.y) + layerCol(i10, p) * w.x * (1.0 - w.y) + layerCol(i01, p) * (1.0 - w.x) * w.y + layerCol(i11, p) * w.x * w.y;
          }
          float wetK = 0.0;`,
        )
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
            vec4 sampledDiffuseColor = texture2D(map, vMapUv);
            if (uTerrain > 0.5) {
              // the plane runs past the map: the overlay only covers the map itself
              vec2 ouv = vec2(vWPos.x / uMapSize.x, 1.0 - vWPos.z / uMapSize.y);
              vec4 ov = texture2D(map, clamp(ouv, 0.0, 1.0));
              ov.a *= step(0.0, ouv.x) * step(ouv.x, 1.0) * step(0.0, ouv.y) * step(ouv.y, 1.0);
              vec4 tc = terrainCol(vWPos.xz);
              float ww = tc.a;
              // a soft line of foam where water meets the shore
              vec3 t = tc.rgb + vec3(0.7, 0.8, 0.85) * smoothstep(0.1, 0.42, ww) * smoothstep(0.88, 0.55, ww) * (0.45 + 0.35 * sin(uTime * 1.6 + vWPos.x * 3.1 + vWPos.z * 2.3));
              // beyond the edge the world dims a little as it recedes
              float outD = max(max(-vWPos.x, vWPos.x - uMapSize.x), max(-vWPos.z, vWPos.z - uMapSize.y));
              t *= mix(1.0, 0.72, smoothstep(0.0, 10.0, outD));
              diffuseColor.rgb *= mix(t, ov.rgb, ov.a);
            } else diffuseColor *= sampledDiffuseColor;
          #endif`,
        )
    }
    this.groundMat.userData.terrain = this.terrainU

    const skirtMat = new THREE.MeshLambertMaterial({ color: 0x1e3a2a })
    this.skirt = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2), skirtMat)
    this.skirt.position.y = -0.03
    this.skirt.receiveShadow = true
    this.scene.add(this.skirt)

    this.voxMat = voxelMaterial(uTime)
    this.ghostMat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false, opacity: 0.4 })
    this.toonMat = toonMaterial(uTime)
    this.ghostToon = toonMaterial(uTime, { transparent: true })
    this.ghostToon.depthWrite = false
    this.blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    this.blobMat = new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.55 })

    this.scene.add(this.hemi)
    this.sun.castShadow = true
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.03
    this.sun.shadow.radius = 3
    this.scene.add(this.sun, this.sun.target)
    for (let i = 0; i < N_LIGHTS; i++) {
      const p = new THREE.PointLight(0xffc080, 0, 4, 1.6)
      this.points.push(p)
      this.scene.add(p)
    }
    this.particleLift = 22
    this.markerLights = false
    try {
      const c = localStorage.getItem('fude.cam') as CamMode | null
      if (c && CAM_MODES.includes(c)) this.camMode = c
    } catch {
      /* private mode */
    }
    this.bindZoom()
    this.applyLevel(this.level, true)
  }

  private applyLevel(l: FxLevel, init = false) {
    const lv = Math.max(1, l) as FxLevel
    this.level = lv
    if (!init) this.governor.reset(lv)
    const size = lv >= 3 ? 2048 : 1024
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size)
      this.sun.shadow.map?.dispose()
      this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget
    }
    this.sun.castShadow = lv >= 2
    if (lv >= 2 && !this.post) this.post = new Post(this.gl, this.scene, this.camera, lv >= 3 ? 4 : 0)
    if (lv < 2 && this.post) {
      this.post.dispose()
      this.post = null
    }
    this.post?.setGrade(this.grade, lv)
    this.sceneryShadows()
    if (!init) this.resize3D()
  }

  /** Forests of instanced scenery only cast shadows at the top quality level. */
  private sceneryShadows() {
    for (const c of this.dio?.voxels.children ?? []) if (c.userData.scenery) c.castShadow = this.level >= 3
  }

  private pixelRatio(): number {
    return this.level >= 3 ? Math.min(this.dpr, 2) : this.level === 2 ? Math.min(this.dpr, 1.25) : 1
  }

  override dispose() {
    super.dispose()
    this.zoomOff?.()
    this.unsubQ()
    this.dio?.dispose()
    this.post?.dispose()
    this.atlas.dispose()
    this.gl.dispose()
    this.glCanvas.remove()
  }

  override resize(cssW: number, cssH: number, dpr: number) {
    super.resize(cssW, cssH, dpr)
    this.cssW = cssW
    this.cssH = cssH
    if (this.stage) this.stage.style.transform = ''
    this.resize3D()
  }

  private resize3D() {
    const pr = this.pixelRatio()
    this.gl.setPixelRatio(pr)
    this.gl.setSize(this.cssW, this.cssH, false)
    this.glCanvas.style.width = `${this.cssW}px`
    this.glCanvas.style.height = `${this.cssH}px`
    this.post?.setSize(this.cssW, this.cssH, pr)
    this.camera.aspect = this.cssW / Math.max(1, this.cssH)
    this.frame3D()
    this.snapNext = true
  }

  /** Camera distance, ground footprint and fog for the current size and zoom. */
  private frame3D() {
    const cam = this.camera
    const inside = this.map?.spec.interior ? 0.82 : 1
    const tanHalf = Math.tan(((FOV / 2) * Math.PI) / 180)
    if (this.camMode === 'fp') {
      cam.fov = FP_FOV
      cam.near = 0.08
      cam.far = 80
      cam.updateProjectionMatrix()
      const near = this.map?.spec.interior ? 5 : 9
      const far = this.map?.spec.interior ? 16 : 34
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.near = near
        this.scene.fog.far = far
      } else this.scene.fog = new THREE.Fog(this.fogColor(), near, far)
      return
    }
    cam.fov = FOV
    cam.near = 0.5
    // show about as many tiles across as the 2D view (at least 10), fewer inside small rooms
    const viewTiles = Math.min(cam.aspect < 0.8 ? 10 : 30, Math.max(10, (this.viewW / 16) * ZOOM)) * inside * this.zoom
    this.dist = viewTiles / 2 / (tanHalf * cam.aspect)
    // phones on their side: frame by the short (vertical) side, so characters stay as big as in portrait
    if (cam.aspect > 1.2 && this.cssH < 560) this.dist = (11 * inside * this.zoom) / 2 / tanHalf
    // overhead sees less depth per tile: pull back a little so the view covers a similar area
    if (this.camMode === 'top') this.dist *= 1.08
    cam.far = this.dist * 4
    cam.updateProjectionMatrix()
    // ground footprint relative to the target
    const tx = this.tgt.x
    const tz = this.tgt.z
    this.placeCamera(0, 0)
    const hit = (x: number, y: number) => {
      this.ndc.set(x, y)
      this.ray.setFromCamera(this.ndc, cam)
      const p = new THREE.Vector3()
      return this.ray.ray.intersectPlane(this.plane, p) ?? p.set(0, 0, -this.dist)
    }
    const top = hit(0, 1)
    const bot = hit(0, -1)
    this.foot = { zTop: top.z, zBot: bot.z, halfTop: Math.abs(hit(1, 1).x), halfMid: Math.abs(hit(1, 0).x) }
    this.placeCamera(tx, tz)
    const far = this.map?.spec.interior ? 3 : 2.4
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = this.dist * 0.95
      this.scene.fog.far = this.dist * far
    } else this.scene.fog = new THREE.Fog(this.fogColor(), this.dist * 0.95, this.dist * far)
  }

  /** Switch the camera view (saved for next time). */
  setCamMode(m: CamMode) {
    if (m === this.camMode) return
    this.camMode = m
    try {
      localStorage.setItem('fude.cam', m)
    } catch {
      /* private mode */
    }
    // tilt-shift suits the diorama views only
    if (this.post) this.post.setGrade(this.grade, this.level)
    this.frame3D()
    this.snapNext = true
  }

  // ─── zoom (wheel / pinch / + −) ────────────────────────────────
  /** Current and target zoom (1 = default; <1 closer, >1 further). */
  zoom = 1
  private zoomTo = 1
  private pinch: { d: number; z: number } | null = null
  private zoomOff: (() => void) | null = null

  setZoom(z: number) {
    this.zoomTo = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z))
    try {
      localStorage.setItem('fude.zoom', this.zoomTo.toFixed(3))
    } catch {
      /* private mode */
    }
  }

  private bindZoom() {
    try {
      const z = Number(localStorage.getItem('fude.zoom'))
      if (z >= ZOOM_MIN && z <= ZOOM_MAX) this.zoom = this.zoomTo = z
    } catch {
      /* ignore */
    }
    const el = this.stage
    if (!el) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      // trackpad pinch arrives as ctrl+wheel with small deltas
      const k = e.ctrlKey ? 0.01 : 0.0015
      this.setZoom(this.zoomTo * Math.exp(e.deltaY * k))
    }
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    const tstart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        this.pinch = { d: dist(e.touches), z: this.zoomTo }
        this.pinchStarted = true
      }
    }
    const tmove = (e: TouchEvent) => {
      if (!this.pinch || e.touches.length !== 2) return
      e.preventDefault()
      this.setZoom(this.pinch.z * (this.pinch.d / Math.max(1, dist(e.touches))))
    }
    const tend = (e: TouchEvent) => {
      if (e.touches.length < 2) this.pinch = null
    }
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (e.key === '+' || e.key === '=') this.setZoom(this.zoomTo / 1.2)
      else if (e.key === '-' || e.key === '_') this.setZoom(this.zoomTo * 1.2)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('touchstart', tstart, { passive: true })
    el.addEventListener('touchmove', tmove, { passive: false })
    el.addEventListener('touchend', tend)
    el.addEventListener('touchcancel', tend)
    window.addEventListener('keydown', key)
    this.zoomOff = () => {
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('touchstart', tstart)
      el.removeEventListener('touchmove', tmove)
      el.removeEventListener('touchend', tend)
      el.removeEventListener('touchcancel', tend)
      window.removeEventListener('keydown', key)
    }
  }

  /** A pinch began: cancel the tap-to-walk its first finger started. */
  private pinchStarted = false

  /** Ease toward the target zoom; returns true while it changes. */
  private stepZoom(dt: number): boolean {
    const d = this.zoomTo - this.zoom
    if (Math.abs(d) < 0.0005) {
      if (this.zoom === this.zoomTo) return false
      this.zoom = this.zoomTo
    } else this.zoom += d * Math.min(1, dt * 12)
    this.frame3D()
    return true
  }

  private fogColor(): THREE.Color {
    const m = this.map
    if (m?.spec.interior) return new THREE.Color(m.spec.bg ?? '#0b0a14')
    const g = this.grade
    return new THREE.Color(g.sun[0] * 0.55 * g.ambient[0], g.sun[1] * 0.6 * g.ambient[1], g.sun[2] * 0.7 * g.ambient[2]).convertSRGBToLinear()
  }

  private placeCamera(x: number, z: number) {
    const d = this.dist
    const pitch = PITCHES[this.camMode] || PITCH
    this.camera.position.set(x, Math.sin(pitch) * d, z + Math.cos(pitch) * d)
    this.tgt.set(x, 0, z)
    this.camera.lookAt(this.tgt)
    this.camera.updateMatrixWorld()
  }

  override setMap(m: GameMap) {
    super.setMap(m)
    for (const c of this.cards.values()) this.dropCard(c)
    this.cards.clear()
    this.buildDio(m)
    this.applyGrade()
    this.resize3D()
    // generated prop models stream in; rebuild the diorama once this map's are ready
    const ids = new Set<TileId>(['chest', 'chest-open'])
    for (const a of [m.obj, m.over]) for (const id of a) if (id) ids.add(id)
    for (const e of m.spec.entities) if (e.tile) ids.add(e.tile)
    const count = () => [...ids].filter((id) => propAsset(id)).length + texCount()
    const before = count()
    void Promise.all([requestProps(ids), requestTextures()]).then(() => {
      if (this.map === m && count() > before) this.buildDio(m)
    })
  }

  private buildDio(m: GameMap) {
    if (this.dio) {
      this.scene.remove(this.dio.ground, this.dio.statics, this.dio.dynamic, this.dio.voxels)
      this.dio.dispose()
    }
    const up = Math.max(0, Math.min(2, Math.floor(Math.log2(4096 / (Math.max(m.w, m.h) * 16)))))
    this.dio = buildDiorama(m, this.atlas, this.cardMat, this.groundMat, up, this.voxMat, this.toonMat, this.hd, this.hdMat)
    this.scene.add(this.dio.ground, this.dio.statics, this.dio.dynamic, this.dio.voxels)
    for (const c of this.curtains) {
      this.scene.remove(c.mesh)
      c.mesh.geometry.dispose()
      ;(c.mesh.material as THREE.Material).dispose()
    }
    this.curtains = buildCurtains(m)
    for (const c of this.curtains) this.scene.add(c.mesh)
    this.sceneryShadows()
    this.atlas.flush()
  }

  /** Lights, fog and sky from the map's grade. */
  private applyGrade() {
    const m = this.map!
    const g = this.grade
    const K = Math.PI
    const amb = new THREE.Color(g.ambient[0], g.ambient[1], g.ambient[2])
    const night = g.night
    const interior = !!m.spec.interior
    this.hemi.color.copy(amb).multiplyScalar(1.0)
    this.hemi.groundColor.copy(amb).multiplyScalar(0.55)
    this.hemi.intensity = (night ? 0.75 : 0.62) * K * 0.45
    const sunCol = interior ? new THREE.Color(1, 0.85, 0.7) : night ? new THREE.Color(0.55, 0.65, 1) : new THREE.Color(g.sun[0], g.sun[1] * 1.05, g.sun[2] * 1.2)
    this.sun.color.copy(sunCol)
    this.sun.intensity = (interior ? 0.35 : night ? 0.45 : 0.95) * K * 0.42 * ((amb.r + amb.g + amb.b) / 3 + 0.25)
    const bg = new THREE.Color(m.spec.bg ?? (interior ? '#0b0a14' : PAL.leafDark))
    ;(this.skirt.material as THREE.MeshLambertMaterial).color.copy(bg)
    this.scene.background = bg.clone().multiplyScalar(0.6)
    this.scene.fog = new THREE.Fog(this.fogColor(), this.dist * 0.95, this.dist * (interior ? 3 : 2.4))
    this.post?.setGrade(g, this.level)
  }

  // ─── camera ──────────────────────────────────────────────────────
  private updateCamera3D(world: World, dt: number) {
    const m = this.map!
    const pl = world.player
    const pp = wpos(pl, this.p0)
    if (this.camMode === 'fp') {
      this.fpCamera(world, pp, dt)
      return
    }
    const moving = pl.t < 1
    const d = DIRS[pl.dir]
    const look = REDUCED ? 0 : moving ? (world.vel > WALK_SPEED * 1.35 ? 26 : 14) : 7
    const cs = this.camS
    if (this.snapNext || REDUCED) {
      cs.x = d.x * look
      cs.y = d.y * look * 0.7
      cs.vx = cs.vy = 0
    } else springStep(cs, d.x * look, d.y * look * 0.7, 4.2, 1, dt)
    const fs = this.fudeS
    const fp = wpos(world.fude, this.p1)
    if (this.snapNext || Math.abs(fs.x - fp.x) + Math.abs(fs.y - fp.y) > 56) {
      fs.x = fp.x
      fs.y = fp.y
      fs.vx = fs.vy = 0
    } else {
      const f = world.fude
      const k = f.t < 1 ? world.vel * 16 * ((2 * 0.7) / 10) * 0.65 : 0
      springStep(fs, fp.x + (f.x - f.px) * k, fp.y + (f.y - f.py) * k, 10, 0.7, dt)
    }
    this.snapNext = false
    let tx = (pp.x + 8 + cs.x) / 16
    let tz = (pp.y + 10 + cs.y) / 16
    const F = this.foot
    const half = F.halfMid
    tx = m.w <= half * 2 ? m.w / 2 : Math.max(half, Math.min(m.w - half, tx))
    const span = F.zBot - F.zTop
    // allow a little overscan at the far edge: tall trees fill it
    const lo = -F.zTop - 1.2
    const hi = m.h - F.zBot - 0.4
    tz = m.h + 1.6 <= span || lo > hi ? m.h / 2 + 0.4 : Math.max(lo, Math.min(hi, tz))
    if (this.shake > 0) {
      tx += ((Math.random() - 0.5) * this.shake) / 16
      tz += ((Math.random() - 0.5) * this.shake) / 16
      this.shake = Math.max(0, this.shake - dt * 30)
    }
    this.placeCamera(tx, tz)
    // 2D overlay reference (particle wrapping, tile maths)
    this.camF.x = tx * 16 - this.viewW / 2
    this.camF.y = tz * 16 - this.viewH / 2
    this.cam.x = Math.floor(this.camF.x)
    this.cam.y = Math.floor(this.camF.y)
    // sun + its shadow frustum follow the target, snapped to shadow texels (no shimmer)
    const ext = Math.max(half, -F.zTop) + 3
    const sc = this.sun.shadow.camera
    if (sc.right !== ext) {
      sc.left = -ext
      sc.right = ext
      sc.top = ext
      sc.bottom = -ext
      sc.near = 0.5
      sc.far = 80
      sc.updateProjectionMatrix()
    }
    const texel = (ext * 2) / this.sun.shadow.mapSize.x
    const sx = Math.round(tx / texel) * texel
    const sz = Math.round((tz - 2) / texel) * texel
    this.sun.target.position.set(sx, 0, sz)
    this.sun.position.set(sx - 12, 26, sz + 14)
    this.sun.target.updateMatrixWorld()
  }

  /** First person: eyes at the mage's head, turning smoothly with the way they face. */
  private fpCamera(world: World, pp: Pt, dt: number) {
    const pl = world.player
    // DIR_YAW is the model's turn; the camera looks along it (down = toward +z)
    const want = (DIR_YAW[pl.dir] ?? 0) + Math.PI
    let d = want - this.fpYaw
    while (d > Math.PI) d -= Math.PI * 2
    while (d < -Math.PI) d += Math.PI * 2
    this.fpYaw = this.snapNext || REDUCED ? want : this.fpYaw + d * Math.min(1, dt * 9)
    this.snapNext = false
    const fx = -Math.sin(this.fpYaw)
    const fz = -Math.cos(this.fpYaw)
    const ex = (pp.x + 8) / 16
    const ez = pp.y / 16 + ANCHOR
    // a gentle bob while walking
    const bob = pl.t < 1 && !REDUCED ? Math.abs(Math.sin((pl.steps + pl.t) * Math.PI)) * 0.04 : 0
    this.camera.position.set(ex - fx * 0.15, FP_EYE + bob, ez - fz * 0.15)
    this.tgt.set(ex + fx * 6, 0.55, ez + fz * 6)
    this.camera.lookAt(this.tgt)
    this.camera.updateMatrixWorld()
    this.camF.x = ex * 16 - this.viewW / 2
    this.camF.y = ez * 16 - this.viewH / 2
    this.cam.x = Math.floor(this.camF.x)
    this.cam.y = Math.floor(this.camF.y)
    // sun and shadows cover the ground ahead
    const ext = 16
    const sc = this.sun.shadow.camera
    if (sc.right !== ext) {
      sc.left = sc.bottom = -ext
      sc.right = sc.top = ext
      sc.near = 0.5
      sc.far = 80
      sc.updateProjectionMatrix()
    }
    const texel = (ext * 2) / this.sun.shadow.mapSize.x
    const sx = Math.round((ex + fx * 7) / texel) * texel
    const sz = Math.round((ez + fz * 7) / texel) * texel
    this.sun.target.position.set(sx, 0, sz)
    this.sun.position.set(sx - 12, 26, sz + 14)
    this.sun.target.updateMatrixWorld()
  }

  override snap() {
    this.snapNext = true
  }

  // ─── projection helpers ─────────────────────────────────────────
  protected override proj(wx: number, wy: number, h: number, out: Pt): Pt {
    const v = this.v3.set(wx / 16, (h / 16) * VS, wy / 16).project(this.camera)
    const k = this.dpr / this.scale
    if (v.z > 1) {
      // behind the camera (first person): keep markers off screen
      out.x = out.y = -9999
      return out
    }
    out.x = ((v.x + 1) / 2) * this.cssW * k
    out.y = ((1 - v.y) / 2) * this.cssH * k
    return out
  }

  override toScreen(wx: number, wy: number, out: Pt): Pt {
    const v = this.v3.set(wx / 16, 0.4, wy / 16).project(this.camera)
    out.x = ((v.x + 1) / 2) * this.cssW
    out.y = ((1 - v.y) / 2) * this.cssH
    return out
  }

  override playerScreen(world: World, out: Pt): Pt {
    const p = wpos(world.player, this.p1)
    const v = this.v3.set((p.x + 8) / 16, 0.55 * VS, p.y / 16 + ANCHOR).project(this.camera)
    out.x = ((v.x + 1) / 2) * this.cssW
    out.y = ((1 - v.y) / 2) * this.cssH
    return out
  }

  override tileAt(cssX: number, cssY: number): Pt {
    this.ndc.set((cssX / this.cssW) * 2 - 1, -((cssY / this.cssH) * 2 - 1))
    this.ray.setFromCamera(this.ndc, this.camera)
    const p = this.ray.ray.intersectPlane(this.plane, this.v3)
    if (!p) return { x: -1, y: -1 }
    return { x: Math.floor(p.x), y: Math.floor(p.z) }
  }

  // ─── characters and entity objects ──────────────────────────────
  private card(key: object, blob: boolean): Card {
    let c = this.cards.get(key)
    if (!c) {
      const mesh = new THREE.Mesh(undefined, this.toonMat)
      mesh.castShadow = true
      mesh.receiveShadow = true
      this.scene.add(mesh)
      let b: THREE.Mesh | null = null
      if (blob) {
        b = new THREE.Mesh(this.blobGeo, this.blobMat)
        b.renderOrder = 1
        this.scene.add(b)
      }
      c = { mesh, model: null, modelKey: '', yaw: 0, blob: b, seen: 0, ghost: false }
      this.cards.set(key, c)
    }
    c.seen = this.frameNo
    return c
  }

  private dropCard(c: Card) {
    this.scene.remove(c.mesh)
    if (c.blob) this.scene.remove(c.blob)
    if (c.model) {
      this.scene.remove(c.model.root)
      c.model.dispose()
    }
  }

  private blobAt(c: Card, x: number, y: number, z: number, w: number) {
    if (!c.blob) return
    c.blob.position.set(x, 0.015, z)
    const s = w * Math.max(0.35, 1 - y * 0.6)
    c.blob.scale.set(s, 1, s * 0.62)
  }

  /** Show a smooth character model (built on first use / outfit change) at (x, y, z), facing `dir`. */
  private setModel(c: Card, id: string, outfit: string, x: number, y: number, z: number, dir: string, phase: number, moving: boolean, run: boolean, now: number, talking = false) {
    // a generated 3D model replaces the built-in toy one as soon as it has loaded
    const glb = !c.ghost && glbReady(id)
    const key = `${id}|${outfit}|${glb ? 'glb' : 'toy'}`
    if (c.modelKey !== key) {
      if (c.model) {
        this.scene.remove(c.model.root)
        c.model.dispose()
      }
      c.model = (glb ? glbModel(id) : null) ?? buildModel(id, c.ghost ? this.ghostToon : this.toonMat, outfit)
      c.modelKey = key
      c.mesh.visible = false
      this.scene.add(c.model.root)
    }
    const m = c.model!
    m.root.position.set(x, y, z)
    const want = DIR_YAW[dir] ?? 0
    let d = want - c.yaw
    while (d > Math.PI) d -= Math.PI * 2
    while (d < -Math.PI) d += Math.PI * 2
    c.yaw += d * Math.min(1, this.frameDt * 12)
    m.root.rotation.y = c.yaw
    m.update(phase, moving, run, now / 1000, talking)
    this.blobAt(c, x, y, z, m.shadow)
  }

  /** Voxel fallback for sprites without a smooth model. */
  private setVoxel(c: Card, canvas: HTMLCanvasElement, x: number, y: number, z: number, depth = 8) {
    const g = voxelGeometry(canvas, depth)
    if (c.mesh.geometry !== g) c.mesh.geometry = g
    if (c.mesh.material !== this.voxMat && !c.ghost) c.mesh.material = this.voxMat
    c.mesh.visible = true
    c.mesh.position.set(x, y, z)
    this.blobAt(c, x, y, z, 0.62 * (canvas.width / 16))
  }

  /** Smooth prop model for an entity tile (cached geometry per tile id). */
  private setProp(c: Card, tile: TileId, x: number, y: number, z: number): boolean {
    const pa = c.ghost ? null : (magicFx(tile) ?? propAsset(tile))
    if (pa) {
      if (c.mesh.geometry !== pa.geometry) c.mesh.geometry = pa.geometry
      if (c.mesh.material !== pa.material) c.mesh.material = pa.material
      c.mesh.visible = true
      c.mesh.position.set(x, y, z)
      return true
    }
    let g = this.propGeo.get(tile)
    if (g === undefined) {
      const m = new Mesher(1.2)
      g = addProp(m, tile, [0, 0, 0], { v: 0, x: 3, y: 5, nb: 0 }) ? m.geometry() : null
      this.propGeo.set(tile, g)
    }
    if (!g) return false
    if (c.mesh.geometry !== g) c.mesh.geometry = g
    if (c.ghost ? c.mesh.material !== this.ghostToon : c.mesh.material !== this.toonMat) c.mesh.material = c.ghost ? this.ghostToon : this.toonMat
    c.mesh.visible = true
    c.mesh.position.set(x, y, z)
    return true
  }

  private setGhost(c: Card, ghost: boolean, now: number) {
    if (ghost !== c.ghost) {
      c.ghost = ghost
      const vox = c.mesh.material === this.voxMat || c.mesh.material === this.ghostMat
      c.mesh.material = ghost ? (vox ? this.ghostMat : this.ghostToon) : vox ? this.voxMat : this.toonMat
      c.mesh.castShadow = !ghost
      if (c.model && c.modelKey.endsWith('|glb')) c.modelKey = ''
      else c.model?.root.traverse((o) => {
        const mm = o as THREE.Mesh
        if (mm.isMesh) {
          mm.material = ghost ? this.ghostToon : this.toonMat
          mm.castShadow = !ghost
        }
      })
    }
    // faint enough to read as "not yet", solid enough to find on grass
    if (ghost) this.ghostMat.opacity = this.ghostToon.opacity = 0.62 + 0.14 * Math.sin(now / 180)
  }

  private player3D(world: World, now: number, info: RenderInfo) {
    const w = world.player
    const st = this.animOf(w, w.dir)
    const p = wpos(w, this.p0)
    const moving = w.t < 1
    const dir = this.shownDir(st, w.dir, now)
    const run = moving && world.vel > WALK_SPEED * 1.35
    const frame = moving ? walkFrame(w.steps, w.t) : 0
    if (moving && (frame === 0 || frame === 2) && frame !== st.lastFrame) this.footfall(world, w, run, now, !st.wasMoving)
    st.lastFrame = moving ? frame : -1
    st.wasMoving = moving
    const pc = this.card(w, true)
    this.setModel(pc, 'mage', info.outfit, (p.x + 8) / 16, 0, p.y / 16 + ANCHOR, dir, w.steps + Math.min(1, w.t), moving, run, now)
    // first person: we are the mage
    const me = this.camMode !== 'fp'
    if (pc.model) pc.model.root.visible = me
    if (pc.blob) pc.blob.visible = me
  }

  private fude3D(world: World, now: number) {
    const w = world.fude
    const st = this.animOf(w, w.dir)
    const s = this.fudeS
    const dir = this.shownDir(st, w.dir, now)
    const moving = w.t < 1 || Math.abs(s.vx) + Math.abs(s.vy) > 12
    const hover = (5 + Math.sin(now / 1100) * 1.5) / 16
    this.setModel(this.card(w, true), 'fude', '', (s.x + 8) / 16, hover * VS, s.y / 16 + ANCHOR - 0.04, dir, now / 400, moving, false, now)
  }

  private entity3D(e: Entity, now: number, info: RenderInfo) {
    const ghost = info.ghosts.has(e.spec.id)
    const p = wpos(e, this.p0)
    let tile: TileId | undefined = e.spec.tile
    let hop = 0
    if (e.spec.kind === 'chest') {
      tile = info.opened.has(e.spec.id) ? 'chest-open' : 'chest'
      const ca = this.chestAnim
      if (ca && ca.e === e) {
        const t = now - ca.at
        if (t < 110) tile = 'chest'
        else if (t < 420) hop = Math.sin(((t - 110) / 310) * Math.PI) * 3
        else if (t > 1100) this.chestAnim = null
      }
    }
    if (tile) {
      let key = this.tileKeys.get(e)
      if (!key) this.tileKeys.set(e, (key = {}))
      const c = this.card(key, false)
      if (!this.setProp(c, tile, p.x / 16 + 0.5, (hop / 16) * VS, p.y / 16 + 0.55)) {
        const cnv = tileCanvas(tile, tileVariant(tile, e.x, e.y), tileFrame(tile, now, e.x, e.y), 0, tile)
        this.setVoxel(c, cnv, p.x / 16 + 0.5, (hop / 16) * VS, p.y / 16 + ANCHOR, voxDepth(tile))
      }
      this.setGhost(c, ghost, now)
    }
    const sprite = e.spec.sprite as SpriteId | undefined
    if (!sprite) return
    const c = this.card(e, true)
    const st = this.animOf(e, e.dir)
    const dir = e.big ? 'down' : this.shownDir(st, e.dir, now)
    if (hasModel(sprite)) {
      const moving = e.t < 1
      const phase = moving ? npcState(e).steps - 1 + e.t : 0
      const x = e.big ? (p.x + 16) / 16 : (p.x + 8) / 16
      const z = e.big ? p.y / 16 + 0.6 : p.y / 16 + ANCHOR + (tile ? 0.02 : 0)
      this.setModel(c, sprite, '', x, 0, z, dir, phase, moving, false, now, this.talkingTo === e)
    } else if (e.big) {
      const cnv = safeSprite(sprite, { frame: Math.floor(now / 450) % 2 })
      if (cnv) this.setVoxel(c, cnv, (p.x + 16) / 16, (Math.sin(now / 420) / 16) * VS, p.y / 16 + 0.95, 10)
    } else {
      const moving = e.t < 1
      let frame = 0
      let blink = false
      const sd = (e.hx * 7 + e.hy * 3) % 11
      if (moving) frame = walkFrame(npcState(e).steps - 1, e.t)
      else ({ frame, blink } = animAt('idle', now, { seed: sd }))
      const cnv = this.frameCanvas(st, sprite, dir, moving ? 'walk' : 'idle', frame, blink, '')
      if (cnv) this.setVoxel(c, cnv, (p.x + 8) / 16, 0, p.y / 16 + ANCHOR)
    }
    this.setGhost(c, ghost, now)
  }

  // ─── lights ──────────────────────────────────────────────────────
  private lights3D(world: World, now: number, info: RenderInfo) {
    const list = this.frameLights(world, now, info)
    const pp = wpos(world.player, this.p1)
    const g = this.grade
    const tx = this.tgt.x * 16
    const tz = this.tgt.z * 16
    // nearest lights to the view centre (partial selection, no allocation beyond the pool)
    const pick: number[] = []
    const dist: number[] = []
    for (let i = 0; i < list.length; i++) {
      const l = list[i]
      const d = Math.abs(l.x - tx) + Math.abs(l.y - tz) * 1.3
      if (d > 420) continue
      let j = pick.length
      if (j >= N_LIGHTS && d >= dist[N_LIGHTS - 1]) continue
      if (j < N_LIGHTS) {
        pick.push(i)
        dist.push(d)
      } else j = N_LIGHTS - 1
      while (j > 0 && dist[j - 1] > d) {
        pick[j] = pick[j - 1]
        dist[j] = dist[j - 1]
        j--
      }
      pick[j] = i
      dist[j] = d
    }
    const K = this.map?.spec.interior ? 3.6 : g.night ? 6 : 3.2
    for (let k = 0; k < N_LIGHTS; k++) {
      const pl = this.points[k]
      if (k >= pick.length) {
        pl.intensity = 0
        continue
      }
      const l = list[pick[k]]
      const fl = l.flicker ? 1 - l.flicker * (0.5 + 0.5 * Math.sin(now * 0.017 + l.seed * 7) * Math.sin(now * 0.041 + l.seed)) : 1
      pl.color.setRGB(l.color[0], l.color[1], l.color[2])
      // lights carried by the mage / Fude sit high and soft so they don't wash out the characters
      const carried = Math.abs(l.x - pp.x - 8) + Math.abs(l.y - pp.y) < 40
      pl.intensity = l.intensity * g.lights * fl * K * (carried ? 0.4 : 1)
      pl.distance = (l.r / 16) * (carried ? 3.2 : 2.4)
      // above and in front of the source, so it lights its surroundings rather than blowing out its own model
      pl.position.set(l.x / 16, carried ? 2.4 : 1.35, l.y / 16 + 0.7)
    }
  }

  // ─── battle transition ──────────────────────────────────────────
  override startBattleFx(now: number) {
    this.render3D(now)
    const snap = document.createElement('canvas')
    snap.width = this.canvas.width
    snap.height = this.canvas.height
    const k = this.dpr
    snap.getContext('2d')!.drawImage(this.glCanvas, 0, 0, this.glCanvas.width, this.glCanvas.height, 0, 0, this.cssW * k, this.cssH * k)
    snap.getContext('2d')!.drawImage(this.canvas, 0, 0)
    this.battleFx = { start: now, snap }
    this.glCanvas.style.visibility = 'hidden'
  }

  private render3D(now: number) {
    const pl = this.v3.set(this.tgt.x, 0.5, this.tgt.z).project(this.camera)
    if (this.post && this.camMode === 'fp' && this.post.tiltH.enabled) this.post.tiltH.enabled = this.post.tiltV.enabled = false
    if (this.post) this.post.render(now, (pl.y + 1) / 2 - 0.02, this.tgt.x, this.tgt.z)
    else this.gl.render(this.scene, this.camera)
  }

  // ─── frame ───────────────────────────────────────────────────────
  override draw(world: World, now: number, dt: number, info: RenderInfo) {
    const m = this.map
    if (!m || !this.dio) return
    this.frameNo++
    const ms = this.lastT ? now - this.lastT : 16
    this.lastT = now
    // very slow frames still count (capped), so a struggling GPU steps down too
    const was = this.level
    const nl = this.governor.push(Math.min(ms, 240))
    if (nl !== null) {
      console.info(`[3d] ${nl < was ? 'frame time high' : 'running smoothly'} — quality level ${nl}`)
      this.applyLevel(nl)
    }
    this.uTime.value = now / 1000
    propTime.value = this.uTime.value
    this.frameDt = dt
    this.stepZoom(dt)
    if (this.pinchStarted) {
      this.pinchStarted = false
      world.path = []
      this.tap = null
    }
    this.updateCamera3D(world, dt)

    if (!this.chestSeen) this.chestSeen = new Set(info.opened)
    else if (info.opened.size !== this.chestSeen.size) {
      for (const e of world.ents)
        if (e.spec.kind === 'chest' && info.opened.has(e.spec.id) && !this.chestSeen.has(e.spec.id)) {
          this.chestAnim = { e, at: now }
          this.puff(e.x * 16 + 8, e.y * 16 + 4, 'spark', now + 110, 0, true)
        }
      this.chestSeen = new Set(info.opened)
    }

    animateDyn(this.dio, this.atlas, now)
    this.atlas.flush()
    this.talkingTo = world.talking
    for (const e of world.ents) this.entity3D(e, now, info)
    this.fude3D(world, now)
    this.player3D(world, now, info)
    for (const [k, c] of this.cards)
      if (c.seen !== this.frameNo) {
        this.dropCard(c)
        this.cards.delete(k)
      }
    this.lights3D(world, now, info)

    const ctx = this.ctx
    if (this.battleFx) {
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
      if (this.battleFx.snap) ctx.drawImage(this.battleFx.snap, 0, 0)
      this.drawBattleFx(now)
      return
    }
    if (this.glCanvas.style.visibility) this.glCanvas.style.visibility = ''
    this.render3D(now)

    // 2D overlay: effects projected through the 3D camera
    const b = this.b
    b.imageSmoothingEnabled = false
    b.clearRect(0, 0, this.vw, this.vh)
    this.drawPuffs(now)
    // exits glow in 3D: ease each curtain between open and locked
    for (const c of this.curtains) {
      const want = c.cells.some((ex) => info.exitLocked(ex)) ? 1 : 0
      c.locked.value += (want - c.locked.value) * Math.min(1, dt * 4)
    }
    for (const e of world.ents) {
      const mk = info.markers.get(e.spec.id)
      if (mk) this.drawMarker(e, mk, now)
    }
    this.drawPrompt(world, now, info)
    this.drawTap(now)
    this.updateParticles(dt, now)
    ctx.imageSmoothingEnabled = false
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    ctx.drawImage(this.buf, 0, 0, this.vw * this.scale, this.vh * this.scale)
  }

  /** Debug info for the dev console. */
  info() {
    const r = this.gl.info.render
    return { level: this.level, calls: r.calls, tris: r.triangles, pr: this.gl.getPixelRatio(), atlas: this.atlas }
  }
}
