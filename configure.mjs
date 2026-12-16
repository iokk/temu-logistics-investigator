import {mkdir, copyFile, readFile, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {dirname, join} from "node:path";

const root = dirname(fileURLToPath(import.meta.url));
const raw = process.argv[2] || "";
if (process.argv.length !== 3 || !/^https:\/\/[a-z0-9.-]+(?:\/[a-z0-9._/-]*)?$/i.test(raw)) {
  throw Error("请输入 HTTPS 域名和固定路径，不允许端口、认证信息、参数或片段。");
}
const endpoint = new URL(raw);
if (!endpoint.hostname.includes(".") || /(^|\.)dianxiaomi\.com\.?$/.test(endpoint.hostname)
    || endpoint.hostname.split(".").some(label => !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) {
  throw Error("请使用独立的自有网关域名。");
}
const target = join(root, "custom-extension");
const manifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8"));
manifest.name += " · 自定义网关";
manifest.optional_host_permissions = [endpoint.origin + "/*"];
const worker = await readFile(join(root, "gateway.js"), "utf8");
await mkdir(target);
for (const file of ["content.js", "settings.js", "settings.html", "LICENSE"]) {
  await copyFile(join(root, file), join(target, file));
}
await writeFile(join(target, "background.js"), "const endpoint = " + JSON.stringify(endpoint.href) + ";\n" + worker);
await writeFile(join(target, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log("生成成功，请加载 custom-extension 并在扩展菜单中授权。");
