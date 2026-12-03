// services/userDataValidation.ts — checks a pasted backup token before it can replace what's stored.
// (Data decrypted from localStorage is canonicalised in UserDataService.sanitizeUserData.)
import { z } from 'zod';
import UserDataHolder from '../domain/UserDataHolder';
import cypherService from './CypherService';
import UserData from '../domain/UserData';
import { DEFAULT_PIN_CODE, openUserDataHolder, type ImportedWallet } from './UserDataService';
import { isNewerFormat, isSealed, isSealedByNewer, NewerFormatError, seal, WrongPinError } from './PinVault';
import { readShortToken } from './backupToken';
import { backupLockOf, isV3, isV3FromNewer, openV3, portableV3, sealV3, v3Info, WrongPassPhraseError, type PassPhraseKind } from './KeyVault';
import { validateAmount } from '../utils/amount';

const holderSchema = z.object({
  pinCodeEncrypted: z.boolean(),
  encryptedData: z.string().min(16),
  demo: z.boolean().optional(),
});

const assetSchema = z.object({
  id: z.string().min(1),
  currency: z.string().min(1).max(128), // CoinGecko has 38-char tickers; this only stops junk
  amount: z.union([z.string(), z.number()]).refine((v) => validateAmount(v).ok, 'amount must be a positive number'),
  name: z.string().min(1),
  decimalScale: z.number().int().min(0).max(36),
  type: z.number().int().min(0).max(1),
}).passthrough();

const userDataSchema = z.object({
  id: z.string().nullable().optional(),
  settings: z.object({}).passthrough(),
  assets: z.array(assetSchema),
  lastOnline: z.number().optional(),
}).passthrough();

export type BackupError = 'not-a-backup' | 'damaged' | 'demo' | 'real-in-demo' | 'newer-version' | 'pin-required' | 'wrong-pin'
  | 'phrase-required' | 'wrong-phrase' | 'browser';
export type BackupResult = { ok: true; wallet: ImportedWallet }
  /** for a backup with a pass-phrase: when the pass-phrase it needs was set, and how it was made */
  | { ok: false; error: BackupError; phraseSetAt?: number | null; phraseKind?: PassPhraseKind | null };

export const BACKUP_ERROR_TEXT: Record<BackupError, string> = {
  'not-a-backup': "This isn't a Cold Wallet backup token. Copy it again from Export.",
  damaged: 'This backup is damaged or incomplete, so nothing was changed.',
  demo: 'This backup was made in demo mode and has no real portfolio to restore.',
  'real-in-demo': "This backup wasn't made in the demo, and the demo restores only those. A real wallet's backup is restored outside the demo.",
  'newer-version': 'This backup was made by a newer version of Cold Wallet. Reload the page to update, then try again.',
  'pin-required': 'This backup is protected with a PIN. Enter it so the backup can be checked before restoring.',
  'wrong-pin': 'Wrong PIN, or the backup is damaged. Nothing was changed.',
  'phrase-required': 'This backup is protected with a pass-phrase. Enter it so the backup can be checked before restoring.',
  'wrong-phrase': 'Wrong pass-phrase, or the backup is damaged. Nothing was changed.',
  browser: "This browser couldn't check the backup (it may be short on memory). Nothing was changed. Try again, or use another browser.",
};

/** A demo's data says so (see UserData.demo). */
const isDemoData = (payload: unknown) => !!payload && typeof payload === 'object' && (payload as { demo?: unknown }).demo === true;

/**
 * Decode and fully check a backup token (a short one, or one made by an earlier version: see
 * backupToken) before it may replace anything: the holder's shape, then
 * the payload is decrypted (with the default key, or with `pin` for a PIN-protected backup) and the
 * decrypted JSON is validated. A cut or mangled token fails to decrypt / parse here, so it can never
 * overwrite the stored portfolio. A PIN-protected backup without `pin` returns 'pin-required'. What can
 * be told from the token alone (cut, made by a newer version) is told before that.
 *
 * A backup made in the demo is restored only in the demo (`demo`), and the demo restores nothing
 * else: a real wallet never takes a demo's data, and a real wallet's data never goes into the demo.
 */
export async function parseBackupToken(token: string, pin?: string, phrase?: string, demo = false): Promise<BackupResult> {
  const short = await readShortToken(token, DEFAULT_PIN_CODE);
  if (typeof short === 'string') return { ok: false, error: short };
  let parsed: unknown = short;
  if (!short) try {
    const text = Buffer.from(token.replace(/\s+/g, ''), 'base64').toString('ascii');
    parsed = JSON.parse(decodeURIComponent(text));
  } catch {
    return { ok: false, error: 'not-a-backup' };
  }
  const holder = holderSchema.safeParse(parsed);
  if (!holder.success) return { ok: false, error: 'not-a-backup' };
  if (holder.data.demo && !demo) return { ok: false, error: 'demo' };
  if (!holder.data.demo && demo) return { ok: false, error: 'real-in-demo' };
  if (isNewerFormat(holder.data.encryptedData)) return { ok: false, error: 'newer-version' };
  if (isV3(holder.data.encryptedData)) {
    const lock = backupLockOf(holder.data.encryptedData) === 'pin' ? 'pin' : 'passphrase';
    if (isV3FromNewer(holder.data.encryptedData, lock)) return { ok: false, error: 'newer-version' };
    return lock === 'pin'
      ? parsePinV3Backup(holder.data.encryptedData, pin, demo, !!short)
      : parsePassPhraseBackup(holder.data.encryptedData, phrase, demo, !!short);
  }

  if (isSealed(holder.data.encryptedData) && isSealedByNewer(holder.data.encryptedData)) return { ok: false, error: 'newer-version' };

  const pinProtected = holder.data.pinCodeEncrypted;
  if (pinProtected && !pin) return { ok: false, error: 'pin-required' };
  const failed: BackupError = pinProtected ? 'wrong-pin' : 'damaged';
  let stored = new UserDataHolder(pinProtected, holder.data.encryptedData, false);
  let payload: unknown;
  let pinKey = null;
  try {
    // throws on a wrong key or a damaged ciphertext
    if (pinProtected) {
      ({ data: payload, pinKey } = await openUserDataHolder(stored, pin as string));
      // its data is packed: stored as usual
      if (short && pinKey) stored = new UserDataHolder(true, await seal(payload, pinKey), false);
    } else {
      payload = cypherService.decrypt<unknown>(holder.data.encryptedData, DEFAULT_PIN_CODE);
    }
  } catch (e) {
    // a PIN that can't open it vs. a browser that couldn't derive the key (e.g. short on memory)
    if (e instanceof NewerFormatError) return { ok: false, error: 'newer-version' };
    return { ok: false, error: !pinProtected || e instanceof WrongPinError ? failed : 'browser' };
  }
  // the PIN fitted, so it is the data (in the first format a wrong PIN can end up here too)
  if (!userDataSchema.safeParse(payload).success) return { ok: false, error: pinKey ? 'damaged' : failed };
  if (isDemoData(payload) && !demo) return { ok: false, error: 'demo' };
  return { ok: true, wallet: { holder: stored, data: payload as UserData, pinKey } };
}

/** A backup of a wallet without a pass-phrase (a PIN, maybe passkeys): opened with `pin`; without
 *  it, 'pin-required'. The restored wallet keeps that PIN. */
async function parsePinV3Backup(encrypted: string, pin: string | undefined, demo: boolean, short: boolean): Promise<BackupResult> {
  if (!pin) return { ok: false, error: 'pin-required' };
  let payload: unknown, proof;
  try {
    let keys;
    ({ data: payload, keys, proof } = await openV3<unknown>(encrypted, 'pin', pin));
    if (short) encrypted = await sealV3(payload, keys, encrypted); // its data is packed: stored as usual
  } catch (e) {
    if (e instanceof NewerFormatError) return { ok: false, error: 'newer-version' };
    if (e instanceof WrongPinError) return { ok: false, error: 'wrong-pin' };
    return { ok: false, error: 'browser' };
  }
  if (!userDataSchema.safeParse(payload).success) return { ok: false, error: 'damaged' };
  if (isDemoData(payload) && !demo) return { ok: false, error: 'demo' };
  const stored = new UserDataHolder(true, portableV3(encrypted), false);
  return { ok: true, wallet: { holder: stored, data: payload as UserData, pinKey: null, pinProof: proof } };
}

/** A backup with a pass-phrase: opened with `phrase`; without it, 'phrase-required'. */
async function parsePassPhraseBackup(encrypted: string, phrase: string | undefined, demo: boolean, short: boolean): Promise<BackupResult> {
  const info = v3Info(encrypted);
  if (!info || info.phraseSetAt === null) return { ok: false, error: 'damaged' };
  const { phraseSetAt, phraseKind } = info;
  if (!phrase) return { ok: false, error: 'phrase-required', phraseSetAt, phraseKind };
  let payload: unknown, proof;
  try {
    let keys;
    ({ data: payload, keys, proof } = await openV3<unknown>(encrypted, 'passphrase', phrase));
    if (short) encrypted = await sealV3(payload, keys, encrypted); // its data is packed: stored as usual
  } catch (e) {
    if (e instanceof NewerFormatError) return { ok: false, error: 'newer-version' };
    if (e instanceof WrongPassPhraseError) return { ok: false, error: 'wrong-phrase', phraseSetAt, phraseKind };
    return { ok: false, error: 'browser', phraseSetAt, phraseKind };
  }
  if (!userDataSchema.safeParse(payload).success) return { ok: false, error: 'damaged' };
  if (isDemoData(payload) && !demo) return { ok: false, error: 'demo' };
  const stored = new UserDataHolder(true, portableV3(encrypted), false);
  return { ok: true, wallet: { holder: stored, data: payload as UserData, pinKey: null, phraseProof: proof } };
}
