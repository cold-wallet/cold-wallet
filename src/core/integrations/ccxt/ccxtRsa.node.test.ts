// @vitest-environment node
import {build, type Rollup} from 'vite';

// Node's own: an import gets the browser's stand-in, as in the app
const {createVerify, generateKeyPairSync} = process.getBuiltinModule('node:crypto');

const CCXT = `${process.cwd()}/node_modules/ccxt`;
const ENTRY = 'ccxt-rsa-signing';
const SOURCE = `
    import {rsa} from ${JSON.stringify(`${CCXT}/js/src/base/functions/rsa.js`)};
    import {sha256} from ${JSON.stringify(`${CCXT}/node_modules/@noble/hashes/sha2.js`)};
    export const sign = (text, key) => rsa(text, key, sha256);
    // what minifying does to it in the released build (this small one may leave it as it is)
    Object.defineProperty(sha256.create().constructor, 'name', {value: 'Rh'});
`;

/** ccxt's RSA signing as it is released: built with the app's own config, class names shortened. */
it('RSA signatures of the released build can be verified', async () => {
    const [{output}] = await build({
        configFile: `${process.cwd()}/vite.config.mts`,
        logLevel: 'silent',
        plugins: [{
            name: 'entry',
            // (a library's entry comes as a path in the project)
            resolveId: (id) => id.endsWith(ENTRY) ? `\0${ENTRY}` : null,
            load: (id) => id === `\0${ENTRY}` ? SOURCE : null,
        }],
        build: {write: false, minify: 'esbuild', sourcemap: false, rollupOptions: {onwarn: () => undefined}, lib: {entry: ENTRY, formats: ['es'], fileName: 'signing'}},
    }) as Rollup.RollupOutput[];
    // a chunk as an address to import it from, with the chunks it imports in it
    const address = (name: string): string => {
        const chunk = output.find((file) => file.fileName === name) as Rollup.OutputChunk;
        const code = chunk.code.replace(/(["'])\.\/([\w.-]+\.m?js)\1/g, (_, quote, imported) => quote + address(imported) + quote);
        return `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
    };
    const {sign} = await import(/* @vite-ignore */ address(output[0].fileName)); // (the entry comes first)

    const {publicKey, privateKey} = generateKeyPairSync('rsa', {
        modulusLength: 2048,
        publicKeyEncoding: {type: 'spki', format: 'pem'},
        privateKeyEncoding: {type: 'pkcs8', format: 'pem'},
    });
    const text = 'timestamp=1&recvWindow=5000';
    expect(createVerify('RSA-SHA256').update(text).verify(publicKey, sign(text, privateKey), 'base64')).toBe(true);
}, 60_000);
