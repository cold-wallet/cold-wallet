/** What was set in an integration's form: a field that wasn't touched (null) stays as it is saved. */
export default function typed<T extends object>(fields: { [K in keyof T]: T[K] | null }): Partial<T> {
    return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null)) as Partial<T>;
}
