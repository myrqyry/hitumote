import { useEffect, useRef } from 'react';
import { BreakoutGame, breakoutReady, stepBreakout } from '../utils/arcadeBreakout';

interface Props {
  game: BreakoutGame;
  hasCluster: (clusterId: string) => boolean;
  onHit: (clusterId: string) => void;
  onFinish: () => void;
}

/** Only the arcade ball and paddle are drawn here. Emotes live in ParticleSystem. */
export default function BreakoutOverlay({ game, hasCluster, onHit, onFinish }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) { onFinish(); return; }
    canvas.width = game.width;
    canvas.height = game.height;
    ctx.imageSmoothingEnabled = false;
    let frame = 0;
    let cancelled = false;
    let last = 0;
    let accumulator = 0;
    let gameStarted = false;
    const startedAt = performance.now();
    const draw = (now: number) => {
      if (cancelled) return;
      if (!last) last = now;
      accumulator = Math.min(0.1, accumulator + Math.max(0, (now - last) / 1000));
      last = now;
      // Wait for actual emote assets before advancing the target animation.
      gameStarted = breakoutReady(gameStarted, game.targets, hasCluster);
      if (!gameStarted && now - startedAt > 15000) { onFinish(); return; }
      if (gameStarted) {
        while (accumulator >= 1 / 120 && !game.finished) {
          for (const hit of stepBreakout(game, 1 / 120)) onHit(hit.emoteKey);
          accumulator -= 1 / 120;
        }
      } else {
        accumulator = 0;
      }
      ctx.clearRect(0, 0, game.width, game.height);
      ctx.font = '7px monospace';
      ctx.fillStyle = '#e0c99f';
      ctx.fillText(gameStarted ? 'BREAKOUT' : 'LOADING EMOTES', 8, 9);
      if (gameStarted) {
        ctx.fillStyle = '#f4deb5';
        ctx.fillRect(Math.round(game.paddleX - game.paddleWidth / 2), game.height - 17, game.paddleWidth, 5);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(game.ball.x - 2), Math.round(game.ball.y - 2), 4, 4);
      }
      if (game.finished) { onFinish(); return; }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => { cancelled = true; cancelAnimationFrame(frame); };
  }, [game, hasCluster, onHit, onFinish]);
  return (
    <canvas ref={canvasRef} aria-label="Autoplay emote breakout"
      className="absolute inset-0 w-full h-full pointer-events-none z-10"
      style={{ imageRendering: 'pixelated' }} />
  );
}
