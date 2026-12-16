const hosts = chrome.runtime.getManifest().optional_host_permissions;
const custom = hosts.length === 1 && hosts[0].startsWith("https://");
let english = !/^zh/i.test(chrome.i18n.getUILanguage());
const toggle = document.querySelector("#language");
function render() {
  document.documentElement.lang = english ? "en" : "zh-CN";
  toggle.textContent = english ? "中文" : "English";
  toggle.lang = english ? "zh-CN" : "en";
  const base = english ? "https://nowdn.com/en/" : "https://nowdn.com/";
  const home = document.querySelector("#home");
  home.textContent = english ? "Nowdn" : "白子跨境";
  home.href = base;
  const guide = document.querySelector("#guide");
  guide.href = base + "logistics/";
  guide.textContent = english ? "Installation and HTTPS setup ↗" : "安装说明与 HTTPS 接入指南 ↗";
  document.querySelector("h1").textContent = english ? "Tracking permissions" : "物流查询权限";
  document.querySelector("small").textContent = english
    ? "Uncheck a host to revoke access. Only look up orders you are authorized to handle."
    : "取消勾选可撤销授权。请只查询获准处理的订单。";
  document.querySelector("#notice").textContent = custom
    ? (english ? "Verify the domain first. Once enabled, this HTTPS gateway receives only the number you enter for each lookup." : "启用后，每次查询只向下方 HTTPS 网关发送输入的单号。请先核对域名。")
    : (english ? "Off by default. These legacy HTTP services expose tracking numbers, events and session data to interception or tampering. Use your own HTTPS gateway instead." : "默认关闭。以下旧接口使用明文 HTTP，单号、轨迹和会话信息可能被截获或篡改。建议使用自定义 HTTPS 网关。");
  document.querySelectorAll("#providers span").forEach((name, i) => {
    const provider = custom ? (english ? "Custom" : "自定义") : [english ? "Junyuhang" : "君羽航", "FlytCloud"][i];
    name.textContent = provider + " · " + new URL(hosts[i]).hostname;
  });
}
toggle.onclick = () => {
  english = !english;
  render();
};
hosts.forEach(async (host, index) => {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.disabled = true;
  label.append(input, document.createElement("span"));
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
render();
