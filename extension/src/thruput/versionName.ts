import varial from "../../package.json";
import thruput from "./version.json";

/**
 * Thruput Varial has its own version. The text also names the Varial
 * release that this fork is based on, for example "0.1.0 (Varial 5.53.1)".
 */
export const THRUPUT_VARIAL_VERSION_NAME = `${thruput.version} (Varial ${varial.version})`;
