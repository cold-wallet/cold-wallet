// utils/appClock.ts — the app's two clocks. A device's clock can be off by hours or years, or be put back or
// ahead while the app is open:
// - now(): what time it is, by a server's time once it was asked (see useServerTime). The balance history goes
//   by it: a point at a wrong time can't be put right later.
// - steady(): for how long something has been waiting (refresh timings, pauses, the idle lock). It never goes
//   back, so a clock put back doesn't hold a refresh up for as long; it still counts the time the device slept.

/** What a server said the time was (ms), and the device's clock at that moment. */
export interface ServerTime {
    server: number;
    local: number;
}

let offset = 0;
let known = false;
/** what steady() adds to the device's clock: the time that passed while that went back */
let gained = 0;
let lastDate: number | undefined;
let lastPassed = 0;

const appClock = {
    /** now (ms): the server's time once it was asked, the device's until then */
    now: (): number => Date.now() + offset,
    /** the device's clock was checked against a server's, and hasn't jumped since */
    known: (): boolean => known,
    /** The device's clock (ms), except that when it goes back the time that really passed is counted
     *  instead (performance.now, which doesn't count sleep on some devices, so it isn't used otherwise). */
    steady(): number {
        const date = Date.now(), passed = performance.now();
        if (lastDate !== undefined && date < lastDate) gained += lastDate - date + Math.max(0, passed - lastPassed);
        lastDate = date;
        lastPassed = passed;
        return date + gained;
    },
    set({server, local}: ServerTime) {
        offset = server - local;
        known = true;
    },
    /** the device's clock jumped: what was known of it may not hold now (the old correction stays the
     *  best guess until a server answers again) */
    forget() {
        known = false;
    },
    /** no server is asked (the demo, tests): the device's clock is taken as it is */
    trustDevice() {
        offset = 0;
        known = true;
    },
};

/** Each test starts with the device's clock as it is and nothing known. */
export function resetAppClockForTests() {
    offset = 0;
    known = false;
    gained = 0;
    lastDate = undefined;
}

export type Clock = Pick<typeof appClock, 'now' | 'known' | 'steady'>;
export default appClock;
