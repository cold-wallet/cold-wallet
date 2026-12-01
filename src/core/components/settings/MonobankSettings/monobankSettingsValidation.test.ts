import ApiResponse from '../../../domain/ApiResponse';
import Props from '../../Props';
import monobankSettingsValidation from './monobankSettingsValidation';

const { api } = vi.hoisted(() => ({ api: { getUserInfo: vi.fn() } }));
vi.mock('../../../integrations/monobank/monobankApiClient', () => ({ default: api }));

describe('saving a Monobank token in Settings', () => {
  it('hands the whole answer, unread accounts included, to the loader', async () => {
    const info = { data: { clientId: 'c', name: 'n', webHookUrl: '', permissions: '', accounts: [], jars: [] }, unread: [{ id: 'monobank_b', name: 'Card 4441' }] };
    api.getUserInfo.mockResolvedValue(ApiResponse.success(200, info));
    const props = {
      userData: { settings: { monobankIntegrationEnabled: false, monobankIntegrationToken: null } },
      monobankSettingsEnabled: true,
      monobankApiTokenInput: 'token',
      acceptMonobankUserInfo: vi.fn(),
      setMonobankUserData: vi.fn(),
      setMonobankUserDataLoading: vi.fn(),
      setUserData: vi.fn(),
      stateReset: vi.fn(),
      setCreatingNewAsset: vi.fn(),
      setShowCreateNewAssetWindow: vi.fn(),
      setMonobankApiTokenInputInvalid: vi.fn(),
    } as unknown as Props;
    monobankSettingsValidation(props);
    await vi.waitFor(() => expect(props.setUserData).toHaveBeenCalled());
    expect(api.getUserInfo).toHaveBeenCalledWith('token');
    expect(props.acceptMonobankUserInfo).toHaveBeenCalledWith(info);
    expect(props.setMonobankUserData).not.toHaveBeenCalled();
  });
});
