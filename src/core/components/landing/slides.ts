// landing/slides.ts — what the landing's slideshow shows (see Slideshow.tsx).
type Slide = {
    key: string; title: string; text: string;
    /** what it says on a phone, where it says something else */
    phone?: { title: string; text: string };
};

/** the page seen on a phone: it gets the tall pictures and the phone's words */
export const PHONE = '(max-width:680px)';

/** each has a picture for a wide window (public/shots/wide-….jpg) and one for a phone's (tall-….jpg) */
export const SLIDES: Slide[] = [
    { key: 'dashboard', title: 'Everything in one place', text: 'Your total, and every account and wallet behind it.' },
    { key: 'donut', title: 'Donut', text: 'What your money is made of: fiat, crypto and stocks, each currency, each holding.' },
    { key: 'treemap', title: 'Treemap', text: "The bigger the tile, the more it's worth." },
    { key: 'heatmap', title: 'Heatmap', text: 'What grew and what fell, over a day, a week or a year.' },
    { key: 'history', title: 'History', text: 'How your total changed over time.' },
    {
        key: 'devices', title: 'On your phone too', text: "Open it in your phone's browser or inside MetaMask. Nothing to install.",
        phone: { title: 'On your desktop too', text: "Open it in your computer's browser. Nothing to install." },
    },
];
