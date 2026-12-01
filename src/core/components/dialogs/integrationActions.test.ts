import ApiResponse from '../../domain/ApiResponse';
import Props from '../Props';
import { validateSavedCredentials } from './integrationActions';

const { api } = vi.hoisted(() => ({ api: { getUserInfo: vi.fn() } }));
vi.mock('../../integrations/monobank/monobankApiClient', () => ({ default: api }));

describe('switching Monobank on in Settings', () => {
  it('hands the whole answer, unread accounts included, to the loader', async () => {
    const info = { data: { clientId: 'c', name: 'n', webHookUrl: '', permissions: '', accounts: [], jars: [] }, unread: [{ id: 'monobank_b', name: 'Card 4441' }] };
    api.getUserInfo.mockResolvedValue(ApiResponse.success(200, info));
    const props = {
      userData: { settings: { monobankIntegrationToken: 'token' } },
      acceptMonobankUserInfo: vi.fn(),
      setMonobankUserData: vi.fn(),
    } as unknown as Props;
    expect(await validateSavedCredentials(props, 'monobank')).toBe(true);
    expect(props.acceptMonobankUserInfo).toHaveBeenCalledWith(info);
    expect(props.setMonobankUserData).not.toHaveBeenCalled();
  });
});
