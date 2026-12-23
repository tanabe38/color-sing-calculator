"use strict";

const STORAGE_KEY = "colorsing-score-v1";
const STEP_COUNT = 3;
const STEP_KEYS = { v: "変動値", f: "確定値" };
const SETTING_FIELDS = ["mult", "bonus", "cur", "evcur"];

// ---- 計算 ----

const toText = value => (value == null ? "" : String(value));

function toNumber(value) {
  if (value === "" || value == null) return null;
  const n = Number(value);
  return Number.isNaN(n) ? null : n;
}

// 1コインあたりのスコア（倍率 × (1 + 推しボーナス)）。計算できないときは null。
function coinRate(mult, bonus) {
  const m = toNumber(mult);
  if (m === null || m <= 0) return null;
  const rate = m * (1 + (toNumber(bonus) ?? 0) / 100);
  return rate > 0 ? rate : null;
}

// 目標までの必要コイン数。入力が足りないときは null。
function calcRequired(current, target, rate) {
  if (current === null || target === null || rate === null) return null;
  const diff = target - current;
  if (diff <= 0) return { done: true };
  return { done: false, diff, coins: Math.ceil(diff / rate) };
}

// ---- 保存 ----

function defaultState() {
  return {
    mult: "3.5",
    bonus: "0",
    cur: "",
    steps: Array.from({ length: STEP_COUNT }, () => ({ v: "", f: "" })),
    evcur: "",
    targets: [""],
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

function renderResult(el, result) {
  el.classList.toggle("ok", result?.done === true);
  if (result === null) {
    el.replaceChildren(small("—"));
  } else if (result.done) {
    el.textContent = "達成済み";
  } else {
    el.replaceChildren(`${fmt(result.coins)} コイン`, small(`あと ${fmt(result.diff)}`));
  }
}

const state = loadState();
const stepResults = []; // [{ v: 結果要素, f: 結果要素 }, ...]
let targetResults = []; // [結果要素, ...]

function buildSteps() {
  const tbody = $("steps");
  state.steps.forEach((step, i) => {
    const row = cloneTemplate("step-row-template");
    row.dataset.index = i;
    row.querySelector(".step").textContent = `+${i + 1}`;
    const results = {};
    for (const input of row.querySelectorAll("input")) {
      const key = input.dataset.key;
      input.value = step[key];
      input.setAttribute("aria-label", `+${i + 1} ${STEP_KEYS[key]}`);
      results[key] = row.querySelector(`.res[data-key="${key}"]`);
    }
    stepResults.push(results);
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
  targetResults = rows.map(row => row.querySelector(".res"));
  $("evtargets").replaceChildren(...rows);
}

function bindTargets() {
  const box = $("evtargets");
  box.addEventListener("input", e => {
    state.targets[rowIndex(e.target)] = e.target.value;
    update();
  });
  box.addEventListener("click", e => {
    const button = e.target.closest(".btn-del");
    if (!button) return;
    state.targets.splice(rowIndex(button), 1);
    if (!state.targets.length) state.targets.push("");
    renderTargets();
    update();
  });
  $("addTarget").addEventListener("click", () => {
    state.targets.push("");
    renderTargets();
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

function update() {
  const rate = coinRate(state.mult, state.bonus);

  const cur = toNumber(state.cur);
  state.steps.forEach((step, i) => {
    for (const key of Object.keys(STEP_KEYS)) {
      renderResult(stepResults[i][key], calcRequired(cur, toNumber(step[key]), rate));
    }
  });

  const evcur = toNumber(state.evcur);
  state.targets.forEach((target, i) => {
    renderResult(targetResults[i], calcRequired(evcur, toNumber(target), rate));
  });

  saveState(state);
}

bindSettings();
buildSteps();
renderTargets();
bindTargets();
update();
