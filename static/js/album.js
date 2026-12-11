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
        const description = element.querySelector(".album-description")?.textContent ?? "";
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

    for (const form of page.querySelectorAll(".album-unlock")) setupUnlock(form);
})();

async function decryptAlbumShare(encryptedShare, answer) {
    const [version, encoded] = encryptedShare.split(".");
    if (version !== "v1" || !encoded) throw new Error("Invalid album share format");

    const payload = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
    const password = await crypto.subtle.importKey(
        "raw", new TextEncoder().encode(answer), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey(
        { name: "PBKDF2", hash: "SHA-256", salt: payload.slice(0, 16), iterations: 600000 },
        password, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    const plaintext = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: payload.slice(16, 28) }, key, payload.slice(28));
    const share = JSON.parse(new TextDecoder().decode(plaintext));
    const url = new URL(share.url);
    if (url.origin !== "https://pan.quark.cn" || !url.pathname.startsWith("/s/") ||
        typeof share.code !== "string" || !/^[a-zA-Z0-9]{4}$/.test(share.code)) {
        throw new Error("Invalid album share");
    }
    return { url: url.href, code: share.code };
}

function setupUnlock(form) {
    const answer = form.querySelector(".album-answer");
    const result = form.querySelector(".album-share-result");
    const link = form.querySelector(".album-share");
    const code = form.querySelector(".album-code");
    const status = form.querySelector(".album-unlock-status");
    let revision = 0;

    function resetResult() {
        revision++;
        result.hidden = true;
        code.value = "";
        link.removeAttribute("href");
        status.textContent = "";
    }

    answer.addEventListener("input", resetResult);
    form.addEventListener("submit", async event => {
        event.preventDefault();
        resetResult();
        const currentRevision = revision;
        if (!globalThis.crypto?.subtle) {
            status.textContent = "请通过 HTTPS 或本机 localhost 打开页面后解锁。";
            return;
        }

        status.textContent = "正在解锁…";
        try {
            const share = await decryptAlbumShare(form.dataset.encryptedShare, answer.value.trim());
            if (revision !== currentRevision) return;
            link.href = share.url;
            code.value = share.code;
            result.hidden = false;
            status.textContent = "相册已解锁。";
        } catch (error) {
            if (revision !== currentRevision) return;
            status.textContent = error.name === "OperationError"
                ? "答案不匹配，请按示例检查格式。"
                : "相册暂时无法解锁。";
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
}
