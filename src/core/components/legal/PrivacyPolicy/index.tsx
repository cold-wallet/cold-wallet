import '../index.css'
import useTitle from "../../../utils/useTitle";
import {termsDateText} from "../../../domain/termsDate";
import {PROXY_HOSTS} from "../../../../../proxy/exchanges";
import {DIRECT, PASS_PHRASE_SENT} from "../../../integrations/ccxt/exchangeProxy";
import {exchangeTitle} from "../../../integrations/ccxt/exchangeNames";

/** The exchanges' names, in a line: what the app does is what this page says. */
const named = (exchanges: Iterable<string>): string =>
    [...new Set([...exchanges].map(exchangeTitle))].sort((a, b) => a.localeCompare(b, 'en', {sensitivity: 'base'})).join(', ');

export default function PrivacyPolicy() {
    useTitle('Privacy Policy');
    return (
        <div className="privacy-policy--container">
            <h1>Privacy Policy</h1>
            <p><b>Version from: {termsDateText()}</b></p>
            <p><b>Cold-Wallet</b> (hereinafter <b>“we”</b>, <b>“us”</b>, <b>“our”</b>) respects and understands the
                importance of protecting your private data, and is committed to protecting your privacy rights to the
                maximum extent possible.</p>
            <p>Protecting user data and using it only in the way users expect us to do is our highest priority. This
                Privacy Policy is intended to inform you about the collection and processing of your personal data and
                your rights in relation to this processing under applicable data protection legislation.</p>
            <p>We are not the owner of your personal data, nevertheless we are the person who determines the purpose of
                processing your personal data, establishes the composition of this data and the procedures for its
                processing.</p>
            <p>By using our website (https://cold-wallet.app/) and the Cold Wallet app it opens (hereinafter
                collectively referred to as the <b>“Services”</b>), you accept this Policy and give us your consent to
                process your personal data as described in this document.
            </p>

            <h2>In short</h2>
            <ul>
                <li><p>Cold Wallet has no user accounts and no server of ours that keeps your wallet. We don’t ask for
                    your name, email or phone number, and we don’t know whose wallet is whose.</p></li>
                <li><p>Your wallet (balances, keys of exchanges, addresses, history) is kept on your device only,
                    encrypted. We have no copy of it, and can’t open or restore it.</p></li>
                <li><p>To show balances and prices, the app in your browser asks other services itself: the exchanges
                    and banks you connect, public nodes of blockchain networks, and sources of prices. Requests to
                    exchanges that don’t answer a browser go through our proxy, which passes them on and doesn’t
                    store them.</p></li>
                <li><p>We count visits to the site with Google Analytics.</p></li>
            </ul>

            <h2>What is kept on your device</h2>
            <p>The following is kept in the storage of your web-browser on your device (its local storage and
                IndexedDB). It is not sent to us:</p>
            <ul>
                <li><p><b>Your wallet:</b> the balances you type in and the groups you list them in; the API keys,
                    secret keys and API pass-phrases of the exchanges you connect, and your monobank token; the
                    addresses you add by their number (of EVM networks, Tron, TON, Bitcoin, Litecoin and Solana, or a
                    public key of a Bitcoin or Litecoin wallet) and the names you give them; the addresses a wallet in
                    your browser gives, such as MetaMask; your settings. It is encrypted with a key that only your PIN, your pass-phrase or your
                    passkey gives.</p></li>
                <li><p><b>The balances read</b> from exchanges, banks and addresses, and the prices of the coins you
                    hold, kept so that they are shown at once the next time. They are encrypted with a key kept
                    inside the wallet.</p></li>
                <li><p><b>The balance history:</b> the amount of each balance and the prices at moments in time, from
                    which the app shows how your wallet changed. It is encrypted with a key kept inside the wallet.
                    A device keeps the histories of its last four wallets: when another wallet takes a wallet’s
                    place, its history stays, unreadable without that wallet’s key, in case the wallet is restored
                    from its backup.</p></li>
                <li><p><b>What opens the wallet.</b> Your PIN and your pass-phrase are kept nowhere: a key is worked
                    out from them each time. A passkey is kept by your device or password manager; the browser keeps
                    its identifier beside the wallet, and not the secret it gives. A wallet with a pass-phrase also
                    has a key of this browser’s own, which can’t be taken out of the browser.</p></li>
                <li><p><b>Not encrypted</b> is only what says nothing about what you hold: public lists of coins,
                    stocks and funds, the price lists of Binance and OKX, rates, and how the dashboard is shown (the chart chosen, whether amounts are
                    hidden).</p></li>
            </ul>
            <p>A <b>backup token</b> is a text you make in the app’s settings. It holds your wallet, with the keys of
                exchanges and without the balance history, encrypted with your PIN or your pass-phrase. We never
                receive it: where it is kept is up to you.</p>
            <p>The demo keeps its sample wallet in the memory of the page, and it is gone when the page is closed.</p>
            <p>To remove all of this, clear this site’s data in the settings of your web-browser. Creating or
                importing another wallet removes the wallet it replaces.</p>

            <p>If you scan the QR code of an address, the picture from your camera is looked at on your device only. It is
                neither kept nor sent, and the camera is on only while the scan is open.</p>

            <h2>What leaves your device, and who receives it</h2>
            <p>The app runs in your web-browser and asks other services itself. Each of them receives your IP address
                and your browser’s description of itself (its user-agent), as any website you open does, and what is
                listed below. They process it under their own privacy policies.</p>

            <h3>The site</h3>
            <p>The site’s files are served by Amazon Web Services (AWS Amplify). AWS receives your IP address and
                your browser’s description with every request for a file, and may keep access logs of them. From time
                to time the app asks the site what time it is, for the balance history; nothing of yours is sent with
                that request.</p>

            <h3>Google Analytics</h3>
            <p>Every page of the site loads Google Analytics 4, a service of Google. It keeps cookies in your browser
                (named _ga and _ga_…) with a random number that tells one browser from another, for up to two years,
                and sends Google: which pages of our site you open (the app, the demo, the landing page, these
                texts; their addresses hold nothing of your wallet) and when, the site you came from, your browser,
                device, screen size and language, and an approximate location worked out from your IP address. Its
                automatic measurements may also record scrolling and clicks on links that lead to other sites, with
                the address of the link. The button that opens a blockchain address in an explorer is not such a
                link, so the address is not recorded. The app gives Google Analytics no balances, no keys and no
                blockchain addresses.</p>
            <p>You can refuse it: block cookies or analytics for this site in your web-browser, or
                use <a href="https://tools.google.com/dlpage/gaoptout" target="_blank" rel="noopener noreferrer">Google’s
                    opt-out add-on</a>. The app works the same without it.</p>

            <h3>Our proxy</h3>
            <p>Some exchanges don’t answer a page in a web-browser. Requests to them go through our proxy: a small
                program of ours, run by Amazon Web Services (AWS Lambda, in Frankfurt, Germany). The form of such an
                exchange says so before you enter its keys.</p>
            <p><b>What the proxy receives:</b> the request to the exchange, already signed on your device, with your
                API key and the signature; your IP address and your browser’s description; and the exchange’s answer,
                that is, your balances there. For {named(PASS_PHRASE_SENT)} it receives the API pass-phrase too:
                these exchanges want it sent as it is. Your secret key is never sent to the proxy.</p>
            <p><b>What it does with them:</b> it passes the request on to the exchange, and the answer back to your
                browser. The exchange sees the proxy’s IP address, not yours; your browser’s description is passed
                on. The proxy writes none of it to a log or a disk: no keys, signatures, balances or IP addresses.
                AWS itself records only that the program ran and for how long, and keeps that for 7 days.</p>
            <p><b>What it keeps in its memory for a short time,</b> to stay within the exchanges’ limits:</p>
            <ul>
                <li><p>the IP addresses that ask, and how often each did, so that one address can’t ask too
                    much;</p></li>
                <li><p>for Kraken: a fingerprint (a SHA-256 hash) of an API key that Kraken answered it doesn’t know,
                    and the IP address that sent it, for about 20 minutes. Such a key isn’t passed on again
                    meanwhile, as Kraken would turn away everyone who uses the proxy;</p></li>
                <li><p>for Binance and Binance.US: their answer “too many requests”, until the time it says to wait.
                    It holds nothing of any user.</p></li>
            </ul>
            <p>This is in the memory of the running program only. AWS stops the program once it has stood idle for a
                while, and what was in its memory is gone.</p>
            <p><b>Asked through the proxy:</b> {named(Object.keys(PROXY_HOSTS))}; and Binance, for everything of the
                account but its futures.</p>
            <p><b>Asked directly from your browser:</b> {named(DIRECT)}; Binance’s futures; and monobank.</p>

            <h3>The exchanges and banks you connect</h3>
            <p>Each of them receives the requests made with your keys, directly or through our proxy, and so knows
                that your account is asked about, and when. monobank is asked directly, with your token. The app only
                reads: it sends no request that trades, withdraws or changes anything.</p>

            <h3>Blockchain networks</h3>
            <p>What an address holds is asked of public nodes and explorers, which are run by others. They receive
                the address and your IP address:</p>
            <ul>
                <li><p>EVM networks (Ethereum, BNB Smart Chain, Polygon, Arbitrum, Optimism, Base, Avalanche and
                    others): public nodes of PublicNode and the networks’ own public nodes, and when one of them
                    doesn’t answer, also of Cloudflare (Ethereum), QuickNode (Polygon) and dRPC (Fantom);</p></li>
                <li><p>Tron: TronGrid. TON: tonapi.io. Solana: Jupiter and a public node of PublicNode;</p></li>
                <li><p>Bitcoin: blockstream.info and mempool.space. Litecoin: litecoinspace.org.</p></li>
            </ul>
            <p>A public key of a Bitcoin or Litecoin wallet doesn’t leave your device. The addresses made from it
                are asked about one after another, so the server asked can tell that they belong together.</p>
            <p>The app sees which wallets are in your browser (MetaMask, Rabby and others): each tells every page its
                name and icon. Only once you connect one does the app ask it for your addresses, which you allow in that
                wallet. It never asks a wallet to sign or send anything.</p>

            <h3>Prices and rates</h3>
            <p>CoinGecko is asked for the list of coins and for prices: it receives which coins’ prices are asked
                for, that is, the coins you hold, and not how much of them. Binance and OKX are asked for their
                public prices, and monobank for its public rates: the same lists for everyone.</p>
            <p>The same goes for stocks and funds. CoinGecko is asked for the list of them when you open the search for an
                asset to add, and for the prices of those you hold or have picked there: it receives which they are, and
                not how many. Binance is asked for its public prices of stocks only while you hold or pick any, and
                Gate only while the prices of the other two aren’t enough: the same lists for everyone; they receive
                nothing about which.</p>

            <h3>Links and email</h3>
            <p>The app has links to other sites, such as a block explorer for an address or an exchange’s page
                where API keys are made. What you open there is under that site’s policy. If you write to us by
                email, we receive your address and what you write, and use them to answer you.</p>

            <h2>What we do not receive</h2>
            <p>Your name, phone number or documents; your PIN, pass-phrase or passkeys; your backup tokens; the
                secret keys of your exchanges; your monobank token; the balances you type in and their groups; your
                addresses; your balance history. Your API keys, the API pass-phrases of the few exchanges named
                above, and your balances at exchanges asked through our proxy pass through it, and are not kept.</p>

            <h2>How we use your data</h2>
            <p>What we and our service providers receive is used for:</p>
            <ul>
                <li><p>providing the Services to you: serving the site, and passing your requests on to the
                    exchanges;</p></li>
                <li><p>keeping the proxy within the exchanges’ limits and protecting it from misuse;</p></li>
                <li><p>improving our Services: seeing how many people use the site and which pages;</p></li>
                <li><p>answering you, when you write to us.</p></li>
            </ul>
            <h2>On what basis do we process your data?</h2>
            <p>We rely on your consent when we process your personal data to provide you with the Services, to
                optimize and improve our Services, and to communicate with you.</p>
            <h2>Security of your data</h2>
            <p>We take appropriate organizational and technical measures during the processing of your data to protect
                them from unauthorized access, alteration, disclosure or destruction. Personal data that we process for
                any purpose will not be retained for longer than is necessary for that purpose, including to comply with
                legal requirements.</p>
            <p>The security of the wallet on your device also depends on you: on your PIN, your pass-phrase, where
                you keep a backup token, and who else can use your device and browser.</p>
            <h2>Data dissemination</h2>
            <p>We don’t sell your data. We share it only with the service providers named in this Policy, as far as
                it describes: Amazon Web Services, which serves the site and runs our proxy, and Google, for Google
                Analytics. Google may process data outside your country, including in the United States. In such
                cases, we will comply with applicable laws aimed at ensuring the confidentiality of your personal
                data. By using our Services, you consent to sharing the information described in this Policy with
                these providers, who ensure the proper provision of the Services.</p>
            <p>The exchanges, banks, blockchain nodes and price sources the app asks from your browser are not our
                service providers: they receive what is described above from you, and answer for it themselves.</p>
            <h2>Links to third-party websites and applications</h2>
            <p>Our Services may contain links to third-party websites and mobile applications. We are not responsible
                for the content of such third-party websites and mobile applications.</p>
            <h2>Changes to the Policy</h2>
            <p>We may update this Policy from time to time by posting a new version on our website. Any changes we make
                to this Policy will be posted on our website so that you are always aware of what information we
                collect, how we may use that information, and under what circumstances we may disclose it to third
                parties. The app tells you of a new version of this Policy or of the Terms of Use when your wallet
                is next opened, and keeps in the wallet the date of the version you were told of.</p>
            <h2>Your rights</h2>
            <p>Your main rights regarding our processing of your personal data include:</p>
            <ol>
                <li><p>
                    know about the sources of collection, the location of your personal data, the purpose of their
                    processing, the location of the owner or controller of personal data;
                </p></li>
                <li><p>
                    receive information about the conditions for providing access to personal data, in particular
                    information about third parties to whom personal data is transferred;
                </p></li>
                <li><p>to access your personal data;</p></li>
                <li><p>receive an answer about how personal data is being processed;</p></li>
                <li><p>
                    present a reasoned demand to change or destroy your personal data, if these data are processed
                    illegally or are unreliable;
                </p></li>
                <li><p>
                    to protect your personal data from illegal processing and accidental loss, destruction, damage, as
                    well as to protect against providing information that is unreliable or disgraces the honor, dignity
                    and business reputation of a natural person;
                </p></li>
            </ol>
            <p>Most of your data is on your own device, where you can see, change and delete it yourself. We can’t do
                that for you, as we don’t have it.</p>
            <p>You are free to contact <span>us</span> (see Contact Information section below). When you send us a
                request to exercise a right, please indicate the detailed subject of the request, the type of right
                exercised, and any other information to facilitate processing of your request.</p>
            <p>We will do our best to respond to your inquiries as quickly as possible or within a reasonable time frame
                taking into account the complexity of the request, but if we are processing a large number of inquiries,
                it may take us longer than you might expect to respond.</p>
            <h2>Contact Information</h2>
            <p>If you have any questions about this Policy, please contact us:</p>
            <address>Email: <a href="mailto:info@cold-wallet.app">info@cold-wallet.app</a></address>
        </div>
    )
}
