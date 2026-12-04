// The Sam's Club script is declared in manifest.json since 2.12.0. Before
// that it was registered at run time, and a registration made then can
// outlive the update: remove it, or the script would load twice.
const OLD_SAMS_SCRIPT_ID = 'sams-club';

async function dropOldSamsClubScript() {
  const old = await chrome.scripting.getRegisteredContentScripts({ ids: [OLD_SAMS_SCRIPT_ID] });
  if (old.length) await chrome.scripting.unregisterContentScripts({ ids: [OLD_SAMS_SCRIPT_ID] });
}

chrome.runtime.onInstalled.addListener(dropOldSamsClubScript);
chrome.runtime.onStartup.addListener(dropOldSamsClubScript);
