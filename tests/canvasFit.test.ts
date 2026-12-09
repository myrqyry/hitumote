import { describe, expect, it } from 'vitest';
import { fitCanvasInStage } from '../components/hooks/useCanvasSize';

describe('settings workspace live canvas preview', () => {
  it('fits the full simulation within a narrowed sidebar-adjacent stage without stretching', () => {
    const fitted = fitCanvasInStage(320, 200, 790, 800);
    expect(fitted.width).toBe(790);
    expect(fitted.height).toBe(493.75);
  });
  it('returns to native screen dimensions when the sidebar closes', () => {
    expect(fitCanvasInStage(320, 200, 1280, 800)).toEqual({width:1280,height:800});
  });
  it('fits short viewports by height rather than cropping the world', () => {
    expect(fitCanvasInStage(320, 200, 900, 420)).toEqual({width:672,height:420});
  });
});
