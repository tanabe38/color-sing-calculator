"use strict";

const STORAGE_KEY = "colorsing-score-v1";
const STEP_COUNT = 3;
const STEP_KEYS = { v: "変動値", f: "確定値" };
const SETTING_FIELDS = ["mult", "bonus", "cur", "evcur"];

// ---- 計算 ----
// ここの関数（function 宣言）は tests/test.html からも呼び出してテストしている。

const toText = value => (value == null ? "" : String(value));

// 入力のチェック。値が使えないときは、表示するメッセージを返す。
const RULES = {
  score: n => (Number.isInteger(n) && n >= 0 ? null : "0以上の整数で入力してください"),
  coins: n => (Number.isInteger(n) && n > 0 ? null : "1以上の整数で入力してください"),
  mult: n => (n > 0 ? null : "0より大きい数を入力してください"),
  bonus: n => (n >= 0 ? null : "0以上の数を入力してください"),
};

// 入力された文字列を数値にする。空欄なら value も error も null。
function parseField(text, rule) {
  if (toText(text).trim() === "") return { value: null, error: null };
  const n = Number(text);
  if (!Number.isFinite(n)) return { value: null, error: "数値を入力してください" };
  const error = RULES[rule](n);
  return error ? { value: null, error } : { value: n, error: null };
}

// 1コインあたりのスコア（倍率 × (1 + 推しボーナス)）。計算できないときは null。
function coinRate(mult, bonus) {
  if (mult === null || !(mult > 0)) return null;
  const rate = mult * (1 + (bonus ?? 0) / 100);
  return rate > 0 ? rate : null;
}

// 目標までの必要コイン数。入力が足りないときは null。
function calcRequired(current, target, rate) {
  if (current === null || target === null || rate === null) return null;
  const diff = target - current;
  if (diff <= 0) return { done: true };
  return { done: false, diff, coins: Math.ceil(diff / rate) };
}

// 実測の記録（[{ coins, score }]）から倍率を求める。
// 合計スコア ÷ 合計コイン ÷ (1 + 推しボーナス)。計算できないときは null。
function calcMultiplier(records, bonus) {
  let coins = 0;
  let score = 0;
  for (const record of records) {
    coins += record.coins;
    score += record.score;
  }
  if (coins <= 0) return null;
  const mult = Math.round((score / coins / (1 + (bonus ?? 0) / 100)) * 100) / 100;
  return mult > 0 ? { mult, count: records.length, coins, score } : null;
}

// ---- 保存 ----

const newRecord = () => ({ coins: "", score: "" });

function defaultState() {
  return {
    mult: "3.5",
    bonus: "0",
    cur: "",
    steps: Array.from({ length: STEP_COUNT }, () => ({ v: "", f: "" })),
    evcur: "",
    targets: [""],
    records: [newRecord()],
  };
}

// 保存データが壊れていたり形が違っていたりしても、読める部分だけ使う。
function loadState() {
  const state = defaultState();
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    return state;
  }
  if (!saved || typeof saved !== "object") return state;

  for (const key of SETTING_FIELDS) {
    if (saved[key] != null) state[key] = toText(saved[key]);
  }
  if (Array.isArray(saved.steps)) {
    state.steps = state.steps.map((_, i) => ({
      v: toText(saved.steps[i]?.v),
      f: toText(saved.steps[i]?.f),
    }));
  }
  if (Array.isArray(saved.targets) && saved.targets.length) {
    state.targets = saved.targets.map(toText);
  }
  if (Array.isArray(saved.records) && saved.records.length) {
    state.records = saved.records.map(r => ({ coins: toText(r?.coins), score: toText(r?.score) }));
  }
  return state;
}

function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 保存できない環境（ストレージ無効など）では保存しない
  }
}

// ---- 表示 ----

const $ = id => document.getElementById(id);
const fmt = n => n.toLocaleString("ja-JP");
const cloneTemplate = id => $(id).content.firstElementChild.cloneNode(true);
const rowIndex = el => Number(el.closest("[data-index]").dataset.index);

function small(text) {
  const el = document.createElement("small");
  el.textContent = text;
  return el;
}

// 入力欄を赤枠にし、メッセージ欄（あれば）にエラーを表示する。
function showFieldError(input, messageEl, error) {
  input.setAttribute("aria-invalid", error ? "true" : "false");
  if (messageEl) {
    messageEl.textContent = error ?? "";
    messageEl.hidden = !error;
  }
}

function renderResult(el, result) {
  el.classList.toggle("ok", result?.done === true);
  el.classList.toggle("error", Boolean(result?.error));
  if (result === null) {
    el.replaceChildren(small("—"));
  } else if (result.error) {
    el.textContent = result.error;
  } else if (result.done) {
    el.textContent = "達成済み";
  } else {
    el.replaceChildren(`${fmt(result.coins)} コイン`, small(`あと ${fmt(result.diff)}`));
  }
}

const state = loadState();
const stepFields = []; // [{ v: { input, res }, f: { input, res } }, ...]
let targetFields = []; // [{ input, res }, ...]
let recordFields = []; // [{ coins, score, error }, ...]
let calibratedMult = null; // 実測から求めた倍率

function buildSteps() {
  const tbody = $("steps");
  state.steps.forEach((step, i) => {
    const row = cloneTemplate("step-row-template");
    row.dataset.index = i;
    row.querySelector(".step").textContent = `+${i + 1}`;
    const fields = {};
    for (const input of row.querySelectorAll("input")) {
      const key = input.dataset.key;
      input.value = step[key];
      input.setAttribute("aria-label", `+${i + 1} ${STEP_KEYS[key]}`);
      fields[key] = { input, res: row.querySelector(`.res[data-key="${key}"]`) };
    }
    stepFields.push(fields);
    tbody.append(row);
  });

  tbody.addEventListener("input", e => {
    state.steps[rowIndex(e.target)][e.target.dataset.key] = e.target.value;
    update();
  });
}

function renderTargets() {
  const rows = state.targets.map((value, i) => {
    const row = cloneTemplate("target-row-template");
    row.dataset.index = i;
    const label = row.querySelector("label");
    const input = row.querySelector("input");
    label.textContent = `達成値 ${i + 1}`;
    label.htmlFor = input.id = `target-${i}`;
    input.value = value;
    row.querySelector(".btn-del").setAttribute("aria-label", `達成値 ${i + 1} を削除`);
    return row;
  });
  targetFields = rows.map(row => ({ input: row.querySelector("input"), res: row.querySelector(".res") }));
  $("evtargets").replaceChildren(...rows);
}

function renderRecords() {
  const rows = state.records.map((record, i) => {
    const row = cloneTemplate("record-row-template");
    row.dataset.index = i;
    for (const input of row.querySelectorAll("input")) {
      input.id = `record-${input.dataset.key}-${i}`;
      input.previousElementSibling.htmlFor = input.id;
      input.value = record[input.dataset.key];
    }
    row.querySelector(".btn-del").setAttribute("aria-label", `記録 ${i + 1} を削除`);
    return row;
  });
  recordFields = rows.map(row => ({
    coins: row.querySelector('[data-key="coins"]'),
    score: row.querySelector('[data-key="score"]'),
    error: row.querySelector(".field-error"),
  }));
  $("records").replaceChildren(...rows);
}

// 行を追加・削除できる一覧（達成値・実測の記録）の、追加と削除の操作。
function bindListButtons(boxId, addId, list, newItem, render) {
  $(boxId).addEventListener("click", e => {
    const button = e.target.closest(".btn-del");
    if (!button) return;
    list.splice(rowIndex(button), 1);
    if (!list.length) list.push(newItem());
    render();
    update();
  });
  $(addId).addEventListener("click", () => {
    list.push(newItem());
    render();
    update();
  });
}

function bindTargets() {
  $("evtargets").addEventListener("input", e => {
    state.targets[rowIndex(e.target)] = e.target.value;
    update();
  });
  bindListButtons("evtargets", "addTarget", state.targets, () => "", renderTargets);
}

function bindRecords() {
  $("records").addEventListener("input", e => {
    state.records[rowIndex(e.target)][e.target.dataset.key] = e.target.value;
    update();
  });
  bindListButtons("records", "addRecord", state.records, newRecord, renderRecords);
  $("useCalib").addEventListener("click", () => {
    if (calibratedMult === null) return;
    state.mult = String(calibratedMult);
    $("mult").value = state.mult;
    update();
  });
}

function bindSettings() {
  for (const id of SETTING_FIELDS) {
    const input = $(id);
    input.value = state[id];
    input.addEventListener("input", () => {
      state[id] = input.value;
      update();
    });
  }
}

function updateCalibration(bonus) {
  const valid = [];
  state.records.forEach((record, i) => {
    const coins = parseField(record.coins, "coins");
    const score = parseField(record.score, "score");
    const fields = recordFields[i];
    showFieldError(fields.coins, null, coins.error);
    showFieldError(fields.score, null, score.error);
    const error = coins.error ?? score.error;
    fields.error.textContent = error ?? "";
    fields.error.hidden = !error;
    if (coins.value !== null && score.value !== null) valid.push({ coins: coins.value, score: score.value });
  });

  const result = bonus.error ? null : calcMultiplier(valid, bonus.value);
  calibratedMult = result ? result.mult : null;
  $("useCalib").disabled = calibratedMult === null;
  $("calib-result").replaceChildren(
    ...(result
      ? [`実測の倍率: ${result.mult}`,
         small(`${result.count}件の記録（合計 ${fmt(result.coins)} コイン → ${fmt(result.score)} スコア）から計算`)]
      : [small("コイン数と上がったスコアを入れると、倍率を計算します")])
  );
}

// 目標の入力欄ごとに、必要コイン数（または入力エラー）を表示する。
function updateTarget({ input, res }, text, current, rate) {
  const target = parseField(text, "score");
  showFieldError(input, null, target.error);
  renderResult(res, target.error ? { error: target.error } : calcRequired(current, target.value, rate));
}

function update() {
  const mult = parseField(state.mult, "mult");
  const bonus = parseField(state.bonus, "bonus");
  showFieldError($("mult"), $("mult-error"), mult.error);
  showFieldError($("bonus"), $("bonus-error"), bonus.error);
  const rate = bonus.error ? null : coinRate(mult.value, bonus.value);

  updateCalibration(bonus);

  const cur = parseField(state.cur, "score");
  showFieldError($("cur"), $("cur-error"), cur.error);
  state.steps.forEach((step, i) => {
    for (const key of Object.keys(STEP_KEYS)) {
      updateTarget(stepFields[i][key], step[key], cur.value, rate);
    }
  });

  const evcur = parseField(state.evcur, "score");
  showFieldError($("evcur"), $("evcur-error"), evcur.error);
  state.targets.forEach((target, i) => updateTarget(targetFields[i], target, evcur.value, rate));

  saveState(state);
}

bindSettings();
buildSteps();
renderTargets();
bindTargets();
renderRecords();
bindRecords();
update();
