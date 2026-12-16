# Temu 物流排查助手 · Temu Logistics Investigator

[English guide](#english-guide)

在店小秘 HTTPS 订单页输入一票单号，核对订单、包裹与运单的对应关系，查看双语时间线。独立开发，与平台无官方关联。诊断仅供人工排查，签收争议请核对承运商凭证。

[白子跨境](https://nowdn.com/) · [网页接入指南](https://nowdn.com/logistics/) · [下载发行版](https://github.com/iokk/temu-logistics-investigator/releases/latest)

## 选版本

- 只查店小秘订单，下载发行附件 `temu-logistics-investigator.zip` 并解压。内置物流权限默认关闭。
- 有自己的物流网关，下载 [v1.4.0 源码包](https://github.com/iokk/temu-logistics-investigator/archive/refs/tags/v1.4.0.zip)，按下方步骤生成自定义版。标准附件不含生成器。两个版本只启用一个。

## 自接 HTTPS 接口

1. 在你控制的网关实现以下协议。使用独立域名和有效证书，默认 HTTPS 端口，禁止重定向。承运商密钥只保存在网关服务端。建议用受控企业内网限制访问，服务端检查查询权限、限制请求频率、减少日志留存。没有访问控制的公开接口不适合处理真实单号。
2. 在解压后的源码根目录用 Node.js 20 或更新版本执行以下命令，把示例域名和路径换成自己的地址。无需安装依赖。

```sh
node configure.mjs https://tracking.example.com/query
```

3. 加载生成的 `custom-extension/`。只声明该 HTTPS 主机的可选权限，实际请求固定到配置路径。禁止在网址、源码和安装包写入密钥，地址不能含账号、端口、参数或片段。更新地址请在新的源码目录生成，原有目录不会被覆盖。旧版本请撤销授权并移除。
4. 先用虚构单号 TEST123 测试。未授权时网关应收到零次请求。点击扩展图标，核对域名并勾选授权，再查询一次，网关应仅收到一条请求。取消勾选后再次确认无请求。

### 协议

每次查询向固定地址 POST，Content-Type 为 application/json。单号去除首尾空白并转大写，允许 5 至 100 位英文字母、数字、下划线和连字符。只发送输入的单号，不补发关联订单号，不附加 Cookie、API Key 或认证头。

```json
{"code":"TEST123"}
```

返回 HTTP 200 和 application/json。时间建议使用带时区的 ISO 8601，状态必填，地点可省略。每个字段最多 300 字符，最多 100 条事件。无数据返回空数组。网关错误请返回对应 HTTP 错误码，不返回客户资料。

```json
{"events":[{"time":"2026-12-16T12:00:00+08:00","status":"已揽收","location":"上海"}]}
```

自定义版没有内置 HTTP 查询工作线程。拒绝、超时（12 秒）、无结果或格式错误均不回退其他物流商。请检查网关证书、访问控制与 JSON 类型。

## 安装和使用

界面跟随 Chrome 显示语言，中文环境显示简体中文，其他环境显示英文。搜索栏和结果面板共用一个语言开关，权限弹窗可单独切换。切换不会重查订单或更改授权，刷新或重新打开弹窗后恢复默认语言。店小秘的原生控件、物流商原始轨迹和未知错误保留原文。

1. 打开 Chrome 扩展管理页 chrome://extensions/，开启开发者模式，点击「加载已解压的扩展程序」，选择对应版本含 manifest.json 的目录。
2. 登录店小秘并刷新订单页。在顶部输入 PO、XM 或运单号，或点 XM 旁的「查物流」。订单查询依赖店小秘页面与接口，跳转后请再次确认查询。测试数据不要用于生产系统。
3. 工具栏扩展图标可开启和撤销可选物流权限。站点权限与网关权限独立。停用时在扩展管理页禁用或移除扩展。

## 数据流和限制

两个版本均可读取店小秘 HTTPS 页面上的订单信息，使用当前登录状态在店小秘内搜索，跳页时在页面 sessionStorage 暂存单号。关闭物流权限不会关闭店小秘查询。请仅处理有权访问的数据，反馈问题前删除单号、收件信息和登录信息。

标准版仅在识别到君羽航或 FlytCloud 并获授权时查询该物流商。可能依次尝试同一票的运单、订单、包裹等多个编号。未识别或两家同时匹配时不向外发送，不按国家推断、不跨物流商重试。旧接口使用 HTTP（101.35.133.210:8082 和 www.flytcloud.com），单号、轨迹及 FlytCloud 会话可能被截获或篡改。建议始终关闭，优先自接 HTTPS。历史版本升级时请核对已授予的权限。

## 开发

原生 Manifest V3，MIT 许可。content.js 解析订单与展示轨迹，background.js 仅用于内置版，gateway.js 为自定义版工作线程模板。运行 `node test.mjs` 验证生成器、模拟权限、请求边界、响应转义和签收判定。模拟测试不覆盖真实平台账号和物流服务。

## English guide

[Nowdn](https://nowdn.com/en/) · [Setup guide](https://nowdn.com/en/logistics/) · [Download the standard ZIP](https://github.com/iokk/temu-logistics-investigator/releases/latest/download/temu-logistics-investigator.zip)

This independent Chrome extension matches Temu orders to parcels and tracking numbers in Dianxiaomi. It has no official affiliation with either platform. Use its findings for review and confirm disputed deliveries with the carrier.

1. Extract the standard ZIP, or build the custom gateway version below. Enable only one version. In Chrome, open `chrome://extensions/`, enable Developer mode, choose **Load unpacked** and select the folder containing `manifest.json`.
2. Sign in to Dianxiaomi and refresh the HTTPS orders page. Enter a PO, XM or tracking number and select **Check**, or choose **Track** beside an XM number. Verify that the parcel matches your order. Confirm the number again if redirected to All Orders.
3. Chrome’s display language selects simplified Chinese for Chinese locales and English otherwise. Switch between **中文** and **English** in the lookup bar or report. The toolbar popup has a separate switch. Switching does not resend a lookup or change permissions. Reloading the page or reopening the popup resets the language. Native controls and original carrier messages can remain in their source language.

### Access and privacy

Both versions read data on Dianxiaomi HTTPS pages, use your active session for order searches and may temporarily keep the search number in page session storage during navigation. Removing carrier access leaves Dianxiaomi searches enabled. Disable or remove the extension to stop it. Only access authorized orders. Redact identifiers, recipient details and credentials before reporting an issue.

The standard version requests optional access separately for Junyuhang and FlytCloud. It contacts only a single recognized, authorized carrier and may try several IDs for one shipment. Ambiguous or unknown carriers receive nothing. Both legacy services use unencrypted HTTP. Tracking details and FlytCloud session data may be intercepted or altered. Leave access off, review grants after upgrades and prefer a controlled HTTPS gateway. Uncheck a host in the popup to revoke access.

### Build a custom gateway version

Download the [full v1.4.0 source](https://github.com/iokk/temu-logistics-investigator/archive/refs/tags/v1.4.0.zip). The standard ZIP omits the builder. With Node.js 20 or later, run this from a fresh source folder, substituting your own endpoint.

```sh
node configure.mjs https://tracking.example.com/query
```

Load `custom-extension/`. Use a dedicated HTTPS hostname, a valid certificate and a fixed path without credentials, ports, query strings, fragments or redirects. Keep carrier secrets on the server. Restrict network access, enforce authorization and rate limits, and minimize logging. Do not expose real shipments through an unrestricted endpoint. To change the address, revoke and remove the old version and rebuild in a fresh directory.

The custom worker posts only the trimmed, uppercased input (5–100 letters A–Z, digits, underscores or hyphens) as JSON, without cookies, credentials or related identifiers. Test in an authorized sandbox with `{"code":"TEST123"}`. Expect zero gateway requests before granting access, one per lookup after checking the hostname and granting access, and zero after revocation.

Return HTTP 200 with `Content-Type: application/json` and up to 100 events. Use ISO 8601 timestamps with time zones, a nonempty status and an optional location. Limit each field to 300 characters.

```json
{"events":[{"time":"2026-12-16T12:00:00+08:00","status":"Picked up","location":"Shanghai"}]}
```

Return an empty events array for no results or an appropriate HTTP error without customer data for failures. Invalid responses, access denial, empty results and timeouts (12 seconds) never trigger fallback to built-in carriers. Run `node test.mjs` for simulated checks without live accounts.
