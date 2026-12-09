const {
  applyThruputManifest,
  FIREFOX_ADDON_ID,
  toFirefoxManifest,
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

  it("removes Varial's Firefox identity from the Chrome manifest", () => {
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

describe("Firefox manifest", () => {
  const chrome = applyThruputManifest(upstream, { PRODUCTION: true });
  const firefox = toFirefoxManifest(chrome);

  it("runs the same background file as a script", () => {
    expect(firefox.background).toEqual({
      scripts: [chrome.background.service_worker],
    });
  });

  it("uses this fork's add-on ID, not Varial's", () => {
    expect(firefox.browser_specific_settings.gecko.id).toBe(FIREFOX_ADDON_ID);
    expect(FIREFOX_ADDON_ID).not.toBe(
      upstream.browser_specific_settings.gecko.id,
    );
  });

  it("needs Firefox 153, which has documentId", () => {
    expect(firefox.browser_specific_settings.gecko.strict_min_version).toBe(
      "153.0",
    );
  });

  it("declares the data that Stellar mode sends", () => {
    expect(
      firefox.browser_specific_settings.gecko.data_collection_permissions,
    ).toEqual({ required: ["financialAndPaymentInfo", "browsingActivity"] });
  });

  it("removes the Chrome-only keys and keeps the rest", () => {
    expect(firefox.minimum_chrome_version).toBeUndefined();
    expect(firefox.version_name).toBeUndefined();
    expect(firefox.side_panel).toBeUndefined();
    expect(firefox.permissions).toEqual(
      chrome.permissions.filter((name: string) => name !== "sidePanel"),
    );
    expect(firefox.content_scripts).toEqual(chrome.content_scripts);
    expect(firefox.host_permissions).toEqual(chrome.host_permissions);
    expect(firefox.optional_host_permissions).toEqual(
      chrome.optional_host_permissions,
    );
    expect(firefox.sidebar_action).toEqual(chrome.sidebar_action);
    expect(firefox.version).toBe(chrome.version);
  });
});
