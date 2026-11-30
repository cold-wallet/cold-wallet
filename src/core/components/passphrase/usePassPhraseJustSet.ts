// components/passphrase/usePassPhraseJustSet.ts — "Pass-phrase set" on the export a pass-phrase was set
// from (see PassPhraseSettings): said on the way back there, forgotten once that export is left.
// Kept above the dialogs: they unmount and mount again on the way (and twice over in StrictMode), so
// it can't be cleared when one of them goes.
import { useEffect, useState } from 'react';

export default function usePassPhraseJustSet(exportShown: boolean) {
    const [justSet, setJustSet] = useState(false);
    useEffect(() => {
        if (!exportShown) setJustSet(false);
    }, [exportShown]);
    return [justSet, setJustSet] as const;
}
