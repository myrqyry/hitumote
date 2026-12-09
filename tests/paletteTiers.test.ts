import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, PALETTE_TIERS, PALETTE_OPTIONS, REFERENCE_COLORS, THEMES } from '../constants';
import { labDistance, rgbToLabValues, quantizeBufferWithThemePalette } from '../utils/colorScience';
import { parseColorToRgb, detectMaterial } from '../utils/materialDetection';

describe('PALETTE_TIERS', () => {
  it('never assigns flesh or blood while retaining a red-capable base palette', () => {
    for (const tier of Object.values(PALETTE_TIERS)) {
      expect(tier).not.toContain('flesh');
      expect(tier).not.toContain('blood');
    }
    const red = detectMaterial(171, 47, 68, { ...DEFAULT_SETTINGS, paletteSize: 8 });
    expect(red?.material).not.toBe('flesh');
    expect(red?.material).not.toBe('blood');
    expect(red?.material).toBeDefined();
  });

  it('keeps the tier progression explicit and cumulative', () => {
    expect(PALETTE_TIERS[8]).toHaveLength(8);
    expect(PALETTE_TIERS[16]).toHaveLength(16);
    expect(PALETTE_TIERS[32]).toHaveLength(32);
    expect(PALETTE_TIERS[42]).toHaveLength(40);

    expect(PALETTE_TIERS[16].slice(0, 8)).toEqual(PALETTE_TIERS[8]);
    expect(PALETTE_TIERS[32].slice(0, 16)).toEqual(PALETTE_TIERS[16]);
    expect(PALETTE_TIERS[42].slice(0, 32)).toEqual(PALETTE_TIERS[32]);
  });
});

describe('image-first tier progression', () => {
  const special = [
    'lava', 'acid', 'toxic', 'poison',
    'magic_green', 'void', 'holy', 'cursed',
    'diamond', 'molten_iron', 'molten_gold',
  ];

  it('starts with light/dark/neutral and recognizable image hues before introducing reactive special materials', () => {
    const basic = PALETTE_TIERS[8];
    expect(basic).toEqual([
      'coal', 'snow', 'rock', 'sand', 'water', 'grass', 'fire', 'wood',
    ]);
    expect(PALETTE_TIERS[16]).toContain('pink_juice');
    expect(PALETTE_TIERS[16]).toContain('nitro');
    for (const material of special) {
      expect(PALETTE_TIERS[16]).not.toContain(material);
      expect(PALETTE_TIERS[32].some(name => name === material) || PALETTE_TIERS[42].includes(material)).toBe(true);
    }
    expect(PALETTE_TIERS[42].slice(32)).toEqual([
      'poison', 'magic_green', 'void',
      'holy', 'cursed', 'molten_iron', 'molten_gold', 'diamond',
    ]);
    expect(new Set(PALETTE_TIERS[42]).size).toBe(40);
    expect(PALETTE_TIERS[42].every(name => name in REFERENCE_COLORS)).toBe(true);
  });

  it('keeps a readable eight-tone test emote through the actual theme quantization path', () => {
    // Stylized emote: dark outline, white eyes, gray shading, warm skin,
    // blue and green accents, red expression and a brown detail.
    const representative = [
      [28, 28, 30], [246, 244, 242], [123, 121, 120], [220, 172, 82],
      [75, 118, 206], [60, 148, 60], [140, 24, 28], [110, 73, 41],
    ];
    const source = new Uint8ClampedArray(representative.flatMap(([r, g, b]) => [r, g, b, 255]));
    const palette = PALETTE_TIERS[8].map(name => {
      const { r, g, b } = parseColorToRgb(THEMES.vanilla[name]);
      return { r, g, b, a: 255 };
    });
    const quantized = quantizeBufferWithThemePalette(source, 8, 1, {
      numColors: 8, maxIterations: 8, ditheringMethod: 'none', paletteColors: palette,
    });
    const differences = representative.map(([r, g, b], i) =>
      labDistance(rgbToLabValues(r, g, b),
        rgbToLabValues(quantized[i * 4], quantized[i * 4 + 1], quantized[i * 4 + 2])));
    expect(differences.reduce((a, b) => a + b, 0) / differences.length).toBeLessThan(27);
    expect(Math.max(...differences)).toBeLessThan(45);
    expect(new Set(Array.from({ length: 8 }, (_, i) =>
      [quantized[i * 4], quantized[i * 4 + 1], quantized[i * 4 + 2]].join(','))).size
    ).toBe(8);
  });

  it('never selects a special material at low tiers in either the basic or advanced detector', async () => {
    const { AdvancedMaterialMapper } = await import('../utils/advancedMaterialMapper');
    const mapper = new AdvancedMaterialMapper();
    const pixel = {
      width: 1, height: 1,
      data: new Uint8ClampedArray([255, 0, 100, 255]),
    } as ImageData;
    for (const paletteSize of [8, 16] as const) {
      const settings = { ...DEFAULT_SETTINGS, paletteSize };
      const basic = detectMaterial(255, 0, 100, settings);
      const advanced = mapper.detectMaterialWithContext(pixel, 0, 0, 1, 1, settings);
      expect(basic).not.toBeNull();
      expect(advanced).not.toBeNull();
      expect(PALETTE_TIERS[paletteSize]).toContain(basic!.material);
      expect(PALETTE_TIERS[paletteSize]).toContain(advanced!.material);
      expect(special).not.toContain(basic!.material);
      expect(special).not.toContain(advanced!.material);
    }
  });

  it('describes the low tiers as image-first rather than promoting exotic effects', () => {
    expect(PALETTE_OPTIONS[0].description).toMatch(/outline|readab|balanced/i);
    expect(PALETTE_OPTIONS[3].description).toMatch(/special|exotic|magic/i);
  });
});
