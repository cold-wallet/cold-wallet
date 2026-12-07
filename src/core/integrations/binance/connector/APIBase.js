import {buildQueryString, createRequest, defaultLogger, removeEmptyValue} from './helpers/utils'
import * as crypto from './../crypto-browserify'

class APIBase {
  constructor(options) {
    const {apiKey, apiSecret, baseURL, logger, getTime} = options

    this.apiKey = apiKey
    this.apiSecret = apiSecret
    this.baseURL = baseURL
    this.logger = logger || defaultLogger
    // what time a signed request says it is (Binance refuses one too far from its own)
    this.getTime = getTime || Date.now
  }

  publicRequest(method, path, params = {}) {
    params = removeEmptyValue(params)
    params = buildQueryString(params)
    if (params !== '') {
      path = `${path}?${params}`
    }
    return createRequest({
      method: method,
      baseURL: this.baseURL,
      url: path,
      apiKey: this.apiKey
    })
  }

  signRequest(method, path, params = {}) {
    params = removeEmptyValue(params)
    const timestamp = this.getTime()
    const queryString = buildQueryString({...params, timestamp})
    const signature = crypto.createHmac('sha256', this.apiSecret)
        .update(queryString)
        .digest('hex')

    return createRequest({
      method: method,
      baseURL: this.baseURL,
      url: `${path}?${queryString}&signature=${signature}`,
      apiKey: this.apiKey
    })
  }
}

export default APIBase
