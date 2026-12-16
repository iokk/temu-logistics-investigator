const hosts = chrome.runtime.getManifest().optional_host_permissions;
const custom = hosts.length === 1 && hosts[0].startsWith("https://");
document.querySelector("#notice").textContent = custom
  ? "启用后，每次查询只向下方 HTTPS 网关发送输入的单号。请先核对域名。"
  : "默认关闭。以下旧接口使用明文 HTTP，单号、轨迹和会话信息可能被截获或篡改。建议使用自定义 HTTPS 网关。";
hosts.forEach(async (host, index) => {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.disabled = true;
  label.append(input, " " + (custom ? "自定义" : ["君羽航", "FlytCloud"][index]) + " · " + new URL(host).hostname);
  document.querySelector("#providers").append(label);
  const permission = {origins: [host]};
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
