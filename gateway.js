// configure.mjs supplies a fixed endpoint in the generated worker.
async function requestEvents(code) {
  if (typeof code !== "string" || !/^[a-z0-9_-]{5,100}$/i.test(code)) throw Error("无效的单号。");
  const origins = [new URL(endpoint).origin + "/*"];
  if (!await chrome.permissions.contains({ origins })) throw Error("请点击扩展图标授权自定义网关。");
  const response = await fetch(endpoint, {
    method: "POST", credentials: "omit", redirect: "error", cache: "no-store",
    referrerPolicy: "no-referrer", signal: AbortSignal.timeout(12000),
    headers: {"Content-Type": "application/json", Accept: "application/json"},
    body: JSON.stringify({code})
  });
  if (!response.ok) throw Error("网关 HTTP " + response.status);
  if (!/^application\/json\b/i.test(response.headers.get("content-type") || "")) throw Error("网关必须返回 JSON。");
  const data = await response.json();
  if (!Array.isArray(data?.events) || data.events.length > 100) throw Error("网关 events 格式错误或超过 100 条。");
  if (!data.events.length) throw Error("自定义网关未返回轨迹。");
  const events = data.events.map(event => {
    const {time, status, location = ""} = event || {};
    if (![time, status, location].every(value => typeof value === "string" && value.length <= 300)
        || !status.trim() || !Number.isFinite(Date.parse(time))) throw Error("请核对网关轨迹的时间和文本格式。");
    return {date: time, status, location};
  });
  return {ok: true, data: {events, summaryPairs: [], displayCode: code}};
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message?.type !== "customQuery") return;
  requestEvents(message.code).then(respond).catch(error => {
    respond({ok: false, error: error.name === "TimeoutError" ? "网关请求超时。" : error.message});
  });
  return true;
});
