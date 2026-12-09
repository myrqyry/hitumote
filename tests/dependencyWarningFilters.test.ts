import { describe, expect, it, vi } from 'vitest';
import { installDependencyWarningFilters } from '../utils/dependencyWarningFilters';

describe('installDependencyWarningFilters', () => {
  it('suppresses the noisy three Clock deprecation warning only', () => {
    const originalWarn = vi.fn();
    const consoleLike = { warn: originalWarn };

    installDependencyWarningFilters(consoleLike);

    consoleLike.warn('THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.');
    consoleLike.warn('THREE.THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.');
    consoleLike.warn('A different warning');

    expect(originalWarn).toHaveBeenCalledTimes(1);
    expect(originalWarn).toHaveBeenCalledWith('A different warning');
  });

  it('passes through non-string warning payloads untouched', () => {
    const originalWarn = vi.fn();
    const consoleLike = { warn: originalWarn };
    const payload = { message: 'warn' };

    installDependencyWarningFilters(consoleLike);
    consoleLike.warn(payload);

    expect(originalWarn).toHaveBeenCalledWith(payload);
  });
});
