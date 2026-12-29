// Every part loaded late is loaded so that one gone from the site is told apart from a bad connection.
const sources = import.meta.glob('../../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

it('no late part is asked for on its own', () => {
  const late = Object.entries(sources)
    // (web-vitals: measures, nothing the app needs)
    .filter(([file, text]) => !/\.test\.|reportWebVitals/.test(file) && /(?<!typeof )\bimport\(['"]/.test(text));
  expect(late.length).toBeGreaterThan(2);
  expect(late.filter(([, text]) => !text.includes('latePart(')).map(([file]) => file)).toEqual([]);
});
