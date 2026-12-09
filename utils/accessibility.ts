export const isBrowser = typeof window !== 'undefined';

export const prefersReducedMotion =
  isBrowser &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;
