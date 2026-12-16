const TRACK_URL = "http://101.35.133.210:8082/trackIndex.htm";
const FLYT_BASE_URL = "http://www.flytcloud.com";
const FLYT_LIST_URL = `${FLYT_BASE_URL}/OrderManager/GetAllOrdersPageData`;
const FLYT_DETAIL_URL = `${FLYT_BASE_URL}/OrderManager/OaOrderJsonView`;

function requireJson(response) {
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json") && !contentType.includes("text/json")) {
    throw new Error("未登录或会话已失效，请先登录 FlytCloud。");
  }
  return response.json();
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const index = ["fetchTrackingUs", "fetchFlytOrder"].indexOf(message?.type);
  if (index < 0 || sender.id !== chrome.runtime.id) return;
  const origins = [chrome.runtime.getManifest().optional_host_permissions[index]];
  chrome.permissions.contains({ origins }).then(allowed => {
    if (!allowed) {
      sendResponse({ ok: false, error: "物流商明文查询已关闭。点击扩展图标查看风险及权限设置。" });
      return;
    }
    queryCarrier(message, sendResponse);
  }).catch(error => sendResponse({ok: false, error: error.message}));
  return true;
});

function queryCarrier(message, sendResponse) {
  if (!message || !message.type) {
    return;
  }

  if (message.type === "fetchTrackingUs") {
    const code = String(message.code || "").trim();
    if (!code) {
      sendResponse({ ok: false, error: "缺少运单号。" });
      return;
    }

    const body = new URLSearchParams({ documentCode: code });

    fetch(TRACK_URL, {
      redirect: "error",
          method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"
      },
      body
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return response.text();
      })
      .then((html) => {
        sendResponse({ ok: true, html });
      })
      .catch((error) => {
        sendResponse({ ok: false, error: error.message || "查询失败。" });
      });

    return true;
  }

  if (message.type === "fetchFlytOrder") {
    const code = String(message.code || "").trim();
    if (!code) {
      sendResponse({ ok: false, error: "缺少订单号。" });
      return;
    }

    (async () => {
      let listItem = null;
      let orderId = null;
      let detailResult = null;

      try {
        const listResponse = await fetch(FLYT_LIST_URL, {
          redirect: "error",
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json; charset=UTF-8",
            "Accept": "application/json",
            "X-Requested-With": "XMLHttpRequest"
          },
          body: JSON.stringify({
            orderNo: code,
            pageIndex: 1,
            pageSize: 10,
            sort: {}
          })
        });
        const listJson = await requireJson(listResponse);
        if (listJson.success === false || listJson.result === false) {
          throw new Error(listJson.msg || listJson.message || "查询订单列表失败。");
        }
        const items = listJson.data?.items || [];
        if (items.length > 0) {
          listItem = items[0];
          orderId = listItem.orderId || listItem.orderNo || listItem.id || null;
        }
      } catch (error) {
        sendResponse({ ok: false, error: error.message || "查询失败。" });
        return;
      }

      const detailId = orderId || code;
      try {
        const detailResponse = await fetch(
          `${FLYT_DETAIL_URL}?id=${encodeURIComponent(detailId)}`,
          {
            redirect: "error",
          method: "GET",
            credentials: "include",
            headers: {
              "Accept": "application/json",
              "X-Requested-With": "XMLHttpRequest"
            }
          }
        );
        detailResult = await requireJson(detailResponse);
      } catch (error) {
        sendResponse({ ok: false, error: error.message || "查询失败。" });
        return;
      }

      sendResponse({ ok: true, data: detailResult, listItem, orderId: detailId });
    })();

    return true;
  }
}
