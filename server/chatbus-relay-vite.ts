import type { Plugin, PreviewServer, ViteDevServer } from 'vite';
import { attachLocalKickRelay } from '../vendor/chatbus/src/relay/server';

export function createLocalChatbusRelayPlugin(): Plugin {
  const attach = (server: ViteDevServer | PreviewServer) => {
    if (!server.httpServer) return;
    const relay = attachLocalKickRelay({
      server: server.httpServer as Parameters<typeof attachLocalKickRelay>[0]['server'],
      // Historical chat must not trigger particles or commands in Noita.
      emitInitialHistory: false,
    });
    server.middlewares.use((req, res, next) => {
      if (!relay.handleStatus(req, res)) next();
    });
    server.httpServer.once('close', () => relay.close());
  };
  return {
    name: 'noita-local-chatbus-relay',
    configureServer: attach,
    configurePreviewServer: attach,
  };
}
