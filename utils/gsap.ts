import { DependencyList, useEffect } from 'react';
import gsap from 'gsap';
import { prefersReducedMotion } from './accessibility';

export function useGsapEffect(fn: () => void, deps: DependencyList): void {
  useEffect(() => {
    if (prefersReducedMotion) return;

    const ctx = gsap.context(fn);
    return () => ctx.revert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
