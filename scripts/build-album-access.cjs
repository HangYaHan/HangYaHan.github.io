const { createCipheriv, pbkdf2Sync, randomBytes } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const roles = JSON.parse(read("data/album_roles.json"));
const answers = JSON.parse(read("local/album/access-answers.json"));
const permissions = new Map();
for (const line of read("assets/album/catalog-tags.md").split(/\r?\n/)) {
    if (!/^\|\s*\d{4}-\d{2}-\d{2}/.test(line)) continue;
    const cells = line.trim().split("|").slice(1, -1).map(cell => cell.trim());
    const [title, , , , groups] = cells;
    if (cells.length !== 5 || permissions.has(title)) throw new Error(`权限表行或标题无效：${title}`);
    const selected = [...new Set(groups.split("、").map(group => group.trim()).filter(Boolean))];
    for (const group of selected) {
        if (!Object.hasOwn(roles, group)) throw new Error(`未定义权限：${group}（${title}）`);
    }
    permissions.set(title, selected);
}

const sources = new Map();
for (const match of read("local/album/sources.yaml").matchAll(/^  - title: ("[^\r\n]+")\r?\n((?:    [^\r\n]*\r?\n?)*)/gm)) {
    const title = JSON.parse(match[1]);
    const fields = Object.fromEntries([...match[2].matchAll(/^    (share_url|extraction_code): ("[^\r\n]*")[ \t]*\r?$/gm)]
        .map(([, key, value]) => [key, JSON.parse(value)]));
    if (sources.has(title)) throw new Error(`本地相册标题重复：${title}`);
    sources.set(title, fields);
}

const sharesByRole = new Map(Object.keys(roles).map(group => [group, []]));
for (const [title, groups] of permissions) {
    if (!groups.length) continue;
    const share = sources.get(title);
    const url = URL.canParse(share?.share_url) ? new URL(share.share_url) : null;
    if (url?.origin !== "https://pan.quark.cn" || !url.pathname.startsWith("/s/") ||
        !/^[A-Za-z0-9]{4}$/.test(share?.extraction_code ?? "")) {
        throw new Error(`请在本地资料中填写有效的夸克链接和提取码：${title}`);
    }
    for (const group of groups) sharesByRole.get(group).push({ title, url: url.href, code: share.extraction_code });
}

const manifest = {};
for (const [group, shares] of sharesByRole) {
    const answer = answers[group]?.trim();
    if (!answer) throw new Error(`请在本地资料中填写解锁答案：${group}`);
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = pbkdf2Sync(answer, salt, 600000, 32, "sha256");
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(shares), "utf8"), cipher.final()]);
    const payload = Buffer.concat([salt, iv, ciphertext, cipher.getAuthTag()]).toString("base64");
    manifest[group] = { titles: shares.map(share => share.title), encrypted: `v2.${payload}` };
}

const output = path.join(root, "data/album_access.json");
const temporary = `${output}.${process.pid}.tmp`;
try {
    fs.writeFileSync(temporary, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
    fs.renameSync(temporary, output);
} finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
}
console.log(`已生成 ${Object.keys(manifest).length} 个关系组的加密清单。`);
