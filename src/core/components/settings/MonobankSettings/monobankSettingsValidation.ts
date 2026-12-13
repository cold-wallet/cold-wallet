import {withSettings} from "../../../domain/UserData";
import typed from "../typed";
import Props from "../../Props";

async function validateMonobankSettings(
    preValid: boolean,
    monobankApiTokenInput: string | null,
    checkMonobankToken: Props['checkMonobankToken'],
) {
    let isValidSettings = true;

    if (preValid) {
        if (!monobankApiTokenInput) {
            isValidSettings = false;
        } else {
            const response = await checkMonobankToken(monobankApiTokenInput);
            if (!response.success || !response.result) isValidSettings = false;
        }
    }
    return isValidSettings;
}

export default function monobankSettingsValidation(props: Props) {
    const preValid = (!props.userData.settings.monobankIntegrationEnabled && props.monobankSettingsEnabled)
        || ((props.monobankSettingsEnabled || props.userData.settings.monobankIntegrationEnabled)
            && !(props.userData.settings.monobankIntegrationEnabled && !props.monobankSettingsEnabled)
            && !!props.userData.settings.monobankIntegrationToken
            && props.userData.settings.monobankIntegrationToken !== props.monobankApiTokenInput);
    if (preValid) {
        if (props.monobankApiTokenInput) {
            props.setMonobankUserDataLoading(true)
        }
    }

    validateMonobankSettings(preValid, props.monobankApiTokenInput, props.checkMonobankToken)
        .then(isValid => {
            if (isValid) {
                props.changeUserData((now) => withSettings(now, typed({
                    monobankIntegrationEnabled: props.monobankSettingsEnabled,
                    monobankIntegrationToken: props.monobankApiTokenInput,
                })));
                props.stateReset();
                props.setCreatingNewAsset(false)
                props.setShowCreateNewAssetWindow(false)
            } else {
                props.setMonobankApiTokenInputInvalid(true)
                props.setMonobankUserDataLoading(false)
            }
        })
        .catch(reason => {
            console.info(reason)
        })
}
