/**
 * Sets the usage server address in src/lib/usage-config.js.
 *
 *   npm run usage-server -- https://gcal-add-event-usage.<your-subdomain>.workers.dev
 *   npm run usage-server -- off        (turns the count off: nothing is sent)
 */
const fs = require("node:fs");
const path = require("node:path");
const { normalizeServerUrl } = require("../src/lib/usage-reporter.js");

const CONFIG_FILE = path.join(__dirname, "..", "src", "lib", "usage-config.js");
const SETTING = /const USAGE_SERVER = "[^"]*";/;

/**
 * @param {string|undefined} argument
 * @returns {string} the value to store ("" for off)
 */
function serverFromArgument(argument) {
  if (!argument) {
    throw new Error(
      "Give the server address, e.g.\n  npm run usage-server -- https://gcal-add-event-usage.you.workers.dev"
    );
  }
  return argument.trim().toLowerCase() === "off" ? "" : normalizeServerUrl(argument);
}

function main() {
  const server = serverFromArgument(process.argv[2]);
  const source = fs.readFileSync(CONFIG_FILE, "utf8");
  if (!SETTING.test(source)) throw new Error(`Couldn't find USAGE_SERVER in ${CONFIG_FILE}.`);
  fs.writeFileSync(CONFIG_FILE, source.replace(SETTING, `const USAGE_SERVER = ${JSON.stringify(server)};`));
  console.log(
    server
      ? `Usage server set to ${server}. Reload the extension in chrome://extensions.`
      : "Usage count turned off. Reload the extension in chrome://extensions."
  );
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
