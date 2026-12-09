import React, { useCallback, useEffect, useRef } from 'react';
import gsap from 'gsap';
import { CheckCircle, AlertCircle, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info';

interface ToastProps {
  message: string;
  type?: ToastType;
  onClose: () => void;
  duration?: number;
}

const ENTER_DURATION = 0.3;
const EXIT_DURATION = 0.2;

const Toast: React.FC<ToastProps> = ({ message, type = 'success', onClose, duration = 3000 }) => {
  const shellRef = useRef<HTMLDivElement>(null);
  const ctxRef = useRef<gsap.Context | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCloseRef = useRef(onClose);
  const closingRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    const shell = shellRef.current;
    if (!shell || prefersReducedMotion) {
      onCloseRef.current();
      return;
    }

    ctxRef.current?.revert();
    ctxRef.current = gsap.context(() => {
      gsap.to(shell, {
        autoAlpha: 0,
        y: 20,
        scale: 0.95,
        duration: EXIT_DURATION,
        ease: 'power2.in',
        onComplete: () => onCloseRef.current(),
      });
    });
  }, [prefersReducedMotion]);

  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    closingRef.current = false;
    const cleanup = () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = null;
      ctxRef.current?.revert();
      ctxRef.current = null;
    };

    if (prefersReducedMotion) {
      gsap.set(shell, { autoAlpha: 1, y: 0, scale: 1 });
      timerRef.current = setTimeout(handleClose, duration);
      return cleanup;
    }

    gsap.set(shell, { autoAlpha: 0, y: 30, scale: 0.9 });

    ctxRef.current = gsap.context(() => {
      gsap.to(shell, {
        autoAlpha: 1,
        y: 0,
        scale: 1,
        duration: ENTER_DURATION,
        ease: 'spring(1, 80, 12, 0)',
      });
    });

    timerRef.current = setTimeout(() => {
      handleClose();
    }, Math.max(0, duration - EXIT_DURATION * 1000));

    return cleanup;
  }, [message, type, duration, prefersReducedMotion, handleClose]);

  const toastTone =
    type === 'success'
      ? 'toast-shell-success'
      : type === 'info'
        ? 'toast-shell-info'
        : 'toast-shell-error';
  const Icon = type === 'success' ? CheckCircle : type === 'info' ? Info : AlertCircle;

  return (
    <div ref={shellRef} className={`toast-shell ${toastTone}`} role="status" aria-live="polite">
      <Icon size={20} aria-hidden="true" />
      <span className="toast-message">{message}</span>
      <button onClick={handleClose} className="toast-close-btn" aria-label="Dismiss notification">
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
};

export default Toast;
