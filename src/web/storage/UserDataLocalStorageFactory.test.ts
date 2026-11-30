import factory from './UserDataLocalStorageFactory';
import InMemoryStorage from './InMemoryStorage';

describe('UserDataLocalStorageFactory: what is stored now', () => {
  beforeEach(() => { vi.stubGlobal('localStorage', new InMemoryStorage()); });
  afterEach(() => vi.unstubAllGlobals());

  it('reads the stored wallet\'s sealed data; null when nothing is stored; undefined when it can\'t be read', () => {
    expect(factory.storedSealed?.('userDataHolder')).toBeNull();
    expect(factory.isStored?.('userDataHolder')).toBe(false);
    localStorage.setItem('userDataHolder', JSON.stringify({ pinCodeEncrypted: true, encryptedData: 'cw3.abc', demo: false }));
    expect(factory.storedSealed?.('userDataHolder')).toBe('cw3.abc');
    localStorage.setItem('userDataHolder', 'not json');
    expect(factory.storedSealed?.('userDataHolder')).toBeUndefined();
    localStorage.setItem('userDataHolder', JSON.stringify({ encryptedData: 42 }));
    expect(factory.storedSealed?.('userDataHolder')).toBeUndefined();
  });
});
