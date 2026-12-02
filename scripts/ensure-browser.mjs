// Downloads the headless browser Remotion renders with (Chrome Headless Shell,
// about 130 MB, into node_modules/.remotion) so the first export does not have
// to. Safe to run again: it does nothing when the browser is already there.
import { ensureBrowser } from "@remotion/renderer";

const status = await ensureBrowser();
console.log(status.type === "no-browser" ? "The headless browser could not be installed." : `Headless browser ready: ${status.path ?? status.type}`);
