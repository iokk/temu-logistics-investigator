document.querySelectorAll("input").forEach(async (input, index) => {
  const permission = { origins: [chrome.runtime.getManifest().optional_host_permissions[index]] };
  input.checked = await chrome.permissions.contains(permission);
  input.disabled = false;
  input.onchange = async () => {
    input.disabled = true;
    try {
      if (input.checked) await chrome.permissions.request(permission);
      else await chrome.permissions.remove(permission);
    } finally {
      input.checked = await chrome.permissions.contains(permission);
      input.disabled = false;
    }
  };
});
