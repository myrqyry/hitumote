interface ConsoleLike {
  warn: (...args: unknown[]) => void;
}

export function installDependencyWarningFilters(consoleLike: ConsoleLike = console) {
  const originalWarn = consoleLike.warn.bind(consoleLike);

  consoleLike.warn = (...args: unknown[]) => {
    if (typeof args[0] === 'string') {
      const msg = args[0];
      if (
        msg.includes('THREE.Clock: This module has been deprecated') ||
        msg.includes('THREE.THREE.Clock: This module has been deprecated') ||
        // Expected in OBS and other restricted environments when loading emotes from third-party CDNs.
        // The app degrades gracefully; these are not actionable failures.
        msg.includes('violates the following Content Security Policy directive') ||
        msg.includes('Refused to connect') ||
        msg.includes('Failed to load emote asset')
      ) {
        return;
      }
    }

    originalWarn(...args);
  };
}
