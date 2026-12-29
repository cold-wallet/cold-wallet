// utils/page.ts — leaving or reloading the page, in one place (tests watch it here: a test page
// can't really navigate).
import { leave, stay } from './useBackCloses';

let asked = false;
/** the app itself asked for the page to be left or loaded again */
export const askedToLeave = () => asked;

export const page = {
    /** a full load of `url`: nothing of this page stays in memory (its windows' history entries gone
     *  back over first, see useBackCloses) */
    go(url: string) { asked = true; leave(() => window.location.assign(url)); },
    reload() { asked = true; leave(() => window.location.reload()); },
    /** take back a load of another page, or a reload, that the site hasn't answered yet */
    stop() { asked = false; window.stop(); stay(); },
};
