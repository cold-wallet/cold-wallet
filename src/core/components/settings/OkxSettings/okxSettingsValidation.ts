import {withSettings} from "../../../domain/UserData";
import typed from "../typed";
import okxApiClient from "../../../integrations/okx/okxApiClient";
import Props from "../../Props";

async function validateOkxSettings(isPreValid: boolean, props: Props) {
    let isValidSettings = true;

    if (isPreValid) {
        if (!props.okxApiKeyInput || !props.okxApiSecretInput || !props.okxApiPassPhraseInput) {
            isValidSettings = false;
        } else {
            let accountInfo = await okxApiClient.getUserInfo(
                props.okxApiKeyInput, props.okxApiSecretInput, props.okxApiPassPhraseInput,
                props.okxApiSubAccountNameInput, props.okxCurrencies, props.okxUserData
            );
            if (accountInfo.subAccountBalances || accountInfo.spotAccountBalances) {
                props.setOkxUserData(accountInfo)
            } else {
                isValidSettings = false;
            }
        }
    }
    return isValidSettings;
}

export default function okxSettingsValidation(props: Props) {
    const settings = props.userData.settings;
    const isPreValid = (!settings.okxIntegrationEnabled && props.okxSettingsEnabled)
        || ((props.okxSettingsEnabled || settings.okxIntegrationEnabled)
            && !(settings.okxIntegrationEnabled && !props.okxSettingsEnabled)
            && !!settings.okxIntegrationApiKey
            && !!settings.okxIntegrationApiSecret
            && !!settings.okxIntegrationPassPhrase
            && ((settings.okxIntegrationApiKey !== props.okxApiKeyInput
                    && settings.okxIntegrationApiSecret !== props.okxApiSecretInput)
                || settings.okxIntegrationPassPhrase !== props.okxApiPassPhraseInput
                || settings.okxIntegrationSubAccountName !== props.okxApiSubAccountNameInput));

    if (isPreValid) {
        if (props.okxApiKeyInput && props.okxApiSecretInput && props.okxApiPassPhraseInput) {
            props.setOkxUserDataLoading(true)
        }
    }
    validateOkxSettings(isPreValid, props)
        .then(isValid => {
            if (isValid) {
                props.changeUserData((now) => withSettings(now, typed({
                    okxIntegrationEnabled: props.okxSettingsEnabled,
                    okxIntegrationApiKey: props.okxApiKeyInput,
                    okxIntegrationApiSecret: props.okxApiSecretInput,
                    okxIntegrationPassPhrase: props.okxApiPassPhraseInput,
                    okxIntegrationSubAccountName: props.okxApiSubAccountNameInput,
                })));
                props.stateReset();
                props.setCreatingNewAsset(false);
                props.setShowCreateNewAssetWindow(false)
            } else {
                props.setOkxApiKeysInputInvalid(true)
                props.setOkxUserDataLoading(false)
            }
        })
        .catch(reason => {
            console.info(reason)
        })
}
