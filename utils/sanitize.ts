import { createLogger } from './logger';

const log = createLogger('sanitize');

export function sanitizeText(text: string): string {
  if (!text) return '';

  const stripped = text
    // Strip null bytes
    .replace(/\0/g, '')
    // Strip control characters except newline, tab, carriage return
    // eslint-disable-next-line no-control-regex -- intentional control-character stripping
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/g, '')
    // Strip Unicode BiDi override characters
    .replace(/[\u200E\u200F\u202A\u202B\u202C\u202D\u202E\u2066\u2067\u2068\u2069]/g, '');

  if (stripped !== text) {
    log.debug('Sanitized text: removed %d control characters', text.length - stripped.length);
  }

  return stripped;
}

const EXTERNAL_EMOTE_URL_PATTERN = /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\/[\w./-]+$/i;
const RELATIVE_EMOTE_PATH_PATTERN = /^\/[\w./-]+$/;
const DATA_IMAGE_URL_PATTERN = /^data:image\/(?:png|jpe?g|gif|webp)[\w+.,;:=%?&-]*;base64,[a-z0-9+/=\s]+$/i;

export function isValidEmoteUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  return EXTERNAL_EMOTE_URL_PATTERN.test(url) || RELATIVE_EMOTE_PATH_PATTERN.test(url) || DATA_IMAGE_URL_PATTERN.test(url);
}
