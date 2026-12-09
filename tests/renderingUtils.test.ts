import { describe, expect, it } from 'vitest';
import { calculateEffectRender, calculateTrailRender, stepTrailAlpha, quantizeEffectCoordinate } from '../utils/renderingUtils';

describe('rendering utilities', () => {
  it('quantizes trail alpha into readable signal steps', () => {
    expect(stepTrailAlpha(0.13)).toBe(0.25);
    expect(stepTrailAlpha(0.62)).toBe(0.5);
    expect(stepTrailAlpha(1.2)).toBe(1);
    expect(stepTrailAlpha(-1)).toBe(0);
  });

  it('keeps material trail tuning while applying stepped alpha', () => {
    expect(calculateTrailRender(0.9, 'gas')).toEqual({ alpha: 0.5, sizeMul: 1 });
    expect(calculateTrailRender(0.9, 'default')).toEqual({ alpha: 1, sizeMul: 1 });
  });

  it('applies effect tuning and the effect-level scale to rendered size', () => {
    expect(calculateEffectRender(
      0.5,
      20,
      3,
      { alphaMul: 1.15, sizeMul: 1.45 },
    )).toEqual({
      alpha: 0.575,
      size: 87,
    });
  });
});


describe('quarter-cell effect pixel art', () => {
  it('snaps effect motion to a quarter material-cell grid', () => {
    expect(quantizeEffectCoordinate(1.13)).toBe(1.25);
    expect(quantizeEffectCoordinate(1.1)).toBe(1);
    expect(quantizeEffectCoordinate(-0.13)).toBe(-0.25);
  });
});
