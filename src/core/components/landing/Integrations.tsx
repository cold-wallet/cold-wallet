// landing/Integrations.tsx — the section saying what Cold Wallet reads balances from.
import React, { useState } from 'react';
import { exchangeTitle } from '../../integrations/ccxt/exchangeNames';
import { CHAIN_IDS } from '../../integrations/chains/chainAddresses';
import { cryptoIconUrl, networkOf, sourceIconUrl } from '../../ui/assetIcons';
import { EVM, EXCHANGES, KNOWN, OTHERS } from './sources';

const Item = ({ icon, name }: { icon?: string | null; name: string }) => (
    <li>{icon && <img src={icon} alt="" loading="lazy" decoding="async" />}{name}</li>
);

export default function Integrations() {
    // (on a phone the other exchanges are named only when asked for; see index.css)
    const [all, setAll] = useState(false);
    return (
        <section className="band integ" id="integrations">
            <div className="wrap">
                <div className="sec-head reveal">
                    <p className="eyebrow"><span className="dot">●</span> Integrations</p>
                    <h2>Works with what you already use</h2>
                    <p>Connect a source once, and its balances join the rest of your portfolio. Cold Wallet only reads them.</p>
                </div>

                <div className="reveal">
                    <h3 className="integ__h">{EXCHANGES.length} exchanges</h3>
                    <ul className="integ__tiles">
                        {KNOWN.map((id) => <Item key={id} icon={sourceIconUrl(id)} name={exchangeTitle(id)} />)}
                    </ul>
                    <p className={'integ__rest' + (all ? ' all' : '')}>
                        <b>And {OTHERS.length} more:</b>{' '}
                        {OTHERS.map((name, i) => (
                            <React.Fragment key={name}><span>{name}{i < OTHERS.length - 1 && ' ·'}</span>{' '}</React.Fragment>
                        ))}
                    </p>
                    {!all && (
                        <button type="button" className="btn integ__more" onClick={() => setAll(true)}>
                            Show all {EXCHANGES.length} exchanges
                        </button>
                    )}
                </div>

                <div className="integ__two reveal">
                    <div>
                        <h3>Wallets and blockchains</h3>
                        <ul className="integ__small">
                            <Item icon={sourceIconUrl('metamask')} name="MetaMask" />
                            {EVM.map((id) => <Item key={id} icon={networkOf(id)?.icon} name={networkOf(id)?.name ?? ''} />)}
                            <Item icon={cryptoIconUrl('BTC')} name="Bitcoin" />
                            <Item icon={cryptoIconUrl('LTC')} name="Litecoin" />
                            {[CHAIN_IDS.solana, CHAIN_IDS.tron, CHAIN_IDS.ton].map((id) => (
                                <Item key={id} icon={networkOf(id)?.icon} name={networkOf(id)?.name ?? ''} />
                            ))}
                        </ul>
                        <p>Connect MetaMask, Rabby or another wallet in your browser. Or just paste a public address: that works for Ledger and Trezor too.</p>
                    </div>
                    <div>
                        <h3>Banks and cash</h3>
                        <ul className="integ__small"><Item icon={sourceIconUrl('monobank')} name="monobank" /></ul>
                        <p>Other banks, cash, deposits: type any balance in by hand.</p>
                    </div>
                    <div>
                        <h3>Stocks and funds</h3>
                        <p>Type in which ones and how many. The app finds their prices, which may be a little delayed.</p>
                    </div>
                </div>
            </div>
        </section>
    );
}
