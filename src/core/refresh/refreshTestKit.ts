// refreshTestKit.ts — for tests: a refresh status to give a component that reads one.
import type {RefreshStatus} from "./refreshState";
import type {RefreshStore} from "./useRefreshTracker";

/** A store whose status is `status()`, the same for as long as that gives the same. */
export const storeOf = (status: () => RefreshStatus): RefreshStore => ({current: status, subscribe: () => () => undefined});

const NOTHING: RefreshStatus = {};
/** nothing is loading, nothing has */
export const idleStore = storeOf(() => NOTHING);
