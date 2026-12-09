
export interface Emote {
  code: string;
  id: string;
  url: string; // Largest available emote URL (128px for 7TV, 112px for FFZ, 96px for BTTV)
  altUrls?: string[]; // Fallback URLs in preference order (e.g. smaller sizes, other formats)
  zeroWidth: boolean;
  provider: 'twitch' | 'twitch-cheer' | 'kick' | '7tv' | 'bttv' | 'ffz' | 'custom';
}

export interface CustomEmote {
  code: string;
  url: string;
}

export interface EmoteSet {
  [code: string]: Emote;
}

export interface ParsedMessageSegment {
  text: string;
  isEmote: boolean;
  emote?: Emote;
}


export interface TwitchTags {
  emotes?: Record<string, string[]>;
  bits?: string;
  'display-name'?: string;
  color?: string;
  badges?: Record<string, string>;
  [key: string]: unknown;
}

export interface NormalizedChatUser {
  id?: string;
  login: string;
  displayName: string;
  color?: string;
  badges: Record<string, string>;
}

export interface NormalizedChatMessage {
  platform: 'twitch' | 'kick';
  channel: string;
  text: string;
  user: NormalizedChatUser;
  emoteRanges: Record<string, string[]>;
  bits: number;
  rawTags: Record<string, unknown>;
}

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';
export type ChatPlatform = 'twitch' | 'kick';
export type MatterAccessTier = 'stranger' | 'chatter' | 'regular' | 'supporter' | 'event';

// --- Bezier Curve System (inspired by Three-VFX CurveData) ---
export interface CurvePoint {
  pos: [number, number];    // x: 0-1 progress, y: output value
  handleIn?: [number, number];  // Bezier handle in (offset from pos)
  handleOut?: [number, number]; // Bezier handle out (offset from pos)
}

export interface CurveData {
  points: CurvePoint[];
}

export interface AppSettings {
  twitchChannel: string;
  kickChannel: string;
  enableTwitch: boolean;
  enableKick: boolean;
  r3fPreferWebGPU: boolean;
  emoteHeight: number;
  screenPixelScale: number;
  physicsGravity: number;
  physicsDrag: number;
  sustainDuration: number;
  pileDuration: number;
  fadeDuration: number;
  maxParticles: number;
  transparencyThreshold: number;
  destructForce: number;
  animationSpeed: number;
  collisionRepulsion: number;
  particleShape: "square" | "circle";
  trailLength: number;
  destructStyle: "explode" | "drop" | "shatter" | "fountain" | "spiral" | "vortex" | "rise" | "wind" | "bounce" | "firework" | "tornado" | "implode" | "wave" | "rain" | "magnetic" | "chain" | "portal" | "disk_burst" | "cone_spray" | "ring_burst";
  assemblyStyle: "spiral" | "vortex" | "rise" | "implode" | "rain" | "magnetic" | "instant" | "converge" | "random" | "fall" | "orbit" | "slide" | "pop" | "grid";
  assemblyDuration: number;
  paletteSize: 8 | 32 | 42 | 16;
  canvasWidth: number;
  canvasHeight: number;

  maxDuplicateEmotes: number;
  maxTotalDuplicateEmotes: number;
  duplicateChargeEnabled: boolean;
  textCommandEnabled: boolean;
  textMagneticForce: number;
  textVolatileMaterial: MaterialType;
  customEmotes: CustomEmote[];
  eventTriggers: EventTrigger[];
  matterAccessEnabled?: boolean;
  strangerPaletteSize?: 8 | 32 | 42 | 16 | undefined;
  chatterPaletteSize?: 8 | 32 | 42 | 16 | undefined;
  regularPaletteSize?: 8 | 32 | 42 | 16 | undefined;
  supporterPaletteSize?: 8 | 32 | 42 | 16 | undefined;
  eventPaletteSize?: 8 | 32 | 42 | 16 | undefined;
  subscriberFullMatterEnabled?: boolean | undefined;
  vipFullMatterEnabled?: boolean | undefined;
  modFullMatterEnabled?: boolean | undefined;
  bitsBoostEnabled?: boolean | undefined;
  bitsBoostThresholds?: { bits: number; level: 1 | 2 | 3 | 4 | 5; }[] | undefined;
  previewMode: boolean;
  showFPS: boolean;
  theme: "vanilla" | "rosy42" | "lospec500" | "apollo" | "vinik24" | "iridescent_crystal" | "dreamy_forest" | "minecraft64" | "blk_nx64" | "glomzy_07" | "brightday_40" | "comicscapes_50";
  ditheringMethod: "floyd-steinberg" | "atkinson" | "sierra-lite" | "bayer2x2" | "bayer2x2-h" | "bayer2x2-v" | "bayer2x2-d" | "bayer4x4" | "bayer8x8" | "none";
  advancedMaterialDetection: boolean;
  safeEmoteMode: boolean;
  fadeSizeCurve: CurveData | null;
  fadeOpacityCurve: CurveData | null;
  velocityCurve: CurveData | null;
  ambientEmissionLevel: 'off' | 'low' | 'medium' | 'high';
  bloomIntensity: number;
  effectIntensity: number;
  effectLifetime: number;
  settingsVersion: number;
}

export type ParticleState = 'assemble' | 'sustain' | 'destruct' | 'settled' | 'fading';
export type MaterialType =
  'sand' | 'water' | 'lava' | 'acid' | 'fire' | 'gas' | 'gold' | 'slime' | 'wood' |
  'snow' | 'ice' | 'oil' | 'toxic' | 'nitro' | 'alcohol' | 'poison' | 'magic_blue' | 'magic_red' |
  'magic_green' | 'rock' | 'coal' | 'dirt' | 'mud' | 'grass' | 'pink_juice' | 'copper' | 'silver' |
  'lead' | 'iron' | 'glass' | 'diamond' | 'void' | 'honey' | 'wax' | 'fungi' | 'bone' |
  'holy' | 'cursed' | 'molten_iron' | 'molten_gold';

export interface Particle {
  x: number;
  y: number;

  // Physics velocities
  vx: number;
  vy: number;

  // Assembly Start/Target
  sx: number;
  sy: number;
  tx: number;
  ty: number;

  cx: number; // Center X of the original emote
  cy: number; // Center Y of the original emote
  color: string; // rgb string
  alpha: number;
  state: ParticleState;
  timer: number; // Used for state transitions
  id: number;
  shape: 'square' | 'circle';
  material: MaterialType;
  emissionTier?: 8 | 16 | 32 | 42; // Spawn-time access tier; survives material reactions
  variant: 'fire' | 'steam' | 'water' | 'default';
  trail: {x: number, y: number}[];
  trailHead: number; // Write position for circular trail buffer
  // Pooling Helpers
  active: boolean;
  activeIndex: number;

  // Cached hot material properties (baked at spawn + on material change to avoid per-frame lookups in inner loops)
  density: number; // Cached getDensity(material) - used heavily in collision, cellular automata, gas/liquid/powder branching
  // Enhanced Physics Properties (also kept in sync via updateMaterialProperties for convenience)
  temperature: number; // Temperature in Celsius (affects behavior)
  conductivity: number; // Thermal conductivity (0-1)
  viscosity: number; // Fluid viscosity (affects flow)
  charge: number; // Electrical charge (-1 to 1)
  magnetism: number; // Magnetic strength
  health: number; // Durability/health (for erosion/corrosion)
  fuel: number; // Fuel value for combustion
  pressure: number; // Local pressure
  surfaceTension: number; // Surface tension coefficient

  // Animated Emote Support
  clusterId?: string; // Links back to the source cluster for re-sampling
  localX?: number;   // Original pixel X in the composite
  localY?: number;   // Original pixel Y in the composite
  isAnimated?: boolean; // Whether the particle belongs to an animated emote

  // Settling helpers
  settleCount?: number; // How long it has been still
  remainingPileMs?: number; // Once-only remain lifetime, kept when dislodged and resettled

  // Assembly animation helpers
  assemblyAngle?: number; // Initial angle for spiral/vortex/orbit assembly
  assemblyRadius?: number; // Initial radius for spiral/vortex/orbit/implode assembly

  // Material Effects
  bloom?: number; // 0 to 1 glow intensity
  colorShift?: {
    frequency: number; // Speed of change
    amplitude: number; // Max hue/brightness shift
    offset: number;    // Phase offset
  };

  // Destruct Style Effects
  chainReactionPotential?: boolean; // For chain reaction destruct style
  fireworkBurstPending?: boolean; // Firework launch phase before its radial apex burst
  fireworkAscentMs?: number; // Bound the launch phase if gravity cannot create an apex

  // Persistent grid tracking (avoids full grid rebuild each frame)
  gridCellX?: number;
  gridCellY?: number;

  // Combustion System
  isBurning?: boolean;

  // Curve-based lifetime control
  renderScale?: number; // Size multiplier during fade (from fadeSizeCurve)
  renderColorRgb?: {
    source: string;
    r: number;
    g: number;
    b: number;
    baseRgb?: { r: number; g: number; b: number };
  };
}

export interface QueuedEmoteCluster {
  id: string;
  /** Local sandbox ownership; never inferred from asset IDs. */
  preview?: boolean;
  /** Arcade emotes use real material particles at fixed positions. */
  arcade?: { x: number; y: number; size: number };
  base: Emote;
  overlays: Emote[];
  source?: {
    platform: ChatPlatform;
    channel: string;
    login: string;
    displayName: string;
    userId?: string;
    badges: Record<string, string>;
    bits: number;
    accessTier: MatterAccessTier;
  };
}

export interface TextCommand {
  text: string;
  style: 'magnetic' | 'volatile';
  x?: number;
  y?: number;
}

export type SandboxAction =
  | { type: 'emote'; index: number }
  | { type: 'material'; material: MaterialType }
  | { type: 'explosion' | 'vortex' | 'clear' };

export type TriggerType = 'command' | 'cheer' | 'raid' | 'subscription' | 'gift_sub' | 'follow';

export interface EventTrigger {
  id: string;
  enabled: boolean;
  type: TriggerType;

  // Trigger Parameters
  commandName?: string; // for 'command'
  minBits?: number;     // for 'cheer'
  minViewers?: number;  // for 'raid'

  // Action Parameters
  action: {
    type: 'text' | 'explosion' | 'vortex' | 'clear' | 'breakout';
    text?: string;
    textStyle?: 'magnetic' | 'volatile';
    material?: MaterialType;
    force?: number;
    duration?: number;
  };
}

// --- Reaction Animation Effects ---
export type ReactionEffectType =
  | 'steam_puff'     // Water meets fire/lava - white rising particles
  | 'spark_burst'    // Fire spread, metal cooling - yellow/orange sparks
  | 'acid_bubble'    // Acid dissolving - green bubbles
  | 'magic_sparkle'  // Magic reactions - colored sparkles
  | 'glow_pulse'     // Phase transitions - expanding ring
  | 'smoke_plume'    // Burning/combustion - dark rising particles
  | 'splash'         // Liquid hitting surface - small droplets
  | 'embers'         // Fire/lava - glowing floating specks
  | 'acid_fizz'      // Acid dissolving - tiny bubbles/smoke
  | 'explosion_flash' // TNT/Firework burst - bright flash
  | 'dust_scatter'    // Hard impact into granular material
  | 'frost_crackle'   // Freezing crystalline pixels
  | 'vapor_jet'       // Boiling, rising vapor
  | 'shock_ring';     // Expanding radial reaction wave

export interface ReactionEffectParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  size: number;
  color: string;
}

export interface ReactionEffect {
  ambient?: boolean; // Low-budget secondary emission, separate from reactions
  type: ReactionEffectType;
  x: number;
  y: number;
  age: number;        // Current age in ms
  lifetime: number;   // Total lifetime in ms
  color: string;      // Base color
  scale: number;      // Size multiplier
  particles: ReactionEffectParticle[];  // Sub-particles for burst effects
}
