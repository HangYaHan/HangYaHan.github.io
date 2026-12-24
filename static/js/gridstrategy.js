(() => {
    const root = document.getElementById('grid-strategy');
    if (!root) return;
    const get = id => document.getElementById(`gs-${id}`);
    const number = id => get(id).valueAsNumber;
    const fmt = value => Number.isFinite(value) ? value.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '—';
    const pct = value => `${fmt(value * 100)}%`;
    const signed = value => `${value > 0 ? '+' : ''}${fmt(value)}`;
    const canvas = get('chart');
    const workerURL = new URL('gridworker.js', document.currentScript.src);
    const model = GridModel;
    let worker, timer, current, sample, request = 0, mode = 'analysis', direction = 'balanced';

    function settings() {
        return {
            price: number('price'), cash: number('cash'), holding: number('holding'),
            up: number('up') / 100, down: number('down') / 100, buy: number('buy'), sell: number('sell'),
            minHolding: number('min'), maxHolding: get('max').value === '' ? Infinity : number('max'),
            vol: number('vol') / 100, days: number('days'), fee: number('fee') / 100, lot: number('lot')
        };
    }

    function validate(s, planning) {
        const inputs = [...root.querySelectorAll('input[type="number"]')].filter(input => !input.closest('[hidden]') && !(input === get('max') && input.value === ''));
        if (!inputs.every(input => input.checkValidity() && Number.isFinite(input.valueAsNumber))) return '请检查输入数值。';
        if (s.minHolding > s.holding || s.holding > s.maxHolding || s.minHolding >= s.maxHolding) return '当前持仓应处于有效的最低与最高仓位之间。';
        if (!planning && (s.buy % s.lot || s.sell % s.lot)) return '买卖数量应为最小委托单位的整数倍。';
        if (planning) {
            const target = number('target');
            if (s.maxHolding - s.minHolding < s.lot) return '仓位区间太窄，无法容纳当前策略的委托单位。';
            if (target < s.minHolding || target > s.maxHolding) return '目标持仓应处于设定的仓位区间内。';
            if (direction === 'build' && target <= s.holding) return '建仓目标应大于当前持仓。';
            if (direction === 'reduce' && target >= s.holding) return '减仓目标应小于当前持仓。';
            if (direction === 'balanced' && target !== s.holding) return '均衡策略的目标持仓应等于当前持仓。';
        }
        return '';
    }

    function stopWorker() {
        clearTimeout(timer);
        if (worker) { worker.terminate(); worker = null; }
        request++;
        get('plan').disabled = false;
    }

    function launch(type, s, target, selectedDirection) {
        stopWorker();
        const id = request;
        get('status').textContent = type === 'plan' ? '正在比较候选网格…' : '正在模拟 256 条价格路径…';
        get('plan').disabled = type === 'plan';
        worker = new Worker(workerURL);
        worker.onmessage = ({ data }) => {
            if (data.id !== request) return;
            get('plan').disabled = false;
            if (data.error) { get('status').textContent = data.error; return; }
            if (type === 'plan') renderPlan(data.result);
            else renderStats(data.result);
            worker.terminate();
            worker = null;
        };
        worker.onerror = () => {
            get('status').textContent = '模拟运行失败。请调整参数后重试。';
            get('plan').disabled = false;
            worker?.terminate();
            worker = null;
        };
        worker.postMessage({ id, type, settings: s, target, direction: selectedDirection });
    }

    function renderStats(stats) {
        get('status').textContent = `${stats.samples} 条模拟路径 · ${current.days} 个交易日`;
        const initialValue = current.cash + current.holding * current.price;
        get('results').innerHTML = `<dl class="gs-result-list">
            <div><dt>平均实际成交</dt><dd>${fmt(stats.trades)} 次</dd></div>
            <div><dt>平均配对净收益</dt><dd>${signed(stats.pairProfit)} 元</dd></div>
            <div><dt>平均总盈亏</dt><dd>${signed(stats.profit)} 元</dd></div>
            <div><dt>期内平均收益率</dt><dd>${initialValue > 0 ? pct(stats.profit / initialValue) : '—'}</dd></div>
            <div><dt>相对持有不动</dt><dd>${signed(stats.excess)} 元</dd></div>
            <div><dt>期末平均仓位</dt><dd>${fmt(stats.holding)} 股</dd></div>
            <div><dt>资金不足概率</dt><dd>${pct(stats.capital)}</dd></div>
            <div><dt>可卖仓位不足概率</dt><dd>${pct(stats.stock)}</dd></div>
            <div><dt>持仓触及上限概率</dt><dd>${pct(stats.cap)}</dd></div>
            ${mode === 'plan' ? `<div><dt>目标达成概率</dt><dd>${pct(stats.success)}</dd></div>` : ''}
        </dl>`;
    }

    function renderBoundaries(s) {
        const b = model.boundaries(s);
        const cashText = Number.isFinite(b.cashGrids) ? `−${pct(b.cashFall)}` : '无有限耗尽点';
        get('boundaries').innerHTML = `<article class="gs-boundary">
            <span>资金耗尽边界</span><strong>${cashText}</strong>
            <small>${Number.isFinite(b.cashGrids) ? `可连续买入 ${fmt(b.cashGrids)} 格，之后资金不足下一笔。` : '理论连续下跌总资金需求已覆盖。'}</small>
            <p>实际限制：${b.downReason} · ${fmt(b.downGrids)} 格<br>${fmt(b.downPrice)} 元 · 占用 ${fmt(b.usedCash)} 元</p>
        </article><article class="gs-boundary">
            <span>可卖仓位耗尽边界</span><strong>+${pct(b.stockRise)}</strong>
            <small>可连续卖出 ${fmt(b.stockGrids)} 格，保留至少 ${fmt(s.minHolding)} 股。</small>
            <p>实际限制：${b.upReason} · ${fmt(b.upGrids)} 格<br>${fmt(b.upPrice)} 元 · 剩余 ${fmt(s.holding - b.soldShares)} 股</p>
        </article>`;
        const t = model.theory(s);
        get('theory').innerHTML = `<div class="gs-theory"><span>理想触发频率</span><strong>${fmt(t.daily)} 次/日</strong><small>${s.days} 个交易日约 ${fmt(t.triggers)} 次</small></div>`;
    }

    function draw() {
        const bounds = canvas.getBoundingClientRect();
        if (!bounds.width || !bounds.height) return;
        const scale = window.devicePixelRatio || 1;
        canvas.width = Math.round(bounds.width * scale);
        canvas.height = Math.round(bounds.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        if (!current || !sample) return;
        const { price, up, down, vol, days } = current;
        const style = getComputedStyle(root);
        const color = key => style.getPropertyValue(key).trim();
        const left = 12, right = bounds.width - 67, top = 14, bottom = bounds.height - 27;
        const sigma = vol * Math.sqrt(days / 252);
        let low = Math.max(.00001, price * Math.min(.95, 1 - sigma));
        let high = price * Math.max(1.05, 1 + sigma);
        for (const p of sample.path) { low = Math.min(low, p); high = Math.max(high, p); }
        const pad = (high - low) * .06;
        low = Math.max(.00001, low - pad);
        high += pad;
        const y = p => top + (high - p) / (high - low) * (bottom - top);
        const x = index => left + index / (sample.path.length - 1) * (right - left);
        const region = color('--ui-pill-bg');
        const text = color('--g-text');
        const muted = color('--g-text-muted');
        const border = color('--g-border');
        ctx.fillStyle = region;
        const bandTop = Math.min(high, price * (1 + sigma));
        const bandBottom = Math.max(low, price * (1 - sigma));
        if (bandTop > bandBottom) ctx.fillRect(left, y(bandTop), right - left, y(bandBottom) - y(bandTop));
        function line(p, stroke, dash = []) {
            ctx.strokeStyle = stroke;
            ctx.lineWidth = 1;
            ctx.setLineDash(dash);
            ctx.beginPath(); ctx.moveTo(left, y(p)); ctx.lineTo(right, y(p)); ctx.stroke();
        }
        for (const [ratio, bound] of [[1 + up, high], [1 - down, low]]) {
            const count = Math.max(0, Math.floor(Math.log(bound / price) / Math.log(ratio)));
            const stride = Math.max(1, Math.ceil(count / 40));
            for (let index = 1; index <= count; index += stride) line(price * ratio ** index, border, ratio < 1 ? [3, 4] : []);
        }
        line(price, text, [6, 3]);
        ctx.setLineDash([]);
        ctx.strokeStyle = text;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        sample.path.forEach((p, i) => { if (i === 0) ctx.moveTo(x(i), y(p)); else ctx.lineTo(x(i), y(p)); });
        ctx.stroke();
        for (const event of sample.events) {
            ctx.beginPath(); ctx.arc(x(event.index), y(event.price), 2.7, 0, Math.PI * 2);
            if (event.side === 'sell') { ctx.fillStyle = text; ctx.fill(); }
            else { ctx.strokeStyle = text; ctx.lineWidth = 1; ctx.stroke(); }
        }
        ctx.fillStyle = muted; ctx.font = '11px sans-serif'; ctx.textBaseline = 'middle';
        for (let i = 0; i < 5; i++) {
            const p = high - i * (high - low) / 4;
            ctx.fillText(fmt(p), right + 8, y(p));
        }
        ctx.fillText('0 日', left, bottom + 15);
        ctx.textAlign = 'right'; ctx.fillText(`${days} 日`, right, bottom + 15); ctx.textAlign = 'left';
    }

    function renderGrid(s) {
        current = s;
        root.dataset.hasResult = 'true';
        const path = model.paths(s, 1)[0];
        sample = { path, events: model.replay(s, path, true).events };
        const dayVol = s.vol / Math.sqrt(252);
        get('base').textContent = `${fmt(s.price)} 元`;
        get('day-vol').textContent = pct(dayVol);
        get('month-vol').textContent = pct(dayVol * Math.sqrt(20));
        const paired = Math.min(s.buy, s.sell);
        const firstBuy = s.price * (1 - s.down);
        const firstSell = s.price * (1 + s.up);
        const rebuy = firstSell * (1 - s.down);
        get('cycle-up').textContent = pct(s.up);
        get('cycle-up-detail').textContent = `${fmt(firstBuy * s.up * paired)} 元 / ${fmt(paired)} 股（毛收益）`;
        get('cycle-down').textContent = pct(s.down / (1 - s.down));
        get('cycle-down-detail').textContent = `${fmt((firstSell - rebuy) * paired)} 元 / ${fmt(paired)} 股（毛收益）`;
        get('cycle-note').textContent = `每轮净持仓变化 ${signed(s.buy - s.sell)} 股。图中的实心点为卖出成交，空心点为买入成交。`;
        renderBoundaries(s);
        draw();
    }

    function clearResults() {
        current = null; sample = null;
        root.dataset.hasResult = 'false';
        draw();
        for (const id of ['base', 'cycle-up', 'cycle-down', 'day-vol', 'month-vol']) get(id).textContent = '—';
        for (const id of ['cycle-up-detail', 'cycle-down-detail', 'cycle-note', 'boundaries', 'theory', 'results']) get(id).textContent = '';
        get('plan-results').textContent = '';
        get('plan-output').hidden = true;
        get('recipe').hidden = true;
    }

    function selectPlan(candidate, index) {
        const s = candidate.settings;
        for (const key of ['up', 'down', 'buy', 'sell']) get(key).value = key === 'up' || key === 'down' ? Number((s[key] * 100).toFixed(6)) : s[key];
        root.querySelectorAll('[data-candidate]').forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
        renderGrid(s);
        renderStats(candidate.stats);
        get('recipe').hidden = false;
        get('copy').textContent = '复制参数';
        get('recipe-text').textContent = [
            '网格交易条件单（按百分比）',
            `初始基准价：${fmt(s.price)} 元`,
            `股价每涨 ${pct(s.up)}，卖出 ${fmt(s.sell)} 股`,
            `股价每跌 ${pct(s.down)}，买入 ${fmt(s.buy)} 股`,
            `最小底仓：${fmt(s.minHolding)} 股；最大持仓：${Number.isFinite(s.maxHolding) ? fmt(s.maxHolding) + ' 股' : '不限制'}`,
            `规划可用资金：${fmt(s.cash)} 元；目标持仓：${fmt(number('target'))} 股`
        ].join('\n');
    }

    function renderPlan(result) {
        if (!result.finalists.length) {
            get('status').textContent = '未找到同时满足费用、委托单位和仓位约束的候选网格。';
            return;
        }
        const names = { dense: '激进 · 窄网格', medium: '稳健 · 边界优先', wide: '宽距 · 低换手' };
        get('plan-output').hidden = false;
        const fewer = result.finalists.length < 3 ? ' 当前可行间距不足三个密度区间。' : '';
        get('plan-results').innerHTML = `<p class="gs-muted">比较了 ${result.tested} 套候选参数；使用独立的 256 条路径复核 ${result.validated} 套。${fewer}</p><div class="gs-candidates">${result.finalists.map((candidate, index) => {
            const s = candidate.settings;
            const stats = candidate.stats;
            return `<button type="button" data-candidate="${index}" aria-pressed="false"><span>${names[candidate.profile]}</span><strong>${pct(stats.success)} 达成率</strong><small>跌 ${pct(s.down)} 买 ${fmt(s.buy)} 股<br>涨 ${pct(s.up)} 卖 ${fmt(s.sell)} 股</small><small>资金或仓位受限 ${pct(stats.blocked)}<br>理论 / 模拟日均成交 ${fmt(model.theory(s).daily)} / ${fmt(stats.trades / s.days)} 次<br>配对净收益 ${signed(stats.pairProfit)} 元<br>总盈亏 ${signed(stats.profit)} 元</small></button>`;
        }).join('')}</div>`;
        root.querySelectorAll('[data-candidate]').forEach((button, index) => button.addEventListener('click', () => selectPlan(result.finalists[index], index)));
        selectPlan(result.finalists[0], 0);
    }

    function refresh() {
        stopWorker();
        const s = settings();
        const problem = validate(s, mode === 'plan');
        get('error').textContent = problem;
        clearResults();
        if (problem) { get('status').textContent = problem; return; }
        get('day-vol').textContent = pct(s.vol / Math.sqrt(252));
        get('month-vol').textContent = pct(s.vol * Math.sqrt(20 / 252));
        if (mode === 'plan') {
            get('status').textContent = '设定目标及边界后，生成方案。';
            return;
        }
        renderGrid(s);
        get('status').textContent = '等待模拟…';
        timer = setTimeout(() => launch('analysis', s, s.holding, 'balanced'), 180);
    }

    function chooseMode(next) {
        if (next === mode) return;
        mode = next;
        root.dataset.mode = mode;
        get('manual').hidden = mode === 'plan';
        get('planning').hidden = mode !== 'plan';
        get('plan-output').hidden = true;
        get('plan').hidden = mode !== 'plan';
        root.querySelectorAll('[data-grid-mode]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.gridMode === mode)));
        if (mode === 'plan') chooseDirection(direction);
        else refresh();
    }

    function chooseDirection(next) {
        direction = next;
        root.querySelectorAll('[data-direction]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.direction === direction)));
        const s = settings();
        const suggestedMax = Number.isFinite(s.maxHolding) ? s.maxHolding : s.holding + Math.floor(s.cash / s.price / s.lot) * s.lot;
        get('target').value = direction === 'build' ? Math.round((s.holding + suggestedMax) / 2)
            : direction === 'reduce' ? Math.round((s.holding + s.minHolding) / 2) : s.holding;
        refresh();
    }

    root.addEventListener('input', event => {
        if (event.target.id === 'gs-code') return;
        if (mode === 'plan' && event.target.id === 'gs-holding' && direction === 'balanced') get('target').value = number('holding');
        refresh();
    });
    root.querySelectorAll('[data-grid-mode]').forEach(button => button.addEventListener('click', () => chooseMode(button.dataset.gridMode)));
    root.querySelectorAll('[data-direction]').forEach(button => button.addEventListener('click', () => chooseDirection(button.dataset.direction)));
    root.querySelectorAll('[data-vol]').forEach(button => button.addEventListener('click', () => { get('vol').value = button.dataset.vol; refresh(); }));
    get('plan').addEventListener('click', () => {
        const s = settings();
        const error = validate(s, true);
        if (error) { get('error').textContent = error; return; }
        clearResults();
        launch('plan', s, number('target'), direction);
    });
    get('copy').addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(get('recipe-text').textContent); get('copy').textContent = '已复制'; }
        catch { get('copy').textContent = '请手动选中复制'; }
    });
    new ResizeObserver(draw).observe(canvas);
    new MutationObserver(draw).observe(document.body, { attributes: true, attributeFilter: ['theme'] });
    refresh();
})();
