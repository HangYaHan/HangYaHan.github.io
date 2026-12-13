(() => {
    const page = document.querySelector("#album");
    const filters = page.querySelector(".album-filters");
    const search = page.querySelector("#album-search");
    const count = page.querySelector("#album-count");
    const empty = page.querySelector("#album-empty");
    const resultList = page.querySelector(".album-result-list");
    const checkboxes = [...filters.querySelectorAll('.album-dimension input[type="checkbox"]')];
    const years = [...filters.querySelectorAll(".album-years label")].map(label =>
        ({ label, checkbox: label.querySelector("input") }));
    const albums = [...page.querySelectorAll(".album-item")].map(element => {
        const tags = [...element.querySelectorAll(".album-tags li")].map(tag => tag.dataset.tag);
        const title = element.querySelector("h3").textContent;
        const description = element.querySelector(".album-description")?.textContent ?? "";
        return { element, tags, year: element.dataset.year, text: [title, description, ...tags].join(" ").toLowerCase() };
    });
    function filterAlbums() {
        const keywords = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
        const selected = checkboxes.filter(box => box.checked).map(box => box.value);
        const selectedYears = new Set(years.filter(({ checkbox }) => checkbox.checked)
            .map(({ checkbox }) => checkbox.value));
        const filtering = keywords.length > 0 || selected.length > 0;
        const matchingYears = new Set();
        let matches = 0;

        for (const album of albums) {
            const matchesText = keywords.every(word => album.text.includes(word));
            const matchesTags = selected.every(path =>
                album.tags.some(tag => tag === path || tag.startsWith(path + " / ")));
            const matchesFilters = matchesText && matchesTags;
            if (matchesFilters) matchingYears.add(album.year);
            album.element.hidden = !(matchesFilters && (!selectedYears.size || selectedYears.has(album.year)));
            if (!album.element.hidden) matches++;
        }

        for (const { label, checkbox } of years) {
            label.classList.toggle("has-matches", filtering && matchingYears.has(checkbox.value));
        }

        count.textContent = `${matches} 个相册`;
        empty.hidden = matches !== 0;
        resultList.scrollTop = 0;
    }

    search.addEventListener("input", filterAlbums);
    filters.addEventListener("change", filterAlbums);
    page.querySelector("#album-clear").addEventListener("click", () => {
        search.value = "";
        for (const box of checkboxes) box.checked = false;
        for (const { checkbox } of years) checkbox.checked = false;
        filterAlbums();
        search.focus();
    });
    filters.hidden = false;
    filterAlbums();

    const unlockForm = page.querySelector("#album-group-unlock");
    if (unlockForm) setupGroupUnlock(unlockForm, albums);
})();

async function decryptAlbumGroup(encryptedShare, answer) {
    const [version, encoded] = encryptedShare.split(".");
    if (version !== "v2" || !encoded) throw new Error("Invalid album group format");

    const payload = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
    const password = await crypto.subtle.importKey(
        "raw", new TextEncoder().encode(answer), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey(
        { name: "PBKDF2", hash: "SHA-256", salt: payload.slice(0, 16), iterations: 600000 },
        password, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    const plaintext = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: payload.slice(16, 28) }, key, payload.slice(28));
    return JSON.parse(new TextDecoder().decode(plaintext)).map(share => {
        const url = new URL(share.url);
        if (typeof share.title !== "string" || url.origin !== "https://pan.quark.cn" ||
            !url.pathname.startsWith("/s/") || typeof share.code !== "string" ||
            !/^[a-zA-Z0-9]{4}$/.test(share.code)) {
            throw new Error("Invalid album share");
        }
        return { title: share.title, url: url.href, code: share.code };
    });
}

function setupGroupUnlock(form, albums) {
    const panel = form.closest(".album-access-panel");
    const role = form.querySelector("#album-role");
    const question = form.querySelector("#album-group-question");
    const example = form.querySelector("#album-group-example");
    const answer = form.querySelector(".album-answer");
    const status = form.querySelector(".album-unlock-status");
    const noAccess = panel.querySelector("#album-granted-empty");
    const grantedRoles = new Map([...panel.querySelectorAll("[data-granted-role]")].map(item =>
        [item.dataset.grantedRole, item]));
    const cards = new Map();
    let revision = 0;

    for (const { element } of albums) {
        const result = element.querySelector(".album-share-result");
        if (!result) continue;
        const title = element.querySelector("h3").textContent;
        const locked = element.querySelector(".album-access");
        const link = result.querySelector(".album-share");
        const code = result.querySelector(".album-code");
        const copyStatus = result.querySelector(".album-unlock-status");
        cards.set(title, { result, locked, link, code });
        result.querySelector(".album-copy").addEventListener("click", async () => {
            if (result.hidden) return;
            const currentCode = code.value;
            try {
                await navigator.clipboard.writeText(currentCode);
                if (!result.hidden && code.value === currentCode) copyStatus.textContent = "已复制提取码。";
            } catch {
                if (result.hidden || code.value !== currentCode) return;
                code.focus();
                code.select();
                copyStatus.textContent = "已选中提取码，请手动复制。";
            }
        });
    }

    function showQuestion() {
        const group = role.selectedOptions[0];
        revision++;
        question.textContent = group.dataset.question;
        example.textContent = group.dataset.example ? `小写拼音，不加空格。例如 ${group.dataset.example}。` : "小写拼音，不加空格。";
        answer.value = "";
        status.textContent = "";
    }

    role.addEventListener("change", showQuestion);
    answer.addEventListener("input", () => {
        revision++;
        status.textContent = "";
    });
    form.addEventListener("submit", async event => {
        event.preventDefault();
        const currentRevision = ++revision;
        if (!globalThis.crypto?.subtle) {
            status.textContent = "请通过 HTTPS 或本机 localhost 打开页面后再解锁。";
            return;
        }

        status.textContent = "正在核对答案…";
        try {
            const group = role.selectedOptions[0];
            const shares = await decryptAlbumGroup(group.dataset.encrypted, answer.value.trim());
            if (revision !== currentRevision) return;
            if (shares.some(share => !cards.has(share.title))) throw new Error("Unknown album in group");
            for (const share of shares) {
                const { result, locked, link, code } = cards.get(share.title);
                link.href = share.url;
                code.value = share.code;
                locked.hidden = true;
                result.hidden = false;
            }
            answer.value = "";
            grantedRoles.get(group.value).hidden = false;
            noAccess.hidden = true;
            status.textContent = "已获得权限。";
        } catch (error) {
            if (revision !== currentRevision) return;
            status.textContent = error.name === "OperationError"
                ? "答案不对，请检查格式后再试。"
                : "这组相册暂时无法解锁。";
        }
    });
    showQuestion();
    panel.hidden = false;
}
