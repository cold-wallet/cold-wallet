// components/dashboard/RollsSeen.ts — whether the amounts may roll (see RollingNumber): false while they are drawn under a
// screen that covers them, the market-data one. They change there as prices come, and once it is gone the newest shows at
// once: rolled, the total would be seen stopping at a sum that was never the whole, then going on to the whole one.
import { createContext } from 'react';

const RollsSeen = createContext(true);
export default RollsSeen;
