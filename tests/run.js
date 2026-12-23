"use strict";

// tests/test.html をヘッドレスの Chrome（または Edge）で開き、結果を表示する。
// 使い方: node tests/run.js
// 外部のライブラリは使わない。ブラウザの場所は環境変数 CHROME_PATH でも指定できる。

const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

function findBrowser() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = {
    win32: [
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    ],
    darwin: [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ],
  }[process.platform] || [];
  // Linux などでは PATH から探す
  return candidates.find(p => fs.existsSync(p)) || "google-chrome";
}

// リポジトリのファイルをそのまま返す、テスト用の小さなサーバー。
function startServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    const file = path.join(ROOT, urlPath);
    if (!file.startsWith(ROOT + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
      res.end(data);
    });
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

function runBrowser(browser, url, profileDir) {
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    `--user-data-dir=${profileDir}`,
    "--virtual-time-budget=20000",
    "--dump-dom",
    url,
  ];
  return new Promise((resolve, reject) => {
    execFile(browser, args, { timeout: 120000, maxBuffer: 10 * 1024 * 1024 }, (err, stdout) => {
      if (err && !stdout) reject(err);
      else resolve(stdout);
    });
  });
}

function unescapeHtml(text) {
  return text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}

async function main() {
  const browser = findBrowser();
  const server = await startServer();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "colorsing-test-"));
  let dom;
  try {
    const url = `http://127.0.0.1:${server.address().port}/tests/test.html`;
    dom = await runBrowser(browser, url, profileDir);
  } catch (e) {
    console.error(`ブラウザを起動できませんでした（${browser}）。CHROME_PATH で場所を指定してください。`);
    console.error(e.message);
    process.exit(2);
  } finally {
    server.close();
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // ブラウザがファイルを掴んだままのことがある。一時フォルダなので残っても問題ない。
    }
  }

  const match = dom.match(/<pre id="result">([\s\S]*?)<\/pre>/);
  const results = match && match[1] ? JSON.parse(unescapeHtml(match[1])) : null;
  if (!results) {
    console.error("テスト結果を読み取れませんでした（テストが最後まで終わらなかった可能性があります）。");
    process.exit(2);
  }

  for (const r of results) {
    console.log(`${r.ok ? "OK" : "NG"}  ${r.name}${r.ok ? "" : `\n      ${r.message}`}`);
  }
  const failed = results.filter(r => !r.ok).length;
  console.log(failed ? `\n${failed} 件失敗（全 ${results.length} 件）` : `\nすべて成功（${results.length} 件）`);
  process.exit(failed ? 1 : 0);
}

main();
