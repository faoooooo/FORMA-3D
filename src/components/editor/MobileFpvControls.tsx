import React, { useRef, useState } from 'react';
import { Hand } from 'lucide-react';

export interface MobileJoystickVector {
  x: number; // -1 (left) .. +1 (right)
  y: number; // -1 (back) .. +1 (forward)
}

interface MobileFpvControlsProps {
  moveVecRef: React.MutableRefObject<MobileJoystickVector>;
  lookDeltaRef: React.MutableRefObject<{ dx: number; dy: number }>;
  postureKind: 'sit' | 'lie' | null;
  interactLabel?: string;
  onInteract: () => void;
  onStandUp: () => void;
}

const MAX_RADIUS = 46;

/**
 * Rendered ONLY on mobile/touch devices in First-Person mode.
 * - Left half of screen: dynamic floating virtual joystick that ONLY appears while
 *   you touch/drag it, and smoothly fades out completely when idle!
 * - Right half of screen: touch-drag anywhere to look around smoothly.
 * - Touch pills for Interact & Stand Up / Get Up (since mobile has no E or Space keys).
 */
export const MobileFpvControls: React.FC<MobileFpvControlsProps> = ({
  moveVecRef,
  lookDeltaRef,
  postureKind,
  interactLabel,
  onInteract,
  onStandUp,
}) => {
  const [joyVisible, setJoyVisible] = useState(false);
  const [joyOrigin, setJoyOrigin] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const joyTouchIdRef = useRef<number | null>(null);
  const joyOriginRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lookTouchIdRef = useRef<number | null>(null);
  const lastLookRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const handleTouchStartLeft = (e: React.TouchEvent<HTMLDivElement>) => {
    if (joyTouchIdRef.current !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    joyTouchIdRef.current = t.identifier;
    joyOriginRef.current = { x: t.clientX, y: t.clientY };
    setJoyOrigin({ x: t.clientX, y: t.clientY });
    setKnobOffset({ x: 0, y: 0 });
    setJoyVisible(true);
    moveVecRef.current = { x: 0, y: 0 };
  };

  const handleTouchMoveLeft = (e: React.TouchEvent<HTMLDivElement>) => {
    if (joyTouchIdRef.current === null) return;
    let found: React.Touch | null = null;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === joyTouchIdRef.current) {
        found = e.changedTouches[i];
        break;
      }
    }
    if (!found) return;

    const rawDx = found.clientX - joyOriginRef.current.x;
    const rawDy = found.clientY - joyOriginRef.current.y;
    const dist = Math.hypot(rawDx, rawDy);
    const clamped = Math.min(dist, MAX_RADIUS);
    const angle = Math.atan2(rawDy, rawDx);
    const kx = dist > 0.5 ? Math.cos(angle) * clamped : 0;
    const ky = dist > 0.5 ? Math.sin(angle) * clamped : 0;

    setKnobOffset({ x: kx, y: ky });
    moveVecRef.current = {
      x: kx / MAX_RADIUS,
      y: -ky / MAX_RADIUS, // up on joystick = forward
    };
  };

  const endJoystick = (e: React.TouchEvent<HTMLDivElement>) => {
    if (joyTouchIdRef.current === null) return;
    let matched = false;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === joyTouchIdRef.current) {
        matched = true;
        break;
      }
    }
    if (!matched) return;
    joyTouchIdRef.current = null;
    moveVecRef.current = { x: 0, y: 0 };
    setKnobOffset({ x: 0, y: 0 });
    setJoyVisible(false);
  };

  const handleTouchStartRight = (e: React.TouchEvent<HTMLDivElement>) => {
    if (lookTouchIdRef.current !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    lookTouchIdRef.current = t.identifier;
    lastLookRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchMoveRight = (e: React.TouchEvent<HTMLDivElement>) => {
    if (lookTouchIdRef.current === null) return;
    let found: React.Touch | null = null;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === lookTouchIdRef.current) {
        found = e.changedTouches[i];
        break;
      }
    }
    if (!found) return;
    const dx = found.clientX - lastLookRef.current.x;
    const dy = found.clientY - lastLookRef.current.y;
    lastLookRef.current = { x: found.clientX, y: found.clientY };
    lookDeltaRef.current.dx += dx;
    lookDeltaRef.current.dy += dy;
  };

  const endLook = (e: React.TouchEvent<HTMLDivElement>) => {
    if (lookTouchIdRef.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === lookTouchIdRef.current) {
        lookTouchIdRef.current = null;
        break;
      }
    }
  };

  return (
    <>
      {/* Left half: invisible touch pad that spawns the fading virtual joystick wherever your thumb lands */}
      {!postureKind && (
        <div
          className="fixed inset-y-16 left-0 w-1/2 z-20 touch-none"
          onTouchStart={handleTouchStartLeft}
          onTouchMove={handleTouchMoveLeft}
          onTouchEnd={endJoystick}
          onTouchCancel={endJoystick}
        />
      )}

      {/* Right half: touch-drag pad to look around smoothly */}
      <div
        className={`fixed inset-y-16 right-0 ${postureKind ? 'left-0' : 'w-1/2'} z-20 touch-none`}
        onTouchStart={handleTouchStartRight}
        onTouchMove={handleTouchMoveRight}
        onTouchEnd={endLook}
        onTouchCancel={endLook}
      />

      {/* Dynamic Floating Joystick (ONLY visible when moving; fades out smoothly otherwise) */}
      <div
        className={`pointer-events-none fixed z-30 -translate-x-1/2 -translate-y-1/2 transition-opacity duration-200 ${
          joyVisible ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ left: joyOrigin.x, top: joyOrigin.y }}
      >
        <div className="w-28 h-28 rounded-full border-2 border-white/40 bg-black/25 backdrop-blur-sm flex items-center justify-center shadow-lg">
          <div
            className="w-12 h-12 rounded-full bg-white/80 shadow-md border border-indigo-400/50"
            style={{
              transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)`,
            }}
          />
        </div>
      </div>

      {/* Mobile Touch Action Buttons (Bottom Right) */}
      <div className="fixed bottom-16 right-4 z-30 flex flex-col items-end gap-2.5">
        {interactLabel && (
          <button
            type="button"
            onClick={onInteract}
            className="px-4 py-3 rounded-2xl bg-sky-500 active:bg-sky-600 text-slate-950 text-xs font-bold shadow-xl flex items-center gap-2 touch-manipulation"
          >
            <Hand className="w-4 h-4" />
            {interactLabel}
          </button>
        )}
        {postureKind && (
          <button
            type="button"
            onClick={onStandUp}
            className="px-4 py-3 rounded-2xl bg-amber-400 active:bg-amber-500 text-slate-950 text-xs font-bold shadow-xl touch-manipulation"
          >
            {postureKind === 'sit' ? 'Stand Up' : 'Get Up'}
          </button>
        )}
      </div>
    </>
  );
};
