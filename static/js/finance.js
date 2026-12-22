(() => {
    const workspace = document.getElementById('finance-workspace');
    if (!workspace) return;
    const buttons = workspace.querySelectorAll('[data-finance-account]');
    const portfolios = workspace.querySelectorAll('.fd-portfolio');
    buttons.forEach(button => button.addEventListener('click', () => {
        const account = button.dataset.financeAccount;
        buttons.forEach(item => {
            const selected = item === button;
            item.classList.toggle('is-active', selected);
            item.setAttribute('aria-pressed', String(selected));
        });
        portfolios.forEach(portfolio => { portfolio.hidden = portfolio.id !== `finance-${account}`; });
    }));
})();
