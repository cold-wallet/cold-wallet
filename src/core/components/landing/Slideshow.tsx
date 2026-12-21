// landing/Slideshow.tsx — the pictures of the demo on the landing's first screen: one at a time in the browser
// window, each with its text and a bar under it. The bar of the shown one fills up, and the next picture comes
// as it is full: that animation is the clock, so holding it (see .slides in index.css: a mouse or the focus on
// the picture) holds the show. A picture chosen by hand stays.
import React, { useEffect, useRef, useState } from 'react';
import useMedia from '../../utils/useMedia';
import { PHONE, SLIDES } from './slides';

/** a finger moved this far sideways, in px, and more so than up or down, turns the picture */
const SWIPE = 40;

const IconPause = () => <svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>;
const IconPlay = () => <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>;

export default function Slideshow({ href, bar, children }: {
    /** where a click on the picture goes */
    href: string;
    /** the top of the browser window */
    bar: React.ReactNode;
    /** what lies on the window */
    children?: React.ReactNode;
}) {
    const phone = useMedia(PHONE);
    const slides = SLIDES.map((s) => (phone ? { ...s, ...s.phone } : s));
    const [at, setAt] = useState(0);
    // (nothing here is asked of the browser as it is first drawn: the build draws it too, see forAgents.tsx)
    const still = useMedia('(prefers-reduced-motion: reduce)');
    const [chosen, setPlaying] = useState<boolean | null>(null);
    const playing = chosen ?? !still;
    // the first picture loads with the page, the others once it is loaded
    const [rest, setRest] = useState(false);
    const [loaded, setLoaded] = useState<Record<number, boolean>>({});
    const touch = useRef<{ x: number; y: number } | null>(null);

    useEffect(() => {
        if (rest) return;
        if (document.readyState === 'complete') { setRest(true); return; }
        const on = () => setRest(true);
        window.addEventListener('load', on);
        return () => window.removeEventListener('load', on);
    }, [rest]);

    const next = (at + 1) % SLIDES.length;
    const pick = (i: number) => { setAt((i + SLIDES.length) % SLIDES.length); setPlaying(false); };

    function onTouchEnd(e: React.TouchEvent) {
        const from = touch.current;
        touch.current = null;
        if (!from) return;
        const dx = e.changedTouches[0].clientX - from.x, dy = e.changedTouches[0].clientY - from.y;
        if (Math.abs(dx) >= SWIPE && Math.abs(dx) > Math.abs(dy)) pick(at + (dx < 0 ? 1 : -1));
    }

    return (
        <div className="slides" role="group" aria-roledescription="carousel" aria-label="Pictures of the demo">
            <div className="slides__stage">
                <a className="window" href={href} aria-label={'Open the live demo. In the picture: ' + slides[at].title}
                   onTouchStart={(e) => {
                       touch.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
                   }}
                   onTouchEnd={onTouchEnd} onTouchCancel={() => { touch.current = null; }}>
                    {bar}
                    <div className="slides__pics">
                        {slides.map((s, i) => (i === 0 || i === at || rest) && (
                            <picture key={s.key} className={i === at ? 'on' : ''}>
                                <source media={PHONE} srcSet={`/shots/tall-${s.key}.jpg`} />
                                {/* (it may have loaded with the page, before anything here could hear of it) */}
                                <img loading="lazy" src={`/shots/wide-${s.key}.jpg`} alt="" draggable={false}
                                     ref={(img) => { if (!loaded[i] && img?.complete && img.naturalWidth) setLoaded((l) => ({ ...l, [i]: true })); }}
                                     onLoad={() => setLoaded((l) => ({ ...l, [i]: true }))} />
                            </picture>
                        ))}
                    </div>
                </a>
                {children}
            </div>

            <div className="slides__foot">
                {/* all the texts lie in one place, so its height is the tallest one's and nothing under it moves */}
                <div className="slides__texts">
                    {slides.map((s, i) => (
                        <p key={s.key} className={i === at ? 'on' : ''} aria-hidden={i !== at}><b>{s.title}</b>{s.text}</p>
                    ))}
                </div>
                <button type="button" className="slides__play" onClick={() => setPlaying(!playing)}
                        aria-label={playing ? 'Pause the slideshow' : 'Play the slideshow'}>
                    {playing ? <IconPause /> : <IconPlay />}
                </button>
            </div>
            <div className="slides__bars">
                {slides.map((s, i) => (
                    <button type="button" key={s.key} aria-label={'Show: ' + s.title} aria-current={i === at}
                            onClick={() => pick(i)}>
                        <i>{i === at && (
                            // (it waits for the next picture to be there)
                            <i key={String(playing)} className={playing ? (loaded[next] ? 'run' : 'wait') : ''}
                               onAnimationEnd={() => setAt(next)} />
                        )}</i>
                    </button>
                ))}
            </div>
        </div>
    );
}
