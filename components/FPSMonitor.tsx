import React, { useEffect, useState } from 'react';

interface Props {
  enabled: boolean;
}

const FPSMonitor: React.FC<Props> = React.memo(({ enabled }) => {
  const [fps, setFps] = useState(60);
  const [avgFps, setAvgFps] = useState(60);
  useEffect(() => {
    if (!enabled) return;

    // The rolling window count saturates; the reporting cadence must not.
    // Each enabled session gets fresh timing, not the previous disabled gap.
    const samples = new Float32Array(60);
    let head = 0, count = 0, sinceReport = 0, sum = 0;
    let last = performance.now();
    let frameId: number;

    const measure = () => {
      const now = performance.now();
      const delta = now - last;
      last = now;

      if (Number.isFinite(delta) && delta > 0) {
        const current = Math.round(1000 / delta);
        if (Number.isFinite(current)) {
          sum -= samples[head];
          samples[head] = current;
          sum += samples[head];
          head = (head + 1) % samples.length;
          count = Math.min(count + 1, samples.length);
          if (++sinceReport === 10) {
            sinceReport = 0;
            setFps(current);
            setAvgFps(Math.round(sum / count));
          }
        }
      }
      frameId = requestAnimationFrame(measure);
    };

    frameId = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frameId);
  }, [enabled]);

  if (!enabled) return null;

  const fpsColor = fps < 30 ? 'text-red-500' : fps < 50 ? 'text-yellow-500' : 'text-green-500';

    return (
      <div className="fps-monitor-shell">
        <div className={`font-bold tabular-nums ${fpsColor}`}>
          {fps} FPS
        </div>
        <div className="fps-monitor-average tabular-nums">
          avg: {avgFps}
        </div>
      </div>
    );
});

export default FPSMonitor;
