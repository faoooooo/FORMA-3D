import { useEffect, useState } from 'react';

function detectMobileTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const hasCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const hasTouch = (navigator.maxTouchPoints ?? 0) > 0;
  const mobileUa = /Android|iPhone|iPad|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent || ''
  );
  // Strictly true only on genuine mobile / touch-primary devices (desktop mouse keeps clean desktop UI!)
  return mobileUa || (hasCoarsePointer && hasTouch);
}

export function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => detectMobileTouchDevice());

  useEffect(() => {
    const mq = window.matchMedia?.('(pointer: coarse)');
    const update = () => setIsMobile(detectMobileTouchDevice());
    mq?.addEventListener?.('change', update);
    window.addEventListener('resize', update);
    return () => {
      mq?.removeEventListener?.('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return isMobile;
}
