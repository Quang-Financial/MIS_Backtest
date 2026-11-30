(function (root) {
  'use strict';

  const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 8 });
  const indicator = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
  const isoDate = time => new Date(time).toISOString().slice(0, 10);

  function create({ canvases, output, redraw }) {
    const views = new Map();
    let asset;
    let chart;
    let selectedTime = null;

    function selectedIndex() {
      return chart?.bars.findIndex(bar => bar.t === selectedTime) ?? -1;
    }

    function showSelection() {
      const index = selectedIndex();
      output.hidden = index < 0;
      if (index < 0) {
        output.textContent = '';
        return;
      }
      const bar = chart.bars[index];
      const start = isoDate(bar.t);
      const end = isoDate(bar.end - 1);
      const period = start === end ? start : start + ' đến ' + end;
      const parts = [
        asset + ' · ' + period + ' UTC' + (bar.provisional ? ' (chưa đóng)' : ''),
        'Mở ' + number.format(bar.o),
        'Cao ' + number.format(bar.h),
        'Thấp ' + number.format(bar.l),
        'Đóng ' + number.format(bar.c)
      ];
      const add = (label, value) => parts.push(label + ': ' +
        (Number.isFinite(value) ? indicator.format(value) : 'Chưa có dữ liệu'));
      if (chart.settings.ema) add('EMA200W', chart.ema[index]);
      if (chart.settings.mfi) add('MFI', chart.mfi[index]);
      if (chart.settings.rsi) add('RSI', chart.rsi[index]);
      if (chart.settings.fear) add('Fear & Greed', chart.fear[index]);
      output.textContent = parts.join(' · ');
    }

    function select(index) {
      const nextTime = chart?.bars[index]?.t ?? null;
      if (nextTime === selectedTime) return;
      selectedTime = nextTime;
      showSelection();
      redraw();
    }

    for (const [name, canvas] of Object.entries(canvases)) {
      canvas.tabIndex = 0;
      canvas.setAttribute('aria-describedby', output.id);
      canvas.addEventListener('click', event => {
        const view = views.get(name);
        if (!view || !chart?.bars.length) return;
        const rect = canvas.getBoundingClientRect();
        if (!rect.width) return;
        const position = (event.clientX - rect.left) * view.width / rect.width;
        if (position < view.left || position > view.right) return;
        canvas.parentElement.after(output);
        select(Math.min(chart.bars.length - 1, Math.floor((position - view.left) / view.step)));
      });
      canvas.addEventListener('keydown', event => {
        if (!chart?.bars.length) return;
        const last = chart.bars.length - 1;
        const current = selectedIndex();
        let target;
        switch (event.key) {
          case 'ArrowLeft': target = current < 0 ? last : Math.max(0, current - 1); break;
          case 'ArrowRight': target = current < 0 ? 0 : Math.min(last, current + 1); break;
          case 'Home': target = 0; break;
          case 'End': target = last; break;
          case 'Escape': target = -1; break;
          default: return;
        }
        event.preventDefault();
        if (target >= 0) canvas.parentElement.after(output);
        select(target);
      });
    }

    function update(nextAsset, nextChart) {
      if (asset !== nextAsset || chart?.timeframe !== nextChart.timeframe) selectedTime = null;
      asset = nextAsset;
      chart = nextChart;
      if (selectedIndex() < 0) selectedTime = null;
      if (output.parentElement.closest('[hidden]')) canvases.price.parentElement.after(output);
      views.clear();
      showSelection();
    }

    function overlay(name, view, scale, fearScale) {
      views.set(name, view);
      const index = selectedIndex();
      if (index < 0) return;
      const { ctx, left, right, top, bottom, x } = view;
      const horizontal = x(index);
      const value = name === 'price' ? chart.bars[index].c : chart[name][index];
      ctx.save();
      ctx.strokeStyle = '#244c60';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(horizontal, top);
      ctx.lineTo(horizontal, bottom);
      if (Number.isFinite(value)) {
        const vertical = scale(value);
        ctx.moveTo(left, vertical);
        ctx.lineTo(right, vertical);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      function dot(vertical, color) {
        ctx.beginPath();
        ctx.arc(horizontal, vertical, 3, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.stroke();
      }
      if (Number.isFinite(value)) dot(scale(value), '#244c60');
      if (name === 'price' && fearScale && Number.isFinite(chart.fear[index])) {
        dot(fearScale(chart.fear[index]), '#6c4b1b');
      }
      ctx.restore();
    }

    return { update, overlay };
  }

  const api = { create };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MISOverviewInteraction = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
