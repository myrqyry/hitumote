import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StatusIndicators } from '../App';

// Stream-facing content must be free of infrastructure diagnostics.
describe('stream overlay status', () => {
  it('never paints queue overload diagnostics onto the stream', () => {
    const html = renderToStaticMarkup(<StatusIndicators
      overlayUiHidden={false}
      isConnected={true}
      isLoading={false}
      isReconnecting={false}
      connectionErrors={{twitch: null, kick: null}}
    />);
    expect(html).not.toContain('Emote queue overloaded');
  });
});
