/** Fixed-step, allocation-light arcade rules. Coordinates are simulation pixels. */
export interface BreakoutTarget {
  x: number; y: number; w: number; h: number; emoteKey: string; alive: boolean;
}
export interface BreakoutGame {
  width: number; height: number; elapsed: number; finished: boolean;
  paddleX: number; paddleWidth: number;
  ball: { x: number; y: number; vx: number; vy: number };
  targets: BreakoutTarget[];
}

const BALL_RADIUS = 3;
const DURATION = 30;

export function createBreakoutGame(width: number, height: number, emoteKeys: string[]): BreakoutGame {
  const w = Math.max(100, width);
  const h = Math.max(100, height);
  const size = Math.max(12, Math.min(24, Math.floor(w / 12)));
  const spacing = 4;
  // One authentic emote cluster per brick; bound loading and particle usage.
  const cols = Math.max(1, Math.min(3, emoteKeys.length, Math.floor((w - 20) / (size + spacing))));
  const rows = 1;
  const totalW = cols * (size + spacing) - spacing;
  const targets: BreakoutTarget[] = [];
  const keys = emoteKeys.length ? emoteKeys : [''];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      targets.push({
        x: Math.floor((w - totalW) / 2 + col * (size + spacing)),
        y: 12 + row * (size + spacing),
        w: size, h: size, emoteKey: keys[(row * cols + col) % keys.length], alive: true,
      });
    }
  }
  return {
    width: w, height: h, elapsed: 0, finished: false,
    paddleX: w / 2, paddleWidth: Math.max(30, w * .16),
    ball: { x: w / 2, y: h * .64, vx: 73, vy: -105 }, targets,
  };
}

/** Readiness is latched: destruction removes clusters but never sends play back to loading. */
export function breakoutReady(
  started: boolean,
  targets: ReadonlyArray<Pick<BreakoutTarget, 'emoteKey'>>,
  hasCluster: (id: string) => boolean,
): boolean {
  return started || targets.every(target => hasCluster(target.emoteKey));
}

export interface BreakoutHit { emoteKey: string; x: number; y: number }

export function stepBreakout(game: BreakoutGame, dt: number): BreakoutHit[] {
  if (game.finished || dt <= 0) return [];
  game.elapsed += dt;
  if (game.elapsed >= DURATION) { game.finished = true; return []; }
  // Clamp skipped frames so backgrounded OBS/browser tabs cannot tunnel through the grid.
  const seconds = Math.min(dt, 1 / 30);
  const ball = game.ball;
  // A deliberately imperfect tracking paddle; smooth rather than teleporting.
  const distance = ball.x - game.paddleX;
  const maxMove = 220 * seconds;
  game.paddleX = Math.max(game.paddleWidth / 2, Math.min(game.width - game.paddleWidth / 2,
    game.paddleX + Math.max(-maxMove, Math.min(maxMove, distance))));
  const prevX = ball.x;
  const prevY = ball.y;
  ball.x += ball.vx * seconds;
  ball.y += ball.vy * seconds;
  if (ball.x <= BALL_RADIUS) { ball.x = BALL_RADIUS; ball.vx = Math.abs(ball.vx); }
  if (ball.x >= game.width - BALL_RADIUS) { ball.x = game.width - BALL_RADIUS; ball.vx = -Math.abs(ball.vx); }
  if (ball.y <= BALL_RADIUS) { ball.y = BALL_RADIUS; ball.vy = Math.abs(ball.vy); }

  const paddleY = game.height - 19;
  if (ball.vy > 0 && prevY <= paddleY && ball.y + BALL_RADIUS >= paddleY &&
      Math.abs(ball.x - game.paddleX) < game.paddleWidth / 2 + BALL_RADIUS) {
    ball.y = paddleY - BALL_RADIUS;
    ball.vy = -Math.abs(ball.vy);
    ball.vx = Math.max(-130, Math.min(130, ball.vx + (ball.x - game.paddleX) * 1.5));
  }
  if (ball.y > game.height + BALL_RADIUS) {
    ball.x = game.width / 2; ball.y = game.height * .65;
    ball.vx = -ball.vx || 73; ball.vy = -105;
  }

  for (const target of game.targets) {
    if (!target.alive) continue;
    if (ball.x + BALL_RADIUS >= target.x && ball.x - BALL_RADIUS <= target.x + target.w &&
        ball.y + BALL_RADIUS >= target.y && ball.y - BALL_RADIUS <= target.y + target.h) {
      target.alive = false;
      if (prevX < target.x || prevX > target.x + target.w) ball.vx *= -1;
      else ball.vy *= -1;
      if (game.targets.every(t => !t.alive)) game.finished = true;
      return [{ emoteKey: target.emoteKey, x: target.x + target.w / 2, y: target.y + target.h / 2 }];
    }
  }
  return [];
}
