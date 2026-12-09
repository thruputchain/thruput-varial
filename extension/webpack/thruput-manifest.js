// Applies the Thruput changes to upstream's manifest at build time, so
// `public/static/manifest/v3.json` stays the same as upstream and does not
// cause merge conflicts.

// Thruput Varial has its own version. A release tag must match it.
const {
  version: THRUPUT_VARIAL_VERSION,
} = require("../src/thruput/version.json");

const isDevelopmentBuild = (env) =>
  !env.PRODUCTION && (env.BUILD_TYPE || "development") === "development";

const THRUPUT_INPAGE_SCRIPT = {
  matches: ["http://*/*", "https://*/*"],
  js: ["thruputInpage.min.js"],
  run_at: "document_start",
  world: "MAIN",
};

// Varial's icons with a "T" badge. See scripts/generate-thruput-icons.sh.
const THRUPUT_ICONS = Object.fromEntries(
  ["16", "32", "48", "128"].map((size) => [
    size,
    `thruput-icons/icon${size}.png`,
  ]),
);

// Custom Thruput networks: Chrome asks for one host when the user adds it.
// Plain HTTP is for a node on this computer only.
const CUSTOM_RPC_HOSTS = [
  "https://*/*",
  "http://127.0.0.1/*",
  "http://localhost/*",
];

const applyThruputManifest = (manifest, env) => {
  const {
    browser_specific_settings: _firefoxOnly,
    background: { scripts: _firefoxScripts, ...background } = {},
    content_scripts: contentScripts = [],
    permissions = [],
    ...rest
  } = manifest;
  const hostPermissions = ["https://rpc.thruput.network/*"];
  if (isDevelopmentBuild(env)) hostPermissions.push("http://127.0.0.1/*");

  return {
    ...rest,
    // Upstream's version is the Varial release that this build is based on.
    version: THRUPUT_VARIAL_VERSION,
    version_name: `${THRUPUT_VARIAL_VERSION} (Varial ${rest.version})`,
    // Chrome uses the service worker. Chrome 120 refuses an MV3 manifest that
    // also lists background scripts, which only Firefox uses.
    background,
    name: "Thruput Varial",
    icons: THRUPUT_ICONS,
    action: { ...rest.action, default_icon: THRUPUT_ICONS },
    // MAIN-world content scripts and `documentId` need Chrome 120.
    minimum_chrome_version: "120",
    content_scripts: [THRUPUT_INPAGE_SCRIPT, ...contentScripts],
    permissions: [...new Set([...permissions, "webNavigation"])],
    host_permissions: hostPermissions,
    optional_host_permissions: CUSTOM_RPC_HOSTS,
  };
};

// The Firefox add-on ID. AMO links every signed version to it, so it must
// never change.
const FIREFOX_ADDON_ID = "thruput-varial@thruput.network";

/**
 * The Firefox manifest for the same build. Firefox runs the background as a
 * script, not a service worker, and needs version 153 for `documentId`,
 * which the Thruput provider checks.
 *
 * AMO counts any data that leaves the browser. Stellar mode sends
 * transactions to Varial's backend, and the address of a connected site to
 * its Blockaid scan.
 */
const toFirefoxManifest = (manifest) => {
  const {
    background: { service_worker: script, ...background },
    minimum_chrome_version: _chromeVersion,
    version_name: _versionName,
    side_panel: _sidePanel,
    permissions,
    ...rest
  } = manifest;
  return {
    ...rest,
    background: { ...background, scripts: [script] },
    permissions: permissions.filter((name) => name !== "sidePanel"),
    browser_specific_settings: {
      gecko: {
        id: FIREFOX_ADDON_ID,
        strict_min_version: "153.0",
        data_collection_permissions: {
          required: ["financialAndPaymentInfo", "browsingActivity"],
        },
      },
    },
  };
};

const transformManifest = (env) => (content) =>
  JSON.stringify(
    applyThruputManifest(JSON.parse(content.toString()), env),
    null,
    2,
  );

module.exports = {
  applyThruputManifest,
  FIREFOX_ADDON_ID,
  isDevelopmentBuild,
  toFirefoxManifest,
  transformManifest,
};
