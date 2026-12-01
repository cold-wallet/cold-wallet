// dashboard/textWidth.ts — how wide a text would be, without putting it on the page.

let canvas: HTMLCanvasElement | null = null;

/** The width of `text` in the font, case and letter spacing of `el`. Without a canvas (some test
 *  DOMs) it is `el`'s own width. */
export default function textWidth(el: HTMLElement, text: string): number {
  const cs = getComputedStyle(el);
  const t = cs.textTransform === 'uppercase' ? text.toUpperCase() : text;
  canvas ??= document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return el.getBoundingClientRect().width;
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const spacing = parseFloat(cs.letterSpacing) || 0;
  return ctx.measureText(t).width + spacing * t.length;
}
