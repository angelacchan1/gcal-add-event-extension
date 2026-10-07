const fs = require("node:fs");
fs.mkdirSync("vendor/calendar", { recursive: true });
fs.copyFileSync("node_modules/ical.js/dist/ical.es5.min.cjs", "vendor/calendar/ical.js");
fs.copyFileSync("node_modules/ical.js/LICENSE", "vendor/calendar/LICENSE");
