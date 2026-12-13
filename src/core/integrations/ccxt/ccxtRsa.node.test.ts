// @vitest-environment node
import {build, type Rollup} from 'vite';

// Node's own: an import gets the browser's stand-in, as in the app
const {createVerify, generateKeyPairSync} = process.getBuiltinModule('node:crypto');

const CCXT = `${process.cwd()}/node_modules/ccxt/js/src`;
const ENTRY = 'ccxt-rsa-signing';
const SOURCE = `
    import {rsa} from ${JSON.stringify(`${CCXT}/base/functions/rsa.js`)};
    import {sha256} from ${JSON.stringify(`${CCXT}/static_dependencies/noble-hashes/sha256.js`)};
    export const sign = (text, key) => rsa(text, key, sha256);
    export const className = sha256.create().constructor.name;
`;

/** ccxt's RSA signing as it is released: built with the app's own config, names shortened. */
it('RSA signatures of the released build can be verified', async () => {
    const [{output}] = await build({
        configFile: `${process.cwd()}/vite.config.ts`,
        logLevel: 'silent',
        plugins: [{
            name: 'entry',
            // (a library's entry comes as a path in the project)
            resolveId: (id) => id.endsWith(ENTRY) ? `\0${ENTRY}` : null,
            load: (id) => id === `\0${ENTRY}` ? SOURCE : null,
        }],
        build: {write: false, minify: 'esbuild', sourcemap: false, lib: {entry: ENTRY, formats: ['es'], fileName: 'signing'}},
    }) as Rollup.RollupOutput[];
    const signing = output[0]; // (the entry's chunk comes first)
    const {sign, className} = await import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(signing.code)}`);
    // (else this build isn't like the released one, and the test says nothing)
    expect(className).not.toMatch(/sha256/i);

    const {publicKey, privateKey} = generateKeyPairSync('rsa', {
        modulusLength: 2048,
        publicKeyEncoding: {type: 'spki', format: 'pem'},
        privateKeyEncoding: {type: 'pkcs8', format: 'pem'},
    });
    const text = 'timestamp=1&recvWindow=5000';
    expect(createVerify('RSA-SHA256').update(text).verify(publicKey, sign(text, privateKey), 'base64')).toBe(true);
}, 60_000);
