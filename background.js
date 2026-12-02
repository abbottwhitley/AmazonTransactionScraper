// Registers the Sam's Club content script only while the owner has granted
// the optional samsclub.com permission (options page), so the Amazon-only
// install asks for nothing new.
const SAMS_ORIGINS = ['https://*.samsclub.com/*'];
const SAMS_SCRIPT = {
  id: 'sams-club',
  matches: ['https://www.samsclub.com/*'],
  js: ['scrapers/samsClub/receiptPage.js', 'data/samsClubCsv.js', 'scrapers/samsClub/run.js'],
  runAt: 'document_idle',
  persistAcrossSessions: true
};

async function syncSamsClubScript({ refresh = false } = {}) {
  const granted = await chrome.permissions.contains({ origins: SAMS_ORIGINS });
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [SAMS_SCRIPT.id] });
  if (registered.length && (!granted || refresh)) {
    await chrome.scripting.unregisterContentScripts({ ids: [SAMS_SCRIPT.id] });
  }
  if (granted && (!registered.length || refresh)) {
    await chrome.scripting.registerContentScripts([SAMS_SCRIPT]);
  }
}

// On install or update the file list may have changed: register afresh.
chrome.runtime.onInstalled.addListener(() => syncSamsClubScript({ refresh: true }));
chrome.runtime.onStartup.addListener(() => syncSamsClubScript());
chrome.permissions.onAdded.addListener(() => syncSamsClubScript());
chrome.permissions.onRemoved.addListener(() => syncSamsClubScript());
