type LogArgs = unknown[];

const isDev =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

function withScope(scope: string, message: string): string {
  return `[${scope}] ${message}`;
}

export function createLogger(scope: string) {
  return {
    debug: (message: string, ...args: LogArgs) => {
      if (isDev) {
        console.debug(withScope(scope, message), ...args);
      }
    },
    info: (message: string, ...args: LogArgs) => {
      if (isDev) {
        console.info(withScope(scope, message), ...args);
      }
    },
    warn: (message: string, ...args: LogArgs) => {
      console.warn(withScope(scope, message), ...args);
    },
    error: (message: string, ...args: LogArgs) => {
      console.error(withScope(scope, message), ...args);
    },
  };
}
