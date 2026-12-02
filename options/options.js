const ORIGINS = { origins: ['https://*.samsclub.com/*'] };
const status = document.getElementById('status');
const toggle = document.getElementById('toggle');

async function refresh() {
  const on = await chrome.permissions.contains(ORIGINS);
  status.textContent = on ? 'on' : 'off';
  toggle.textContent = on ? 'Turn off Sam\'s Club' : 'Turn on Sam\'s Club';
  toggle.disabled = false;
  return on;
}

toggle.addEventListener('click', async () => {
  const on = await chrome.permissions.contains(ORIGINS);
  // request() must run straight from the click.
  if (on) await chrome.permissions.remove(ORIGINS);
  else await chrome.permissions.request(ORIGINS);
  await refresh();
});

refresh();
