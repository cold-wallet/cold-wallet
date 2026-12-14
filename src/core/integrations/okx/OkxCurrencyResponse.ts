export default class OkxCurrencyResponse {
    constructor(
        public symbol: string,
        public precision: number,
        /** others are bought for it (not in a list saved by an earlier version) */
        public pays?: boolean,
    ) {
    }
}
