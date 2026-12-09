import varial from "../../../package.json";
import { THRUPUT_VARIAL_VERSION_NAME } from "../versionName";
import { version } from "../version.json";

describe("Thruput Varial version", () => {
  it("shows the fork version with the Varial release", () => {
    expect(THRUPUT_VARIAL_VERSION_NAME).toBe(
      `${version} (Varial ${varial.version})`,
    );
  });
});
