// utils/page.ts — leaving or reloading the page, in one place (tests watch it here: a test page
// can't really navigate).
export const page = {
    /** a full load of `url`: nothing of this page stays in memory */
    go(url: string) { window.location.assign(url); },
    reload() { window.location.reload(); },
    /** take back a load of another page, or a reload, that the site hasn't answered yet */
    stop() { window.stop(); },
};
