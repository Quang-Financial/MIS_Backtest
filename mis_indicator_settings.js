'use strict';

const MISIndicatorSettings = (() => {
  const storageKey = 'mis.overview.indicatorSettings.v1';
  const defaults = Object.freeze({
    ema: true,
    mfi: true,
    rsi: true,
    fear: false,
    mfiPeriod: 14,
    mfiLow: 20,
    mfiHigh: 80,
    rsiPeriod: 14,
    rsiLow: 30,
    rsiHigh: 70
  });
  const periodValid = value => Number.isInteger(value) && value >= 1 && value <= 365;
  const thresholdsValid = (low, high) =>
    Number.isFinite(low) && Number.isFinite(high) && low >= 0 && high <= 100 && low < high;

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (!saved || typeof saved !== 'object') return { ...defaults };
      const restored = { ...defaults };
      for (const name of ['ema', 'mfi', 'rsi', 'fear']) {
        if (typeof saved[name] === 'boolean') restored[name] = saved[name];
      }
      for (const name of ['mfi', 'rsi']) {
        const period = name + 'Period';
        const low = name + 'Low';
        const high = name + 'High';
        if (periodValid(saved[period])) restored[period] = saved[period];
        if (thresholdsValid(saved[low], saved[high])) {
          restored[low] = saved[low];
          restored[high] = saved[high];
        }
      }
      return restored;
    } catch {
      return { ...defaults };
    }
  }

  let current = load();
  const toggle = document.getElementById('overview-indicator-settings');
  const form = document.getElementById('overview-indicator-form');
  const message = document.getElementById('overview-indicator-message');
  const fields = form.elements;

  function populate() {
    for (const [name, value] of Object.entries(current)) {
      if (typeof value === 'boolean') fields[name].checked = value;
      else fields[name].value = value;
    }
  }

  function commit(settings, successMessage) {
    current = settings;
    try {
      localStorage.setItem(storageKey, JSON.stringify(settings));
      message.textContent = successMessage;
    } catch {
      message.textContent = 'Đã áp dụng cho phiên này. Trình duyệt không lưu được tùy chọn.';
    }
    window.dispatchEvent(new Event('mis-indicator-settings'));
  }

  populate();
  toggle.addEventListener('click', () => {
    form.hidden = !form.hidden;
    toggle.setAttribute('aria-expanded', String(!form.hidden));
    if (form.hidden) {
      populate();
      message.textContent = '';
    }
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    const settings = {};
    for (const [name, value] of Object.entries(defaults)) {
      settings[name] = typeof value === 'boolean' ? fields[name].checked : fields[name].valueAsNumber;
    }
    for (const name of ['mfi', 'rsi']) {
      if (!periodValid(settings[name + 'Period'])) {
        message.textContent = 'Chu kỳ phải là số nguyên từ 1 đến 365.';
        fields[name + 'Period'].focus();
        return;
      }
      if (!thresholdsValid(settings[name + 'Low'], settings[name + 'High'])) {
        message.textContent = 'Ngưỡng dưới phải nhỏ hơn ngưỡng trên và cả hai phải nằm trong khoảng 0–100.';
        fields[name + 'Low'].focus();
        return;
      }
    }
    commit(settings, 'Đã lưu cài đặt chỉ báo.');
  });

  document.getElementById('overview-indicator-reset').addEventListener('click', () => {
    commit({ ...defaults }, 'Đã khôi phục cài đặt chỉ báo mặc định.');
    populate();
  });

  return Object.freeze({ get: () => ({ ...current }) });
})();
