import Props from "../../Props";
import {IntegrationSettingsData, withSettings} from "../../../domain/UserData";
import typed from "../typed";
import ApiResponse from "../../../domain/ApiResponse";
import ccxtConnector from "../../../integrations/ccxt/ccxtConnector";

export function genericExchangeSettingsValidation(exchangeName: string, props: Props) {
    const settings = (props.userData.settings.integrations
            && props.userData.settings.integrations[exchangeName])
        || {} as IntegrationSettingsData;
    const isEnabledInProps = props.enabledCcxtIntegrations.has(exchangeName);

    if (settings.enabled == isEnabledInProps
        && settings.apiKey == props.currentIntegrationApiKey
        && settings.apiSecret == props.currentIntegrationApiSecret
        && settings.password == props.currentIntegrationApiPassword
        && settings.additionalSetting == props.currentIntegrationApiAdditionalSetting
    ) {
        props.stateReset()
        return
    }
    if (settings.enabled && !isEnabledInProps) {
        saveUserSettings(exchangeName, props, isEnabledInProps)
        return
    }
    validateGenericSettings(exchangeName, props, isEnabledInProps, settings)
        .then(isValid => {
            if (isValid) {
                saveUserSettings(exchangeName, props, isEnabledInProps)
            } else {
                props.setCurrentSettingInputsInvalid(true)
                props.setLoadingUserDataFromResource(null)
            }
        })
        .catch(reason => {
            console.info(reason)
        })
}

async function validateGenericSettings(
    exchangeName: string, props: Props, isEnabledInProps: boolean, settings: IntegrationSettingsData,
) {
    const isPreValid = isEnabledInProps && !!settings.apiKey && !!settings.apiSecret
    if (isPreValid && props.loadingUserDataFromResource !== exchangeName) {
        props.setLoadingUserDataFromResource(exchangeName)
    }
    if (isPreValid) {
        if (!props.currentIntegrationApiKey
            || !props.currentIntegrationApiSecret
            || !props.enabledCcxtIntegrations.has(exchangeName)
        ) {
            return false;
        } else {
            const response: ApiResponse<any> = await ccxtConnector.loadUserData(exchangeName,
                props.currentIntegrationApiKey, props.currentIntegrationApiSecret, props.currentIntegrationApiPassword,
                props.currentIntegrationApiAdditionalSetting
            );
            if (response.success) {
                const accountInfo = response.result;
                props.setCcxtUserData((now) => ({...now, [exchangeName]: accountInfo}))
            } else {
                return false;
            }
        }
    }
    return true;
}

function saveUserSettings(exchangeName: string, props: Props, isEnabledInProps: boolean) {
    const changed = typed<IntegrationSettingsData>({
        enabled: isEnabledInProps,
        apiKey: props.currentIntegrationApiKey,
        apiSecret: props.currentIntegrationApiSecret,
        password: props.currentIntegrationApiPassword,
        additionalSetting: props.currentIntegrationApiAdditionalSetting,
    });
    props.changeUserData((now) => withSettings(now, {
        integrations: {
            ...now.settings.integrations,
            [exchangeName]: {...now.settings.integrations?.[exchangeName], ...changed} as IntegrationSettingsData,
        },
    }));
    props.stateReset();
    props.setCreatingNewAsset(false);
    props.setShowCreateNewAssetWindow(false)
}
