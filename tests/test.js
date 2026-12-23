"use strict";

// index.html を iframe で開き、計算の関数と画面の動きを確かめる。
// ブラウザで tests/test.html を開くか、node tests/run.js で実行する。

const STORAGE_KEY = "colorsing-score-v1";
const frame = document.getElementById("frame");
const results = [];

// ---- 小さなテスト用の道具 ----

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

function assertEqual(actual, expected, label = "") {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${label} 期待: ${e} / 実際: ${a}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

// 保存データを入れた状態でページを開き直す。seed が null なら保存データなし。
function openPage(seed) {
  if (seed === null) localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, typeof seed === "string" ? seed : JSON.stringify(seed));
  return new Promise((resolve, reject) => {
    frame.onload = () => resolve(frame.contentWindow);
    frame.onerror = reject;
    frame.src = `../index.html?test=${Date.now()}`;
  });
}

const page = () => frame.contentDocument;
const $ = selector => page().querySelector(selector);
const $$ = selector => [...page().querySelectorAll(selector)];
const resText = el => el.textContent.trim().replace(/\s+/g, " ");

function type(el, value) {
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

const saved = () => JSON.parse(localStorage.getItem(STORAGE_KEY));

// ---- 計算の関数 ----

test("coinRate: 倍率 × (1 + 推しボーナス)", async () => {
  const w = await openPage(null);
  assertEqual(w.coinRate(3.5, 10).toFixed(4), "3.8500");
  assertEqual(w.coinRate(3.5, null), 3.5, "推しボーナスが空欄");
  assertEqual(w.coinRate(null, 10), null, "倍率が空欄");
  assertEqual(w.coinRate(0, 0), null, "倍率 0");
});

test("calcRequired: 必要コイン数（切り上げ）・達成済み・入力不足", async () => {
  const w = await openPage(null);
  assertEqual(w.calcRequired(12000, 13000, 3.5), { done: false, diff: 1000, coins: 286 });
  assertEqual(w.calcRequired(2000, 1000, 3.5), { done: true });
  assertEqual(w.calcRequired(1000, 1000, 3.5), { done: true }, "同じ値");
  assertEqual(w.calcRequired(null, 1000, 3.5), null);
  assertEqual(w.calcRequired(0, 1000, null), null);
});

test("parseField: 入力のチェック", async () => {
  const w = await openPage(null);
  assertEqual(w.parseField("", "score"), { value: null, error: null }, "空欄");
  assertEqual(w.parseField("12000", "score"), { value: 12000, error: null });
  assert(w.parseField("1.5", "score").error, "スコアの小数はエラー");
  assert(w.parseField("-1", "score").error, "スコアの負の値はエラー");
  assert(w.parseField("abc", "score").error, "数値でない値はエラー");
  assert(w.parseField("0", "coins").error, "コイン数 0 はエラー");
  assert(w.parseField("0", "mult").error, "倍率 0 はエラー");
  assertEqual(w.parseField("3.62", "mult").value, 3.62);
  assert(w.parseField("-5", "bonus").error, "推しボーナスの負の値はエラー");
});

test("calcMultiplier: 実測の記録から倍率（合計から計算、小数第2位まで）", async () => {
  const w = await openPage(null);
  // 出典記事の例: 350コイン × 3.62 × 1.104 ≒ 1,400
  assertEqual(w.calcMultiplier([{ coins: 350, score: 1400 }], 10.4), { mult: 3.62, count: 1, coins: 350, score: 1400 });
  assertEqual(w.calcMultiplier([{ coins: 100, score: 300 }, { coins: 100, score: 400 }], 0).mult, 3.5, "2件の合計");
  assertEqual(w.calcMultiplier([], 0), null, "記録なし");
});

// ---- 画面の動き ----

test("保存データ（v1.0.1 の形式）を読み込んで計算する", async () => {
  await openPage({
    mult: 3.5, bonus: 10, cur: "1000",
    steps: [{ v: "2000", f: "500" }, { v: "", f: "" }, { v: "", f: "" }],
    evcur: "0", targets: ["1000"],
  });
  const res = $$("#steps .res").map(resText);
  assertEqual(res[0], "260 コインあと 1,000", "+1 変動値");
  assertEqual(res[1], "達成済み", "+1 確定値");
  assertEqual(res[2], "—", "+2 変動値（空欄）");
  assertEqual(resText($("#evtargets .res")), "260 コインあと 1,000", "達成値 1");
});

test("保存データが壊れていても動く", async () => {
  await openPage("{broken");
  assertEqual($("#mult").value, "3.5", "倍率は初期値");
  type($("#cur"), "12000");
  type($("#steps input"), "13000");
  assertEqual(resText($("#steps .res")), "286 コインあと 1,000");
});

test("おかしな値は赤枠とメッセージを表示し、計算しない", async () => {
  await openPage(null);
  type($("#cur"), "1.5");
  assertEqual($("#cur").getAttribute("aria-invalid"), "true", "現在のスコアが赤枠");
  assert(!$("#cur-error").hidden, "現在のスコアのメッセージが表示される");
  type($("#steps input"), "13000");
  assertEqual(resText($("#steps .res")), "—", "現在のスコアがおかしいと計算しない");

  type($("#cur"), "12000");
  assertEqual($("#cur").getAttribute("aria-invalid"), "false", "直すと赤枠が消える");
  assert($("#cur-error").hidden, "直すとメッセージが消える");

  type($("#steps input"), "-5");
  assert($("#steps .res").classList.contains("error"), "目標の負の値はエラー表示");

  type($("#mult"), "0");
  assert(!$("#mult-error").hidden, "倍率 0 のメッセージ");
  type($("#mult"), "3.5");
  type($("#bonus"), "-1");
  assert(!$("#bonus-error").hidden, "推しボーナスの負の値のメッセージ");
});

test("達成値の追加・削除", async () => {
  await openPage(null);
  type($("#evcur"), "0");
  $("#addTarget").click();
  const inputs = $$("#evtargets input");
  assertEqual(inputs.length, 2, "追加で2行");
  type(inputs[1], "3500");
  assertEqual(resText($$("#evtargets .res")[1]), "1,000 コインあと 3,500");
  $("#evtargets .btn-del").click();
  assertEqual($$("#evtargets input").length, 1, "削除で1行");
  assertEqual($("#evtargets input").value, "3500", "残った行の値");
  assertEqual(saved().targets, ["3500"], "保存データ");
  $("#evtargets .btn-del").click();
  assertEqual($$("#evtargets input").length, 1, "最後の1行を消すと空の行が残る");
});

test("実測から倍率を求めて設定に反映する", async () => {
  await openPage(null);
  assert($("#useCalib").disabled, "記録が空のときはボタンが押せない");
  type($("#bonus"), "10.4");
  type($('#records [data-key="coins"]'), "350");
  type($('#records [data-key="score"]'), "1400");
  assert(resText($("#calib-result")).startsWith("実測の倍率: 3.62"), "倍率の表示");
  $("#useCalib").click();
  assertEqual($("#mult").value, "3.62", "倍率の入力欄に反映");
  assertEqual(saved().mult, "3.62", "保存データに反映");

  $("#addRecord").click();
  const coins = $$('#records [data-key="coins"]');
  type(coins[1], "0");
  assert(!$$("#records .field-error")[1].hidden, "コイン数 0 のメッセージ");
  assert(resText($("#calib-result")).includes("1件の記録"), "おかしな行は計算に入れない");
  assertEqual(saved().records.length, 2, "記録も保存される");
});

// ---- 実行 ----

async function run() {
  const backup = localStorage.getItem(STORAGE_KEY);
  try {
    for (const { name, fn } of tests) {
      try {
        await fn();
        results.push({ name, ok: true });
      } catch (e) {
        results.push({ name, ok: false, message: e.message });
      }
    }
  } finally {
    if (backup === null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, backup);
  }

  const list = document.getElementById("list");
  for (const r of results) {
    const li = document.createElement("li");
    li.className = r.ok ? "pass" : "fail";
    li.textContent = `${r.ok ? "OK" : "NG"} ${r.name}${r.ok ? "" : ` — ${r.message}`}`;
    list.append(li);
  }
  const failed = results.filter(r => !r.ok).length;
  document.getElementById("summary").textContent =
    failed ? `${failed} 件失敗（全 ${results.length} 件）` : `すべて成功（${results.length} 件）`;
  document.getElementById("result").textContent = JSON.stringify(results);
}

run();
