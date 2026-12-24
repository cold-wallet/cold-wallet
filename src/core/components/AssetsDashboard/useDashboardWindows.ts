// components/AssetsDashboard/useDashboardWindows.ts — the window open over the dashboard (adding, editing or
// deleting a holding, the settings) and the ways to open each.
import { useEffect, useRef, useState } from "react";
import AssetDTO from "../../domain/AssetDTO";
import type { SettingsStart } from "../dialogs/settingsNav";

/** The window open over the dashboard: one at a time. `n` tells each opening apart, so a window opened again
 *  starts as new (nothing typed in it before is there). */
type DashboardWindow = { n: number } & (
    | { kind: 'add', wallet?: boolean }
    | { kind: 'edit', asset: AssetDTO }
    | { kind: 'delete', asset: AssetDTO }
    | { kind: 'settings', start: SettingsStart }
);
type WindowOpening = DashboardWindow extends infer W ? W extends DashboardWindow ? Omit<W, 'n'> : never : never;

/** `addFirst`: opens with Add asset (a wallet just created); `onAddShown` once it is open */
export default function useDashboardWindows(addFirst: boolean, onAddShown?: () => void) {
    // (kept here: the dashboard goes when the wallet locks or another takes its place, and what was open with it)
    const [open, setOpen] = useState<DashboardWindow | null>(null);
    const openings = useRef(0);
    const show = (w: WindowOpening) => setOpen({ ...w, n: ++openings.current } as DashboardWindow);
    const closeWindow = () => setOpen(null);
    useEffect(() => {
        if (!addFirst) return;
        show({ kind: 'add' });
        onAddShown?.();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [addFirst]);

    const openAdd = () => show({ kind: 'add' });
    const openAddWallet = () => show({ kind: 'add', wallet: true });
    const openSettings = (start: SettingsStart = null) => show({ kind: 'settings', start });
    const openImport = () => openSettings('import');
    const editAsset = (asset: AssetDTO) => show({ kind: 'edit', asset });
    const deleteAsset = (asset: AssetDTO) => show({ kind: 'delete', asset });

    return { open, closeWindow, openAdd, openAddWallet, openSettings, openImport, editAsset, deleteAsset };
}
