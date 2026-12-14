import { clockNow, isoDate } from "../src/lib/util";
import { workingDay } from "../src/lib/rules";
export { clockNow, isoDate };
export const workingDayIso = (n: number) => workingDay(clockNow(), n);
