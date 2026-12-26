import type {ReactNode} from 'react'
import '../index.css'
import useTitle from "../../../utils/useTitle";
import {termsDateText} from "../../../domain/termsDate";

function Section({title, children}: { title: string, children: ReactNode }) {
    return (
        <div className="text-block">
            <h3>{title}</h3>
            {children}
        </div>
    )
}

/** A section's clauses, each a `<li>`. */
function Clauses({children}: { children: ReactNode }) {
    return (
        <div className="ordered-list">
            <ul className="ordered-list--list">{children}</ul>
        </div>
    )
}

export default function Terms() {
    useTitle('Terms of Use');
    return (
        <div className="terms-of-use--container">
            <h1>Terms of Use</h1>
            <p>Last updated: {termsDateText()}</p>
            <p>Please read these Terms of Use carefully before using Our Service.</p>
            <Section title="I. THE MAIN IDEA OF THESE TERMS">
                <div className="mb-20">
                    <p>
                        By agreeing to these Terms of Use, the User confirms the following. The words written
                        with a capital letter are defined in section III.
                    </p>
                </div>
                <Clauses>
                    <li>
                        The source code of the Cold-Wallet Software is open: anyone can read it
                        at <a href="https://github.com/cold-wallet/cold-wallet" target="_blank"
                              rel="noopener noreferrer">github.com/cold-wallet/cold-wallet</a>. The way it works
                        is simple: it runs in the User’s web-browser, keeps the Wallet on the User’s device
                        only, and only reads what the User holds. The User has acquainted himself/herself with
                        how it works, as these Terms of Use and
                        the <a href="/privacy-policy">Privacy Policy</a> describe it.
                    </li>
                    <li>
                        The Cold-Wallet Software is free open-source software under the GNU General Public
                        License, version 3, which gives it without warranty. The User uses it by his/her own
                        choice and at his/her own risk.
                    </li>
                    <li>
                        The User understands and agrees that the Cold-Wallet Software cannot do any harm to the
                        User: it never has the User’s funds, and it sends no request that moves, exchanges,
                        trades or withdraws anything.
                    </li>
                    <li>
                        The User will enter read-only API-keys only: keys that allow neither trading nor
                        withdrawal. With such keys the User’s funds cannot be moved, whoever uses them.
                    </li>
                    <li>
                        The Wallet and everything in it are the User’s own data. They are kept on the User’s
                        device only and are under the User’s control alone: Cold-Wallet keeps no copy of them
                        and cannot open the Wallet. The User alone decides what happens to them: whether to
                        keep, copy, export or remove them, and answers for the consequences of that
                        himself/herself.
                    </li>
                    <li>
                        The User understands that harm can come only from the User’s own negligence, for
                        example: entering API-keys that allow trading or withdrawal; disclosing or losing the
                        Wallet Credentials or a Backup Token; leaving the Wallet open on a device that others
                        use; using a device or a web-browser that someone else controls; entering the Wallet’s
                        data on a website that only looks like the Cold-Wallet Site; keeping no Backup Token.
                        The User answers for the consequences of this himself/herself.
                    </li>
                    <li>
                        Cold-Wallet does everything it can on its side to keep the User’s data from third
                        parties: the Wallet is kept encrypted on the User’s device only, Cold-Wallet keeps no
                        copy of it, secret API-keys are never sent to our Proxy, and the Proxy writes nothing
                        of what passes through it to a log or storage. If the User’s data reaches third parties
                        nevertheless, Cold-Wallet is not at fault and is not liable for it, to the fullest
                        extent permitted by law.
                    </li>
                    <li>
                        The User will not bring any claim or lawsuit against Cold-Wallet about anything
                        connected with the Cold-Wallet Software and the Services, to the fullest extent
                        permitted by law.
                    </li>
                    <li>
                        Every request to an exchange, a bank or a network is made by the User: from the User’s
                        device and, where a key is needed, with the User’s own API-keys. For that exchange,
                        bank or network it is the User’s own action. Cold-Wallet does not act for the User and
                        is not the User’s agent, intermediary or custodian; where a request goes through our
                        Proxy, the Proxy only passes it on without changing what it asks.
                    </li>
                    <li>
                        The User promises to use the exchanges, banks and applications that the Cold-Wallet
                        Software can be connected to according to the rules of those exchanges, banks and
                        applications, and not to get round those rules unlawfully or break them in any other
                        way: for example, the limits on the countries they serve, their identity checks, or
                        the terms of their API.
                    </li>
                    <li>
                        The User agrees to these Terms of Use and to their later changes. Cold-Wallet may
                        change them when the Cold-Wallet Software, the Third-Party Services it is connected to
                        or the law change, or to make them clearer, by publishing the new version on the Site
                        with its date, and tells the User of the change in the Cold-Wallet Software when the
                        Wallet is next opened. The
                        User accepts a change by using the Services after it is published, without agreeing to
                        it separately. A User who does not agree with a change stops using the Services and
                        removes the Wallet, as section X describes.
                    </li>
                </Clauses>
            </Section>
            <Section title="II. GENERAL PROVISIONS">
                <Clauses>
                    <li>
                        These Terms of Use contain an electronic agreement between you (hereinafter the “User”)
                        and Cold-Wallet and its affiliates (hereinafter the “Cold-Wallet”) regulating the
                        terms and conditions of the User’s use of this website and all services, products and
                        content provided by Cold-Wallet.
                    </li>
                    <li>
                        These Terms of Use contain important provisions, which the User must consider carefully
                        and understand when choosing whether to visit the Site and use the services, products
                        and content of Cold-Wallet. Please read these Terms of Use carefully before agreeing to
                        them.
                    </li>
                    <li>
                        References in these Terms of Use to ‘Cold-Wallet’, ‘we’, ‘our’ or ‘us’, are to the
                        Cold-Wallet, including but not limited to, its employees, directors, officers,
                        agents or other related parties, third parties, whose content is offered on this website
                        and/or in Cold-Wallet Software, depending on the context, and references to “User”,
                        ‘you’ or ‘your’ are to the person with whom Cold-Wallet enters into the electronic
                        agreement, unless otherwise provided herein.
                    </li>
                    <li>
                        The User is solely responsible for understanding and complying with any and all laws,
                        rules and regulations of his/her specific jurisdiction that may be applicable to the
                        User in connection with the use of any and all services, products and content of
                        Cold-Wallet.
                    </li>
                    <li>
                        By using the website of Cold-Wallet or any of our associated websites (collectively the
                        ‘Cold-Wallet Software’), you agree that you have read, understood, and accept all of the
                        terms and conditions contained in these Terms of Use, as well as
                        our <a href="/privacy-policy">Privacy Policy</a>. The User has to read and to understand
                        the entire Terms of Use carefully before using the Site and/or any of the Services
                        provided by Cold-Wallet.
                    </li>
                    <li>
                        IF THE USER DOES NOT ACCEPT AND/OR UNDERSTAND THESE TERMS OF USE, THE USER SHALL NOT
                        ACCESS THIS SITE AND SHALL NOT USE ANY OF Cold-Wallet SOFTWARE, SERVICES, PRODUCTS AND
                        CONTENT.
                    </li>
                    <li>
                        You should be aware that the risk of loss in trading or holding Digital Currencies can
                        be high. Digital currency services are not currently regulated in most countries (by
                        financial authorities or any other regulator). You should therefore carefully consider
                        whether trading or holding Digital currencies is suitable for you in light of your
                        financial condition and possible risks. Cold-Wallet only shows what the User holds: it
                        does not hold, move, exchange or trade any assets.
                    </li>
                </Clauses>
            </Section>
            <Section title="III. DEFINITIONS">
                <div className="mb-20">
                    <p>
                        Terms used in these Terms of Use shall be interpreted in accordance with the definitions
                        provided below:<br/>
                        Wallet: the User’s data in the Cold-Wallet Software (assets, settings, Access Data and
                        Public Addresses), created by the User and kept encrypted on the User’s device. A Wallet
                        is not an account with Cold-Wallet: Cold-Wallet has no copy of it and does not know whose
                        it is.<br/>
                        Wallet Credentials: what opens a Wallet: its PIN, its pass-phrase and its passkeys.<br/>
                        Backup Token: a text the User makes in the Cold-Wallet Software that holds the Wallet in
                        encrypted form, to restore it from.<br/>
                        Affiliate: means a legal entity and/or individual which has legal relations with Cold-Wallet
                        being its partner/provider.<br/>
                        Cryptocurrency: means peer-to-peer decentralized digital representation of value (bitcoins,
                        ethers, etc.).<br/>
                        Fiat currency: means government-issued currency, which is regulated in its country of issuance
                        through government regulation or law.<br/>
                        Platform: means an appropriate environment (including software) created by Cold-Wallet.<br/>
                        Services: means all and any service provided by Cold-Wallet.<br/>
                        Website or Site: means Cold-Wallet website at https://cold-wallet.app address.<br/>
                        User: means a person or an entity that uses the Services, agrees to follow the Terms of Use and
                        is a holder of a Wallet.<br/>
                        Third-Party Services: among any other services, this includes any bank and/or cryptocurrency
                        exchange platform that the Cold-Wallet Software is able to fetch the Users’ data from, the
                        public nodes and explorers of blockchain networks, and the services prices and rates are
                        taken from.<br/>
                        Access Data: public and secret API-keys, the pass-phrases of API-keys, account and
                        sub-account names, tokens, and any other information that the User enters into the
                        Cold-Wallet Software to connect it to a Third-Party Service.<br/>
                        Public Address: an address of a blockchain network, or a public key of a Bitcoin or Litecoin
                        wallet, that the User adds to the Wallet to see what it holds. It gives no way to move
                        anything.<br/>
                        Received Information: any information that is received from Third-Party Services using User’s
                        Access Data or Public Addresses.<br/>
                        Proxy: a program of Cold-Wallet’s, run at Amazon Web Services, that passes requests on
                        between the User’s device and those Third-Party Services that can’t be reached from a
                        web-browser directly.<br/>
                        External Wallet: means a Cryptocurrency or Fiat wallet that is not part of the Cold-Wallet
                        platform (Cold-Wallet software) but which can be indicated on the Cold-Wallet platform
                        (Cold-Wallet software).<br/>
                        Where the context so admits words denoting the singular shall include the plural and vice versa.
                    </p>
                </div>
            </Section>
            <Section title="IV. OUR SERVICES">
                <Clauses>
                    <li>
                        The Services show the User, in one place and on the User’s own device, what the User
                        holds: the balances the User types in, the balances fetched from Third-Party Services
                        with the User’s Access Data, and what the User’s Public Addresses hold; what it is worth
                        at current prices; and how it changed over time. The Services do not hold, move, exchange
                        or trade any assets: Cold-Wallet never has the User’s funds.
                    </li>
                    <li>
                        Depending on the User’s place of residence (and/or other legal facts), the User may not
                        be able to use all the functions of the Site. It is the User’s responsibility to follow
                        those rules and laws in his/her place of residence and/or place from which the User
                        accesses this Site. The User must understand that technical possibility to use the
                        appropriate Services on the Platform (Cold-Wallet Software) doesn’t mean that such the
                        using is legal for him/her. The User is solely responsible for understanding and
                        complying with any and all laws, rules and regulations of his/her specific jurisdiction
                        that may be applicable to the User in connection with the use of any and all services,
                        products and content of Cold-Wallet.
                    </li>
                    <li>
                        The Wallet is kept on the User’s device only, in the storage of the web-browser used
                        (its local storage and IndexedDB), encrypted with keys that only the Wallet Credentials
                        give. This includes the Access Data, the Received Information, the balances the User
                        typed in and the groups they are listed in, the Public Addresses, the settings and the
                        history of the balances. Cold-Wallet has no copy of the Wallet, of the Wallet Credentials
                        or of a Backup Token, cannot open a Wallet and cannot restore one.
                    </li>
                    <li>
                        The User acknowledges and agrees that, after Access Data is entered, the Cold-Wallet
                        Software is able to and will fetch Received Information with it.
                        Secret API-keys are used on the User’s device to sign the requests, and are never sent to
                        our Proxy.
                        Some Third-Party Services can’t be reached from a web-browser directly. Requests to them
                        go through our Proxy, which receives the public API-key, the pass-phrase of the API-key
                        where the Third-Party Service requires it to be sent, the signed request and the Received
                        Information, only to pass them on between the User’s device and that Third-Party Service.
                        The Proxy does not write them to any log or storage. What it keeps in its memory for a
                        short time, to keep within the Third-Party Services’ limits, is described in
                        the <a href="/privacy-policy">Privacy Policy</a>. The Cold-Wallet Software says which
                        Third-Party Services are reached through the Proxy before their Access Data is entered.
                        Received Information is never sent anywhere else, except that the names of the currencies
                        held are sent to the services their prices are taken from.
                    </li>
                    <li>
                        What a Public Address holds is asked of public nodes and explorers of its network, which
                        are run by third parties and thereby learn that address. A public key of a Bitcoin or
                        Litecoin wallet does not leave the device: only the addresses made from it are asked
                        about.
                    </li>
                </Clauses>
            </Section>
            <Section title="V. OUR RIGHTS, RESPONSIBILITIES AND WARRANTIES">
                <Clauses>
                    <li>
                        Cold-Wallet undertakes to provide the Services with the appropriate effort, due care
                        and in accordance with these Terms of Use. Cold-Wallet’s responsibility shall be limited
                        to using reasonable technical efforts to ensure User can see Received Information.
                    </li>
                    <li>
                        To the extent permitted by law, Cold-Wallet is not responsible for any damages, loss of
                        profit, loss of revenue, loss of business, loss of opportunity, loss of data, indirect
                        or consequential loss event.
                    </li>
                    <li>
                        Cold-Wallet is not responsible:
                        — for Received Information, prices or rates that any Third-Party Service gives wrong,
                        late or not at all.
                        — for any malfunction, breakdown, delay or interruption of the Internet connection or
                        any reason why our site is unavailable at any given time.
                        — for a Wallet that can no longer be opened or is lost: its Wallet Credentials forgotten
                        or lost, or its data removed from the device.
                    </li>
                    <li>
                        Cold-Wallet does not keep Wallets, Access Data or Received Information, and so has none
                        to give to anyone, the relevant authorities dealing with fraud and breaches of the law
                        included. What Cold-Wallet and its service providers do receive is described in
                        the <a href="/privacy-policy">Privacy Policy</a>.
                    </li>
                    <li>
                        Cold-Wallet does not provide any financial, investment or legal advice in connection
                        with the Services provided by Cold-Wallet. Cold-Wallet may provide information on the
                        price of Cryptocurrencies or Fiat currencies, but it should not be considered as an
                        investment or financial advice and should not be construed as such.
                    </li>
                    <li>
                        Cold-Wallet, and not CoinGecko, takes full responsibility for offering the CoinGecko API to the
                        User as part of the Services, and for all disclosures, disclaimers and warnings about it.
                        Prices may be inaccurate, late or missing, and the prices of Cryptocurrencies can change
                        sharply. Sections V and XIV apply to this responsibility too.
                    </li>
                </Clauses>
            </Section>
            <Section title="VI. THE USER’S RIGHTS, RESPONSIBILITIES AND WARRANTIES">
                <Clauses>
                    <li>
                        The User has the right to enter and/or use the Site and the Services, as long as he/she
                        agrees to and actually complies with the Terms of Use. By using the Site, the User
                        agrees to accept and comply with the terms and conditions stated herein.
                    </li>
                    <li>
                        The User has to comply with any and all applicable laws and regulations related to the
                        use of the Services.
                    </li>
                    <li>
                        The User warrants to enter read-only Access Data only, e.g. the option “read-only”
                        enabled, disabled “trading operations” and/or “withdrawal operations” on Third-Party
                        Services platforms’ API keys management page.
                    </li>
                    <li>
                        The User represents and warrants that he/she is informed that Cold-Wallet’s interactions
                        with Third-Party Services are read-only, and that Cold-Wallet is not able and will not
                        do any other action with User’s funds within Third-Party Services except receiving
                        information through the Third-Party Services API.
                    </li>
                    <li>
                        In case of any loss, User warrants that he/she does not have any claims to Cold-Wallet
                        and/or to Affiliates.
                    </li>
                    <li>
                        The User undertakes not to use the Service to perform criminal and/or not legal
                        activity of any sort, including but not limited to, money laundering, illegal gambling
                        operations, financing terrorist organizations, or malicious hacking.
                    </li>
                    <li>
                        The User is responsible for any and all damages caused, and all liability actions
                        brought against Cold-Wallet for infringement of any third-party rights or violation of
                        any applicable laws. Nothing in the Terms of Use excludes or limits the liability of the
                        User for fraud, penalties any other negative consequences, caused by their negligence,
                        breach of the terms implied by operation of law or any other liability which may not be
                        limited or excluded by law.
                    </li>
                    <li>
                        All added Access Data to your Wallet of any Third-Party Service must be personalized and
                        owned by the Wallet holder. Any attempt otherwise will (or can) be recognized as fraud.
                    </li>
                    <li>
                        By creating a Wallet, the User expressly represents and warrants that he/she:
                        follows the rules and laws in his/her country of residence and/or country from which
                        he/she accesses this Site and Services; has accepted these Terms of Use; is at least 18
                        years old and has the right to accept these Terms of Use.
                    </li>
                    <li>
                        The User represents and warrants that he/she will only use the Platform in accordance
                        with the conditions set forth in these Terms and that they are duly authorized and have
                        the capacity to enter into the Wallet on the Platform.
                    </li>
                    <li>
                        The User represents and warrants that all Access Data entered belong to the User
                        and derived legally from Third-Party Services without violation of any policies or
                        rights or applicable laws.
                    </li>
                    <li>
                        The User undertakes to pay all his/her taxes and duties, which can be resulted from the
                        use of Cold-Wallet Services and should be paid according to the User’s state of
                        residence regulations. Cold-Wallet is not responsible for any violation made by the User
                        due to his/her obligation to calculate and pay taxes and duties.
                    </li>
                    <li>
                        Moreover the User guarantees:<br/>
                        • not to use any deep linking, robots, bots, web crawlers, scrapers, spiders or other
                        automated tools or any similar or equivalent manual tools that have not been provided by
                        Cold-Wallet to access the services or to extract data;<br/>
                        • not to use the services and the Platform bypassing the procedure provided for by these
                        Terms of Use, or bypassing/exceeding the level of the User’s access to the Platform; to
                        attempt to access any area of the services, website or Platform to which the User is not
                        authorized to access.
                    </li>
                </Clauses>
            </Section>
            <Section title="VII. INTELLECTUAL PROPERTY RIGHTS">
                <Clauses>
                    <li>
                        All content on this Site is the property of Cold-Wallet and is protected by copyright,
                        patent, Trademark and any other applicable laws, unless otherwise specified hereby.
                    </li>
                    <li>
                        The Trademarks, Trade names, service marks and logos of Cold-Wallet and others used on
                        the Site (hereinafter the “Trademarks”) are the property of Cold-Wallet. The software,
                        applications, text, images, graphics, data, charts, graphs, video and
                        audio materials used on this Site belong to Cold-Wallet. The Trademarks and other
                        content on the Site may not be copied, reproduced, modified, republished, uploaded,
                        posted, transmitted, scraped, collected or distributed in any form or by any means, no
                        matter manual or automated. The use of any content from the Site on any other site or a
                        networked computer environment for any other purpose is strictly prohibited; any such
                        unauthorized use may violate copyright, patent, Trademark and any other applicable laws
                        and could result in criminal or civil penalties.
                    </li>
                    <li>
                        The source code of the Cold-Wallet Software is published under the GNU General Public
                        License, version 3. Nothing in this section limits what that licence allows to do with
                        the source code. The licence gives no right to the Trademarks.
                    </li>
                    <li>
                        The prices and rates shown in the Services belong to the Third-Party Services they are taken
                        from, not to Cold-Wallet. The CoinGecko API is the property of CoinGecko. Binance gives its
                        market data under
                        the <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank"
                               rel="noopener noreferrer">CC BY-NC-SA 4.0</a> licence. CoinGecko is not responsible or
                        liable for the use of its API in the Services, nor for any decision the User makes relying
                        on these prices and rates.
                    </li>
                </Clauses>
            </Section>
            <Section title="VIII. WALLET MAINTENANCE">
                <Clauses>
                    <li>
                        The Site is for the User’s personal and non-commercial use only. Cold-Wallet is
                        vigilant in maintaining the security of the Site and the Service.
                    </li>
                    <li>
                        The User agrees that he/she will not use any Access Data other than their own or access
                        the Wallet of any other User at any time, or assist others in obtaining unauthorized
                        access.
                    </li>
                    <li>
                        The User is responsible for maintaining the confidentiality of information on their
                        Wallet, including, but not limited to their Access Data. The User is obligated to comply
                        with these security requests or accept termination of their Wallet.
                    </li>
                </Clauses>
            </Section>
            <Section title="IX. WALLET SECURITY">
                <Clauses>
                    <li>
                        The User is responsible for maintaining the confidentiality of their Wallet Credentials,
                        Backup Tokens and any other data related to the Wallet, including Access Data.
                    </li>
                    <li>
                        Cold-Wallet personnel will never ask the User to disclose their PIN, pass-phrase, Backup
                        Token or Access Data. Any message the User receives or website that he/she visits that
                        asks for them, other than the Cold-Wallet Site, should be reported to Cold-Wallet. Before
                        each using of the Website the User has to check (ensure) that he/she is using a genuine
                        website.
                    </li>
                    <li>
                        We advise to change the User’s credentials regularly in order to reduce the risk of a
                        security breach in relation to the Wallet. The User must never allow anyone to access
                        his/her Wallet or watch the User accessing his/her Wallet. If the User has any
                        security concerns concerning his/her Wallet (Wallet Credentials, a Backup Token or Access
                        Data being lost, stolen, misappropriated, used without authorization or otherwise
                        compromised), the User is advised to change the Wallet Credentials immediately, and to
                        replace the API-keys at the Third-Party Services that issued them: Cold-Wallet can
                        neither block a Wallet nor cancel Access Data. The User must
                        contact support service without undue delay on becoming aware of any loss, theft,
                        misappropriation or unauthorized use of the Wallet, Wallet Credentials or other
                        security features. Any undue delay in notifying Cold-Wallet may not only affect the
                        security of the Wallet but may result in the User being liable for any losses as a
                        result. If the User suspects that someone else accessed his/her Wallet, the User should
                        also contact an appropriate government agency and report the incident.
                    </li>
                    <li>
                        Irrespective of whether the User is using a public, a shared or his/her own computer to
                        access the Wallet, the User must be aware that the Wallet is kept encrypted in the
                        storage of that web-browser (its local storage and IndexedDB), and stays there after the
                        page is closed, until the Site’s data is cleared in that web-browser or another Wallet
                        takes its place.
                    </li>
                    <li>
                        Cold-Wallet cannot open a Wallet, reset its PIN or pass-phrase, or restore it. A Wallet
                        opened only with a PIN is lost for good once that PIN is forgotten. The data of a Site
                        may be cleared by the web-browser or by the User, and the Wallet with it. We strongly
                        recommend to set a pass-phrase, which opens the Wallet without the PIN or the passkey,
                        and to keep an up-to-date Backup Token, which restores the Wallet on another device or
                        after its data was cleared. Keeping them safe is the User’s responsibility.
                    </li>
                </Clauses>
            </Section>
            <Section title="X. TERMINATION OF THE TERMS OF USE">
                <Clauses>
                    <li>
                        In order to terminate the Terms of Use, the User stops using the Site and removes the
                        Wallet from the device by clearing the Site’s data in the settings of the web-browser.
                        This removes the Wallet, its keys kept in that web-browser and the history of its
                        balances. Creating or importing another Wallet also removes the one it replaces. A
                        Backup Token the User made, and passkeys kept by the User’s device or password manager,
                        are the User’s to delete.
                    </li>
                </Clauses>
            </Section>
            <Section title="XI. SERVICES AVAILABILITY">
                <Clauses>
                    <li>
                        All Services are provided “AS IS”, without guarantees of any kind, either expressed or
                        implied.
                    </li>
                    <li>
                        Cold-Wallet will strive to keep the Site up and running; however, all online services
                        suffer from occasional disruptions and outages and Cold-Wallet is not liable for any
                        disruption or loss the User may suffer as a result.
                    </li>
                    <li>
                        Thus, Cold-Wallet does not provide any guarantees that access to the Site will not be
                        interrupted or that there will be no delays, failures, errors, omissions or loss of
                        transmitted information.
                    </li>
                    <li>
                        Cold-Wallet will use reasonable efforts to ensure that the User can normally access the
                        Site in accordance with the Terms of Use. Cold-Wallet may suspend use of the Site for
                        maintenance and will make reasonable efforts to give the User a notice. The User
                        acknowledges that this may not be possible in an emergency.
                    </li>
                </Clauses>
            </Section>
            <Section title="XII. NOTICES AND COMMUNICATION">
                <Clauses>
                    <li>
                        The official information channel of Cold-Wallet is the Website. The Website may contain
                        a links to other official information channels of Cold-Wallet. Nevertheless any
                        recommendation and/or Trade idea (even on official channel of Cold-Wallet) don’t have a
                        status of official recommendation and/or Trade idea of Cold-Wallet.
                    </li>
                </Clauses>
            </Section>
            <Section title="XIII. GOVERNING LAW AND DISPUTE RESOLUTION">
                <Clauses>
                    <li>
                        These Terms of Use shall be governed by and construed in accordance with the laws of
                        Ukraine, unless otherwise expressly provided.
                    </li>
                    <li>
                        All disputes arising out of or in connection with the present contract shall be finally
                        settled by arbitration in accordance with the Rules of the Arbitration Court of the
                        Ukrainian Chamber of Commerce and Industry. The Parties shall attempt to resolve all
                        disputes relating to these Terms of Use by negotiations. If the Parties fail to resolve
                        the disputes relating to these Terms of Use through negotiations, the dispute shall be
                        conclusively resolved in the Arbitration Court of the Chamber of Commerce and Industry
                        of Ukraine in Kyiv (hereinafter: the Arbitration Court) in accordance with the Rules of
                        the Arbitration Court. The dispute shall be resolved on the basis of the laws of
                        Ukraine. The language of the Arbitration Court shall be Ukrainian. The Arbitration Court
                        shall consist of 3 (three) members. Each Party shall appoint one arbitrator within the
                        time period prescribed by the Council of the Arbitration Court of the Chamber of
                        Commerce and Industry of Ukraine. Each Party shall ask the arbitrator chosen by him to
                        appoint a third arbitrator together with the arbitrator chosen by the other Party, who
                        shall be the chairman of the Arbitration Court in the resolution of the dispute. If the
                        arbitrators appointed by the Parties fail to choose a third arbitrator within the time
                        period prescribed by the Council of the Arbitration Court of the Chamber of Commerce and
                        Industry of Ukraine, the third arbitrator who shall also be the chairman of the
                        Arbitration Court shall be appointed by the Council of the Arbitration Court of the
                        Chamber of Commerce and Industry. If the Parties fail to form the Arbitration Court in
                        accordance with the provisions of these Terms of Use and the Rules of the Arbitration
                        Court, the Arbitration Court shall be formed by the Council of the Chamber of Commerce
                        and Industry of Ukraine. The award of the Arbitration Court shall be final and binding
                        upon the Parties.
                    </li>
                </Clauses>
            </Section>
            <Section title="XIV. LIMITATION OF LIABILITY">
                <div className="mb-20">
                    <p>
                        IN NO EVENT SHALL Cold-Wallet, ITS OFFICERS, DIRECTORS, EMPLOYEES, AGENTS, AND ALL THIRD PARTY
                        SERVICE PROVIDERS BE LIABLE TO THE USER OR ANY OTHER PERSON OR ENTITY FOR ANY DIRECT, INDIRECT,
                        INCIDENTAL, SPECIAL, PUNITIVE OR CONSEQUENTIAL DAMAGES WHATSOEVER, INCLUDING ANY THAT MAY RESULT
                        FROM (I) ACCURACY, COMPLETENESS OR CONTENT OF THIS SITE, (II) ACCURACY, COMPLETENESS OR CONTENT
                        OF ANY SITES LINKED (THROUGH HYPERLINKS, BANNER ADVERTISING OR OTHERWISE) TO THIS SITE, (III)
                        THE SERVICES FOUND AT THIS SITE OR ANY SITES LINKED (THROUGH HYPERLINKS, BANNER ADVERTISING OR
                        OTHERWISE) TO THIS SITE, (IV) PERSONAL INJURY OR PROPERTY DAMAGE OF ANY NATURE WHATSOEVER, (V)
                        THIRD-PARTY CONDUCT OF ANY NATURE WHATSOEVER, (VI) ANY UNAUTHORIZED ACCESS TO OR USE OF OUR
                        SERVICES AND/OR ANY AND ALL CONTENT, PERSONAL INFORMATION, FINANCIAL INFORMATION OR OTHER
                        INFORMATION AND DATA STORED THEREIN, (VII) ANY INTERRUPTION OR CESSATION OF SERVICES TO OR FROM
                        THIS SITE OR ANY SITES LINKED (THROUGH HYPERLINKS, BANNER ADVERTISING OR OTHERWISE) TO THIS
                        SITE, (VIII) ANY VIRUSES, WORMS, BUGS, TROJAN HORSES OR THE LIKE, WHICH MAY BE TRANSMITTED TO OR
                        FROM THIS SITE OR ANY SITES LINKED (THROUGH HYPERLINKS, BANNER ADVERTISING OR OTHERWISE) TO THIS
                        SITE, (IX) ANY USER CONTENT OR CONTENT THAT IS DEFAMATORY, HARASSING, ABUSIVE, HARMFUL TO MINORS
                        OR ANY PROTECTED CLASS, PORNOGRAPHIC, “X-RATED”, OBSCENE OR OTHERWISE OBJECTIONABLE AND/ OR (X)
                        ANY LOSS OR DAMAGE OF ANY KIND INCURRED AS A RESULT OF THE USER’S USE OF THIS SITE OR THE
                        SERVICES FOUND AT THIS SITE, WHETHER BASED ON WARRANTY, CONTRACT, TORT OR ANY OTHER LEGAL OR
                        EQUITABLE THEORY AND WHETHER OR NOT Cold-Wallet IS ADVISED OF THE POSSIBILITY OF SUCH DAMAGES.
                        IN ADDITION, YOU SPECIFICALLY ACKNOWLEDGE AND AGREE THAT ANY CAUSE OF ACTION ARISING OUT OF OR
                        RELATED TO THIS SITE OR THE SERVICES FOUND AT THIS SITE MUST BE COMMENCED WITHIN ONE (1) YEAR
                        AFTER THE CAUSE OF ACTION ACCRUES, OTHERWISE SUCH CAUSE OF ACTION SHALL BE PERMANENTLY BARRED.
                        IN ADDITION, THE USER SPECIFICALLY ACKNOWLEDGE AND AGREE THAT IN NO EVENT SHALL Cold-Wallet’S
                        TOTAL AGGREGATE LIABILITY EXCEED THE TOTAL AMOUNT PAID BY THE USER FOR THE PARTICULAR SERVICES
                        THAT ARE THE SUBJECT OF THE CAUSE OF ACTION. THE FOREGOING LIMITATION OF LIABILITY SHALL APPLY
                        TO THE FULLEST EXTENT PERMITTED BY LAW AND SHALL SURVIVE ANY TERMINATION OR EXPIRATION OF THESE
                        TERMS OF USE OR THE USER’S USE OF THIS SITE OR THE SERVICES FOUND AT THIS SITE.
                    </p>
                </div>
            </Section>
            <Section title="XV. INDEMNITY">
                <div className="mb-20">
                    <p>
                        The User agrees to protect, defend, indemnify and hold harmless Cold-Wallet and its officers,
                        directors, employees, agents and third party service providers from and against any and all
                        claims, demands, costs, expenses, losses, liabilities and damages of every kind and nature
                        (including, without limitation, reasonable attorneys’ fees) imposed upon or incurred by
                        Cold-Wallet directly or indirectly arising from (i) the User’s use of and access to this Site or
                        the Services found at this Site; (ii) the User’s violation of any provision of the Terms of Use
                        or the policies or agreements which are incorporated herein; and/or (iii) the User’s violation
                        of any third-party right, including without limitation any intellectual property or other
                        proprietary right. The indemnification obligations under this section shall survive any
                        termination or expiration of the Terms of Use or the User’s use of this Site or the Services
                        found on this Site.
                    </p>
                </div>
            </Section>
            <Section title="XVI. MODIFICATIONS AND AMENDMENTS">
                <Clauses>
                    <li>
                        Cold-Wallet reserves the right to amend or modify any portion of these Terms of Use at
                        any time by publishing the revised version of the Terms of Use on the Site. The
                        Cold-Wallet Software tells the User of the revised version when the Wallet is next
                        opened. The changes
                        will become effective and shall be deemed accepted by the User, the first time the User
                        uses the Services after the publishing of the revised Terms of Use and shall apply on a
                        going-forward basis with respect to any activity initiated after publishing. In the
                        event that the User does not agree with any such modification, the User’s sole and
                        exclusive remedy is to terminate the use of the Services and close the Wallet. The User
                        agrees that Cold-Wallet shall not be liable to the User or any third party as a result
                        of any losses suffered by any modification or amendment of these Terms of Use.
                    </li>
                    <li>
                        If any part of these Terms of Use is held invalid, such invalidity will not invalidate
                        the other provisions of these Terms of Use.
                    </li>
                </Clauses>
            </Section>
            <Section title="XVII. FORCE MAJEURE">
                <div className="mb-20">
                    <p>
                        If Cold-Wallet is unable to perform the Services outlined in the Terms of Use due to the factors
                        beyond its control including but not limited to the event of Force Majeure, change of law or
                        change in sanctions policy, Cold-Wallet will not have any responsibility to the User with
                        respect to the Services provided hereunder and for a time period coincident with the event.
                    </p>
                </div>
            </Section>
            <Section title="XVIII. LINKS TO THIRD-PARTY WEBSITES">
                <div className="mb-20">
                    <p>
                        This Site and the Services found at this Site may contain links to third-party websites that are
                        not owned or controlled by Cold-Wallet. Cold-Wallet assumes no responsibility for the content,
                        terms and conditions, privacy policies or practices of any third-party websites. In addition,
                        Cold-Wallet does not censor or edit the content of any third-party websites. By using this Site
                        or the Services found at this Site, you expressly release Cold-Wallet from any and all liability
                        arising from the User’s use of any third-party website. Accordingly, Cold-Wallet encourages the
                        User to be aware when the User leaves this Site, or the Services found at this Site and to
                        review the terms and conditions, privacy policies and other governing documents of any other
                        website that you may visit.
                    </p>
                </div>
            </Section>
            <Section title="CONTACT US">
                <div className="mb-20">
                    <p>
                        If you have any questions relating to these Terms of Use, your rights and obligations arising
                        from these Terms and/or your use of the Site and the Service, your Wallet or any other matter,
                        please contact us:
                    </p>
                    <address>Email: <a href="mailto:info@cold-wallet.app">info@cold-wallet.app</a></address>
                </div>
            </Section>
        </div>
    )
}
