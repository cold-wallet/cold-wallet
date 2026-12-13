// Which tab has the wallet open (see OpenTab): the name of the one it was opened in last, kept beside the
// wallet itself. So it is shared by just the tabs that share the wallet: another site (the dev or the local
// one), another browser or another profile has a wallet of its own, and a name of its own here.
import type {OpenTab} from "../../core/domain/UserDataStorageFactory";

const OPEN_TAB_KEY = 'walletOpenInTab';

export default function openTabIn(storage: Storage): OpenTab {
    const current = () => {
        try {
            return storage.getItem(OPEN_TAB_KEY);
        } catch {
            return null;
        }
    };
    return {
        take(tab) {
            try {
                storage.setItem(OPEN_TAB_KEY, tab);
            } catch (e) {
                console.warn('storage: could not say that the wallet is open in this tab', e);
            }
            return current() === tab;
        },
        current,
        // (read again by the listener, not taken from the event: of two tabs that open the wallet at once
        // each is told of the other, and only the last one's name is there)
        watch(changed) {
            const onStorage = (e: StorageEvent) => {
                if (e.storageArea === storage && (e.key === OPEN_TAB_KEY || e.key === null)) changed();
            };
            window.addEventListener('storage', onStorage);
            return () => window.removeEventListener('storage', onStorage);
        },
    };
}
