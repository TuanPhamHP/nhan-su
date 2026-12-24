/**
 * Nhắc tên trong ô soạn tin nhắn (lô 1B, `docs/backend/bridges/chat.md` mục 2.5, 2.7). Hàm thuần, có test ở
 * `tests/chat-lot-1b.test.ts`.
 *
 * Ô soạn là `textarea` chữ thuần: chọn người ở ô gợi ý thì trong ô hiện `@Tên`, máy giữ danh sách người đã chọn; lúc gửi
 * mới đổi từng `@Tên` còn trong chữ thành token `@[Tên](id)` mà máy chủ đọc. Xoá chữ `@Tên` trong ô là bỏ nhắc người đó,
 * không cần thao tác gì thêm.
 */

export interface ChatMentionRef {
	id: number;
	name: string;
}

/** Máy chủ nhận tối đa 20 người được nhắc mỗi tin (`CHAT_TOO_MANY_MENTIONS`). */
export const CHAT_MENTION_MAX = 20;
/** Chữ gõ sau `@` dài quá chừng này thì coi như không phải đang nhắc tên. */
const QUERY_MAX = 40;

const TOKEN = /@\[([^\]]+)\]\((\d+)\)/g;

/**
 * Chữ đang gõ sau `@` ở vị trí con trỏ, để mở ô gợi ý. `@` phải ở đầu ô hoặc sau khoảng trắng (không bắt địa chỉ thư
 * `a@b.com`), chữ sau nó chưa có khoảng trắng, chưa xuống dòng. Trả `null` khi không phải đang nhắc tên.
 */
export function activeMentionQuery(text: string, caret: number): { start: number; query: string } | null {
	const before = text.slice(0, Math.max(0, Math.min(caret, text.length)));
	const at = before.lastIndexOf('@');
	if (at < 0) return null;
	if (at > 0 && !/\s/.test(before.charAt(at - 1))) return null;
	const query = before.slice(at + 1);
	if (/\s/.test(query) || query.length > QUERY_MAX) return null;
	return { start: at, query };
}

/** Chọn một người ở ô gợi ý: thay `@chữ-đang-gõ` bằng `@Tên ` và trả vị trí con trỏ mới (ngay sau dấu cách). */
export function insertMention(
	text: string,
	start: number,
	caret: number,
	person: ChatMentionRef,
): { text: string; caret: number } {
	const insert = `@${person.name} `;
	const next = text.slice(0, start) + insert + text.slice(caret).replace(/^ /, '');
	return { text: next, caret: start + insert.length };
}

function escapeRegExp(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Đổi `@Tên` còn trong chữ thành token `@[Tên](id)` cho máy chủ. Tên dài khớp trước tên ngắn ("@Lan Anh" không bị bắt
 * thành "@Lan"), sau tên không được dính chữ cái hay số. Người đã chọn mà chữ `@Tên` không còn thì bỏ.
 */
export function encodeMentions(text: string, mentions: ChatMentionRef[]): string {
	const byName = new Map<string, number>();
	for (const m of mentions) if (m.name.trim() && !byName.has(m.name)) byName.set(m.name, m.id);
	if (!byName.size) return text;
	const names = [...byName.keys()].sort((a, b) => b.length - a.length).map(escapeRegExp);
	const pattern = new RegExp(`@(${names.join('|')})(?![\\p{L}\\p{N}])`, 'gu');
	return text.replace(pattern, (_, name: string) => `@[${name}](${byName.get(name)})`);
}

/** Ngược lại `encodeMentions`: tin đem ra sửa thì ô soạn hiện `@Tên`, giữ sẵn danh sách người được nhắc. */
export function decodeMentions(body: string): { text: string; mentions: ChatMentionRef[] } {
	const mentions: ChatMentionRef[] = [];
	const text = body.replace(TOKEN, (_, name: string, id: string) => {
		if (!mentions.some(m => m.id === Number(id))) mentions.push({ id: Number(id), name });
		return `@${name}`;
	});
	return { text, mentions };
}

/** Số người khác nhau được nhắc trong một nội dung đã đổi token. */
export function countMentions(body: string): number {
	const ids = new Set<string>();
	for (const m of body.matchAll(TOKEN)) ids.add(m[2] ?? '');
	return ids.size;
}

export type ChatTextSegment = { type: 'text'; text: string } | { type: 'mention'; id: number; name: string };

/** Cắt nội dung tin thành đoạn chữ và đoạn nhắc tên để bong bóng tô màu tên (không dùng `v-html`). */
export function mentionSegments(body: string): ChatTextSegment[] {
	const out: ChatTextSegment[] = [];
	let last = 0;
	for (const m of body.matchAll(TOKEN)) {
		const at = m.index ?? 0;
		if (at > last) out.push({ type: 'text', text: body.slice(last, at) });
		out.push({ type: 'mention', id: Number(m[2]), name: m[1] ?? '' });
		last = at + m[0].length;
	}
	if (last < body.length) out.push({ type: 'text', text: body.slice(last) });
	return out;
}
