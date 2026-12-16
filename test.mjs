import assert from "node:assert/strict";
import {readFileSync, mkdtempSync, copyFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import vm from "node:vm";
import {spawnSync} from "node:child_process";

const dir = mkdtempSync(join(tmpdir(), "logistics-test-"));
const raw = file => readFileSync(file, "utf8");
const load = (file, globals) => vm.runInNewContext(raw(file), globals);
const endpoint = "https://tracking.example.com/query";
function ui(manifest, sendMessage, locale = "zh-CN") {
  const source = raw("content.js").split("\n  suppressLegacyUi();")[0];
  return vm.runInNewContext(source + '\nreturn {english, dual, translate, translateTrackStatus,classifyInvestigation, renderTimeline, inferSourceFromText, queryPortalBySource, buildTimeline, buildContextFromApiItem, renderDiagnosis};})();',
    {chrome: {i18n: {getUILanguage: () => locale}, runtime: {getManifest: () => manifest, sendMessage}}});
}
try {
  for (const file of ["configure.mjs","manifest.json","gateway.js","content.js","settings.js","settings.html","LICENSE"]) {
    copyFileSync(file,join(dir,file));
  }
  const build = url => spawnSync(process.execPath, [join(dir,"configure.mjs"),url]).status;
  for(const url of ["http://example.com",endpoint+"?secret=DEMO","https://*.example.com","https://a:b@example.com","https://www.dianxiaomi.com"]) {
    assert.notEqual(build(url),0);
  }
  assert.equal(build(endpoint),0);
  const generated = join(dir,"custom-extension");
  const manifest = JSON.parse(raw(join(generated,"manifest.json")));
  assert.deepEqual(manifest.optional_host_permissions,["https://tracking.example.com/*"]);
  let handler, allowed = false, calls = 0;
  const chrome = {
    runtime: {id:"test", onMessage:{addListener: fn => handler = fn}},
    permissions: {contains: async ({origins}) => allowed && origins[0] === manifest.optional_host_permissions[0]}
  };
  const ask = (type, code = "TEST123") => new Promise(resolve => {
    if (!handler({type, code}, {id:"test"},resolve)) resolve(null);
  });
  const callsToCarrier = [];
  const standard = ui(JSON.parse(raw("manifest.json")), (msg,callback) => {
    callsToCarrier.push(msg.type);
    callback({ok:false, error:"disabled"});
  });
  for (const source of ["us","flyt","unknown"]) await standard.queryPortalBySource(source,[{value:"TEST123"}]);
  assert.deepEqual(callsToCarrier,["fetchTrackingUs","fetchFlytOrder"]);
  assert.equal(standard.inferSourceFromText("US").key,"unknown");
  assert.equal(standard.inferSourceFromText("君羽航 Flyt").key,"unknown");
  let reply = {events:[{time:"2026-12-16 12:00:00",status:"已揽收", location:'<img src=x>'}]};
  load(join(generated,"background.js"), {chrome, URL, AbortSignal, fetch: async (url, options) => {
    calls++;
    assert.equal(url, endpoint);
    assert.equal(options.credentials,"omit");
    assert.equal(options.redirect,"error");
    assert.equal(options.method,"POST");
    assert.equal(options.body,'{"code":"TEST123"}');
    return Response.json(reply);
  }});
  assert.equal(await ask("fetchTrackingUs"),null);
  assert.equal((await ask("customQuery")).ok,false);
  assert.equal(calls,0);
  allowed = true;
  const app = ui(manifest, msg => ask(msg.type, msg.code));
  const en = ui(manifest, null, "en-US");
  assert.equal(en.english, true);
  assert.equal(app.english, false);
  assert.equal(en.translate("尾程物流单号=TEST123 -> 订单号=TEST234"), "Last-mile number=TEST123 → Order ID=TEST234");
  assert.equal(en.translate("unknown scan"), "unknown scan");
  assert.equal(en.translate("请点击扩展图标授权自定义网关。"), "Open the extension menu to allow the custom gateway.");
  assert.ok(!en.dual("<img>", "<script>").includes("<img"));
  assert.ok(!en.dual("<img>", "<script>").includes("<script"));
  const result = await app.queryPortalBySource("us",[{value:"TEST123"}]);
  assert.equal(result.ok,true);
  const container = {};
  app.renderTimeline(container, app.buildTimeline(app.buildContextFromApiItem({},"TEST123"),result));
  assert.ok(container.innerHTML.includes("&lt;img"));
  app.renderDiagnosis(container,{level:'"><img>',title:'<img>'});
  assert.ok(!container.innerHTML.includes("<img"));
  const classify = status => app.classifyInvestigation({}, {ok:true,data:{events:[
    {status:"delivered",date:"2026-01-01"},
    {status, date:"2026-01-02",location:"delivered"}
  ]}}).title;
  for(const status of ["未签收","待签收","not delivered","undelivered","签收失败","delivery attempted"]) {
    assert.ok(!app.translateTrackStatus(status,"").textZh.includes("已妥投"));
    assert.notEqual(classify(status),"已签收");
  }
  assert.equal(classify("已签收"),"已签收");
  assert.equal(classify("Delivered"),"已签收");
  for (reply of [{events:[]},{events:[{}]},{events:"bad"}]) {
    assert.equal((await ask("customQuery")).ok,false);
  }
  assert.equal(calls,4);
  console.log("PASS: build, permissions, routing, HTTPS, response validation, escaping and delivery classification");
} finally {
  rmSync(dir,{recursive:true,force:true});
}
