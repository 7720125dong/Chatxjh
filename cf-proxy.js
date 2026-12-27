#!/usr/bin/env node
/**
 * Cloudflare Workers AI 本地中转
 * 作用：网页（file://）不能直接带密钥调 Cloudflare，这里在 localhost 起一个小服务代转。
 * 密钥只在你这台电脑上，网页源码里没有。
 *
 * 用法：
 *   node cf-proxy.js            启动，监听 127.0.0.1:8787
 *   node cf-proxy.js --test     只调一次模型，验证账号/令牌对不对
 *   node cf-proxy.js --models   列出你账号可用的模型名
 *
 * 配置：同目录 cf-config.json
 *   { "accountId": "你的账户ID", "token": "你的API令牌", "model": "@cf/qwen/qwen3.8-27b" }
 * 也可以用环境变量 CF_ACCOUNT_ID / CF_API_TOKEN / CF_MODEL
 */
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT || 8787);
const HOST = "127.0.0.1";
const API = "https://api.cloudflare.com/client/v4";

function loadConfig() {
  let cfg = {};
  const p = path.join(__dirname, "cf-config.json");
  if (fs.existsSync(p)) {
    try { cfg = JSON.parse(fs.readFileSync(p, "utf8")); }
    catch (e) { console.error("cf-config.json 格式不对：", e.message); }
  }
  return {
    accountId: process.env.CF_ACCOUNT_ID || cfg.accountId || "",
    token: process.env.CF_API_TOKEN || cfg.token || "",
    model: process.env.CF_MODEL || cfg.model || "@cf/qwen/qwen3.8-27b",
  };
}

const CFG = loadConfig();

function checkConfig() {
  const miss = [];
  if (!CFG.accountId) miss.push("accountId");
  if (!CFG.token) miss.push("token");
  if (miss.length) {
    console.error("\n[缺少配置] " + miss.join(", ") +
      "\n请在同目录建 cf-config.json：\n" +
      '  { "accountId": "…", "token": "…", "model": "@cf/qwen/qwen3.8-27b" }\n');
    process.exit(1);
  }
}

async function cfFetch(url, body) {
  const res = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: {
      "Authorization": "Bearer " + CFG.token,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, json, text };
}

/** 从 Cloudflare 的返回里取出正文，兼容两种返回形状 */
function pickReply(json) {
  if (!json || !json.result) return null;
  const r = json.result;
  if (typeof r === "string") return r;                       // 有些模型直接返回字符串
  if (typeof r.response === "string") return r.response;     // 文本生成
  if (r.choices && r.choices[0]) {                           // OpenAI 兼容形状
    const m = r.choices[0].message;
    return (m && m.content) || null;
  }
  return null;
}

async function runModel(messages, opts = {}) {
  const url = `${API}/accounts/${CFG.accountId}/ai/run/${CFG.model}`;
  const body = {
    messages,
    max_tokens: opts.max_tokens || 300,
    temperature: opts.temperature == null ? 0.7 : opts.temperature,
  };
  const out = await cfFetch(url, body);
  if (out.status !== 200 || !out.json || out.json.success === false) {
    const err = (out.json && out.json.errors && out.json.errors[0] && out.json.errors[0].message) || out.text.slice(0, 200);
    throw new Error("Cloudflare 返回 " + out.status + "：" + err);
  }
  const reply = pickReply(out.json);
  if (!reply) throw new Error("模型没返回文字，原始响应：" + out.text.slice(0, 200));
  return reply.trim();
}

/* ---------------- server ---------------- */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

function json(res, code, obj) {
  const s = JSON.stringify(obj);
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", ...CORS });
  res.end(s);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let buf = "";
    req.on("data", c => {
      buf += c;
      if (buf.length > 1e6) { reject(new Error("body 太大")); req.destroy(); }
    });
    req.on("end", () => resolve(buf));
    req.on("error", reject);
  });
}

function startServer() {
  checkConfig();
  const server = http.createServer(async (req, res) => {
    if (req.method === "OPTIONS") { res.writeHead(204, CORS); res.end(); return; }

    if (req.method === "GET" && req.url === "/health") {
      json(res, 200, { ok: true, model: CFG.model });
      return;
    }

    if (req.method === "POST" && req.url === "/chat") {
      try {
        const raw = await readBody(req);
        const data = JSON.parse(raw || "{}");
        const messages = Array.isArray(data.messages) ? data.messages : [];
        if (!messages.length) return json(res, 400, { ok: false, error: "messages 为空" });
        const reply = await runModel(messages, data);
        json(res, 200, { ok: true, reply, model: CFG.model });
      } catch (e) {
        console.error("[chat 失败]", e.message);
        json(res, 502, { ok: false, error: e.message });
      }
      return;
    }

    json(res, 404, { ok: false, error: "not found" });
  });

  server.listen(PORT, HOST, () => {
    console.log(`\n✅ 中转已启动： http://${HOST}:${PORT}`);
    console.log(`   模型：${CFG.model}`);
    console.log(`   把浏览器里的 聊天机器人.html 打开，点右上角「AI」开关即可。`);
    console.log(`   关掉这个窗口 = 停止中转。\n`);
  });
}

/* ---------------- CLI ---------------- */
(async () => {
  const arg = process.argv[2];
  if (arg === "--test") {
    checkConfig();
    console.log("测试模型：" + CFG.model);
    try {
      const r = await runModel([{ role: "user", content: "用一句中文打个招呼" }], { max_tokens: 40 });
      console.log("✅ 通了，模型回：", r);
    } catch (e) {
      console.error("❌ 失败：", e.message);
      process.exit(1);
    }
    return;
  }

  if (arg === "--models") {
    checkConfig();
    const out = await cfFetch(`${API}/accounts/${CFG.accountId}/ai/models/search?per_page=100`);
    if (!out.json || !out.json.result) {
      console.error("❌ 列不出来：", out.status, out.text.slice(0, 300));
      process.exit(1);
    }
    out.json.result.forEach(m => console.log(m.name));
    return;
  }

  startServer();
})();
