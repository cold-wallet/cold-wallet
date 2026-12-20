// @vitest-environment node
// The Ed25519 key Revolut X is signed for with: read as openssl and Node write it, made here as they make it, and its
// public half as they derive it.
import ccxt from 'ccxt';
import {newSigningKey, publicKeyOf, readSigningKey, signingKeyForCcxt, signsWithOwnKey} from './signingKey';

// (Node's own: `node:crypto` is the browser's stand-in here)
const {createPrivateKey, createPublicKey, generateKeyPairSync, verify} = process.getBuiltinModule('node:crypto');

const pair = () => generateKeyPairSync('ed25519', {
    privateKeyEncoding: {type: 'pkcs8', format: 'pem'}, publicKeyEncoding: {type: 'spki', format: 'pem'},
});
const der = (pem: string) => Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64');

it('reads a private key as openssl writes it, however it was pasted', () => {
    const {privateKey} = pair();
    const seed = der(privateKey).subarray(16);
    for (const pasted of [privateKey, privateKey.replace(/\n/g, ' '), privateKey.replace(/\n/g, ''), privateKey.replace(/\n/g, '\\n'),
        privateKey.replace(/-----[^-]+-----|\s/g, '')]) {
        expect(Buffer.from(readSigningKey(pasted) as Uint8Array)).toEqual(seed);
    }
});

it('reads one that carries its public key too, and gives ccxt the shortest form, which is all ccxt reads', () => {
    const {privateKey, publicKey} = pair();
    const seed = der(privateKey).subarray(16);
    const pub = der(publicKey).subarray(12);
    // (PKCS #8 v2: version 1, and the public key after the private one)
    const v2 = Buffer.concat([Buffer.from('3051020101300506032b657004220420', 'hex'), seed, Buffer.from('812100', 'hex'), pub]);
    const pasted = `-----BEGIN PRIVATE KEY-----\n${v2.toString('base64')}\n-----END PRIVATE KEY-----\n`;
    expect(Buffer.from(readSigningKey(pasted) as Uint8Array)).toEqual(seed);
    expect(signingKeyForCcxt(pasted)).toBe(privateKey);
    expect(publicKeyOf(pasted)).toBe(publicKey);
});

it('knows the public half when it is given in place of the private one, and nothing else for a key', () => {
    const {publicKey} = pair();
    expect([readSigningKey(publicKey), readSigningKey(publicKey.replace(/-----[^-]+-----|\s/g, ''))]).toEqual(['public', 'public']);
    for (const other of ['', 'made-up-secret', '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEA\n-----END OPENSSH PRIVATE KEY-----',
        '-----BEGIN ENCRYPTED PRIVATE KEY-----\nMIGbMFcGCSqGSIb3DQEFDTBKMCkG\n-----END ENCRYPTED PRIVATE KEY-----',
        Buffer.from('made-up-secret-made-up-secret-32').toString('base64'), 'not base64 at all!']) {
        expect(readSigningKey(other)).toBeNull();
        expect(publicKeyOf(other)).toBeNull();
        expect(signingKeyForCcxt(other)).toBe(other);
    }
});

it("gives the public half as Node derives it, with its BEGIN and END lines, as the exchange takes it", () => {
    const {privateKey, publicKey} = pair();
    expect(publicKeyOf(privateKey)).toBe(publicKey);
});

it('makes a private key as openssl does, new each time, which ccxt signs Revolut X requests with', () => {
    const made = newSigningKey();
    expect(newSigningKey()).not.toBe(made);
    const node = createPrivateKey(made);
    expect(node.asymmetricKeyType).toBe('ed25519');
    expect(der(made)).toHaveLength(48);
    const publicKey = publicKeyOf(made) as string;
    expect(createPublicKey(node).export({type: 'spki', format: 'pem'})).toBe(publicKey);
    // (Revolut X checks the signature with the public key: Node does it here as it would)
    const x = new (ccxt as any).revolutx({apiKey: 'a'.repeat(64), privateKey: signingKeyForCcxt(made)});
    const {headers} = x.sign('1.0/balances', ['private'], 'GET', {});
    const message = `${headers['X-Revx-Timestamp']}GET/api/1.0/balances`;
    expect(verify(null, Buffer.from(message), createPublicKey(publicKey), Buffer.from(headers['X-Revx-Signature'], 'base64'))).toBe(true);
});

it("is only Revolut X's: other exchanges' private keys are wallets'", () => {
    expect(['revolutx', 'hyperliquid', 'dydx', 'paradex'].map(signsWithOwnKey)).toEqual([true, false, false, false]);
});
