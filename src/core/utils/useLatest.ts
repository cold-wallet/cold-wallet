// useLatest — a value as the latest render has it, for an effect that runs on something else (as the page
// opens, as one thing changes) and reads it then: what it reads this way never makes it run again. A loader's
// functions are new on every render, and an effect that listed them would ask its service on every render.
import { MutableRefObject, useRef } from 'react';

export default function useLatest<T>(value: T): MutableRefObject<T> {
    const latest = useRef(value);
    latest.current = value;
    return latest;
}
