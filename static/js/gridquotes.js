(() => {
    const get = id => document.getElementById('gs-' + id);
    const button = get('lookup');
    if (!button) return;
    const codeInput = get('code');
    const status = get('quote-status');
    const choices = get('quote-choices');

    function symbol(value) {
        const match = value.trim().toLowerCase().match(/^(sh|sz|bj)?(\d{6})$/);
        if (!match) throw new Error('请输入六位证券代码，或 sh、sz、bj 加代码。');
        const code = match[2];
        const market = match[1] || (/^(5|6|9[01])/.test(code) ? 'sh' : /^(4|8|92)/.test(code) ? 'bj' : 'sz');
        return { code, market };
    }

    // Isolate the provider's JSONP script from the blog's document and storage.
    function jsonp(url, callback, assignment = false) {
        return new Promise((resolve, reject) => {
            const frame = document.createElement('iframe');
            frame.hidden = true;
            frame.setAttribute('sandbox', 'allow-scripts');
            const finish = (error, data) => {
                clearTimeout(timer);
                window.removeEventListener('message', receive);
                frame.remove();
                if (error) reject(error); else resolve(data);
            };
            const receive = event => {
                if (event.source !== frame.contentWindow || event.data?.kind !== 'grid-quotes') return;
                finish(event.data.error ? new Error(event.data.error) : null, event.data.data);
            };
            const timer = setTimeout(() => finish(new Error('行情接口超时')), 8000);
            window.addEventListener('message', receive);
            const init = assignment ? '' : `window[${JSON.stringify(callback)}]=data=>parent.postMessage({kind:'grid-quotes',data},'*');`;
            const onload = assignment ? `s.onload=()=>parent.postMessage({kind:'grid-quotes',data:window[${JSON.stringify(callback)}]},'*');` : '';
            frame.srcdoc = `<script>${init}const s=document.createElement('script');s.src=${JSON.stringify(url.toString())};${onload}s.onerror=()=>parent.postMessage({kind:'grid-quotes',error:'行情接口不可用'},'*');document.head.append(s);<\/script>`;
            document.body.append(frame);
        });
    }

    async function history({ code, market }) {
        const url = new URL('https://push2his.eastmoney.com/api/qt/stock/kline/get');
        url.search = new URLSearchParams({
            secid: `${market === 'sh' ? 1 : 0}.${code}`, fields1: 'f1,f2,f3,f4,f5,f6',
            fields2: 'f51,f52,f53,f54,f55,f56', klt: 101, fqt: 1, lmt: 120,
            beg: '0', end: '20500101', ut: 'fa5fd1943c7b386f172d6893dbfba10b', cb: 'gridQuote'
        });
        try {
            const result = await jsonp(url, 'gridQuote');
            const rows = result?.data?.klines;
            if (!Array.isArray(rows) || rows.length < 21) throw new Error('日线数据不足');
            return { rows: rows.map(row => row.split(',')), source: '东方财富', adjusted: true, name: result.data.name || code };
        } catch {
            const symbol = market + code;
            const fallback = new URL('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get');
            fallback.search = new URLSearchParams({ _var: 'gridQuote', param: symbol + ',day,,,120,qfq' });
            const result = await jsonp(fallback, 'gridQuote', true);
            const series = result?.data?.[symbol];
            const adjusted = Array.isArray(series?.qfqday) && series.qfqday.length >= 21;
            const rows = adjusted ? series.qfqday : series?.day;
            if (!Array.isArray(rows) || rows.length < 21) throw new Error('未取得足够的日线，请核对代码或稍后重试。');
            return { rows, source: '腾讯财经', adjusted, name: code };
        }
    }

    function volatility(rows, days) {
        const closes = rows.slice(-days - 1).map(row => Number(row[2]));
        if (closes.length !== days + 1 || closes.some(x => !Number.isFinite(x) || x <= 0)) return null;
        const returns = closes.slice(1).map((x, i) => Math.log(x / closes[i]));
        const mean = returns.reduce((a, b) => a + b, 0) / days;
        return Math.sqrt(returns.reduce((a, b) => a + (b - mean) ** 2, 0) / (days - 1) * 252) * 100;
    }

    button.addEventListener('click', async () => {
        button.disabled = true;
        choices.replaceChildren();
        status.textContent = '正在查询日线…';
        try {
            const result = await history(symbol(codeInput.value));
            const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
            const rows = result.rows.filter(row => /^\d{4}-\d{2}-\d{2}$/.test(row[0]) && row[0] < today)
                .sort((a, b) => a[0].localeCompare(b[0]));
            const estimates = [20, 50, 100].map(days => ({ days, value: volatility(rows, days) })).filter(x => x.value !== null);
            if (!estimates.length) throw new Error('有效历史数据不足 21 个交易日。');
            status.textContent = `${result.name} · ${result.source} · ${result.adjusted ? '前复权' : '未复权（除权日可能影响估计）'}日线至 ${rows.at(-1)[0]}，收盘 ${rows.at(-1)[2]} 元。点击切换窗口。`;
            const apply = estimate => {
                get('vol').value = estimate.value.toFixed(2);
                get('vol').dispatchEvent(new Event('input', { bubbles: true }));
            };
            for (const estimate of estimates) {
                const item = document.createElement('button');
                item.type = 'button';
                item.textContent = `${estimate.days} 日 ${estimate.value.toFixed(2)}%`;
                item.addEventListener('click', () => apply(estimate));
                choices.append(item);
            }
            apply(estimates.find(x => x.days === 50) || estimates[0]);
        } catch (error) {
            status.textContent = error.message + '（也可继续手动输入波动率。）';
        } finally {
            button.disabled = false;
        }
    });
})();
