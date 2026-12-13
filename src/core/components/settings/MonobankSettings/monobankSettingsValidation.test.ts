import ApiResponse from '../../../domain/ApiResponse';
import Props from '../../Props';
import monobankSettingsValidation from './monobankSettingsValidation';

describe('saving a Monobank token in Settings', () => {
  it('has the loader check the token, so the loader stores the answer as its own', async () => {
    const props = {
      userData: { settings: { monobankIntegrationEnabled: false, monobankIntegrationToken: null } },
      monobankSettingsEnabled: true,
      monobankApiTokenInput: 'token',
      checkMonobankToken: vi.fn().mockResolvedValue(ApiResponse.success(200, { data: {}, unread: [] })),
      setMonobankUserData: vi.fn(),
      setMonobankUserDataLoading: vi.fn(),
      changeUserData: vi.fn(),
      stateReset: vi.fn(),
      setCreatingNewAsset: vi.fn(),
      setShowCreateNewAssetWindow: vi.fn(),
      setMonobankApiTokenInputInvalid: vi.fn(),
    } as unknown as Props;
    monobankSettingsValidation(props);
    await vi.waitFor(() => expect(props.changeUserData).toHaveBeenCalled());
    expect(props.checkMonobankToken).toHaveBeenCalledWith('token');
    expect(props.setMonobankUserData).not.toHaveBeenCalled();
    expect(props.setMonobankApiTokenInputInvalid).not.toHaveBeenCalled();
  });
});
