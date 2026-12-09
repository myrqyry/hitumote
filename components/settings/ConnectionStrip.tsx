import React from 'react';
import { X } from 'lucide-react';
import TwitchFilled from '@mingcute/react/core-filled/twitch';
import LinkRegular from '@mingcute/react/core-regular/link-2';
import UnlinkRegular from '@mingcute/react/core-regular/unlink';
import type { ChatPlatform, ConnectionStatus } from '../../types';

interface Props {
  twitchChannel: string;
  kickChannel: string;
  statuses: Record<ChatPlatform, ConnectionStatus>;
  errors: Record<ChatPlatform, string | null>;
  onChannel: (platform: ChatPlatform, channel: string) => void;
  onConnect: (platform: ChatPlatform, channel: string) => void;
  onDisconnect: (platform: ChatPlatform) => void;
  onClose: () => void;
  showClose: boolean;
}

export default function ConnectionStrip({
  twitchChannel, kickChannel, statuses, errors,
  onChannel, onConnect, onDisconnect, onClose, showClose,
}: Props) {
  const platforms = [
    { id: 'twitch', channel: twitchChannel, label: 'Twitch' },
    { id: 'kick', channel: kickChannel, label: 'Kick' },
  ] as const;

  return (
    <header className="settings-connection-strip" data-connection-bar aria-label="Stream connections">
      {platforms.map(({ id, channel, label }) => {
        const status = statuses[id];
        const isActive = status === 'connected' || status === 'reconnecting';
        const isConnecting = status === 'connecting';
        const shouldDisconnect = isActive || isConnecting;
        const actionName = isConnecting ? 'Cancel' : isActive ? 'Disconnect' : status === 'error' ? 'Retry' : 'Connect';
        const ariaAction = isConnecting ? 'Cancel ' + label + ' connection' : actionName + ' ' + label;
        return (
          <div key={id} className={'settings-connection-strip__platform settings-connection-strip__platform--' + id}>
            <span className="settings-connection-strip__identity" aria-hidden="true"
              title={label + ': ' + (errors[id] || status)}>
              <span className={'settings-connection-strip__mark settings-connection-strip__mark--' + status} />
              {id === 'twitch' ? <TwitchFilled size={16} /> : <span className="settings-connection-strip__kick">K</span>}
            </span>
            <div className="settings-connection-strip__field">
              <input
                type="text"
                aria-label={label + ' channel name'}
                aria-describedby={errors[id] ? 'connection-error-' + id : undefined}
                title={label + ': ' + (errors[id] || status)}
                placeholder={label + ' channel'}
                autoComplete="off"
                value={channel}
                onChange={event => onChannel(id, event.target.value)}
                className="settings-connection-strip__input"
              />
              <button type="button"
                className={'settings-connection-strip__action ' +
                  (shouldDisconnect ? 'settings-connection-strip__action--stop' : '')}
                aria-label={ariaAction}
                title={ariaAction + (errors[id] ? ': ' + errors[id] : '')}
                disabled={!shouldDisconnect && !channel.trim()}
                onClick={() => shouldDisconnect ? onDisconnect(id) : onConnect(id, channel.trim())}
              >
                {shouldDisconnect ? <UnlinkRegular size={14} aria-hidden="true" /> :
                  <LinkRegular size={14} aria-hidden="true" />}
                <span>{actionName}</span>
              </button>
            </div>
            {errors[id] && <span className="sr-only" id={'connection-error-' + id}>{errors[id]}</span>}
          </div>
        );
      })}
      {showClose && <button type="button" className="settings-connection-strip__close"
        onClick={onClose} aria-label="Close settings" title="Close settings">
        <X size={20} aria-hidden="true" />
      </button>}
    </header>
  );
}
