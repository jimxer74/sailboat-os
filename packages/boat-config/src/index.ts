export {
  boatConfigSchema,
  houseBatteryCurrents,
  houseCurrentPath,
  houseVoltagePath,
  maxRodeM,
  presenceSchema,
  type BoatConfig,
  type HouseBatteryCurrent,
} from "./schema.js";
export { BoatConfigError, formatConfigError, loadBoatConfig, parseBoatConfig } from "./load.js";
