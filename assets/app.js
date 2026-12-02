(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var DEFAULT_INPUTS = {
    name: '',
    buyPrice: '10.00',
    shares: '1000',
    sellPrice: '11.00',
    sellShares: '1000',
    commissionRate: '2.5',
    minCommission: '5',
    stampRate: '0.5',
    transferRate: '0.1',
    targetRate: '10'
  };

  var STORE_KEY = 'stock-calc-v1';
  var targetRate = 10;

  /* ---------- 工具 ---------- */
  function round2(v) { return Math.round((v + Number.EPSILON) * 100) / 100; }

  function fmt(v, digits) {
    if (!isFinite(v)) return '--';
    return Number(v).toLocaleString('zh-CN', {
      minimumFractionDigits: digits === undefined ? 2 : digits,
      maximumFractionDigits: digits === undefined ? 2 : digits
    });
  }

  function num(id) {
    var v = parseFloat($(id).value);
    return isFinite(v) ? v : 0;
  }

  function tone(v) {
    if (v > 0.005) return 'up';
    if (v < -0.005) return 'down';
    return 'flat';
  }

  function signed(v, digits) {
    var s = fmt(Math.abs(v), digits);
    if (v > 0.005) return '+' + s;
    if (v < -0.005) return '-' + s;
    return s;
  }

  /* ---------- 费用模型 ---------- */
  function readFees() {
    return {
      commissionRate: Math.max(num('commission-rate'), 0) / 10000,
      minCommission: Math.max(num('min-commission'), 0),
      stampRate: Math.max(num('stamp-rate'), 0) / 1000,
      transferRate: Math.max(num('transfer-rate'), 0) / 10000
    };
  }

  // 买入：佣金（含最低收费）+ 过户费
  function calcBuy(price, shares, f) {
    var amount = price * shares;
    var commission = amount > 0 ? Math.max(round2(amount * f.commissionRate), f.minCommission) : 0;
    var transfer = round2(amount * f.transferRate);
    var total = round2(amount + commission + transfer);
    return {
      amount: round2(amount),
      commission: round2(commission),
      transfer: transfer,
      total: total,
      avgPrice: shares > 0 ? total / shares : 0
    };
  }

  // 卖出：佣金 + 印花税（单边）+ 过户费
  function calcSell(price, shares, f) {
    var amount = price * shares;
    var commission = amount > 0 ? Math.max(round2(amount * f.commissionRate), f.minCommission) : 0;
    var stamp = round2(amount * f.stampRate);
    var transfer = round2(amount * f.transferRate);
    var fees = round2(commission + stamp + transfer);
    return {
      amount: round2(amount),
      commission: round2(commission),
      stamp: stamp,
      transfer: transfer,
      fees: fees,
      net: round2(amount - fees)
    };
  }

  // 二分法反推：净到账 >= 目标金额 的最低卖出价（向上取到分）
  function solveSellPrice(targetNet, shares, f) {
    if (!(shares > 0) || !(targetNet > 0)) return null;
    var lo = 0.01;
    var hi = Math.max(targetNet / shares, 0.02);
    var guard = 0;
    while (calcSell(hi, shares, f).net < targetNet && guard < 40) {
      hi *= 2;
      guard++;
    }
    for (var i = 0; i < 80; i++) {
      var mid = (lo + hi) / 2;
      if (calcSell(mid, shares, f).net >= targetNet) hi = mid; else lo = mid;
    }
    var price = Math.ceil(hi * 100 - 1e-9) / 100;
    while (calcSell(price, shares, f).net < targetNet) price = round2(price + 0.01);
    return price;
  }

  /* ---------- 渲染 ---------- */
  function setText(id, text) { $(id).textContent = text; }

  function paint(id, cls) {
    var el = $(id);
    el.classList.remove('up', 'down', 'flat');
    el.classList.add(cls);
  }

  function render() {
    var f = readFees();
    var buyPrice = num('buy-price');
    var shares = num('shares');
    var sellPrice = num('sell-price');
    var sellShares = num('sell-shares');

    setText('fees-summary',
      '万' + fmt(f.commissionRate * 10000, 1) + ' / 最低 ' + fmt(f.minCommission, 0) + ' 元');

    var errors = [];
    if (!(buyPrice > 0)) errors.push('买入价需大于 0');
    if (!(shares > 0)) errors.push('持仓股数需大于 0');
    if (!(sellPrice > 0)) errors.push('卖出价需大于 0');
    if (!(sellShares > 0)) errors.push('卖出股数需大于 0');
    if (sellShares > shares + 1e-6) errors.push('卖出股数不能超过持仓股数');

    var errBox = $('error-box');
    if (errors.length) {
      errBox.hidden = false;
      errBox.textContent = errors.join('；');
    } else {
      errBox.hidden = true;
    }

    var buy = calcBuy(buyPrice > 0 ? buyPrice : 0, shares > 0 ? shares : 0, f);
    var sell = calcSell(sellPrice > 0 ? sellPrice : 0, sellShares > 0 ? sellShares : 0, f);

    // 买入
    setText('r-total-cost', fmt(buy.total));
    setText('r-buy-amount', fmt(buy.amount));
    setText('r-buy-commission', fmt(buy.commission));
    setText('r-buy-transfer', fmt(buy.transfer));
    setText('r-avg-price', fmt(buy.avgPrice, 3));

    // 卖出 & 收益
    var costBasis = buy.avgPrice * (sellShares > 0 ? sellShares : 0);
    var profit = round2(sell.net - costBasis);
    var profitRate = costBasis > 0 ? (profit / costBasis) * 100 : 0;

    setText('r-profit', signed(profit));
    paint('r-profit', tone(profit));
    setText('r-profit-rate', signed(profitRate) + '%');
    paint('r-profit-rate', tone(profit));
    setText('r-sell-amount', fmt(sell.amount));
    setText('r-sell-commission', fmt(sell.commission));
    setText('r-sell-stamp', fmt(sell.stamp));
    setText('r-sell-transfer', fmt(sell.transfer));
    setText('r-sell-fees', fmt(sell.fees));
    setText('r-sell-net', fmt(sell.net));

    // 费用占比
    var feeTotal = sell.fees;
    var pct = function (v) { return feeTotal > 0 ? (v / feeTotal) * 100 : 0; };
    $('seg-commission').style.width = pct(sell.commission) + '%';
    $('seg-stamp').style.width = pct(sell.stamp) + '%';
    $('seg-transfer').style.width = pct(sell.transfer) + '%';
    $('fee-legend').innerHTML =
      '<span><i style="background:#4f8cff"></i>佣金 ' + fmt(sell.commission) + '</span>' +
      '<span><i style="background:#ffb03a"></i>印花税 ' + fmt(sell.stamp) + '</span>' +
      '<span><i style="background:#22d3ee"></i>过户费 ' + fmt(sell.transfer) + '</span>' +
      '<span>合计 ' + fmt(sell.fees) + ' 元</span>';

    // 保本价 / 目标价
    targetRate = Math.max(num('target-rate'), 0);
    syncChips();
    var effectiveShares = sellShares > 0 ? sellShares : shares;
    var breakeven = solveSellPrice(costBasis, effectiveShares, f);
    var targetPrice = solveSellPrice(costBasis * (1 + targetRate / 100), effectiveShares, f);

    setText('r-breakeven', breakeven === null ? '--' : fmt(breakeven));
    setText('r-breakeven-note', breakeven === null
      ? '请输入有效参数'
      : '较买入价 +' + fmt((breakeven / buyPrice - 1) * 100) + '%，卖出即不亏');
    setText('r-target-price', targetPrice === null ? '--' : fmt(targetPrice));
    setText('r-target-note', targetPrice === null
      ? '请输入有效的目标收益率'
      : '目标净收益约 ' + signed(costBasis * targetRate / 100) + ' 元（未计四舍五入差）');

    renderTable(buy, f, sellPrice, effectiveShares, breakeven);

    window.__calc = { buy: buy, sell: sell, profit: profit, profitRate: profitRate, breakeven: breakeven, targetPrice: targetPrice, fees: f };
  }

  function renderTable(buy, f, sellPrice, sellShares, breakeven) {
    var tbody = $('table-body');
    tbody.innerHTML = '';
    if (!(buy.avgPrice > 0) || !(sellShares > 0)) return;

    var base = buy.avgPrice;
    var rows = [];
    for (var k = -5; k <= 5; k++) {
      var price = Math.max(round2(base * (1 + k * 0.02)), 0.01);
      rows.push(price);
    }

    var prevProfit = -Infinity;
    var currentRow = null;

    rows.forEach(function (price) {
      var s = calcSell(price, sellShares, f);
      var cost = base * sellShares;
      var profit = round2(s.net - cost);
      var rate = (profit / cost) * 100;
      var diff = (price / base - 1) * 100;

      var tr = document.createElement('tr');
      var isBreakeven = prevProfit < 0 && profit >= 0;
      if (isBreakeven) tr.classList.add('is-breakeven');
      if (Math.abs(price - sellPrice) < 0.005) {
        tr.classList.add('is-current');
        currentRow = tr;
      }

      var cells = [
        { text: fmt(price), cls: 'price-cell' },
        { text: signed(diff) + '%', cls: tone(diff) },
        { text: fmt(s.amount) },
        { text: fmt(s.commission) },
        { text: fmt(s.stamp) },
        { text: fmt(s.transfer) },
        { text: fmt(s.fees) },
        { text: fmt(s.net) },
        { text: signed(profit), cls: tone(profit) },
        { text: signed(rate) + '%', cls: tone(profit) }
      ];

      cells.forEach(function (c) {
        var td = document.createElement('td');
        td.textContent = c.text;
        if (c.cls) td.classList.add(c.cls);
        tr.appendChild(td);
      });

      tr.addEventListener('click', function () {
        $('sell-price').value = price.toFixed(2);
        render();
      });

      tbody.appendChild(tr);
      prevProfit = profit;
    });

    $('table-sub').textContent = '以含费成本价 ' + fmt(base, 3) + ' 元为中心，每档 2%';

    if (currentRow && currentRow.scrollIntoView) {
      // 不主动滚动，避免打扰输入
    }
  }

  /* ---------- 交互 ---------- */
  function syncChips() {
    Array.prototype.forEach.call($('target-chips').querySelectorAll('.chip'), function (c) {
      c.classList.toggle('is-active', Math.abs(parseFloat(c.dataset.rate) - targetRate) < 1e-9);
    });
  }

  function bind() {
    var ids = ['stock-name', 'buy-price', 'shares', 'sell-price', 'sell-shares',
      'commission-rate', 'min-commission', 'stamp-rate', 'transfer-rate', 'target-rate'];

    ids.forEach(function (id) {
      $(id).addEventListener('input', function () {
        if (id === 'shares') {
          $('sell-shares').value = $('shares').value;
        }
        render();
        persist();
      });
    });

    // 目标收益率 chips：点击后回填输入框
    var chips = $('target-chips').querySelectorAll('.chip');
    Array.prototype.forEach.call(chips, function (chip) {
      chip.addEventListener('click', function () {
        $('target-rate').value = chip.dataset.rate;
        targetRate = parseFloat(chip.dataset.rate) || 0;
        render();
        persist();
      });
    });

    // 一键填入价格
    Array.prototype.forEach.call(document.querySelectorAll('[data-set-price]'), function (btn) {
      btn.addEventListener('click', function () {
        var data = window.__calc;
        if (!data) return;
        var price = btn.dataset.setPrice === 'target' ? data.targetPrice : data.breakeven;
        if (!price) return;
        $('sell-price').value = price.toFixed(2);
        render();
        persist();
        toast('已填入卖出价 ' + price.toFixed(2) + ' 元');
      });
    });

    $('btn-copy').addEventListener('click', function () {
      var text = buildSummary();
      if (!text) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast('结果已复制'); }, function () { fallbackCopy(text); });
      } else {
        fallbackCopy(text);
      }
    });

    $('btn-reset').addEventListener('click', function () {
      Object.keys(DEFAULT_INPUTS).forEach(function (k) {
        var map = {
          name: 'stock-name', buyPrice: 'buy-price', shares: 'shares', sellPrice: 'sell-price',
          sellShares: 'sell-shares', commissionRate: 'commission-rate', minCommission: 'min-commission',
          stampRate: 'stamp-rate', transferRate: 'transfer-rate'
        };
        $(map[k]).value = DEFAULT_INPUTS[k];
      });
      $('target-rate').value = DEFAULT_INPUTS.targetRate;
      targetRate = parseFloat(DEFAULT_INPUTS.targetRate);
      render();
      persist();
      toast('已恢复默认参数');
    });
  }

  function buildSummary() {
    var d = window.__calc;
    if (!d) return '';
    var name = $('stock-name').value.trim();
    var lines = [];
    lines.push('【股票交易费用计算】' + (name ? ' ' + name : ''));
    lines.push('买入 ' + fmt(num('shares'), 0) + ' 股 @ ' + fmt(num('buy-price')) + ' 元 → 总成本 ' + fmt(d.buy.total) + ' 元（含费成本价 ' + fmt(d.buy.avgPrice, 3) + '）');
    lines.push('卖出 ' + fmt(num('sell-shares'), 0) + ' 股 @ ' + fmt(num('sell-price')) + ' 元 → 净到账 ' + fmt(d.sell.net) + ' 元');
    lines.push('费用：佣金 ' + fmt(d.sell.commission) + ' / 印花税 ' + fmt(d.sell.stamp) + ' / 过户费 ' + fmt(d.sell.transfer) + '，合计 ' + fmt(d.sell.fees) + ' 元');
    lines.push('净收益：' + signed(d.profit) + ' 元（' + signed(d.profitRate) + '%）');
    if (d.breakeven) lines.push('保本卖出价：' + fmt(d.breakeven) + ' 元');
    if (d.targetPrice) lines.push('目标 ' + targetRate + '% 收益率卖出价：' + fmt(d.targetPrice) + ' 元');
    return lines.join('\n');
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast('结果已复制'); } catch (e) { toast('复制失败，请手动选择'); }
    document.body.removeChild(ta);
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1800);
  }

  /* ---------- 本地保存 ---------- */
  var PERSIST_IDS = ['stock-name', 'buy-price', 'shares', 'sell-price', 'sell-shares',
    'commission-rate', 'min-commission', 'stamp-rate', 'transfer-rate', 'target-rate'];

  var persistTimer = null;
  function persist() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(function () {
      try {
        var data = {};
        PERSIST_IDS.forEach(function (id) { data[id] = $(id).value; });
        localStorage.setItem(STORE_KEY, JSON.stringify(data));
      } catch (e) { /* 忽略隐私模式下的存储失败 */ }
    }, 250);
  }

  function restore() {
    var raw;
    try { raw = localStorage.getItem(STORE_KEY); } catch (e) { raw = null; }
    if (!raw) return;
    var data;
    try { data = JSON.parse(raw); } catch (e) { return; }
    PERSIST_IDS.forEach(function (id) {
      var el = $(id);
      if (el && typeof data[id] === 'string' && data[id] !== '') el.value = data[id];
    });
    // 兼容旧版本仅存数值的 targetRate
    if (typeof data.targetRate === 'number' && !data['target-rate']) {
      $('target-rate').value = data.targetRate;
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    restore();
    bind();
    render();
  });
})();
