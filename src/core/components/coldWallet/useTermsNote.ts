// components/coldWallet/useTermsNote.ts — the note on the dashboard that the Terms of Use and the Privacy Policy
// changed.
import {useEffect} from 'react';
import type UserData from '../../domain/UserData';
import type {UserDataChange} from '../../domain/UserData';
import {TERMS_DATE, termsChangedSince} from '../../domain/termsDate';

/** The Terms of Use and the Privacy Policy changed since this wallet's user agreed to them or was told: said
 *  once on the dashboard, until the note is closed. One who ticked the box on the start screen in this visit
 *  (a wallet restored there) has agreed to those in force: it is kept without a note.
 *  `walletOpen`: a wallet of the user's own is open (not the demo, not locked, with a PIN). */
export default function useTermsNote({walletOpen, userData, changeUserData, termsAndPolicyAgreed}: {
    walletOpen: boolean,
    userData: UserData,
    changeUserData: (change: UserDataChange) => void,
    termsAndPolicyAgreed: boolean,
}) {
    const termsToTell = walletOpen && termsChangedSince(userData.terms);
    const acknowledgeTerms = () => changeUserData((now) => termsChangedSince(now.terms) ? {...now, terms: TERMS_DATE} : now);
    useEffect(() => {
        if (termsToTell && termsAndPolicyAgreed) acknowledgeTerms();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [termsToTell, termsAndPolicyAgreed, userData]);
    return {termsChanged: termsToTell && !termsAndPolicyAgreed, acknowledgeTerms};
}
