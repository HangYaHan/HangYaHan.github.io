/* Shared, dependency-free grid model for the page and its simulation worker. */
(() => {
    const EPS = 1e-8;

    function count(change, ratio) {
        return Math.max(0, Math.floor(Math.log1p(change) / Math.log(ratio) + EPS));
    }

    function tradeValue(price, ratio, shares, trades) {
        return price * shares * ratio * Math.expm1(trades * Math.log(ratio)) / (ratio - 1);
    }

    function boundaries(s) {
        const fall = 1 - s.down;
        const rise = 1 + s.up;
        const limit = s.price * s.buy * fall * (1 + s.fee) / s.down;
        const cashGrids = s.cash >= limit ? Infinity : count(-s.cash / limit, fall);
        const stockGrids = Math.floor((s.holding - s.minHolding) / s.sell);
        const buyCapacity = Math.floor((s.maxHolding - s.holding) / s.buy);
        const downGrids = Math.min(cashGrids, buyCapacity);
        const upGrids = stockGrids;
        return {
            cashGrids, stockGrids, cashFall: 1 - fall ** cashGrids, stockRise: rise ** stockGrids - 1,
            downGrids, upGrids, downPrice: s.price * fall ** downGrids, upPrice: s.price * rise ** upGrids,
            usedCash: tradeValue(s.price, fall, s.buy, downGrids) * (1 + s.fee),
            soldShares: upGrids * s.sell,
            downReason: !Number.isFinite(downGrids) ? '无有限边界' : downGrids === cashGrids ? '资金不足' : '持仓上限',
            upReason: '达到最低可卖仓位'
        };
    }

    function theory(s) {
        const a = Math.log1p(s.up);
        const b = -Math.log1p(-s.down);
        const annual = s.vol * s.vol / (a * b);
        const upProbability = b / (a + b);
        return {
            annual, triggers: annual * s.days / 252, daily: annual / 252, upProbability,
            netShares: annual * s.days / 252 * ((1 - upProbability) * s.buy - upProbability * s.sell)
        };
    }

    function random(seed) {
        let state = seed >>> 0;
        return () => {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
            return (state + 0.5) / 4294967296;
        };
    }

    function paths(settings, size, seed = 20261222, intervals = 192) {
        const rng = random(seed);
        const steps = settings.days * intervals;
        const dt = 1 / (252 * intervals);
        const drift = -0.5 * settings.vol ** 2 * dt;
        const sigma = settings.vol * Math.sqrt(dt);
        return Array.from({ length: size }, () => {
            let logPrice = 0;
            const path = new Float64Array(steps + 1);
            path[0] = settings.price;
            for (let i = 1; i <= steps; i++) {
                const z = Math.sqrt(-2 * Math.log(rng())) * Math.cos(2 * Math.PI * rng());
                logPrice += drift + sigma * z;
                path[i] = settings.price * Math.exp(logPrice);
            }
            return path;
        });
    }

    function replay(s, path, record = false) {
        let cash = s.cash;
        let holding = s.holding;
        let anchor = s.price;
        let trades = 0;
        let pairProfit = 0;
        let capitalBlocked = false;
        let stockBlocked = false;
        let maxBlocked = false;
        let fees = 0;
        const pairedLots = [];
        const events = [];

        // Match opposite-direction executions last-in-first-out, excluding the initial inventory.
        function match(side, shares, price) {
            let remaining = shares;
            while (remaining && pairedLots.length && pairedLots.at(-1).side !== side) {
                const lot = pairedLots.at(-1);
                const matched = Math.min(remaining, lot.shares);
                const buy = side === 'buy' ? price : lot.price;
                const sell = side === 'sell' ? price : lot.price;
                pairProfit += matched * (sell * (1 - s.fee) - buy * (1 + s.fee));
                remaining -= matched;
                lot.shares -= matched;
                if (!lot.shares) pairedLots.pop();
            }
            if (remaining) pairedLots.push({ side, shares: remaining, price });
        }

        for (let i = 1; i < path.length; i++) {
            const observed = path[i];
            // A sampled interval is treated as a continuous monotone transition between observations.
            while (true) {
                const up = anchor * (1 + s.up);
                const down = anchor * (1 - s.down);
                const selling = observed >= up * (1 - EPS);
                const buying = observed <= down * (1 + EPS);
                if (!selling && !buying) break;
                const shares = selling ? s.sell : s.buy;
                const price = selling ? up : down;
                const amount = shares * price;
                const fee = amount * s.fee;
                if (selling && holding - shares < s.minHolding) { stockBlocked = true; break; }
                if (buying && amount + fee > cash + EPS) { capitalBlocked = true; break; }
                if (buying && holding + shares > s.maxHolding) { maxBlocked = true; break; }
                cash += selling ? amount - fee : -amount - fee;
                holding += selling ? -shares : shares;
                fees += fee;
                trades++;
                match(selling ? 'sell' : 'buy', shares, price);
                anchor = price;
                if (record) events.push({ index: i, price, side: selling ? 'sell' : 'buy' });
            }
        }
        const end = path.at(-1);
        const initial = s.cash + s.holding * s.price;
        const wealth = cash + holding * end;
        const profit = wealth - initial;
        return { cash, holding, trades, pairProfit, profit, excess: wealth - (s.cash + s.holding * end), fees,
            capitalBlocked, stockBlocked, maxBlocked, events };
    }

    function summarize(s, samples, target = s.holding, direction = 'balanced', tolerance = s.lot) {
        let trades = 0, pairProfit = 0, profit = 0, excess = 0, fees = 0, holding = 0;
        let capital = 0, stock = 0, cap = 0, blocked = 0, success = 0, absoluteError = 0;
        for (const path of samples) {
            const r = replay(s, path);
            trades += r.trades; pairProfit += r.pairProfit; profit += r.profit;
            excess += r.excess; fees += r.fees; holding += r.holding;
            capital += Number(r.capitalBlocked); stock += Number(r.stockBlocked); cap += Number(r.maxBlocked);
            blocked += Number(r.capitalBlocked || r.stockBlocked || r.maxBlocked);
            absoluteError += Math.abs(r.holding - target);
            success += Number(direction === 'build' ? r.holding >= target
                : direction === 'reduce' ? r.holding <= target : Math.abs(r.holding - target) <= tolerance);
        }
        const n = samples.length;
        return {
            samples: n, trades: trades / n, pairProfit: pairProfit / n, profit: profit / n,
            excess: excess / n, fees: fees / n, holding: holding / n,
            capital: capital / n, stock: stock / n, cap: cap / n, blocked: blocked / n,
            success: success / n, absoluteError: absoluteError / n
        };
    }

    function candidates(s, target, direction) {
        const daily = s.vol / Math.sqrt(252);
        const spacings = [...new Set([
            0.001, 0.0015, 0.002, 0.003, 0.005, 0.01, 0.02,
            ...[0.35, 0.65, 1, 1.5, 2.4, 3.5].map(factor =>
                Math.max(0.001, Math.min(0.15, Math.round(daily * factor * 1000) / 1000)))
        ])].sort((a, b) => a - b);
        const capacity = Math.max(s.lot, Math.min(s.maxHolding - s.minHolding, s.cash / s.price + s.holding - s.minHolding));
        const baseSizes = [...new Set([s.lot, ...[8, 16, 32, 64].map(divisor => Math.max(s.lot, Math.floor(capacity / divisor / s.lot) * s.lot))])];
        if (Math.abs(target - s.holding) >= s.lot) baseSizes.push(Math.max(s.lot, Math.round(Math.abs(target - s.holding) / 8 / s.lot) * s.lot));
        const biases = [1, 1.5, 2, 3];
        const result = [];
        const seen = new Set();
        const roundLot = quantity => Math.max(s.lot, Math.round(quantity / s.lot) * s.lot);
        function add(up, down, buy, sell) {
            if (buy > s.maxHolding - s.minHolding || sell > s.maxHolding - s.minHolding) return;
            const expectedNet = Math.log1p(up) * buy + Math.log1p(-down) * sell;
            if (direction === 'build' && expectedNet <= 0) return;
            if (direction === 'reduce' && expectedNet >= 0) return;
            const key = [up, down, buy, sell].join('|');
            if (seen.has(key)) return;
            seen.add(key);
            result.push({ ...s, up, down, buy, sell });
        }
        for (const up of spacings) for (const down of spacings) {
            // A complete pair must cover both proportional transaction fees.
            if ((1 + up) * (1 - s.fee) <= 1 + s.fee || (1 - down) * (1 + s.fee) >= 1 - s.fee) continue;
            const logRatio = -Math.log1p(-down) / Math.log1p(up);
            for (const base of baseSizes) {
                if (direction === 'balanced') {
                    // Compensate unequal expected up/down frequency with order quantities.
                    if (logRatio >= 1) add(up, down, roundLot(base * logRatio), base);
                    else add(up, down, base, roundLot(base / logRatio));
                    if (up === down) add(up, down, base, base);
                } else for (const bias of biases) {
                    const buy = direction === 'build' ? roundLot(base * bias) : base;
                    const sell = direction === 'reduce' ? roundLot(base * bias) : base;
                    add(up, down, buy, sell);
                }
            }
        }
        return result;
    }

    function scores(s, stats, direction) {
        const range = Math.max(s.lot, Math.min(s.maxHolding - s.minHolding, s.holding + s.cash / s.price - s.minHolding));
        const error = stats.absoluteError / range;
        if (direction === 'balanced') {
            const value = Math.max(1, s.cash + s.holding * s.price);
            const volatilityScale = Math.max(.01, s.vol * Math.sqrt(s.days / 252));
            const gridReturn = stats.pairProfit / (value * volatilityScale);
            return {
                target: gridReturn + 0.10 * stats.success - 0.12 * stats.blocked - 0.15 * error + 0.04 * Math.log1p(stats.trades / s.days),
                safety: 0.35 * gridReturn + 0.05 * stats.success - 1.25 * stats.blocked - 0.50 * error,
                lowFrequency: 0.70 * gridReturn + 0.05 * stats.success - 0.30 * stats.blocked - 0.25 * error - 0.20 * stats.trades / s.days
            };
        }
        return {
            target: stats.success - 0.15 * error - 0.10 * stats.blocked + 0.04 * Math.log1p(stats.trades / s.days),
            safety: stats.success - 1.25 * stats.blocked - 0.35 * error,
            lowFrequency: stats.success - 0.30 * stats.blocked - 0.25 * error - 0.20 * stats.trades / s.days
        };
    }

    function plan(s, target, direction) {
        const screening = paths(s, 32, 20261222, 96);
        const profiles = [
            { id: 'dense', priority: 'target' },
            { id: 'medium', priority: 'safety' },
            { id: 'wide', priority: 'lowFrequency' }
        ];
        const effectiveGap = settings => Math.sqrt(Math.log1p(settings.up) * -Math.log1p(-settings.down));
        const evaluated = candidates(s, target, direction).map(settings => {
            const stats = summarize(settings, screening, target, direction);
            return { settings, gap: effectiveGap(settings), scores: scores(settings, stats, direction) };
        });
        if (!evaluated.length) return { finalists: [], tested: 0 };
        const gaps = [...new Set(evaluated.map(item => item.gap))].sort((a, b) => a - b);
        const lowerCut = gaps[Math.max(0, Math.ceil(gaps.length / 5) - 1)];
        const upperCut = gaps[Math.ceil(2 * gaps.length / 3) - 1];
        const buckets = [[], [], []];
        for (const item of evaluated) buckets[item.gap <= lowerCut ? 0 : item.gap <= upperCut ? 1 : 2].push(item);
        const validation = paths(s, 256, 20261223);
        const finalists = [];
        let validated = 0;
        for (const [index, bucket] of buckets.entries()) {
            if (!bucket.length) continue;
            const profile = profiles[index];
            const priority = profile.priority;
            const ranked = [...bucket].sort((a, b) => b.scores[priority] - a.scores[priority]);
            const key = x => `${x.settings.up}|${x.settings.down}`;
            const varied = new Set();
            const shortlist = new Set(ranked.slice(0, 5));
            for (const item of ranked) {
                if (varied.has(key(item))) continue;
                shortlist.add(item);
                varied.add(key(item));
                if (varied.size >= 10) break;
            }
            const checked = [...shortlist].map(({ settings }) => {
                const stats = summarize(settings, validation, target, direction);
                return { settings, stats, scores: scores(settings, stats, direction), profile: profile.id };
            });
            validated += checked.length;
            finalists.push(checked.reduce((a, b) => b.scores[priority] > a.scores[priority] ? b : a));
        }
        return { finalists, tested: evaluated.length, validated };
    }

    const api = { boundaries, theory, paths, replay, summarize, plan };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else globalThis.GridModel = api;
})();
