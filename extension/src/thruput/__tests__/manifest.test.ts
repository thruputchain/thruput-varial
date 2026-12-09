const {
  applyThruputManifest,
  transformManifest,
} = require("../../../webpack/thruput-manifest");
const upstream = require("../../../public/static/manifest/v3.json");
const { version } = require("../version.json");

describe("Thruput manifest override", () => {
  it("adds the Thruput provider before the upstream content script", () => {
    const manifest = applyThruputManifest(upstream, {});

    expect(manifest.content_scripts[0]).toEqual({
      matches: ["http://*/*", "https://*/*"],
      js: ["thruputInpage.min.js"],
      run_at: "document_start",
      world: "MAIN",
    });
    expect(manifest.content_scripts.slice(1)).toEqual(upstream.content_scripts);
    expect(manifest.permissions).toEqual([
      ...upstream.permissions,
      "webNavigation",
    ]);
    expect(manifest.minimum_chrome_version).toBe("120");
  });

  it("names the build Thruput Varial and uses the badged icons", () => {
    const manifest = applyThruputManifest(upstream, {});
    expect(manifest.name).toBe("Thruput Varial");
    expect(manifest.icons["128"]).toBe("thruput-icons/icon128.png");
    expect(manifest.action.default_icon["16"]).toBe("thruput-icons/icon16.png");
    expect(manifest.action.default_popup).toBe(upstream.action.default_popup);
  });

  it("asks for custom RPC hosts only when the user adds a network", () => {
    expect(
      applyThruputManifest(upstream, {}).optional_host_permissions,
    ).toEqual(["https://*/*", "http://127.0.0.1/*", "http://localhost/*"]);
  });

  it("keeps only the service worker, which Chrome 120 needs", () => {
    expect(applyThruputManifest(upstream, {}).background).toEqual({
      service_worker: upstream.background.service_worker,
    });
  });

  it("removes the upstream Firefox identity because the build is Chrome only", () => {
    expect(
      applyThruputManifest(upstream, {}).browser_specific_settings,
    ).toBeUndefined();
  });

  it("allows the local node host in development builds only", () => {
    expect(applyThruputManifest(upstream, {}).host_permissions).toEqual([
      "https://rpc.thruput.network/*",
      "http://127.0.0.1/*",
    ]);
    expect(
      applyThruputManifest(upstream, { PRODUCTION: true }).host_permissions,
    ).toEqual(["https://rpc.thruput.network/*"]);
    expect(
      applyThruputManifest(upstream, { BUILD_TYPE: "beta" }).host_permissions,
    ).toEqual(["https://rpc.thruput.network/*"]);
  });

  it("uses Thruput Varial's version, and names the Varial release", () => {
    const manifest = applyThruputManifest(upstream, {});
    expect(manifest.version).toBe(version);
    expect(manifest.version_name).toBe(
      `${version} (Varial ${upstream.version})`,
    );
  });

  it("keeps upstream fields such as the description", () => {
    const output = JSON.parse(
      transformManifest({})(Buffer.from(JSON.stringify(upstream))),
    );
    expect(output.description).toBe(upstream.description);
    expect(output.background.service_worker).toBe(
      upstream.background.service_worker,
    );
  });
});
