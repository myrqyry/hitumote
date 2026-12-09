import { describe, expect, it } from 'vitest';
import { createBreakoutGame, stepBreakout, breakoutReady } from '../utils/arcadeBreakout';
import { evaluateEventTriggers } from '../services/chat/commands';
import { DEFAULT_SETTINGS } from '../constants';
import type { NormalizedChatMessage } from '../types';

describe('autoplay breakout', () => {
  it('lays out emote targets within the playfield and advances the ball', () => {
    const game = createBreakoutGame(320, 240, ['a', 'b', 'c']);
    expect(game.targets.length).toBeGreaterThan(0);
    expect(game.targets.every(t => t.x >= 0 && t.x + t.w <= 320)).toBe(true);
    const initialY = game.ball.y;
    stepBreakout(game, 0.016);
    expect(game.ball.y).not.toBe(initialY);
  });

  it('hits a target once and returns its emote to the caller', () => {
    const game = createBreakoutGame(320, 240, ['a']);
    const target = game.targets[0];
    game.ball = { x: target.x + target.w / 2, y: target.y + target.h / 2, vx: 0, vy: -80 };
    expect(stepBreakout(game, 0.016)).toEqual([{ emoteKey: 'a', x: target.x + target.w / 2, y: target.y + target.h / 2 }]);
    expect(stepBreakout(game, 0.016)).toEqual([]);
  });

  it('reports the precise hit position for repeated emote targets', () => {
    const game = createBreakoutGame(320, 240, ['same', 'same', 'same']);
    const target = game.targets[2];
    game.ball = { x: target.x + target.w / 2, y: target.y + target.h / 2, vx: 0, vy: -80 };
    expect(stepBreakout(game, 0.016)).toEqual([{ emoteKey: 'same', x: target.x + target.w / 2, y: target.y + target.h / 2 }]);
    expect(game.targets[0].alive).toBe(true);
    expect(target.alive).toBe(false);
  });

  it('continues after a real emote cluster is destroyed instead of re-entering loading', () => {
    const game = createBreakoutGame(320, 240, ['first', 'second']);
    const loaded = new Set(['first', 'second']);
    expect(breakoutReady(false, game.targets, id => loaded.has(id))).toBe(true);
    loaded.delete('first');
    expect(breakoutReady(true, game.targets, id => loaded.has(id))).toBe(true);
    expect(breakoutReady(false, game.targets, id => loaded.has(id))).toBe(false);
  });

  it('autoplays paddle interception and stops after time limit', () => {
    const game = createBreakoutGame(320, 240, ['a']);
    game.ball = { x: 150, y: 219, vx: 0, vy: 120 };
    game.paddleX = 150;
    stepBreakout(game, 0.016);
    expect(game.ball.vy).toBeLessThan(0);
    stepBreakout(game, 31);
    expect(game.finished).toBe(true);
  });

  it('recognizes breakout for both Twitch and Kick without affecting normal triggers', () => {
    const msg: NormalizedChatMessage = {
      platform: 'kick', channel: 'test', text: '!breakout',
      user: { login: 'viewer', displayName: 'viewer', badges: {} },
      emoteRanges: {}, bits: 0, rawTags: {},
    };
    const actions: string[] = [];
    evaluateEventTriggers(msg, DEFAULT_SETTINGS, trigger => actions.push(trigger.action.type));
    expect(actions).toContain('breakout');
    actions.length = 0;
    evaluateEventTriggers({ ...msg, text: '!breakoutspam' }, DEFAULT_SETTINGS, trigger => actions.push(trigger.action.type));
    expect(actions).toEqual([]);
  });
});
