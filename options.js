const DEFAULT_SECONDS = 15;
const MIN_SECONDS = 5;
const MAX_SECONDS = 180;

const rangeEl = document.getElementById('secondsRange');
const inputEl = document.getElementById('secondsInput');
const formattedEl = document.getElementById('formattedValue');
const statusEl = document.getElementById('status');
const saveBtn = document.getElementById('saveBtn');
const presetButtons = document.querySelectorAll('.preset-btn');

function clampSeconds(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return DEFAULT_SECONDS;
  return Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, Math.round(num)));
}

function formatDuration(seconds) {
  if (seconds < 60) {
    return `${seconds}秒`;
  }
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return secs === 0 ? `${seconds}秒（${mins}分）` : `${seconds}秒（${mins}分${secs}秒）`;
}

function syncUI(seconds) {
  const clamped = clampSeconds(seconds);
  rangeEl.value = String(clamped);
  inputEl.value = String(clamped);
  formattedEl.textContent = formatDuration(clamped);
}

let statusTimer = null;
function showStatus(text) {
  statusEl.textContent = text;
  if (statusTimer) clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    statusEl.textContent = '';
  }, 2000);
}

async function saveSettings(seconds) {
  const clamped = clampSeconds(seconds);
  syncUI(clamped);
  await chrome.storage.local.set({ maxScrollSeconds: clamped });
  showStatus('保存しました');
}

chrome.storage.local.get({ maxScrollSeconds: DEFAULT_SECONDS }, (result) => {
  syncUI(result.maxScrollSeconds);
});

rangeEl.addEventListener('input', () => {
  syncUI(rangeEl.value);
});

inputEl.addEventListener('input', () => {
  const num = Number(inputEl.value);
  if (Number.isFinite(num) && num >= MIN_SECONDS && num <= MAX_SECONDS) {
    rangeEl.value = String(Math.round(num));
    formattedEl.textContent = formatDuration(Math.round(num));
  }
});

inputEl.addEventListener('blur', () => {
  syncUI(inputEl.value);
});

presetButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const sec = Number(btn.dataset.seconds);
    saveSettings(sec);
  });
});

saveBtn.addEventListener('click', () => {
  saveSettings(inputEl.value);
});
