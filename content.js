(() => {
  const custom = chrome.runtime.getManifest().optional_host_permissions[0].startsWith("https://");
  const PACKAGE_REGEX = /\bXM\d{2}[A-Z]\d[A-Z]\d{6}\b/i;
  const PACKAGE_REGEX_GLOBAL = /\bXM\d{2}[A-Z]\d[A-Z]\d{6}\b/gi;
  const ORDER_REGEX = /\bPO-\d{3}-\d{17}\b/i;
  const PANEL_ID = "lus-panel";
  const STYLE_ID = "lus-style";
  const BAR_ID = "lus-search-bar";
  const ALL_ORDERS_URL = "/web/order/all?go=m1-1";
  const PENDING_ORDER_KEY = "temuLogisticsInvestigator.pendingOrder";
  const IFRAME_ID = "temu-logistics-investigator-frame";
  const FRAME_LOAD_TIMEOUT_MS = 15000;
  const SEARCH_READY_TIMEOUT_MS = 12000;
  const ORDER_SEARCH_TIMEOUT_MS = 15000;
  const TIMELINE_LIMIT = 100;
  const INLINE_REFRESH_DELAY_MS = 240;
  const legacySelectors = [
    "#track-helper-panel",
    ".th-track-btn",
    "#jyh-us-launcher",
    ".jyh-us-track-btn",
    "#ccwl-actions",
    ".ccwl-track-btn",
    "#ccwl-panel"
  ];
  let pageIndex = new Map();
  let inlineRefreshTimer = null;

  // Display only. All native selectors, API fields and classification inputs stay intact.
  let english = !/^zh/i.test(chrome.i18n?.getUILanguage() || "zh");
  function dual(zh, en = translate(zh)) {
    if (zh === en) return escapeHtml(zh);
    return '<span class="lus-zh">' + escapeHtml(zh) + '</span><span class="lus-en">' + escapeHtml(en) + '</span>';
  }

  function localizeInline(button) {
    button.textContent = english ? "Track" : "查物流";
    button.title = english ? "Track " + button.dataset.lusQuery : "查询 " + button.dataset.lusQuery + " 的物流情况";
  }

  function localize(root) {
    root.lang = english ? "en" : "zh-CN";
    const toggle = root.querySelector(".lus-language");
    toggle.textContent = english ? "中文" : "English";
    toggle.lang = english ? "zh-CN" : "en";
    const input = root.querySelector("#lus-query-input");
    if (input) {
      input.placeholder = english ? "PO, XM or tracking number" : "输入 PO、XM 或尾程物流单号";
      input.setAttribute("aria-label", input.placeholder);
    }
    const close = root.querySelector(".lus-close");
    if (close) {
      close.title = english ? "Close" : "关闭";
      close.setAttribute("aria-label", close.title);
    }
  }

  function bindLanguage(root) {
    localize(root);
    root.querySelector(".lus-language").onclick = () => {
      english = !english;
      document.querySelectorAll("#lus-panel,#lus-search-bar").forEach(localize);
      document.querySelectorAll(".lus-inline-track-btn").forEach(localizeInline);
    };
  }

  function translate(value) {
    if (typeof value !== "string") return value;
    if (Object.hasOwn(messages, value)) return messages[value];
    if (value.startsWith("网关 HTTP ")) return value.replace("网关", "Gateway");
    if (/^(真实物流订单号|真实物流号\/运单号|订单号|XM包裹号|PK包裹号|尾程物流单号)=/.test(value)) return value.split(" -> ").map(part => part.replace(/^([^=]+)=/, (_, label) => (Object.hasOwn(messages,label) ? messages[label] : label) + "=")).join(" → ");
    const days = value.match(/(\d+) 天/);
    if (value.startsWith("真实物流轨迹已存在，但最近") && days) return "No new scan for " + days[1] + " days.";
    if (value.includes("Y2 长时效订单")) {
      const remaining = value.split("当前剩余发货时长：")[1];
      return "This Y2 order may still be within its extended dispatch window. Check the platform deadline." + (remaining ? " Dispatch time remaining: " + remaining.replace(/。$/, "") : "");
    }
    if (value.startsWith("继续关注允许打印面单时间（")) return "Check when labels can be printed (" + value.split("（")[1].split("）")[0] + ") and confirm the dispatch deadline before escalating.";
    return value;
  }

  const messages = {
    "订单号": "Order ID",
    "包裹号": "Parcel ID",
    "尾程承运物流单号": "Last-mile tracking number",
    "物流商内部单号": "Carrier reference",
    "当前状态": "Status",
    "异常环节": "Stage",
    "物流门户结果": "Carrier response",
    "国家/站点": "Market",
    "订单类型": "Order type",
    "选择的查询入口": "Tracking service",
    "使用的查询关键词": "Numbers checked",
    "真实原因": "Assessment",
    "下一步动作": "Next step",
    "普通订单": "Standard",
    "Y2长时效订单": "Y2 extended dispatch",
    "未执行": "No requests",
    "未选择": "None selected",
    "待确认": "Unconfirmed",
    "未确认": "Unconfirmed",
    "物流商未确认": "Carrier unknown",
    "自定义 HTTPS 网关": "Custom HTTPS gateway",
    "君羽航": "Junyuhang",
    "下单": "Order placed",
    "付款": "Payment",
    "审核": "Review",
    "申请": "Tracking number requested",
    "分拣": "Sorting",
    "交仓": "Warehouse handoff",
    "提交": "Submitted",
    "头程提交": "First mile submitted",
    "交运": "Dispatched",
    "允许打印面单": "Label printing available",
    "签收": "Delivery confirmed",
    "待打单（有货）": "Awaiting label (in stock)",
    "待打单（缺货）": "Awaiting label (out of stock)",
    "待打单": "Awaiting label",
    "备货": "Preparing stock",
    "待处理": "Pending",
    "待审核": "Awaiting review",
    "运单号申请": "Tracking request",
    "已交运": "Dispatched",
    "已发货": "Shipped",
    "发货成功": "Shipment confirmed",
    "发货失败": "Dispatch failed",
    "已退款": "Refunded",
    "已搁置": "On hold",
    "未签收": "Not delivered",
    "已揽收": "Picked up",
    "已签收": "Delivered",
    "已妥投": "Delivered",
    "尾程妥投": "Last-mile delivery",
    "订单状态或物流轨迹已显示签收/妥投，如收件人反馈未收到，请核对签收凭证。": "The order or tracking record shows delivery. If the recipient disputes it, check proof of delivery.",
    "如有争议，联系承运商核验。": "Ask the carrier to verify any disputed delivery.",
    "轨迹待核实": "Tracking unverified",
    "查询入口": "Tracking service",
    "核对物流商、授权或网关响应。": "Check the carrier, permissions and gateway response.",
    "配置问题": "Configuration issue",
    "待修正配置": "Review settings",
    "渠道配置": "Shipping settings",
    "物流门户返回渠道/仓库不一致，属于配置问题。": "The carrier reports a warehouse or shipping service mismatch.",
    "核对店小秘仓库、物流渠道与物流商后台配置是否一致。": "Compare warehouse and service settings in Dianxiaomi and the carrier portal.",
    "面单生成问题": "Label unavailable",
    "待生成面单": "Awaiting label",
    "面单环节": "Shipping label",
    "平台面单尚未生成，当前无法继续推进物流查询。": "Tracking cannot proceed until the platform generates the label.",
    "回到平台确认面单生成状态，生成后重新发货并补查轨迹。": "Check the label on the platform. Retry dispatch and tracking once available.",
    "运单申请问题": "Tracking request failed",
    "待申请运单": "Tracking number needed",
    "运单申请": "Tracking request",
    "物流商返回申请运单号失败，当前未形成有效物流单。": "The carrier could not issue a tracking number.",
    "到物流渠道或 ERP 重新申请运单号，并核对渠道权限和余额。": "Check permissions and balance, then request a number through the carrier or ERP.",
    "登录态失效": "Session expired",
    "待人工补查": "Manual check needed",
    "物流门户查询": "Carrier portal",
    "非公开物流门户需要已登录会话，当前浏览器登录态失效。": "Your carrier portal session has expired.",
    "先登录对应物流门户，再重新执行本次排查。": "Sign in to the carrier portal and try again.",
    "Y2时效内待交运": "Y2 awaiting dispatch",
    "仓内发货": "Warehouse dispatch",
    "继续观察剩余发货时效，暂不直接判为未交运或物流商异常。": "Check the remaining dispatch time before escalating.",
    "继续观察发货窗口；只有超过平台时效仍无交运或轨迹时，再升级为异常排查。": "Escalate if the deadline passes without a handoff or scan.",
    "仓内未交运": "Handoff unconfirmed",
    "待发货": "Awaiting dispatch",
    "店小秘订单仍停留在待打单/待发货阶段，物流门户也未命中有效轨迹，更接近尚未完成交运。": "Dianxiaomi shows pending dispatch or labeling and the carrier has no scans. Handoff may still be pending.",
    "优先确认仓库是否已打包、是否已打印面单、是否已实际交给物流商。": "Confirm packing, label printing and physical handoff with the warehouse.",
    "底账缺失或未交运": "Missing record or handoff",
    "待核对底账": "Check shipment records",
    "交运/回填": "Handoff and sync",
    "未在物流门户命中有效记录，且当前不足以直接判定为物流商异常，应先排查底账、交运和历史记录。": "No carrier record was found. Verify dispatch and historical records before escalating.",
    "核对平台发货、店小秘回填和物流商后台记录是否存在同一单据。": "Match the shipment across the marketplace, Dianxiaomi and carrier portal.",
    "物流门户已命中但暂无有效轨迹，同时店小秘状态仍偏前置，优先判断为仓内未完成交运或刚交运未上网。": "The carrier has a record but no scans. Dianxiaomi suggests handoff or the first scan may be pending.",
    "确认是否已实际交运，如已交运则催物流商尽快上网。": "Confirm handoff. If dispatched, ask the carrier for a scan.",
    "回填或映射问题": "Possible sync issue",
    "待核对回填": "Check tracking sync",
    "回填映射": "Field mapping",
    "物流门户已命中订单，但未返回有效轨迹，可能是字段回填、映射或刚交运未上网。": "A carrier record exists without scans. The first scan or field sync may be pending.",
    "核对真实物流号、店小秘回填字段和物流渠道映射关系。": "Verify the tracking number, synced fields and carrier mapping in Dianxiaomi.",
    "真正物流在途异常": "Possible transit exception",
    "异常件": "Flagged parcel",
    "物流在途": "In transit",
    "真实物流轨迹已经存在，且最近一条轨迹出现异常、海关或问题件关键词。": "The latest scan mentions a possible exception or customs issue.",
    "立即联系对应物流商核查异常节点，并同步评估是否需要补发或客服介入。": "Ask the carrier to verify the scan. Consider a replacement or customer support follow-up.",
    "中转停滞": "Transfer delayed",
    "联系物流商确认中转仓或交接异常，并核实后续扫描计划。": "Ask the carrier to check transfer and handoff records and confirm the next scan.",
    "运输停滞": "Transit delayed",
    "联系物流商确认运输停滞原因，并跟进新的转运或派送计划。": "Ask the carrier about the delay and the updated transfer or delivery schedule.",
    "物流状态正常": "No issue detected",
    "在途": "In transit",
    "已在正确物流门户命中真实轨迹，当前未发现明显异常。": "No obvious issue was found in the available carrier scans.",
    "继续观察后续轨迹更新，如超出时效再升级排查。": "Monitor updates and escalate if the shipment is overdue.",
    "未找到订单": "Order not found",
    "店小秘未定位到该订单/包裹号。": "No matching order or parcel in Dianxiaomi.",
    "订单定位": "Order lookup",
    "当前页面和隐藏查询页的原生搜索结果中，未找到该 PO 或 XM 对应记录。": "Neither this page nor the background search found a matching PO or XM.",
    "请先确认输入值是否正确；若店小秘接口已无结果，再人工到全部订单页核对历史记录。": "Verify the number and check historical records in All Orders.",
    "待人工复核": "Manual review needed",
    "已命中物流门户，但暂无轨迹": "Carrier record found without scans",
    "真实物流订单号": "Carrier ID",
    "真实物流号/运单号": "Tracking number",
    "XM包裹号": "XM parcel",
    "PK包裹号": "PK parcel",
    "尾程物流单号": "Last-mile number",
    "未明确识别物流商，未发送单号。": "Carrier unclear. No number sent to a carrier.",
    "物流商明文查询已关闭。点击扩展图标查看风险及权限设置。": "HTTP lookup disabled. Open the extension menu to review risks and permissions.",
    "自定义网关不可用，请重新加载扩展。": "Gateway unavailable. Reload the extension.",
    "请点击扩展图标授权自定义网关。": "Open the extension menu to allow the custom gateway.",
    "网关必须返回 JSON。": "The gateway must return JSON.",
    "网关 events 格式错误或超过 100 条。": "Invalid events array or more than 100 events.",
    "自定义网关未返回轨迹。": "The gateway returned no events.",
    "请核对网关轨迹的时间和文本格式。": "Check the timestamps and text fields in the gateway response.",
    "网关请求超时。": "Gateway timed out.",
    "无效的单号。": "Invalid number.",
    "未命中查询结果。": "No results.",
    "未找到查询结果。": "No results.",
    "未获取到订单数据。": "No order data.",
    "查询失败。": "Lookup failed.",
    "查询失败，请稍后再试。": "Lookup failed. Try again later.",
    "网络错误，请稍后重试。": "Network error. Try again later.",
    "FlytCloud 未登录或会话失效，请先登录。": "Sign in to FlytCloud and try again.",
    "未登录或会话已失效，请先登录 FlytCloud。": "Sign in to FlytCloud and try again.",
    "正在识别站点与查询入口...": "Checking the market and carrier…",
    "后台全部订单页加载超时（15秒），请稍后重试。": "All Orders timed out after 15 seconds. Try again later.",
    "无法加载店小秘全部订单页，请稍后重试。": "Could not load All Orders. Try again later.",
    "店小秘搜索框加载超时（12秒），请稍后重试。": "Search box timed out after 12 seconds. Try again later.",
    "当前页面搜索超时（15秒），未找到对应订单结果。": "No match within 15 seconds.",
    "未能调起店小秘原生搜索，请稍后重试。": "Dianxiaomi search unavailable. Try again later.",
    "无法加载全部订单页。": "Could not load All Orders.",
    "请输入正确的 PO、XM 或尾程物流单号。": "Enter a valid PO, XM or tracking number.",
    "美国": "US",
    "秘鲁": "Peru",
    "哥伦比亚": "Colombia",
    "智利": "Chile",
    "墨西哥": "Mexico",
    "巴西": "Brazil",
    "厄瓜多尔": "Ecuador",
    "阿根廷": "Argentina"
  };

  function normalizeText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function upper(value) {
    return normalizeText(value).toUpperCase();
  }

  function isPackageCode(value) {
    return PACKAGE_REGEX.test(upper(value));
  }

  function isOrderCode(value) {
    return ORDER_REGEX.test(upper(value));
  }

  function isSearchableCode(value) {
    const normalized = upper(value);
    return /^[A-Z0-9_-]{5,100}$/.test(normalized);
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) {
      return;
    }

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
#lus-panel, #lus-search-bar, .lus-inline-track-btn {
  --ink:#241f19; --paper:#faf7f0; --line:#c9c1b4; --muted:#60594f;
  --orange:#ff823e; --rust:#98340f; --danger:#a32616; --ok:#266246;
  box-sizing:border-box; font:14px/1.52 system-ui,sans-serif;
  text-align:left; color:var(--ink); background:var(--paper); overflow-wrap:anywhere;
}
:is(#lus-panel,#lus-search-bar)[lang="en"] .lus-zh,
:is(#lus-panel,#lus-search-bar)[lang="zh-CN"] .lus-en { display:none!important }
:is(#lus-panel,#lus-search-bar) :is(button,input) {
  font:inherit; color:inherit; padding:7px 12px; border:1px solid var(--line);
  background:transparent; border-radius:3px; box-sizing:border-box; height:auto;
}
:is(#lus-panel,#lus-search-bar) button {cursor:pointer; white-space:nowrap}
:is(#lus-panel,#lus-search-bar) :focus-visible, .lus-inline-track-btn:focus-visible {outline:2px solid var(--rust);outline-offset:2px}
:is(#lus-panel,#lus-search-bar) button:hover, .lus-inline-track-btn:hover {border-color:var(--ink)}
#lus-search-bar {display:flex; align-items:center; flex-wrap:wrap; gap:12px; margin:10px 0; padding:14px 18px; border-block:1px solid var(--line)}
#lus-search-bar .lus-intro {flex:1 1 260px}
#lus-search-bar .lus-title, #lus-panel .lus-header-title {font-size:18px; font-weight:750; letter-spacing:-.02em}
#lus-search-bar .lus-tip, #lus-panel .lus-tip, #lus-panel .lus-header-subtitle {color:var(--muted); font-size:13px; margin-top:3px}
#lus-search-bar .lus-controls {display:flex; flex:1 1 420px; gap:7px; flex-wrap:wrap}
#lus-search-bar .lus-input {flex:1 1 220px; min-width:0; max-width:100%; background:#fff}
#lus-search-bar .lus-input::placeholder {color:var(--muted)}
#lus-search-bar .lus-btn {background:var(--orange); border-color:var(--ink); font-weight:bold}
#lus-search-bar .lus-result {display:none; width:100%; border-top:1px dashed var(--line); padding-top:8px}
#lus-search-bar .lus-result.visible {display:block}
#lus-search-bar .lus-result-line, #lus-panel .lus-diagnosis-row {display:flex; gap:14px; justify-content:space-between}
#lus-panel {position:fixed; z-index:2147483646; right:12px; top:6vh; width:min(456px,100vw - 24px); max-height:88vh; display:flex; flex-direction:column; border:1px solid var(--ink); box-shadow:0 7px 18px #241f191a}
#lus-panel.lus-hidden {display:none}
#lus-panel .lus-header {display:flex; align-items:flex-start; gap:8px; padding:16px; border-bottom:1px solid var(--ink); justify-content:space-between}
#lus-panel .lus-close {font-size:22px; line-height:1; padding:6px}
#lus-panel .lus-body {overflow:auto; overscroll-behavior:contain; padding:0 18px 16px}
#lus-panel .lus-card {padding:14px 0}
#lus-panel .lus-card + .lus-card {border-top:1px dashed var(--line)}
#lus-panel .lus-label {font-size:16px; font-weight:bold; color:var(--rust); margin-bottom:6px}
#lus-panel .lus-value, #lus-panel .lus-event-date {font:600 14px/1.6 ui-monospace,monospace}
#lus-panel .lus-summary-grid {display:grid; grid-template-columns:repeat(auto-fit,minmax(min(155px,100%),1fr)); column-gap:14px}
#lus-panel .lus-summary-item {padding:7px 0; border-top:1px solid var(--line)}
#lus-panel .is-wide {grid-column:1/-1}
#lus-panel .lus-summary-key, #lus-panel .lus-diagnosis-key, #lus-panel .lus-event-loc, #lus-search-bar .lus-result-key {font-size:13px; color:var(--muted)}
#lus-panel .is-action .lus-summary-val, #lus-panel .lus-group-title, #lus-panel .lus-badge {font-weight:bold}
#lus-panel .lus-diagnosis-row {padding:4px 0}
#lus-panel .lus-event {padding:9px 10px; border-left:2px solid var(--line)}
#lus-panel .lus-event.is-key {border-color:var(--orange)}
#lus-panel .lus-group-title {padding:6px 0}
#lus-panel .lus-raw {font-size:13px; color:var(--muted)}
#lus-panel summary {cursor:pointer; color:var(--rust)}
#lus-panel .warn {color:var(--rust)}
#lus-panel .ok {color:var(--ok)}
#lus-panel .danger, #lus-panel .lus-error {color:var(--danger)}
.lus-inline-track-btn {border:1px solid var(--line); padding:2px 6px; font-size:12px; border-radius:3px; cursor:pointer; margin-left:5px; color:var(--rust)}
#track-helper-panel,
.th-track-btn,
#jyh-us-launcher,
.jyh-us-track-btn,
#ccwl-actions,
.ccwl-track-btn,
#ccwl-panel {
  display: none !important;
}
`;
    document.documentElement.appendChild(style);
  }

  function suppressLegacyUi(root = document) {
    legacySelectors.forEach((selector) => {
      const nodes =
        root instanceof Element
          ? (root.matches(selector) ? [root] : []).concat(Array.from(root.querySelectorAll(selector)))
          : Array.from(document.querySelectorAll(selector));
      nodes.forEach((node) => {
        if (node instanceof HTMLElement) {
          node.style.display = "none";
          node.setAttribute("aria-hidden", "true");
        }
      });
    });
  }

  function ensurePanel() {
    ensureStyle();
    let panel = document.getElementById(PANEL_ID);
    if (panel) {
      return panel;
    }

    panel = document.createElement("div");
    panel.id = PANEL_ID;
    panel.classList.add("lus-hidden");
    panel.innerHTML = `
      <div class="lus-header">
        <div>
          <div class="lus-header-title">${dual(`Temu 物流排查助手`, `Temu Logistics Investigator`)}</div>
          <div class="lus-header-subtitle">${dual(`请以承运商原始记录为准。`, `Verify against carrier records.`)}</div>
        </div>
        <button type="button" class="lus-language"></button>
        <button class="lus-close" type="button" title="关闭">×</button>
      </div>
      <div class="lus-body">
        <div class="lus-card">
          <div class="lus-label">${dual(`排查对象`, `Lookup`)}</div>
          <div class="lus-value" id="lus-order-code">-</div>
          <div class="lus-tip" id="lus-source-tip">${dual(`等待输入订单号...`, `Enter an order number`)}</div>
        </div>
        <div class="lus-card">
          <div class="lus-label">${dual(`排查结论`, `Shipment summary`)}</div>
          <div id="lus-summary"></div>
        </div>
        <div class="lus-card">
          <div class="lus-label">${dual(`异常诊断`, `Assessment`)}</div>
          <div id="lus-diagnosis"></div>
        </div>
        <div class="lus-card">
          <div class="lus-label">${dual(`时间线`, `Timeline`)}</div>
          <div id="lus-events"></div>
        </div>
      </div>
    `;
    bindLanguage(panel);
    panel.querySelector(".lus-close").addEventListener("click", () => {
      panel.classList.add("lus-hidden");
    });
    document.body.appendChild(panel);
    return panel;
  }

  function setPanelVisible(panel) {
    panel.classList.remove("lus-hidden");
  }

  function setLoading(panel, orderCode, sourceLabel) {
    panel.querySelector("#lus-order-code").textContent = orderCode || "-";
    panel.querySelector("#lus-source-tip").innerHTML = dual(sourceLabel || "渠道识别中...");
    panel.querySelector("#lus-summary").innerHTML = `<div class="lus-loading">${dual(`查询中...`, `Looking up shipment…`)}</div>`;
    panel.querySelector("#lus-diagnosis").innerHTML = `<div class="lus-loading">${dual(`正在执行店小秘定位、物流门户查询和异常判责...`, `Checking order and tracking records…`)}</div>`;
    panel.querySelector("#lus-events").innerHTML = "";
  }

  function setError(panel, message) {
    panel.querySelector("#lus-summary").innerHTML = `<div class="lus-error">${dual(message)}</div>`;
    panel.querySelector("#lus-diagnosis").innerHTML = `<div class="lus-error">${dual(`未能完成本次排查。`, `Lookup incomplete.`)}</div>`;
    panel.querySelector("#lus-events").innerHTML = `<div class="lus-error">${dual(`暂无可展示轨迹。`, `No events available.`)}</div>`;
  }

  function normalizeErrorMessage(message) {
    const text = normalizeText(message);
    if (!text) {
      return "查询失败，请稍后再试。";
    }
    if (/未登录|会话|登录/.test(text)) {
      return "FlytCloud 未登录或会话失效，请先登录。";
    }
    if (/Failed to fetch|NetworkError|网络/i.test(text)) {
      return "网络错误，请稍后重试。";
    }
    return text;
  }

  function getOrderBlockText(element, code) {
    const codeValue = code || element.textContent.match(PACKAGE_REGEX)?.[0] || "";
    let node = element;
    let best = null;

    while (node && node !== document.body) {
      if (!(node instanceof HTMLElement)) {
        node = node.parentElement;
        continue;
      }
      const text = normalizeText(node.innerText || node.textContent || "");
      if (!text) {
        node = node.parentElement;
        continue;
      }
      if (codeValue && !text.includes(codeValue)) {
        node = node.parentElement;
        continue;
      }
      const matches = text.match(PACKAGE_REGEX_GLOBAL);
      if (matches) {
        if (matches.length === 1) {
          best = node;
          break;
        }
        if (!best) {
          best = node;
        }
      }
      node = node.parentElement;
    }

    const block = best || element.parentElement || element;
    return normalizeText(block.innerText || block.textContent || "");
  }

  function inferSourceFromText(text) {
    const us = /君羽航/.test(text);
    const flyt = /flyt|菲特/i.test(text);
    const key = custom ? "custom" : us === flyt ? "unknown" : us ? "us" : "flyt";
    return { key, label: getSourceLabel(key) };
  }

  function isAllOrdersPage() {
    return /\/web\/order\/all/.test(location.pathname);
  }

  function savePendingOrder(orderCode) {
    try {
      sessionStorage.setItem(PENDING_ORDER_KEY, upper(orderCode || ""));
    } catch (_error) {
      // ignore storage errors
    }
  }

  function readPendingOrder() {
    try {
      return upper(sessionStorage.getItem(PENDING_ORDER_KEY) || "");
    } catch (_error) {
      return "";
    }
  }

  function clearPendingOrder() {
    try {
      sessionStorage.removeItem(PENDING_ORDER_KEY);
    } catch (_error) {
      // ignore storage errors
    }
  }

  function redirectToAllOrders(orderCode) {
    savePendingOrder(orderCode);
    location.href = ALL_ORDERS_URL;
  }

  function getNativeSearchInput(rootDoc = document) {
    return rootDoc.getElementById("orderSearchInput");
  }

  function getNativeSearchContainer(rootDoc = document) {
    const input = getNativeSearchInput(rootDoc);
    if (input) {
      return (
        input.closest(".search-container-main") ||
        input.closest(".searchContainer") ||
        input.closest(".search-main")
      );
    }
    return rootDoc.querySelector(".search-container-main") || rootDoc.querySelector(".search-main");
  }

  function getNativeSearchTypeLabel(query) {
    if (isPackageCode(query)) {
      return "包裹号";
    }
    return "订单号";
  }

  function setNativeSearchType(label, rootDoc = document) {
    const container = getNativeSearchContainer(rootDoc);
    if (!container) {
      return false;
    }
    const items = [...container.querySelectorAll(".d-tag-group-item")];
    const target = items.find((item) => normalizeText(item.innerText || item.textContent || "") === label);
    if (!target) {
      return false;
    }
    if (!target.classList.contains("active")) {
      target.click();
    }
    return true;
  }

  function getNativeSearchButton(rootDoc = document) {
    const container = getNativeSearchContainer(rootDoc);
    const buttons = [
      ...(container ? container.querySelectorAll("button") : []),
      ...rootDoc.querySelectorAll("button")
    ];
    return buttons.find((button) => normalizeText(button.textContent) === "搜索") || null;
  }

  function waitForCondition(check, timeoutMs = 15000, intervalMs = 300) {
    return new Promise((resolve) => {
      const start = Date.now();
      const timer = setInterval(() => {
        let passed = false;
        try {
          passed = Boolean(check());
        } catch (_error) {
          passed = false;
        }
        if (passed) {
          clearInterval(timer);
          resolve(true);
          return;
        }
        if (Date.now() - start >= timeoutMs) {
          clearInterval(timer);
          resolve(false);
        }
      }, intervalMs);
    });
  }

  function setNativeInputValue(input, value) {
    const tagName = input?.tagName?.toUpperCase?.() || "";
    if (tagName !== "INPUT" && tagName !== "TEXTAREA") {
      return;
    }
    const prototype = Object.getPrototypeOf(input);
    const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");
    if (descriptor && typeof descriptor.set === "function") {
      descriptor.set.call(input, value);
      return;
    }
    input.value = value;
  }

  function dispatchInputSequence(input, value) {
    const view = input.ownerDocument.defaultView;
    setNativeInputValue(input, value);
    input.dispatchEvent(new view.FocusEvent("focus", { bubbles: true }));
    input.dispatchEvent(new view.InputEvent("input", { bubbles: true, data: value, inputType: "insertText" }));
    input.dispatchEvent(new view.Event("change", { bubbles: true }));
    input.dispatchEvent(new view.KeyboardEvent("keydown", { bubbles: true, key: "Enter", code: "Enter" }));
    input.dispatchEvent(new view.KeyboardEvent("keyup", { bubbles: true, key: "Enter", code: "Enter" }));
    input.dispatchEvent(new view.FocusEvent("blur", { bubbles: true }));
  }

  function mapApiOrderState(orderState) {
    const mapping = {
      allocated_has: "待打单（有货）",
      allocated_out: "待打单（缺货）",
      approved: "待处理",
      paid: "待审核",
      processed: "运单号申请",
      shipped: "已交运",
      shipped_success: "发货成功",
      shipped_fail: "发货失败",
      refound: "已退款",
      voided: "已搁置"
    };
    return mapping[orderState] || normalizeText(orderState);
  }

  function guessSearchTypes(query) {
    const normalizedQuery = upper(query);
    if (isOrderCode(normalizedQuery)) {
      return ["orderId"];
    }
    if (isPackageCode(normalizedQuery)) {
      return ["packageNumber"];
    }
    if (/^\d{12,}$/.test(normalizedQuery)) {
      return ["trackNumber", "fCode"];
    }
    if (/^\d{5,12}$/.test(normalizedQuery)) {
      return ["fCode", "trackNumber"];
    }
    return ["orderId", "packageNumber", "trackNumber", "fCode"];
  }

  function getInputLabel(query) {
    const normalizedQuery = upper(query);
    if (isOrderCode(normalizedQuery)) {
      return "订单号";
    }
    if (isPackageCode(normalizedQuery)) {
      return "XM包裹号";
    }
    return "尾程物流单号";
  }

  async function searchPackageApi(query, rootDoc = document) {
    const normalizedQuery = upper(query);
    const searchTypes = guessSearchTypes(normalizedQuery);
    let lastError = null;

    for (const searchType of searchTypes) {
      const params = new URLSearchParams({
        pageNo: "1",
        pageSize: "100",
        state: "",
        shopId: "-1",
        history: "",
        searchType,
        content: normalizedQuery,
        isVoided: "-1",
        isRemoved: "-1",
        commitPlatform: "",
        platform: "",
        isGreen: "0",
        isYellow: "0",
        isOrange: "0",
        isRed: "0",
        isViolet: "0",
        isBlue: "0",
        cornflowerBlue: "0",
        pink: "0",
        teal: "0",
        turquoise: "0",
        unmarked: "0",
        isSearch: "1",
        isFree: "-1",
        isBatch: "-1",
        isOversea: "-1",
        forbiddenStatus: "-1",
        forbiddenReason: "0",
        orderField: "order_create_time",
        behindTrack: "-1",
        storageId: "0",
        timeOut: "0",
        orderSearchType: "1",
        axios_cancelToken: "true"
      });

      const response = await rootDoc.defaultView.fetch("/api/package/searchPackage.json", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          Accept: "application/json, text/plain, */*",
          "X-Requested-With": "XMLHttpRequest"
        },
        body: params.toString()
      });
      if (!response.ok) {
        lastError = new Error(`店小秘搜索接口异常：HTTP ${response.status}`);
        continue;
      }
      const json = await response.json();
      if (json.code !== 0) {
        lastError = new Error(json.msg || "店小秘搜索接口返回失败。");
        continue;
      }
      const list = json.data?.page?.list || [];
      const first = list.find(item => [item?.orderId, item?.packageNumber, item?.packageLabel,
        item?.trackingNumber, item?.agentTrackNum, item?.forwardOrderId, item?.agentOrderId]
        .some(code => upper(code) === normalizedQuery));
      if (first) {
        return {
          ok: true,
          searchType,
          list,
          first,
          raw: json
        };
      }
      lastError = new Error("店小秘未命中搜索结果。");
    }

    throw lastError || new Error("店小秘搜索接口返回失败。");
  }

  async function runNativeAllOrdersSearch(query, rootDoc = document) {
    const normalizedQuery = upper(query);
    const input = getNativeSearchInput(rootDoc);
    const button = getNativeSearchButton(rootDoc);
    if (!input || !button) {
      return false;
    }

    setNativeSearchType(getNativeSearchTypeLabel(normalizedQuery), rootDoc);
    input.focus();
    dispatchInputSequence(input, normalizedQuery);
    button.click();

    const matched = await waitForCondition(() => {
      const index = buildPageIndexFromDocument(rootDoc);
      return index.has(normalizedQuery) || normalizeText(rootDoc.body?.innerText || "").includes(normalizedQuery);
    }, ORDER_SEARCH_TIMEOUT_MS, 300);

    return matched;
  }

  function parseTrackingHtml(html) {
    const template = document.createElement("template");
    template.innerHTML = html;
    const doc = template.content;
    const container = doc.querySelector(".div_cont");
    if (!container) {
      return { error: "未找到查询结果。" };
    }

    const headerText = container.querySelector(".div_tb_h .danhao")?.textContent || "";
    const match = headerText.match(/【([^】]+)】/);
    const displayCode = match ? match[1] : "";
    const summaryPairs = [];
    const menu = container.querySelector(".menu_");
    if (menu) {
      const lists = menu.querySelectorAll("ul");
      if (lists.length >= 2) {
        const headers = Array.from(lists[0].querySelectorAll("li")).map((li) =>
          normalizeText(li.textContent)
        );
        const values = Array.from(lists[1].querySelectorAll("li")).map((li) =>
          normalizeText(li.textContent)
        );
        const count = Math.min(headers.length, values.length);
        for (let i = 0; i < count; i += 1) {
          if (headers[i]) {
            summaryPairs.push({ label: headers[i], value: values[i] || "-" });
          }
        }
      }
    }

    const events = [];
    container.querySelectorAll(".difmeam table tr").forEach((row) => {
      const cells = row.querySelectorAll("td");
      if (cells.length >= 3) {
        events.push({
          date: normalizeText(cells[0].textContent),
          location: normalizeText(cells[1].textContent),
          status: normalizeText(cells[2].textContent)
        });
      }
    });

    return { displayCode, summaryPairs, events };
  }

  function parseFlytOrderData(response, fallbackCode, listItem) {
    if (!response || typeof response !== "object") {
      return { error: "未获取到订单数据。" };
    }
    if (response.success === false || response.result === false) {
      return { error: response.msg || response.message || "查询失败。" };
    }

    const orderData = response.data || response.datas || response;
    if (!orderData || typeof orderData !== "object") {
      return { error: response.msg || "未获取到订单数据。" };
    }

    const summaryPairs = [];
    const orderId =
      orderData.orderId ||
      orderData.orderNo ||
      orderData.orderParent?.orderId ||
      listItem?.orderId ||
      listItem?.orderNo ||
      fallbackCode ||
      "";

    [
      ["订单号", orderId],
      [
        "目的地",
        orderData.countryName ||
          orderData.orderParent?.countryName ||
          orderData.orderParent?.country ||
          listItem?.countryName
      ],
      [
        "邮递方式",
        orderData.postTypeName ||
          orderData.orderParent?.postTypeName ||
          orderData.orderParent?.ptName ||
          listItem?.ptName ||
          listItem?.postTypeName
      ],
      [
        "订单状态",
        orderData.orderStateName ||
          orderData.orderParent?.orderStateName ||
          orderData.orderParent?.osName ||
          listItem?.osName
      ],
      ["跟踪号", orderData.orderParent?.traceId || orderData.traceId || listItem?.traceId],
      [
        "尾程跟踪号",
        orderData.orderParent?.channelTraceId ||
          orderData.channelTraceId ||
          listItem?.channelTraceId
      ]
    ].forEach(([label, value]) => {
      const text = normalizeText(value);
      if (text) {
        summaryPairs.push({ label, value: text });
      }
    });

    const eventsRaw = orderData.trackingInformations || orderData.trackings || [];
    const events = Array.isArray(eventsRaw)
      ? eventsRaw.map((item) => ({
          date: normalizeText(item.happenedTime || item.time || item.date || item.createTime || ""),
          location: normalizeText(item.location || item.place || ""),
          status: normalizeText(item.description || item.status || item.remark || "")
        }))
      : [];

    return { displayCode: orderId, summaryPairs, events };
  }

  function fetchTrackingUs(code) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "fetchTrackingUs", code }, (response) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
          return;
        }
        if (!response || !response.ok) {
          resolve({ ok: false, error: response?.error || "查询失败。" });
          return;
        }
        const parsed = parseTrackingHtml(response.html);
        if (parsed.error) {
          resolve({ ok: false, error: parsed.error });
          return;
        }
        resolve({ ok: true, data: parsed });
      });
    });
  }

  function fetchFlyt(code) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "fetchFlytOrder", code }, (response) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
          return;
        }
        if (!response || !response.ok) {
          resolve({ ok: false, error: response?.error || "查询失败。" });
          return;
        }
        const parsed = parseFlytOrderData(response.data, code, response.listItem);
        if (parsed.error) {
          resolve({ ok: false, error: parsed.error });
          return;
        }
        resolve({ ok: true, data: parsed });
      });
    });
  }

  function hasMeaningfulData(data) {
    if (!data || typeof data !== "object") {
      return false;
    }
    const summaryOk =
      Array.isArray(data.summaryPairs) &&
      data.summaryPairs.some((item) => normalizeText(item?.value));
    const eventOk =
      Array.isArray(data.events) &&
      data.events.some((evt) => normalizeText(`${evt?.date || ""} ${evt?.status || ""}`));
    return summaryOk || eventOk;
  }

  function scorePortalData(data) {
    if (!data || typeof data !== "object") {
      return 0;
    }
    const events = Array.isArray(data.events) ? data.events : [];
    if (events.some((evt) => normalizeText(`${evt?.date || ""} ${evt?.status || ""}`))) {
      return 3;
    }
    const pairs = Array.isArray(data.summaryPairs) ? data.summaryPairs : [];
    const hasTrackingLike = pairs.some((item) => /跟踪|尾程|渠道转单号|目的地|状态/i.test(item?.label || "") && normalizeText(item?.value));
    if (hasTrackingLike) {
      return 2;
    }
    const hasOnlyReference = pairs.some((item) => /参考号|订单号/i.test(item?.label || "") && normalizeText(item?.value));
    if (hasOnlyReference) {
      return 1;
    }
    return 0;
  }

  function getSourceLabel(sourceKey) {
    if (custom) return "自定义 HTTPS 网关";
    return sourceKey === "us" ? "君羽航" : sourceKey === "flyt" ? "FlytCloud" : "物流商未确认";
  }

  async function fetchBySource(code, sourceKey) {
    if (custom) {
      try {
        return await chrome.runtime.sendMessage({ type: "customQuery", code });
      } catch {
        return {ok: false, error: "自定义网关不可用，请重新加载扩展。"};
      }
    }
    if (sourceKey === "us") return fetchTrackingUs(code);
    if (sourceKey === "flyt") return fetchFlyt(code);
    return {ok: false, error: "未明确识别物流商，未发送单号。"};
  }

  function parseDateLike(value) {
    const text = normalizeText(value);
    if (!text) {
      return null;
    }
    const parsed = Date.parse(text);
    return Number.isNaN(parsed) ? null : new Date(parsed);
  }

  function daysSince(value) {
    const date = parseDateLike(value);
    if (!date) {
      return null;
    }
    const diff = Date.now() - date.getTime();
    if (diff < 0) {
      return 0;
    }
    return Math.floor(diff / (24 * 60 * 60 * 1000));
  }

  function getSummaryValue(data, labels) {
    const pair = (data.summaryPairs || []).find((item) => labels.includes(item.label));
    return pair ? pair.value : "";
  }

  function findSummaryValueFromText(text, labels) {
    const normalized = normalizeText(text);
    if (!normalized) {
      return "";
    }
    for (const label of labels) {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(`${escaped}[：:]?\\s*([^|]+?)($|订单号|包裹号|物流商单号|Warehouse|SKUID|Variants|预估运费|待打单|Y2订单|允许打印面单)`, "i");
      const match = normalized.match(regex);
      if (match && match[1]) {
        return normalizeText(match[1]);
      }
    }
    return "";
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderKeyValueRows(container, rows) {
    container.innerHTML = rows
      .map(
        (row) => `
          <div class="lus-summary-row ${escapeHtml(row.rowClass || "")}">
            <div class="lus-summary-key">${dual(row.label)}</div>
            <div class="lus-summary-val">${dual(row.value || "-", row.en || translate(row.value || "-"))}</div>
          </div>
        `
      )
      .join("");
  }

  function renderSummaryCards(container, rows) {
    container.innerHTML = `<div class="lus-summary-grid">${rows
      .map(
        (row) => `
          <div class="lus-summary-item ${escapeHtml(row.rowClass || "")} ${row.wide ? "is-wide" : ""}">
            <div class="lus-summary-key">${dual(row.label)}</div>
            <div class="lus-summary-val">${dual(row.value || "-", row.en || translate(row.value || "-"))}</div>
          </div>
        `
      )
      .join("")}</div>`;
  }

  function getSummaryRowClass(label) {
    if (["订单号", "包裹号", "尾程承运物流单号", "物流商内部单号"].includes(label)) {
      return "is-primary";
    }
    if (["当前状态", "异常环节", "物流门户结果"].includes(label)) {
      return "is-status";
    }
    if (["真实原因"].includes(label)) {
      return "is-alert";
    }
    if (["下一步动作"].includes(label)) {
      return "is-action";
    }
    return "";
  }

  function getLatestEvent(events) {
    const list = Array.isArray(events) ? events.filter((item) => normalizeText(`${item?.date || ""}${item?.status || ""}`)) : [];
    if (!list.length) {
      return null;
    }
    const dated = list
      .map((item) => ({ item, parsed: parseDateLike(item.date) }))
      .filter((entry) => entry.parsed instanceof Date);
    if (dated.length) {
      dated.sort((left, right) => right.parsed.getTime() - left.parsed.getTime());
      return dated[0].item;
    }
    return list[0];
  }

  function getPreciseOrderText(orderCode, rootDoc = document) {
    if (!orderCode) {
      return "";
    }
    const rows = rootDoc.querySelectorAll("tr, .el-table__row, .el-card, .list_item");
    for (const row of rows) {
      if (!(row instanceof HTMLElement)) {
        continue;
      }
      const text = normalizeText(row.innerText || row.textContent || "");
      if (text && text.includes(orderCode)) {
        return text;
      }
    }
    return "";
  }

  function extractOrderContext(record, orderCode, rootDoc = document) {
    const text = normalizeText(getPreciseOrderText(orderCode, rootDoc) || record?.text || rootDoc.body?.innerText || "");
    const sourceHint = record?.sourceHint || inferSourceFromText(text);
    const logisticsProviderCode = (text.match(/物流商单号[：:]\s*([A-Z0-9-]+)/i) || [])[1] || "";
    const trackingNumber = (text.match(/「([A-Z0-9-]{8,})」/) || [])[1] || "";
    const pkCode = (text.match(/\bPK[A-Z0-9-]+\b/i) || [])[0] || "";
    const countryTextMatch = text.match(/(美国|秘鲁|哥伦比亚|智利|墨西哥|巴西|厄瓜多尔|阿根廷)/i);
    const orderStatus =
      findSummaryValueFromText(text, ["订单状态", "状态"]) ||
      (text.match(/(待打单（有货）|待打单|待发货|审核|备货|已发货|未签收|已签收)/) || [])[0] ||
      "";
    const warehouse = findSummaryValueFromText(text, ["Warehouse", "仓库"]);
    const remainingShipTime = (text.match(/剩余发货[：:]\s*([^|]+)/i) || [])[1] || "";
    const allowPrintTime = (text.match(/允许打印面单[：:]\s*([^|]+)/i) || [])[1] || "";
    const channelName = (text.match(/(君羽航[^「\n]+|Flyt[^「\n]+|菲特[^「\n]+)/i) || [])[1] || "";
    const portalLabel = getSourceLabel(sourceHint.key);
    const countrySite = countryTextMatch?.[1] || "待确认";
    return {
      orderCode: upper(orderCode || record?.orderCode || ""),
      packageCode: upper(record?.packageCode || ""),
      pkCode: upper(pkCode),
      sourceKey: sourceHint.key,
      sourceLabel: sourceHint.label,
      portalLabel,
      countrySite,
      orderStatus: normalizeText(orderStatus),
      warehouse: normalizeText(warehouse),
      isY2: /\bY2\b|Y2预售|Y2订单/i.test(text),
      remainingShipTime: normalizeText(remainingShipTime),
      allowPrintTime: normalizeText(allowPrintTime),
      logisticsProviderCode: upper(logisticsProviderCode),
      trackingNumber: upper(trackingNumber),
      agentProviderName: normalizeText(channelName),
      orderTimestamps: {
        下单: (text.match(/下单[：:]\s*([0-9-]{10}\s+[0-9:]{5})/) || [])[1] || "",
        付款: (text.match(/付款[：:]\s*([0-9-]{10}\s+[0-9:]{5})/) || [])[1] || "",
        审核: (text.match(/审核[：:]\s*([0-9-]{10}\s+[0-9:]{5})/) || [])[1] || "",
        申请: (text.match(/申请[：:]\s*([0-9-]{10}\s+[0-9:]{5})/) || [])[1] || "",
        提交: (text.match(/提交[：:]\s*([0-9-]{10}\s+[0-9:]{5})/) || [])[1] || "",
        签收: (text.match(/签收[：:]\s*([0-9-]{10}\s+[0-9:]{5})/) || [])[1] || ""
      },
      rawText: text
    };
  }

  function buildContextFromApiItem(item, query) {
    const sourceKey = inferSourceFromText(item?.agentProviderName || "").key;
    const sourceHint = { key: sourceKey, label: getSourceLabel(sourceKey) };
    return {
      orderCode: upper(item?.orderId || (isOrderCode(query) ? query : "")),
      packageCode: upper(item?.packageNumber || (isPackageCode(query) ? query : "")),
      pkCode: upper(item?.packageLabel || ""),
      sourceKey,
      sourceLabel: sourceHint.label,
      portalLabel: getSourceLabel(sourceKey),
      countrySite: normalizeText(item?.buyerCountry || "待确认"),
      orderStatus: mapApiOrderState(item?.orderState),
      warehouse: normalizeText(item?.storageName || item?.storageId || ""),
      isY2: /\bY2\b|Y2预售|Y2订单/i.test(`${item?.agentProviderName || ""} ${item?.packageType || ""}`),
      remainingShipTime: normalizeText(item?.remainSendTimeText || item?.remainingShipTime || (item?.orderTimeoutTime ? `截止 ${formatDateTime(item.orderTimeoutTime)}` : "")),
      allowPrintTime: normalizeText(item?.allowPrintTimeText || item?.allowPrintTime || item?.printTime || ""),
      logisticsProviderCode: upper(item?.forwardOrderId || item?.agentOrderId || ""),
      trackingNumber: upper(item?.trackingNumber || item?.agentTrackNum || ""),
      agentProviderName: normalizeText(item?.agentProviderName || ""),
      orderTimestamps: {
        下单: item?.orderCreateTime,
        付款: item?.paidTime || item?.orderPayTime,
        审核: item?.approvedTime,
        申请: item?.applyTrackNumTime || item?.processedTime,
        分拣: item?.distributeTime,
        交仓: item?.handleCommitTime || item?.outStockTime,
        提交: item?.commitPlatformTime,
        头程提交: item?.commitYcTime,
        交运: item?.shippedTime,
        允许打印面单: item?.allowPrintTime,
        签收: item?.signedTime || item?.deliveredTime
      },
      rawApiItem: item,
      rawText: normalizeText(JSON.stringify(item || {}))
    };
  }

  function formatDateTime(value) {
    if (!value) {
      return "";
    }
    if (typeof value === "string" && /\d{4}-\d{2}-\d{2}/.test(value)) {
      return normalizeText(value);
    }
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
      return normalizeText(value);
    }
    const normalizedNumeric = numeric > 0 && numeric < 100000000000 ? numeric * 1000 : numeric;
    const date = value instanceof Date ? value : new Date(normalizedNumeric);
    if (Number.isNaN(date.getTime())) {
      return normalizeText(value);
    }
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const hour = String(date.getHours()).padStart(2, "0");
    const minute = String(date.getMinutes()).padStart(2, "0");
    return `${year}-${month}-${day} ${hour}:${minute}`;
  }

  function normalizeLocationZh(location) {
    const raw = normalizeText(location);
    if (!raw) {
      return "";
    }
    const replacements = [
      [/United States|USA/gi, "美国"],
      [/Peru/gi, "秘鲁"],
      [/Colombia/gi, "哥伦比亚"],
      [/Mexico/gi, "墨西哥"],
      [/Chile/gi, "智利"],
      [/Brazil/gi, "巴西"],
      [/Argentina/gi, "阿根廷"],
      [/Ecuador/gi, "厄瓜多尔"],
      [/Chicago/gi, "芝加哥"],
      [/Lima/gi, "利马"],
      [/Bogota/gi, "波哥大"],
      [/Santiago/gi, "圣地亚哥"],
      [/Miami/gi, "迈阿密"],
      [/Los Angeles/gi, "洛杉矶"],
      [/New York/gi, "纽约"],
      [/Regional Origin Facility/gi, "区域始发处理中心"],
      [/Regional Destination Facility/gi, "区域目的处理中心"],
      [/Sorting Center/gi, "分拣中心"],
      [/Distribution Center/gi, "配送中心"],
      [/Processing Center/gi, "处理中心"],
      [/Transit Hub/gi, "中转中心"],
      [/Warehouse/gi, "仓库"],
      [/Airport/gi, "机场"],
      [/Post Office/gi, "邮局"],
      [/Customs/gi, "海关"],
      [/Facility/gi, "处理中心"],
      [/Destination/gi, "目的地"],
      [/Origin/gi, "始发地"],
      [/USPS/gi, "USPS"]
    ];
    return replacements.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), raw);
  }

  function translateByPhraseMap(text, replacements) {
    return replacements.reduce((current, [pattern, replacement]) => current.replace(pattern, replacement), text);
  }

  const uncertain = /未|待|失败|拒收|退回|撤销|无法|异常|取消|否认|疑似|\b(not|never|undelivered|failed|unsuccessful|pending|returned|expected|attempted|unable|to be|will be|couldn.t|wasn.t)\b/i;
  const delivered = /已签收|已妥投|已送达|^签收$|^妥投$|\bdelivered\b|\bdelivery complete\b/i;

  function translateTrackStatus(status, location) {
    const rawStatus = normalizeText(status);
    const rawLocation = normalizeText(location);
    const text = `${rawStatus} ${rawLocation}`.trim();
    if (!text) {
      return { textZh: "", locationZh: "", textRaw: rawStatus, locationRaw: rawLocation };
    }

    const exactRules = [
      [/Arrived at USPS Regional Origin Facility/i, "已到达 USPS 区域处理中心"],
      [/Arrived at USPS Regional Destination Facility/i, "已到达 USPS 区域目的处理中心"],
      [/Departed USPS Regional Facility/i, "已离开 USPS 区域处理中心"],
      [/Accepted at USPS Origin Facility/i, "USPS 已接收包裹"],
      [/Your item customs clearance completed/i, "包裹已完成清关"],
      [/Customs clearance completed/i, "清关已完成"],
      [/Customs clearance in progress/i, "清关处理中"],
      [/Arrived at the overseas warehouse in (.+)/i, "已到达$1海外仓"],
      [/Arrived at overseas warehouse/i, "已到达海外仓"],
      [/Out for Delivery/i, "尾程派送中"],

      [/Shipping Label Created|Label Created/i, "尾程面单已创建"],
      [/Departed Shipping Partner Facility/i, "已离开合作承运商处理中心"],
      [/Arrived Shipping Partner Facility/i, "已到达合作承运商处理中心"],
      [/Handed over to airline|Flight departure|航班起飞/i, "航班已起飞"],
      [/Arrived at destination airport/i, "已到达目的地机场"],
      [/Inbound in sorting center/i, "已进入分拣中心"],
      [/Tendered to delivery service provider/i, "已交给尾程服务商"],
      [/Handed over to delivery service provider/i, "已交给尾程服务商"],
      [/Arrived at post office/i, "已到达邮局"],
      [/Available for pickup/i, "包裹可自取"],
      [/In transit/i, "运输中"],
      [/Arrived at facility/i, "已到达处理中心"],
      [/Departed facility/i, "已离开处理中心"],
      [/Processed through facility/i, "已在处理中心完成分拣"],
      [/Shipment information received/i, "已收到物流信息"],
      [/Package received/i, "包裹已揽收"],
      [/On route/i, "运输途中"],
      [/Hub/i, "中转中心"],
      [/Warehouse/i, "仓库"]
    ];
    const phraseRules = [
      [/Arrived at/gi, "已到达"],
      [/Departed/gi, "已离开"],
      [/Accepted/gi, "已接收"],
      [/Processed through/gi, "已完成处理"],
      [/In transit|Transit/gi, "运输中"],
      [/Out for delivery/gi, "派送中"],

      [/Label created/gi, "面单已创建"],
      [/Shipment information received/gi, "已收到物流信息"],
      [/Package received/gi, "包裹已揽收"],
      [/Customs clearance completed/gi, "清关已完成"],
      [/Customs clearance in progress/gi, "清关处理中"],
      [/Handed over to/gi, "已交给"],
      [/Tendered to/gi, "已转交给"],
      [/Available for pickup/gi, "可自取"],
      [/Regional Origin Facility/gi, "区域始发处理中心"],
      [/Regional Destination Facility/gi, "区域目的处理中心"],
      [/Regional Facility/gi, "区域处理中心"],
      [/Origin Facility/gi, "始发处理中心"],
      [/Destination Facility/gi, "目的处理中心"],
      [/Sorting Center/gi, "分拣中心"],
      [/Distribution Center/gi, "配送中心"],
      [/Processing Center/gi, "处理中心"],
      [/Transit Hub/gi, "中转中心"],
      [/Shipping Partner/gi, "合作承运商"],
      [/Delivery Service Provider/gi, "尾程服务商"],
      [/Overseas Warehouse/gi, "海外仓"],
      [/Warehouse/gi, "仓库"],
      [/Airport/gi, "机场"],
      [/Post Office/gi, "邮局"],
      [/Facility/gi, "处理中心"],
      [/Customs/gi, "海关"]
    ];

    let textZh = rawStatus;
    if (delivered.test(rawStatus) && !uncertain.test(rawStatus) && !/[一-龥]/.test(rawStatus)) {
      textZh = "包裹已妥投";
    }
    for (const [pattern, replacement] of exactRules) {
      if (pattern.test(rawStatus)) {
        textZh = rawStatus.replace(pattern, replacement);
        break;
      }
    }
    if (textZh === rawStatus && !/[\u4e00-\u9fa5]/.test(rawStatus)) {
      textZh = translateByPhraseMap(rawStatus, phraseRules);
      textZh = normalizeLocationZh(textZh);
    }
    if (textZh === rawStatus && /包裹|航班|清关|签收|妥投|交仓|海外仓|邮局/.test(rawStatus)) {
      textZh = rawStatus;
    }
    if (textZh === rawStatus && !/[\u4e00-\u9fa5]/.test(rawStatus)) {
      textZh = `物流状态：${rawStatus}`;
    }

    return {
      textZh: normalizeText(textZh),
      locationZh: normalizeLocationZh(rawLocation),
      textRaw: rawStatus,
      locationRaw: rawLocation
    };
  }

  function pushTimelineEvent(items, event) {
    if (!event || !event.timeText) {
      return;
    }
    items.push(event);
  }

  function buildTimeline(context, portalResult) {
    const timeline = [];
    const timestamps = context.orderTimestamps || {};
    Object.entries(timestamps).forEach(([stage, value]) => {
      const timeText = formatDateTime(value);
      if (!timeText) {
        return;
      }
      pushTimelineEvent(timeline, {
        source: "order",
        kind: "order",
        stage,
        timeText,
        timeValue: parseDateLike(timeText)?.getTime() || 0,
        textZh: stage,
        textRaw: stage,
        locationZh: "",
        locationRaw: ""
      });
    });

    if (context.allowPrintTime) {
      const timeText = formatDateTime(context.allowPrintTime);
      if (timeText) {
        pushTimelineEvent(timeline, {
          source: "order",
          kind: "order",
          stage: "允许打印面单",
          timeText,
          timeValue: parseDateLike(timeText)?.getTime() || 0,
          textZh: "允许打印面单",
          textRaw: "允许打印面单",
          locationZh: "",
          locationRaw: ""
        });
      }
    }

    const logisticsEvents = portalResult?.ok ? portalResult.data?.events || [] : [];
    logisticsEvents.forEach((eventItem) => {
      const translated = translateTrackStatus(eventItem.status, eventItem.location);
      const timeText = formatDateTime(eventItem.date);
      pushTimelineEvent(timeline, {
        source: context.sourceKey,
        kind: "logistics",
        stage: translated.textZh || translated.textRaw || "物流轨迹",
        timeText,
        timeValue: parseDateLike(timeText)?.getTime() || 0,
        textZh: translated.textZh || translated.textRaw || "物流轨迹",
        textRaw: translated.textRaw || "",
        locationZh: translated.locationZh,
        locationRaw: translated.locationRaw
      });
    });

    timeline.sort((left, right) => {
      if (left.timeValue && right.timeValue) {
        return left.timeValue - right.timeValue;
      }
      return String(left.timeText).localeCompare(String(right.timeText));
    });

    return timeline.slice(0, TIMELINE_LIMIT);
  }

  function isKeyTimelineEvent(item) {
    const text = `${item?.textZh || ""} ${item?.stage || ""}`;
    return /签收|妥投|清关|交仓|交运|派送|起飞|海外仓|邮局|分拣|已接收/.test(text);
  }

  function buildInvestigationKeywords(context) {
    const items = [];
    const pushKeyword = (label, value) => {
      const normalized = upper(value);
      if (!normalized || items.some((item) => item.value === normalized)) {
        return;
      }
      items.push({ label, value: normalized });
    };

    pushKeyword("真实物流订单号", context.logisticsProviderCode);
    pushKeyword("真实物流号/运单号", context.trackingNumber);
    pushKeyword("订单号", context.orderCode);
    pushKeyword("XM包裹号", context.packageCode);
    pushKeyword("PK包裹号", context.pkCode);
    return items;
  }

  async function queryPortalBySource(sourceKey, keywords) {
    const attempts = [];
    const sources = [custom ? "custom" : sourceKey];
    let bestMatch = null;
    for (const currentSource of sources) {
      for (const keyword of keywords) {
        const result = await fetchBySource(keyword.value, currentSource);
        attempts.push({ ...keyword, sourceKey: currentSource, result });
        if (result.ok && hasMeaningfulData(result.data)) {
          const score = scorePortalData(result.data);
          if (!bestMatch || score > bestMatch.score) {
            bestMatch = { score, sourceKey: currentSource, keyword, data: result.data, attempts: [...attempts] };
          }
          if (score >= 3) {
            return { ok: true, sourceKey: currentSource, keyword, data: result.data, attempts };
          }
          continue;
        }
      }
    }
    if (bestMatch && bestMatch.score >= 2) {
      return {
        ok: true,
        sourceKey: bestMatch.sourceKey,
        keyword: bestMatch.keyword,
        data: bestMatch.data,
        attempts
      };
    }
    const lastFailure = attempts.find((item) => !item.result.ok)?.result?.error || "未命中查询结果。";
    return {
      ok: false,
      sourceKey,
      keyword: attempts[0] || null,
      error: normalizeErrorMessage(lastFailure),
      attempts
    };
  }

  function classifyInvestigation(context, portalResult) {
    const latestEvent = portalResult.ok ? getLatestEvent(portalResult.data.events || []) : null;
    const latestText = normalizeText(`${latestEvent?.status || ""} ${latestEvent?.location || ""}`);
    const latestDays = daysSince(latestEvent?.date || "");
    const waitShipping = /待打单|待发货|审核|备货/.test(context.orderStatus);
    const y2WindowOpen = context.isY2 && /待打单（有货）|待打单|审核|备货/.test(context.orderStatus);
    const blocked = uncertain.test(context.orderStatus || "") || uncertain.test(latestEvent?.status || "");
    const deliveredByOrder = !blocked && delivered.test(context.orderStatus || "");
    const deliveredByTrack = !blocked && delivered.test(latestEvent?.status || "");
    const latestTranslated = latestEvent ? translateTrackStatus(latestEvent.status, latestEvent.location) : null;
    const logisticsTitle = portalResult.ok
      ? latestEvent
        ? `${latestEvent.date || "-"} ${latestTranslated?.textZh || latestEvent.status || "-"}`.trim()
        : getSummaryValue(portalResult.data, ["订单状态", "最新状态", "状态"]) || "已命中物流门户，但暂无轨迹"
      : portalResult.error;

    if (deliveredByOrder || deliveredByTrack) {
      return {
        level: "ok",
        title: "已签收",
        status: deliveredByOrder ? context.orderStatus : "已妥投",
        stage: "尾程妥投",
        reason: "订单状态或物流轨迹已显示签收/妥投，如收件人反馈未收到，请核对签收凭证。",
        nextAction: "如有争议，联系承运商核验。",
        portalResult: logisticsTitle
      };
    }

    if (!portalResult.ok) {
      if (custom || /已关闭|未明确识别/.test(portalResult.error)) {
        return {level: "warn", title: "轨迹待核实", status: context.orderStatus || "未确认",
          stage: "查询入口", reason: portalResult.error, nextAction: "核对物流商、授权或网关响应。", portalResult: logisticsTitle};
      }
      if (/渠道\/仓库不一致/.test(portalResult.error)) {
        return {
          level: "danger",
          title: "配置问题",
          status: "待修正配置",
          stage: "渠道配置",
          reason: "物流门户返回渠道/仓库不一致，属于配置问题。",
          nextAction: "核对店小秘仓库、物流渠道与物流商后台配置是否一致。",
          portalResult: logisticsTitle
        };
      }
      if (/平台面单暂未生成/.test(portalResult.error)) {
        return {
          level: "warn",
          title: "面单生成问题",
          status: "待生成面单",
          stage: "面单环节",
          reason: "平台面单尚未生成，当前无法继续推进物流查询。",
          nextAction: "回到平台确认面单生成状态，生成后重新发货并补查轨迹。",
          portalResult: logisticsTitle
        };
      }
      if (/申请运单号失败/.test(portalResult.error)) {
        return {
          level: "warn",
          title: "运单申请问题",
          status: "待申请运单",
          stage: "运单申请",
          reason: "物流商返回申请运单号失败，当前未形成有效物流单。",
          nextAction: "到物流渠道或 ERP 重新申请运单号，并核对渠道权限和余额。",
          portalResult: logisticsTitle
        };
      }
      if (/未登录|会话失效/.test(portalResult.error)) {
        return {
          level: "warn",
          title: "登录态失效",
          status: "待人工补查",
          stage: "物流门户查询",
          reason: "非公开物流门户需要已登录会话，当前浏览器登录态失效。",
          nextAction: "先登录对应物流门户，再重新执行本次排查。",
          portalResult: logisticsTitle
        };
      }
      if (y2WindowOpen) {
        return {
          level: "ok",
          title: "Y2时效内待交运",
          status: context.orderStatus || "待打单（有货）",
          stage: "仓内发货",
          reason: `该单识别为 Y2 长时效订单，当前处于“${context.orderStatus || "待打单（有货）"}”阶段，按你的业务口径这通常表示仓库已分拣/待打单，仍可能在平台允许的发货周期内。${context.remainingShipTime ? `当前剩余发货时长：${context.remainingShipTime}。` : ""}`,
          nextAction: context.allowPrintTime
            ? `继续关注允许打印面单时间（${context.allowPrintTime}）和剩余发货时长，暂不直接判为物流商异常。`
            : "继续观察剩余发货时效，暂不直接判为未交运或物流商异常。",
          portalResult: logisticsTitle
        };
      }
      if (waitShipping) {
        return {
          level: "warn",
          title: "仓内未交运",
          status: context.orderStatus || "待发货",
          stage: "仓内发货",
          reason: "店小秘订单仍停留在待打单/待发货阶段，物流门户也未命中有效轨迹，更接近尚未完成交运。",
          nextAction: "优先确认仓库是否已打包、是否已打印面单、是否已实际交给物流商。",
          portalResult: logisticsTitle
        };
      }
      return {
        level: "warn",
        title: "底账缺失或未交运",
        status: "待核对底账",
        stage: "交运/回填",
        reason: "未在物流门户命中有效记录，且当前不足以直接判定为物流商异常，应先排查底账、交运和历史记录。",
        nextAction: "核对平台发货、店小秘回填和物流商后台记录是否存在同一单据。",
        portalResult: logisticsTitle
      };
    }

    if (!latestEvent && y2WindowOpen) {
      return {
        level: "ok",
        title: "Y2时效内待交运",
        status: context.orderStatus || "待打单（有货）",
        stage: "仓内发货",
        reason: `物流门户已命中但暂无有效轨迹，且该单为 Y2 长时效订单，当前“${context.orderStatus || "待打单（有货）"}”不直接代表异常，应优先结合平台剩余发货时长继续观察。${context.remainingShipTime ? `当前剩余发货时长：${context.remainingShipTime}。` : ""}`,
        nextAction: "继续观察发货窗口；只有超过平台时效仍无交运或轨迹时，再升级为异常排查。",
        portalResult: logisticsTitle
      };
    }

    if (!latestEvent && waitShipping) {
      return {
        level: "warn",
        title: "仓内未交运",
        status: context.orderStatus || "待发货",
        stage: "仓内发货",
        reason: "物流门户已命中但暂无有效轨迹，同时店小秘状态仍偏前置，优先判断为仓内未完成交运或刚交运未上网。",
        nextAction: "确认是否已实际交运，如已交运则催物流商尽快上网。",
        portalResult: logisticsTitle
      };
    }

    if (!latestEvent) {
      return {
        level: "warn",
        title: "回填或映射问题",
        status: "待核对回填",
        stage: "回填映射",
        reason: "物流门户已命中订单，但未返回有效轨迹，可能是字段回填、映射或刚交运未上网。",
        nextAction: "核对真实物流号、店小秘回填字段和物流渠道映射关系。",
        portalResult: logisticsTitle
      };
    }

    if (/异常|失败|退回|拒收|丢失|问题件|扣关|海关/.test(latestText)) {
      return {
        level: "danger",
        title: "真正物流在途异常",
        status: "异常件",
        stage: "物流在途",
        reason: "真实物流轨迹已经存在，且最近一条轨迹出现异常、海关或问题件关键词。",
        nextAction: "立即联系对应物流商核查异常节点，并同步评估是否需要补发或客服介入。",
        portalResult: logisticsTitle
      };
    }

    if (/仓|中转|揽收|交接/.test(latestText) && latestDays !== null && latestDays >= 5) {
      return {
        level: "warn",
        title: "真正物流在途异常",
        status: "中转停滞",
        stage: "物流在途",
        reason: `真实物流轨迹已存在，但最近轨迹在仓库或交接节点停留 ${latestDays} 天。`,
        nextAction: "联系物流商确认中转仓或交接异常，并核实后续扫描计划。",
        portalResult: logisticsTitle
      };
    }

    if (/派送|投递|出库|运输|航班|干线/.test(latestText) && latestDays !== null && latestDays >= 7) {
      return {
        level: "warn",
        title: "真正物流在途异常",
        status: "运输停滞",
        stage: "物流在途",
        reason: `真实物流轨迹已存在，但最近运输节点 ${latestDays} 天未推进。`,
        nextAction: "联系物流商确认运输停滞原因，并跟进新的转运或派送计划。",
        portalResult: logisticsTitle
      };
    }

    return {
      level: "ok",
      title: "物流状态正常",
      status: latestEvent.status || "在途",
      stage: "物流在途",
      reason: "已在正确物流门户命中真实轨迹，当前未发现明显异常。",
      nextAction: "继续观察后续轨迹更新，如超出时效再升级排查。",
      portalResult: logisticsTitle
    };
  }

  function renderDiagnosis(container, report) {
    container.innerHTML = `
      <div class="lus-diagnosis-row">
        <div class="lus-diagnosis-key">${dual(`诊断级别`, `Finding`)}</div>
        <div class="lus-diagnosis-val"><span class="lus-badge ${escapeHtml(report.level)}">${dual(report.title)}</span></div>
      </div>
      <div class="lus-diagnosis-row">
        <div class="lus-diagnosis-key">${dual(`异常环节`, `Stage`)}</div>
        <div class="lus-diagnosis-val">${dual(report.stage)}</div>
      </div>
      <div class="lus-diagnosis-row">
        <div class="lus-diagnosis-key">${dual(`当前状态`, `Status`)}</div>
        <div class="lus-diagnosis-val">${dual(report.status)}</div>
      </div>
      <div class="lus-tip">${dual(report.reason)}</div>
    `;
  }

  function renderTimeline(container, timeline) {
    if (!Array.isArray(timeline) || !timeline.length) {
      container.innerHTML = `<div class="lus-error">${dual(`暂无可展示时间线。`, `No events available.`)}</div>`;
      return;
    }
    const renderItems = (items) =>
      items
        .map(
          (item) => `
            <div class="lus-event ${isKeyTimelineEvent(item) ? "is-key" : ""}">
              <div class="lus-event-date">${escapeHtml(item.timeText || "-")}</div>
              ${item.locationZh ? `<div class="lus-event-loc">${dual(item.locationZh, item.locationRaw || item.locationZh)}</div>` : ""}
              <div>${dual(item.textZh || item.stage || "-", translate(item.textRaw || item.textZh || item.stage || "-"))}</div>
              ${item.textRaw && item.textRaw !== item.textZh ? `<details class="lus-raw"><summary>${dual(`查看原文`, `Original`)}</summary><div class="lus-raw-line">${escapeHtml(item.textRaw)}</div>${item.locationRaw ? `<div class="lus-raw-line">${escapeHtml(item.locationRaw)}</div>` : ""}</details>` : ""}
            </div>
          `
        )
        .join("");

    const orderEvents = timeline.filter((item) => item.kind === "order");
    const logisticsEvents = timeline.filter((item) => item.kind === "logistics");

    container.innerHTML = `
      ${orderEvents.length ? `<div class="lus-group"><div class="lus-group-title">${dual(`订单节点`, `Order events`)}</div>${renderItems(orderEvents)}</div>` : ""}
      ${logisticsEvents.length ? `<div class="lus-group"><div class="lus-group-title">${dual(`物流节点`, `Carrier scans`)}</div>${renderItems(logisticsEvents)}</div>` : ""}
    `;
  }

  function renderInvestigation(panel, report) {
    panel.querySelector("#lus-order-code").innerHTML = dual(report.orderCode || "-");
    panel.querySelector("#lus-source-tip").innerHTML = dual(`已选择入口：${report.portalLabel}`, `Service: ${translate(report.portalLabel)}`);
    const latest = getLatestEvent(report.events || []);
    const carrierText = latest ? [latest.date, translate(latest.status)].filter(Boolean).join(" ") : "";
    const summaryRows = [
      { label: "订单号", value: report.orderCode },
      { label: "包裹号", value: report.packageCode || "-" },
      { label: "尾程承运物流单号", value: report.tailTrackingCode || "-" },
      { label: "物流商内部单号", value: report.providerOrderCode || "-" },
      { label: "当前状态", value: report.status, wide: true },
      { label: "异常环节", value: report.stage },
      { label: "物流门户结果", value: report.portalResultText, en: carrierText, wide: true },
      { label: "国家/站点", value: report.countrySite },
      { label: "订单类型", value: report.orderType || "普通订单" },
      { label: "选择的查询入口", value: report.portalLabel },
      { label: "使用的查询关键词", value: report.queryKeywordText, wide: true },
      { label: "真实原因", value: report.reason, wide: true },
      { label: "下一步动作", value: report.nextAction, wide: true }
    ].map((row) => ({ ...row, rowClass: getSummaryRowClass(row.label) }));
    renderSummaryCards(panel.querySelector("#lus-summary"), summaryRows);
    renderDiagnosis(panel.querySelector("#lus-diagnosis"), report);
    renderTimeline(panel.querySelector("#lus-events"), report.timeline || []);
  }

  function findRecordByOrderCode(orderCode, index = pageIndex) {
    const direct = index.get(orderCode);
    if (direct?.orderCode === orderCode) {
      return direct;
    }
    for (const record of index.values()) {
      if (record?.orderCode === orderCode) {
        return record;
      }
    }
    return null;
  }

  function buildReport(context, portalResult, classification) {
    return {
      ...classification,
      orderCode: context.orderCode || "待确认",
      packageCode: context.packageCode || "-",
      tailTrackingCode: context.trackingNumber || "-",
      providerOrderCode: context.logisticsProviderCode || "-",
      countrySite: context.countrySite,
      orderType: context.isY2 ? "Y2长时效订单" : "普通订单",
      portalLabel: context.portalLabel,
      warehouse: context.warehouse || "",
      channelName: context.agentProviderName || "",
      allowPrintTime: formatDateTime(context.allowPrintTime) || context.allowPrintTime || "",
      remainingShipTime: context.remainingShipTime || "",
      queryKeywordText: portalResult.attempts?.length
        ? portalResult.attempts.map((item) => `${item.label}=${item.value}`).join(" -> ")
        : "未执行",
      portalResultText: classification.portalResult,
      timeline: buildTimeline(context, portalResult),
      events: portalResult.ok ? portalResult.data.events || [] : []
    };
  }

  function ensureAllOrdersFrame() {
    let frame = document.getElementById(IFRAME_ID);
    if (frame instanceof HTMLIFrameElement) {
      return frame;
    }
    frame = document.createElement("iframe");
    frame.id = IFRAME_ID;
    frame.src = ALL_ORDERS_URL;
    frame.style.width = "0";
    frame.style.height = "0";
    frame.style.border = "0";
    frame.style.position = "fixed";
    frame.style.right = "0";
    frame.style.bottom = "0";
    frame.style.opacity = "0";
    frame.style.pointerEvents = "none";
    document.body.appendChild(frame);
    return frame;
  }

  async function getAllOrdersDocument() {
    const frame = ensureAllOrdersFrame();
    const frameReady = await waitForCondition(() => {
      const frameDoc = frame.contentDocument;
      return Boolean(frameDoc && /\/web\/order\/all/.test(frame.contentWindow?.location?.pathname || "") && frameDoc.body);
    }, FRAME_LOAD_TIMEOUT_MS, 300);
    if (!frameReady) {
      throw new Error("后台全部订单页加载超时（15秒），请稍后重试。");
    }
    const frameDoc = frame.contentDocument;
    if (!frameDoc) {
      throw new Error("无法加载店小秘全部订单页，请稍后重试。");
    }
    const searchReady = await waitForCondition(
      () => Boolean(getNativeSearchInput(frameDoc) && getNativeSearchButton(frameDoc)),
      SEARCH_READY_TIMEOUT_MS,
      300
    );
    if (!searchReady) {
      throw new Error("店小秘搜索框加载超时（12秒），请稍后重试。");
    }
    return frameDoc;
  }

  async function loadLookupDocument(query) {
    const normalizedQuery = upper(query);
    let rootDoc = document;
    let index = pageIndex;

    if (isAllOrdersPage()) {
      clearPendingOrder();
      const searched = await runNativeAllOrdersSearch(normalizedQuery, document);
      if (!searched) {
        throw new Error("当前页面搜索超时（15秒），未找到对应订单结果。");
      }
      index = buildPageIndexFromDocument(document);
      pageIndex = index;
      return { rootDoc, index };
    }

    rootDoc = await getAllOrdersDocument();
    const searched = await runNativeAllOrdersSearch(normalizedQuery, rootDoc);
    if (!searched) {
      throw new Error("未能调起店小秘原生搜索，请稍后重试。");
    }
    index = buildPageIndexFromDocument(rootDoc);
    return { rootDoc, index };
  }

  async function investigateQuery(query) {
    const normalizedQuery = upper(query);
    const panel = ensurePanel();
    setPanelVisible(panel);
    setLoading(panel, normalizedQuery, "正在识别站点与查询入口...");

    if (!isSearchableCode(normalizedQuery)) {
      setError(panel, "请输入正确的 PO、XM 或尾程物流单号。");
      return;
    }

    let rootDoc = document;
    let index = pageIndex;
    let apiItem = null;
    if (isAllOrdersPage()) {
      panel.querySelector("#lus-summary").innerHTML = `<div class="lus-loading">${dual(`正在当前页面搜索 ${normalizedQuery}...`, `Searching this page for ${normalizedQuery}…`)}</div>`;
    } else {
      panel.querySelector("#lus-summary").innerHTML = `<div class="lus-loading">${dual(`正在后台加载“全部订单”页，并复用当前登录态搜索 ${normalizedQuery}...`, `Searching All Orders for ${normalizedQuery} in your current session…`)}</div>`;
      panel.querySelector("#lus-diagnosis").innerHTML = `<div class="lus-loading">${dual(`无需手动跳页，结果将直接回填到当前页面。`, `Results will appear here.`)}</div>`;
      panel.querySelector("#lus-events").innerHTML = `<div class="lus-loading">${dual(`后台页加载约 15 秒，搜索约 15 秒；超时会明确提示，不会一直卡住。`, `Allow about 15 seconds each for loading and search.`)}</div>`;
    }

    try {
      const apiResult = await searchPackageApi(normalizedQuery, document);
      apiItem = apiResult.first;
    } catch (_error) {
      apiItem = null;
    }

    if (apiItem || custom) {
      const context = buildContextFromApiItem(apiItem || {}, normalizedQuery);
      const keywords = custom ? [] : buildInvestigationKeywords(context);
      if (!keywords.some((item) => item.value === normalizedQuery)) {
        keywords.unshift({ label: getInputLabel(normalizedQuery), value: normalizedQuery });
      }
      const portalResult = await queryPortalBySource(context.sourceKey, keywords);
      const classification = classifyInvestigation(context, portalResult);
      renderInvestigation(panel, buildReport(context, portalResult, classification));
      return;
    }

    try {
      ({ rootDoc, index } = await loadLookupDocument(normalizedQuery));
    } catch (error) {
      if (!isAllOrdersPage()) {
        panel.querySelector("#lus-summary").innerHTML = `<div class="lus-loading">${dual(`后台搜索未成功，正在切换到“全部订单”页继续排查 ${normalizedQuery}...`, `Search failed. Opening All Orders to check ${normalizedQuery}…`)}</div>`;
        panel.querySelector("#lus-diagnosis").innerHTML = `<div class="lus-loading">${dual(`将改用页面主搜索链路，避免隐藏页搜索失效。`, `Retrying in the main search.`)}</div>`;
        panel.querySelector("#lus-events").innerHTML = `<div class="lus-loading">${dual(`跳转后请核对输入并点击排查。`, `After navigation, check the number and run the lookup again.`)}</div>`;
        redirectToAllOrders(normalizedQuery);
        return;
      }
      setError(panel, error.message || "无法加载全部订单页。");
      return;
    }

    const isOrderLookup = isOrderCode(normalizedQuery);
    const record = isOrderLookup ? findRecordByOrderCode(normalizedQuery, index) : index.get(normalizedQuery) || null;
    if (!record) {
      if (!isAllOrdersPage() && isOrderLookup) {
        panel.querySelector("#lus-summary").innerHTML = `<div class="lus-loading">${dual(`后台未命中 ${normalizedQuery}，正在切换到“全部订单”页继续查找...`, `No match for ${normalizedQuery}. Opening All Orders…`)}</div>`;
        panel.querySelector("#lus-diagnosis").innerHTML = `<div class="lus-loading">${dual(`将改用页面主搜索链路再次确认 PO 与 XM 对应关系。`, `Checking PO and XM in the main search.`)}</div>`;
        panel.querySelector("#lus-events").innerHTML = `<div class="lus-loading">${dual(`跳转后请核对输入并点击排查。`, `After navigation, check the number and run the lookup again.`)}</div>`;
        redirectToAllOrders(normalizedQuery);
        return;
      }
      renderInvestigation(panel, {
        level: "warn",
        title: "未找到订单",
        orderCode: isOrderLookup ? normalizedQuery : "待确认",
        countrySite: "待确认",
        orderType: "待确认",
        portalLabel: "未选择",
        queryKeywordText: "未执行",
        portalResultText: "店小秘未定位到该订单/包裹号。",
        stage: "订单定位",
        reason: "当前页面和隐藏查询页的原生搜索结果中，未找到该 PO 或 XM 对应记录。",
        nextAction: "请先确认输入值是否正确；若店小秘接口已无结果，再人工到全部订单页核对历史记录。",
        status: "待人工复核",
        events: []
      });
      return;
    }

    const linkedOrderCode = upper(record.orderCode || (isOrderLookup ? normalizedQuery : ""));
    const context = extractOrderContext(record, linkedOrderCode || normalizedQuery, rootDoc);
    if (!context.packageCode && isPackageCode(normalizedQuery)) {
      context.packageCode = normalizedQuery;
    }
    if (!context.orderCode && isOrderLookup) {
      context.orderCode = normalizedQuery;
    }
    const keywords = custom ? [] : buildInvestigationKeywords(context);
    if (!keywords.some((item) => item.value === normalizedQuery)) {
      keywords.unshift({ label: getInputLabel(normalizedQuery), value: normalizedQuery });
    }
    const portalResult = await queryPortalBySource(context.sourceKey, keywords);
    const classification = classifyInvestigation(context, portalResult);
    context.packageCode = context.packageCode || (isPackageCode(normalizedQuery) ? normalizedQuery : "");
    renderInvestigation(panel, buildReport(context, portalResult, classification));
  }

  function buildPageIndexFromDocument(rootDoc = document) {
    const map = new Map();
    const rows = rootDoc.querySelectorAll("tr");
    rows.forEach((row) => {
      if (!(row instanceof HTMLElement)) {
        return;
      }
      const text = normalizeText(row.innerText || row.textContent || "");
      if (!text) {
        return;
      }
      const packageMatch = text.match(PACKAGE_REGEX);
      const orderMatch = text.match(ORDER_REGEX);
      if (!packageMatch && !orderMatch) {
        return;
      }

      const packageCode = packageMatch ? upper(packageMatch[0]) : "";
      const orderCode = orderMatch ? upper(orderMatch[0]) : "";
      const sourceHint = inferSourceFromText(text);
      const record = {
        packageCode,
        orderCode,
        sourceHint,
        text
      };

      if (packageCode) {
        map.set(packageCode, record);
      }
      if (orderCode) {
        map.set(orderCode, record);
      }
    });

    const bodyText = normalizeText(rootDoc.body?.innerText || rootDoc.body?.textContent || "");
    const packageMatches = [...bodyText.matchAll(/XM\d{2}[A-Z]\d[A-Z]\d{6}/gi)];
    const orderMatches = [...bodyText.matchAll(/PO-\d{3}-\d{17}/gi)];

    packageMatches.forEach((match) => {
      const packageCode = upper(match[0]);
      if (map.has(packageCode) && map.get(packageCode).orderCode) {
        return;
      }
      const packageIndex = match.index || 0;
      let bestOrder = "";
      let bestDistance = Number.POSITIVE_INFINITY;

      orderMatches.forEach((orderMatch) => {
        const distance = Math.abs((orderMatch.index || 0) - packageIndex);
        if (distance < 420 && distance < bestDistance) {
          bestDistance = distance;
          bestOrder = upper(orderMatch[0]);
        }
      });

      const start = Math.max(0, packageIndex - 80);
      const end = Math.min(bodyText.length, packageIndex + 260);
      const context = bodyText.slice(start, end);
      const sourceHint = inferSourceFromText(context);
      const record = {
        packageCode,
        orderCode: bestOrder,
        sourceHint,
        text: context
      };
      map.set(packageCode, record);
      if (bestOrder && !map.has(bestOrder)) {
        map.set(bestOrder, record);
      }
    });

    orderMatches.forEach((match) => {
      const orderCode = upper(match[0]);
      if (map.has(orderCode) && map.get(orderCode).packageCode) {
        return;
      }
      const orderIndex = match.index || 0;
      let bestPackage = "";
      let bestDistance = Number.POSITIVE_INFINITY;

      packageMatches.forEach((packageMatch) => {
        const distance = Math.abs((packageMatch.index || 0) - orderIndex);
        if (distance < 420 && distance < bestDistance) {
          bestDistance = distance;
          bestPackage = upper(packageMatch[0]);
        }
      });

      const start = Math.max(0, orderIndex - 80);
      const end = Math.min(bodyText.length, orderIndex + 260);
      const context = bodyText.slice(start, end);
      const sourceHint = inferSourceFromText(context);
      const record = {
        packageCode: bestPackage,
        orderCode,
        sourceHint,
        text: context
      };
      map.set(orderCode, record);
      if (bestPackage && !map.has(bestPackage)) {
        map.set(bestPackage, record);
      }
    });

    return map;
  }

  function buildPageIndex() {
    pageIndex = buildPageIndexFromDocument(document);
  }

  function findAnchor() {
    const selectors = [
      ".pageTitle",
      ".list_title",
      ".common-content",
      ".el-tabs__header",
      ".el-table",
      "h1",
      "h2"
    ];
    for (const selector of selectors) {
      const node = document.querySelector(selector);
      if (node instanceof HTMLElement) {
        return node;
      }
    }
    return document.body.firstElementChild;
  }

  function getInlinePackageQuery(element) {
    const text = normalizeText(element.textContent);
    if (!text || text.length > 40 || !isPackageCode(text)) {
      return "";
    }
    if (element.children.length > 0) {
      return "";
    }
    return upper(text);
  }

  function clearInlineLookupButtons() {
    document.querySelectorAll(".lus-inline-track-btn").forEach((button) => button.remove());
    document.querySelectorAll("[data-lus-inline-bound='1']").forEach((element) => {
      delete element.dataset.lusInlineBound;
    });
  }

  function scheduleInlineLookupRefresh() {
    if (inlineRefreshTimer) {
      window.clearTimeout(inlineRefreshTimer);
    }
    inlineRefreshTimer = window.setTimeout(() => {
      inlineRefreshTimer = null;
      addInlineLookupButtons();
    }, INLINE_REFRESH_DELAY_MS);
  }

  function shouldIgnoreMutationNode(node) {
    if (!(node instanceof Element)) {
      return true;
    }
    if (node.closest(`#${BAR_ID}`) || node.closest(`#${PANEL_ID}`)) {
      return true;
    }
    return node.classList?.contains("lus-inline-track-btn") || false;
  }

  function addInlineLookupButtons() {
    clearInlineLookupButtons();
    const candidates = document.querySelectorAll("a, span, strong, b");
    candidates.forEach((element) => {
      if (!(element instanceof HTMLElement)) {
        return;
      }
      if (element.closest(`#${PANEL_ID}`) || element.closest(`#${BAR_ID}`)) {
        return;
      }
      if (element.dataset.lusInlineBound === "1") {
        return;
      }
      const query = getInlinePackageQuery(element);
      if (!query) {
        return;
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "lus-inline-track-btn";
      button.dataset.lusQuery = query;
      localizeInline(button);
      button.addEventListener("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        await investigateQuery(query);
      });
      element.dataset.lusInlineBound = "1";
      element.insertAdjacentElement("afterend", button);
    });
  }

  function ensureSearchBar() {
    ensureStyle();
    let bar = document.getElementById(BAR_ID);
    if (bar) {
      return bar;
    }
    bar = document.createElement("div");
    bar.id = BAR_ID;
    bar.innerHTML = `
      <div class="lus-intro">
        <div class="lus-title">${dual(`Temu 物流排查助手`, `Temu Logistics Investigator`)}</div>
        <div class="lus-tip">${dual(`核对订单、包裹和尾程运单，查看物流时间线。`, `Match orders to parcels and check tracking events.`)}</div>
      </div>
      <div class="lus-controls">
        <input class="lus-input" id="lus-query-input" type="text" placeholder="输入 PO-... / XM... / 尾程物流单号" />
        <button type="button" class="lus-language"></button>
        <button class="lus-btn" id="lus-query-btn" type="button">${dual(`一键排查`, `Check`)}</button>
      </div>
      <div class="lus-result" role="status" id="lus-search-result"></div>
    `;

    bindLanguage(bar);
    const runLookup = async () => {
      const input = bar.querySelector("#lus-query-input");
      const resultEl = bar.querySelector("#lus-search-result");
      const query = upper(input.value || "");
      if (!query) {
        resultEl.classList.remove("visible");
        resultEl.innerHTML = "";
        return;
      }
      resultEl.classList.add("visible");
      if (!isSearchableCode(query)) {
        resultEl.innerHTML = `
          <div class="lus-result-line">
            <div class="lus-result-key">${dual(`输入校验`, `Invalid input`)}</div>
            <div class="lus-result-val">${dual(`请输入正确的 PO、XM 或尾程物流单号。`, `Enter a valid PO, XM or tracking number.`)}</div>
          </div>
        `;
        return;
      }
      resultEl.innerHTML = `
        <div class="lus-result-line">
          <div class="lus-result-key">${dual(`排查任务`, `Lookup`)}</div>
          <div class="lus-result-val">${dual(`正在排查 ${query}`, `Checking ${query}`)}</div>
        </div>
      `;
      await investigateQuery(query);
    };

    bar.querySelector("#lus-query-btn").addEventListener("click", () => {
      runLookup();
    });
    bar.querySelector("#lus-query-input").addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        runLookup();
      }
    });
    const anchor = findAnchor();
    if (anchor && anchor.parentElement) {
      anchor.insertAdjacentElement("afterend", bar);
    } else if (document.body.firstChild) {
      document.body.insertBefore(bar, document.body.firstChild);
    } else {
      document.body.appendChild(bar);
    }

    const pendingOrder = readPendingOrder();
    if (pendingOrder) {
      const input = bar.querySelector("#lus-query-input");
      if (input) {
        input.value = pendingOrder;
      }
      clearPendingOrder();
    }

    return bar;
  }

  function observeDomChanges() {
    const observer = new MutationObserver((mutations) => {
      let shouldRefresh = false;
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE && !shouldIgnoreMutationNode(node)) {
            suppressLegacyUi(node);
            shouldRefresh = true;
          }
        });
      });

      if (shouldRefresh) {
        scheduleInlineLookupRefresh();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  suppressLegacyUi();
  ensureSearchBar();
  addInlineLookupButtons();
  observeDomChanges();
})();
