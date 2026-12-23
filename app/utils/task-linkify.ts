/**
 * Link trần trong mô tả việc (bridge 37.4): chữ `http(s)://…` chưa nằm trong `<a>` thì thành link mở tab mới.
 *
 * Luật nhận diện giống BE (`jira-import.util.ts`, hàm `inlineHtml`): link dừng ở khoảng trắng và ở `< > " ' ( )`, dấu câu cuối
 * (`. , ; : ! ? ] * _`) không thuộc link, chuỗi ngắn hơn `https://x` không phải link. Chữ trong `a`, `code`, `pre` giữ nguyên.
 * Thẻ `<a>` dựng bằng `createElement` + `setAttribute` + `textContent`, không ghép chuỗi HTML, nên chữ của người dùng không
 * thoát được thuộc tính hay chèn thẻ.
 */

const BARE_URL = /https?:\/\/[^\s<>"'()]+/gi;
/** Dấu câu cuối không thuộc link. Cắt bằng vòng lặp: regex `[…]+$` chạy bậc hai với link dài toàn dấu câu. */
const URL_TAIL_CHARS = new Set(['.', ',', ';', ':', '!', '?', ']', '*', '_']);
const MIN_URL_LENGTH = 'https://x'.length;

function trimUrlTail(s: string): string {
	let end = s.length;
	while (end > 0 && URL_TAIL_CHARS.has(s[end - 1] as string)) end -= 1;
	return s.slice(0, end);
}
const HAS_SCHEME = /https?:\/\//i;
/** Không đổi chữ bên trong các thẻ này: đã là link, hay là mã. */
const SKIP_TAGS = new Set(['A', 'CODE', 'PRE']);
const SHOW_TEXT = 4; // NodeFilter.SHOW_TEXT

export interface TextPart {
	text: string;
	/** Có thì đoạn này là link, `text` chính là link. */
	href: string | null;
}

/** Chia một đoạn chữ thành chữ thường và link trần. Không có link thì trả một phần duy nhất. */
export function splitBareUrls(text: string): TextPart[] {
	const parts: TextPart[] = [];
	let last = 0;
	for (const m of text.matchAll(BARE_URL)) {
		const start = m.index ?? 0;
		const url = trimUrlTail(m[0]);
		if (url.length < MIN_URL_LENGTH) continue;
		if (start > last) parts.push({ text: text.slice(last, start), href: null });
		parts.push({ text: url, href: url });
		last = start + url.length;
	}
	if (last < text.length) parts.push({ text: text.slice(last), href: null });
	return parts.length ? parts : [{ text, href: null }];
}

function insideSkipped(node: Node, root: Node): boolean {
	for (let el = node.parentNode; el && el !== root; el = el.parentNode) {
		if (el.nodeType === 1 && SKIP_TAGS.has((el as Element).tagName.toUpperCase())) return true;
	}
	return false;
}

/** Đổi link trần trong cây DOM `root` thành `<a target="_blank" rel="noopener noreferrer">`, sửa tại chỗ. */
export function linkifyBareUrls(root: Node): void {
	const doc = root.ownerDocument ?? (root as Document);
	const walker = doc.createTreeWalker(root, SHOW_TEXT);
	const targets: Text[] = [];
	for (let n = walker.nextNode(); n; n = walker.nextNode()) {
		const t = n as Text;
		if (HAS_SCHEME.test(t.data) && !insideSkipped(t, root)) targets.push(t);
	}
	for (const t of targets) {
		const parts = splitBareUrls(t.data);
		if (!parts.some(p => p.href)) continue;
		const frag = doc.createDocumentFragment();
		for (const p of parts) {
			if (p.href) {
				const a = doc.createElement('a');
				a.setAttribute('href', p.href);
				a.setAttribute('target', '_blank');
				a.setAttribute('rel', 'noopener noreferrer');
				a.textContent = p.text;
				frag.appendChild(a);
			} else {
				frag.appendChild(doc.createTextNode(p.text));
			}
		}
		t.parentNode?.replaceChild(frag, t);
	}
}

/**
 * HTML ĐÃ LỌC → HTML có link trần thành link. Dựng trong `<template>` (cây trơ: không chạy script, không tải ảnh). Không có
 * `document` (chạy ngoài trình duyệt) thì trả nguyên.
 */
export function linkifyHtml(html: string): string {
	if (!html || !HAS_SCHEME.test(html) || typeof document === 'undefined') return html;
	const tpl = document.createElement('template');
	tpl.innerHTML = html;
	linkifyBareUrls(tpl.content);
	return tpl.innerHTML;
}
