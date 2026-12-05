(() => {
    const page = document.querySelector("#album");
    const filters = page.querySelector(".album-filters");
    const search = page.querySelector("#album-search");
    const count = page.querySelector("#album-count");
    const empty = page.querySelector("#album-empty");
    const checkboxes = [...filters.querySelectorAll('input[type="checkbox"]')];
    const albums = [...page.querySelectorAll(".album-item")].map(element => {
        const tags = [...element.querySelectorAll(".album-tags li")].map(tag => tag.textContent);
        const title = element.querySelector("h3").textContent;
        const description = element.querySelector(".album-description").textContent;
        return { element, tags, text: [title, description, ...tags].join(" ").toLowerCase() };
    });

    function filterAlbums() {
        const keywords = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
        const selected = checkboxes.filter(box => box.checked).map(box => box.value);
        let matches = 0;

        for (const album of albums) {
            const matchesText = keywords.every(word => album.text.includes(word));
            const matchesTags = selected.every(path =>
                album.tags.some(tag => tag === path || tag.startsWith(path + " / ")));
            album.element.hidden = !(matchesText && matchesTags);
            if (!album.element.hidden) matches++;
        }

        count.textContent = `${matches} 个相册`;
        empty.hidden = matches !== 0;
    }

    search.addEventListener("input", filterAlbums);
    filters.addEventListener("change", filterAlbums);
    page.querySelector("#album-clear").addEventListener("click", () => {
        search.value = "";
        for (const box of checkboxes) box.checked = false;
        filterAlbums();
        search.focus();
    });
    filters.hidden = false;
    filterAlbums();

    const form = page.querySelector(".album-hash");
    const answer = form.querySelector(".album-answer");
    const result = form.querySelector(".album-hash-result");
    const code = form.querySelector(".album-code");
    const digest = form.querySelector(".album-digest");
    const status = form.querySelector(".album-hash-status");
    let revision = 0;

    function resetResult() {
        revision++;
        result.hidden = true;
        code.value = "";
        digest.textContent = "";
        status.textContent = "";
    }

    answer.addEventListener("input", resetResult);
    form.addEventListener("submit", async event => {
        event.preventDefault();
        resetResult();
        const currentRevision = revision;
        if (!globalThis.crypto?.subtle) {
            status.textContent = "请通过 HTTPS 或本机 localhost 打开页面后计算。";
            return;
        }

        try {
            const bytes = new TextEncoder().encode(answer.value);
            const hash = await crypto.subtle.digest("SHA-256", bytes);
            if (revision !== currentRevision) return;
            digest.textContent = Array.from(new Uint8Array(hash), byte =>
                byte.toString(16).padStart(2, "0")).join("");
            code.value = digest.textContent.slice(0, 4);
            result.hidden = false;
            status.textContent = `提取码已生成：${code.value}`;
        } catch {
            if (revision === currentRevision) status.textContent = "计算失败，请重试。";
        }
    });
    form.querySelector(".album-copy").addEventListener("click", async () => {
        const currentRevision = revision;
        try {
            await navigator.clipboard.writeText(code.value);
            if (revision === currentRevision) status.textContent = "已复制提取码。";
        } catch {
            if (revision !== currentRevision) return;
            code.focus();
            code.select();
            status.textContent = "提取码已选中，请手动复制。";
        }
    });
    form.hidden = false;
})();
