import { z } from 'zod';
import type { AppSettings, MaterialType, EventTrigger, CurveData, CustomEmote } from '../types';
import { MATERIAL_REGISTRY } from './materialRegistry';

const MATERIAL_TYPES = Object.keys(MATERIAL_REGISTRY) as [MaterialType, ...MaterialType[]];
const materialTypeSchema = z.enum(MATERIAL_TYPES);

const THEMES = ['vanilla', 'rosy42', 'lospec500', 'apollo', 'vinik24', 'iridescent_crystal',
  'dreamy_forest', 'minecraft64', 'blk_nx64', 'glomzy_07', 'brightday_40', 'comicscapes_50'] as const;

const DESTRUCT_STYLES = ['explode', 'drop', 'shatter', 'fountain', 'spiral', 'vortex', 'rise',
  'wind', 'bounce', 'firework', 'tornado', 'implode', 'wave', 'rain', 'magnetic', 'chain',
  'portal', 'disk_burst', 'cone_spray', 'ring_burst'] as const;

const ASSEMBLY_STYLES = ['instant', 'converge', 'random', 'fall', 'rise', 'spiral', 'vortex',
  'implode', 'rain', 'orbit', 'slide', 'pop', 'grid', 'magnetic'] as const;

const DITHERING = ['floyd-steinberg', 'atkinson', 'sierra-lite', 'bayer2x2', 'bayer2x2-h',
  'bayer2x2-v', 'bayer2x2-d', 'bayer4x4', 'bayer8x8', 'none'] as const;

const curvePointSchema = z.object({
  pos: z.tuple([z.number(), z.number()]),
  handleIn: z.optional(z.tuple([z.number(), z.number()])),
  handleOut: z.optional(z.tuple([z.number(), z.number()])),
});

const paletteSizeSchema = z.union([
  z.literal(8),
  z.literal(16),
  z.literal(32),
  z.literal(42),
]);

const curveDataSchema: z.ZodType<CurveData> = z.object({
  points: z.array(curvePointSchema),
});

const eventTriggerActionSchema = z.object({
  type: z.enum(['text', 'explosion', 'vortex', 'clear', 'breakout'] as const),
  text: z.optional(z.string()),
  textStyle: z.optional(z.enum(['magnetic', 'volatile'] as const)),
  material: z.optional(materialTypeSchema),
  force: z.optional(z.number()),
  duration: z.optional(z.number()),
});

const eventTriggerSchema: z.ZodType<EventTrigger> = z.object({
  id: z.string(),
  enabled: z.boolean(),
  type: z.enum(['command', 'cheer', 'raid', 'subscription', 'gift_sub', 'follow'] as const),
  commandName: z.optional(z.string()),
  minBits: z.optional(z.number()),
  minViewers: z.optional(z.number()),
  action: eventTriggerActionSchema,
});

const customEmoteSchema: z.ZodType<CustomEmote> = z.object({
  code: z.string().trim().min(1).max(64),
  url: z.string().trim().min(1).max(20000),
});

const customEmotesSchema = z.array(customEmoteSchema).default([]);
const boostThresholdSchema = z.object({
  bits: z.number().min(0),
  level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
});
const recoverableLists: Record<string, z.ZodType> = {
  customEmotes: customEmoteSchema,
  eventTriggers: eventTriggerSchema,
  bitsBoostThresholds: boostThresholdSchema,
};

export const SettingsSchema = z.object({
  twitchChannel: z.string().default(''),
  kickChannel: z.string().default(''),
  enableTwitch: z.boolean().default(true),
  enableKick: z.boolean().default(true),
  r3fPreferWebGPU: z.boolean().default(true),
  emoteHeight: z.number().int().min(0).max(128).default(24),
  screenPixelScale: z.number().int().min(1).max(8).default(4),
  physicsGravity: z.number().min(-10).max(30).default(0.35),
  physicsDrag: z.number().min(0).max(1).default(0.96),
  sustainDuration: z.number().int().min(0).max(60000).default(2000),
  pileDuration: z.number().int().min(0).max(60000).default(2000),
  fadeDuration: z.number().int().min(0).max(60000).default(1000),
  maxParticles: z.number().int().min(100).max(50000).default(16000),
  transparencyThreshold: z.number().int().min(0).max(255).default(10),
  destructForce: z.number().min(0).max(50).default(6),
  animationSpeed: z.number().min(0.1).max(10).default(1.0),
  collisionRepulsion: z.number().min(0).max(5).default(0.35),
  particleShape: z.enum(['square', 'circle']).default('square'),
  trailLength: z.number().int().min(0).max(64).default(3),
  destructStyle: z.enum(DESTRUCT_STYLES).default('shatter'),
  assemblyStyle: z.enum(ASSEMBLY_STYLES).default('converge'),
  assemblyDuration: z.number().int().min(0).max(10000).default(900),
  paletteSize: paletteSizeSchema.default(42),
  canvasWidth: z.number().int().min(0).max(7680).default(0),
  canvasHeight: z.number().int().min(0).max(4320).default(0),
  maxDuplicateEmotes: z.number().int().min(0).max(100).default(1),
  maxTotalDuplicateEmotes: z.number().int().min(0).max(200).default(5),
  duplicateChargeEnabled: z.boolean().default(false),
  textCommandEnabled: z.boolean().default(true),
  textMagneticForce: z.number().min(0).max(5).default(0.8),
  textVolatileMaterial: materialTypeSchema.default('nitro'),
  customEmotes: customEmotesSchema,
  eventTriggers: z.array(eventTriggerSchema).default([]),
  matterAccessEnabled: z.boolean().optional().default(true),
  strangerPaletteSize: paletteSizeSchema.optional().default(8),
  chatterPaletteSize: paletteSizeSchema.optional().default(16),
  regularPaletteSize: paletteSizeSchema.optional().default(32),
  supporterPaletteSize: paletteSizeSchema.optional().default(42),
  eventPaletteSize: paletteSizeSchema.optional().default(42),
  subscriberFullMatterEnabled: z.boolean().optional().default(true),
  vipFullMatterEnabled: z.boolean().optional().default(true),
  modFullMatterEnabled: z.boolean().optional().default(true),
  bitsBoostEnabled: z.boolean().optional().default(true),
  bitsBoostThresholds: z.array(boostThresholdSchema).optional().default([
    { bits: 1, level: 1 },
    { bits: 50, level: 2 },
    { bits: 100, level: 3 },
    { bits: 500, level: 4 },
    { bits: 1000, level: 5 },
  ]),
  previewMode: z.boolean().default(false),
  showFPS: z.boolean().default(false),
  theme: z.enum(THEMES).default('rosy42'),
  ditheringMethod: z.enum(DITHERING).default('floyd-steinberg'),
  advancedMaterialDetection: z.boolean().default(true),
  safeEmoteMode: z.boolean().default(false),
  fadeSizeCurve: z.nullable(curveDataSchema).default(null),
  fadeOpacityCurve: z.nullable(curveDataSchema).default(null),
  velocityCurve: z.nullable(curveDataSchema).default(null),
  ambientEmissionLevel: z.enum(['off', 'low', 'medium', 'high']).default('low'),
  bloomIntensity: z.number().min(0).max(1).default(0.3),
  effectIntensity: z.number().min(0.25).max(2).default(1.0),
  effectLifetime: z.number().min(0.25).max(4).default(1.0),
  settingsVersion: z.number().int().min(0).max(100).default(18),
});

export function validateSettings(raw: unknown): AppSettings {
  const result = SettingsSchema.safeParse(raw);
  if (!result.success) {
    const issueSummary = result.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const recovered = { ...raw } as Record<string, unknown>;
      const invalidFields = new Set(result.error.issues.map(issue => issue.path[0]));
      for (const field of invalidFields) {
        if (typeof field !== 'string') continue;
        const listSchema = recoverableLists[field];
        const value = recovered[field];
        if (listSchema && Array.isArray(value)) {
          recovered[field] = value.flatMap(item => {
            const parsed = listSchema.safeParse(item);
            return parsed.success ? [parsed.data] : [];
          });
        } else {
          delete recovered[field];
        }
      }
      const retry = SettingsSchema.safeParse(recovered);
      if (retry.success) {
        console.warn('[settingsSchema] Recovered invalid fields:', issueSummary);
        return retry.data;
      }
    }
    console.warn('[settingsSchema] Validation failed, using defaults:', issueSummary);
    return createDefaultSettings();
  }
  return result.data;
}

export function createDefaultSettings(): AppSettings {
  return SettingsSchema.parse({});
}
