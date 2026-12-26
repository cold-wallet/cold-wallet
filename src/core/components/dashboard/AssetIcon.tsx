// components/dashboard/AssetIcon.tsx — the coin chip and source mark. Crypto: bundled coin logo. Fiat: a
// drawn tile with the currency symbol (₴ € £ …). Anything without an icon — or whose icon fails
// to load — keeps the original coloured ticker chip / tinted letter.
import React, { useEffect, useState } from 'react';
import { cryptoIconUrl, isRoundCryptoIcon } from '../../ui/assetIcons';
import type { AssetKind } from '../../domain/currencyKind';
import { assetSym, glyphWidth } from '../../ui/visual';

/** Font-size step for a chip label by its visual width (see .coin-text[data-len] in design.css). */
function lenStep(label: string): number {
  const w = glyphWidth(label);
  return w <= 1 ? 1 : w <= 2.2 ? 2 : w <= 3.2 ? 3 : w <= 4.2 ? 4 : 5;
}
import { fiatSymbol, fiatTint } from '../../ui/fiatGlyph';

function useIcon(url: string | null): [string | null, () => void] {
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => setFailed(null), [url]);
  return [url && failed !== url ? url : null, () => setFailed(url)];
}

interface CoinChipProps {
  code: string;
  /** what the holding or the picked currency is: never guessed from the code */
  kind: AssetKind;
  /** chip colour for the text fallback */
  color: string;
  className: string;
  /** text fallback (defaults to the trimmed ticker) */
  text?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}

/** a stock's ticker on its chip: without the exchange's suffix ("9988.HK") or the class of its shares */
const stockSym = (ticker: string) => Array.from(ticker.split('.')[0]).slice(0, 5).join('');

/** Currency chip: fiat symbol tile, crypto logo, or the coloured ticker chip (a stock's is always that one: a coin's logo
 *  under the same ticker isn't its). */
export function CoinChip({ code, kind, color, className, text, style, children }: CoinChipProps) {
  const isFiat = kind === 'fiat';
  const [src, onError] = useIcon(kind !== 'crypto' ? null : cryptoIconUrl(code));
  if (isFiat) {
    const sym = fiatSymbol(code) || code.toUpperCase();
    const t = fiatTint(code);
    const len = Array.from(sym).length;
    return (
      <span
        className={className + ' fiat-glyph'}
        data-len={len > 3 ? 4 : len}
        style={{ background: `linear-gradient(145deg, ${t.from}, ${t.to})`, color: t.ink, ...style }}
      >
        <span className="fiat-glyph__sym">{sym}</span>
        {children}
      </span>
    );
  }
  if (src) {
    const img = <img className="asset-icon" src={src} alt="" draggable={false} decoding="async" onError={onError} />;
    return (
      <span className={className + ' has-icon'} style={style}>
        {/* Round logos sit in a clipping box and are scaled up so the circle fills the tile's
            corners; the clip is a child, so the chip itself can still let the source badge overhang. */}
        {isRoundCryptoIcon(code) ? <span className="asset-icon-clip">{img}</span> : img}
        {children}
      </span>
    );
  }
  // Text fallback: the ticker shrinks with its visual width (data-len, see .coin-text in design.css)
  // so 3–4 letter tickers (WETH, USDC) and wide CJK / emoji labels stay inside every chip size.
  const label = kind === 'stock' ? stockSym(code) : text ?? assetSym(code);
  return (
    <span
      className={className + ' coin-text'}
      data-len={lenStep(label)}
      style={{
        background: kind === 'stock' ? `color-mix(in srgb, ${color} 16%, transparent)` : color + '22', color,
        border: '1px solid ' + (kind === 'stock' ? `color-mix(in srgb, ${color} 34%, transparent)` : color + '55'), ...style,
      }}
    >
      <span className="coin-text__sym">{label}</span>
      {children}
    </span>
  );
}

interface SourceMarkProps {
  icon: string | null;
  mark: string;
  tint: string;
  className: string;
  title?: string;
  /** Read out by a screen reader: for a mark that says something the row's text doesn't (an address's
   *  holding's network). Without it the mark is left out, as its group's header already says the source. */
  label?: string;
  style?: React.CSSProperties;
}

/** Integration mark: bundled brand icon, or the tinted letter (Cash / Manual keeps its "$"). */
export function SourceMark({ icon, mark, tint, className, title, label, style }: SourceMarkProps) {
  const [src, onError] = useIcon(icon);
  const a11y = label ? { role: 'img', 'aria-label': label } : {};
  if (src) {
    return (
      <span className={className + ' has-icon'} title={title} style={style} {...a11y}>
        <img className="asset-icon" src={src} alt="" draggable={false} decoding="async" onError={onError} />
      </span>
    );
  }
  return <span className={className} title={title} style={{ background: tint, ...style }} {...a11y}>{mark}</span>;
}
