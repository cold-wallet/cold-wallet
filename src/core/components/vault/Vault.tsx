// Vault — the full-screen lock: two doors that meet in the middle, with the Cold Wallet shield split
// across the seam, and the PIN card on top. While the PIN is checked the card steps aside and the
// snowflake on the shield turns spoke by spoke like a vault dial; on a right PIN it settles on a
// spoke as the doors slide apart over the dashboard. Locking plays the same in reverse. Only
// transform and opacity animate.
import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import VaultEmblem from './VaultEmblem';
import { vaultMotion, vaultTimings, type VaultPhase } from './useVault';

/** the dial rests this long on each spoke between steps */
const STEP_REST_MS = 90;
/** a dial caught mid-step settles on the next spoke this fast as the doors start to move (the doors
 *  start slowly, so this is over before they have moved much) */
const SETTLE_MS = 160;
const EASE_STEP = 'cubic-bezier(.45,0,.25,1)';
const EASE_CLICK = 'cubic-bezier(.2,.9,.3,1.15)';
/** a check taking longer than this says so in words under the shield */
const SLOW_CHECK_MS = 1500;

function angleOf(el: SVGGElement): number {
    const m = getComputedStyle(el).transform;
    if (!m || m === 'none') return 0;
    const [a, b] = m.slice(m.indexOf('(') + 1).split(',').map(Number);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
    const deg = (Math.atan2(b, a) * 180) / Math.PI;
    return deg < 0 ? deg + 360 : deg;
}

export default function Vault({ phase, onSkip, children }: {
    phase: VaultPhase;
    /** a click or key while the doors open */
    onSkip: () => void;
    /** the PIN card, while the wallet is locked */
    children?: ReactNode;
}) {
    const wheels = [useRef<SVGGElement>(null), useRef<SVGGElement>(null)];
    // every animation started on the wheels, so they can be stopped without getAnimations()
    const running = useRef<Animation[]>([]);

    // The wheel: steps spoke by spoke while checking, settles on a spoke as the doors open, turns
    // back as they lock. The snowflake looks the same every 60°, so a step that repeats from 0° to
    // 60° reads as an endless turn. Nothing turns with reduced motion.
    useEffect(() => {
        const els = wheels.map((w) => w.current).filter((el): el is SVGGElement => !!el && typeof el.animate === 'function');
        const stop = () => { running.current.forEach((a) => a.cancel()); running.current = []; };
        const play = (frames: Keyframe[], options: KeyframeAnimationOptions) => {
            running.current.push(...els.map((el) => el.animate(frames, options)));
        };
        if (phase === 'shut') { stop(); return; }
        if (!els.length || !vaultMotion()) return;
        const t = vaultTimings();
        if (phase === 'checking') {
            stop();
            const step = t.checkMin + STEP_REST_MS;
            play([
                { transform: 'rotate(0deg)', easing: EASE_STEP },
                { transform: 'rotate(60deg)', offset: t.checkMin / step },
                { transform: 'rotate(60deg)' },
            ], { duration: step, iterations: Infinity });
        } else if (phase === 'opening') {
            const from = angleOf(els[0]) % 60;
            stop();
            if (from > 0.5 && from < 59.5) {
                play([{ transform: `rotate(${from}deg)` }, { transform: 'rotate(60deg)' }],
                    { duration: SETTLE_MS, easing: EASE_CLICK, fill: 'forwards' });
            }
        } else if (phase === 'latching') {
            stop();
            play([{ transform: 'rotate(0deg)' }, { transform: 'rotate(-60deg)' }],
                { duration: t.latch, easing: EASE_CLICK, fill: 'forwards' });
        }
    }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

    // A slow check (a slow phone, or the browser struggling) says what is going on.
    const [slow, setSlow] = useState(false);
    useEffect(() => {
        setSlow(false);
        if (phase !== 'checking') return;
        const timer = window.setTimeout(() => setSlow(true), SLOW_CHECK_MS);
        return () => window.clearTimeout(timer);
    }, [phase]);

    const skippable = phase === 'opening';
    useEffect(() => {
        if (!skippable) return;
        const onKey = () => onSkip();
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [skippable, onSkip]);

    const t = vaultTimings();
    return (
        <div className="vault" data-phase={phase} onPointerDown={skippable ? onSkip : undefined}
             style={{ '--vault-open': `${t.open}ms`, '--vault-close': `${t.close}ms` } as React.CSSProperties}>
            <div className="vault__door vault__door--l">
                <VaultEmblem className="vault__emblem" ref={wheels[0]} />
            </div>
            <div className="vault__door vault__door--r">
                <VaultEmblem className="vault__emblem" ref={wheels[1]} />
            </div>
            {/* the PIN card's own status line announces it */}
            {slow && phase === 'checking' && <p className="vault__caption" aria-hidden="true">Unlocking…</p>}
            {children && <div className="vault__card">{children}</div>}
            <p className="sr-only" role="status">
                {/* "Unlocking…" is announced by the PIN card itself */}
                {phase === 'opening' ? 'Unlocked' : ''}
            </p>
        </div>
    );
}
