# Temu 物流排查助手

在店小秘订单页输入 PO、XM 或物流单号，核对订单、包裹、尾程号和物流商单号，查看中文轨迹和排查提示。每次查询一票。独立开发，与平台无官方关联。

[安得跨境](https://nowdn.com/) · [下载最新版本](https://github.com/iokk/temu-logistics-investigator/releases/latest)

## 安装与使用

1. 下载发行页的 temu-logistics-investigator.zip 并解压。
2. 打开 chrome://extensions/，开启「开发者模式」，点「加载已解压的扩展程序」，选择含 manifest.json 的文件夹。
3. 登录店小秘并刷新 HTTPS 订单页，在顶部输入单号，或点 XM 旁的「查物流」。
4. 如需承运商轨迹，先阅读下方风险。点击浏览器工具栏的扩展图标，可分别开启或撤销查询权限。美国单使用君羽航，其他线路使用 FlytCloud，后者需已登录。

## 数据与风险

扩展使用当前店小秘登录状态查询订单，必要时加载全部订单页，并在页面 sessionStorage 暂存待查单号。没有开发者中转服务。第三方查询默认关闭，关闭时无法获取对应物流商的实时轨迹。

君羽航 (101.35.133.210:8082) 和 FlytCloud (www.flytcloud.com) 的接口使用明文 HTTP。启用后会向对应服务发送单号，FlytCloud 请求还会携带浏览器允许发送的会话凭据。数据可能被截获或篡改。建议保持关闭，仅处理有权访问的数据。接口改版、重定向或会话失效均可能导致查询失败，结论请以承运商记录为准。反馈问题时请隐去单号和客户资料。

## 开发

原生 JavaScript，Manifest V3，无构建步骤。content.js 负责订单识别与时间线，background.js 处理物流请求，settings.js 管理可选权限。

MIT License
