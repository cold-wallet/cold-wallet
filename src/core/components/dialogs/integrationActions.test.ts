import ApiResponse from '../../domain/ApiResponse';
import Props from '../Props';
import { validateSavedCredentials } from './integrationActions';

describe('switching Monobank on in Settings', () => {
  it("has the loader check the saved token, so the loader stores the answer as its own", async () => {
    const props = {
      userData: { settings: { monobankIntegrationToken: 'token' } },
      checkMonobankToken: vi.fn().mockResolvedValue(ApiResponse.success(200, { data: {}, unread: [] })),
      setMonobankUserData: vi.fn(),
    } as unknown as Props;
    expect(await validateSavedCredentials(props, 'monobank')).toBe(true);
    expect(props.checkMonobankToken).toHaveBeenCalledWith('token');
    expect(props.setMonobankUserData).not.toHaveBeenCalled();
  });

  it('a token Monobank rejects does not switch it on', async () => {
    const props = {
      userData: { settings: { monobankIntegrationToken: 'token' } },
      checkMonobankToken: vi.fn().mockResolvedValue(ApiResponse.fail(403, 'Unknown token')),
    } as unknown as Props;
    expect(await validateSavedCredentials(props, 'monobank')).toBe(false);
  });
});
