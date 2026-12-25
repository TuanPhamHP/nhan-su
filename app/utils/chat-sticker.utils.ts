import type { ChatSticker, ChatStickerPack } from '~/types/chat.types';

/**
 * Sticker trong Nhắn tin (25/12/2026, `docs/backend/bridges/chat.md` mục 2.14, thiết kế `20-chat.md` mục 26). Bộ sticker do
 * người vận hành dựng ở control plane, web chỉ hiện và gửi. Các hàm ở đây thuần để kiểm bằng vitest
 * (`tests/chat-stickers.test.ts`).
 *
 * "Gần đây" là sticker mình vừa gửi, lưu trên máy (máy chủ không giữ): `localStorage` theo mã công ty và id người dùng (id nhân
 * viên trùng giữa các công ty), tối đa 24, mới nhất trước. Sticker không còn trong bảng chọn (bộ đã gỡ, không còn mở cho công
 * ty) thì không hiện.
 */

export const CHAT_STICKER_RECENT_MAX = 24;
/** Mở bảng chọn mà lần tải danh sách bộ trước đã quá chừng này thì tải lại (máy chủ áp thay đổi của control plane sau 30 giây). */
export const CHAT_STICKER_STALE_MS = 5 * 60 * 1000;
/** Cạnh dài của sticker trong khung tin (bridge: khoảng 120–140 px). */
export const CHAT_STICKER_MESSAGE_PX = 128;

/** Khoá `localStorage`: `chat-sticker-recent:<mã công ty>:<id người dùng>`. */
export function chatStickerRecentKey(company: string | null | undefined, userId: number | null | undefined): string {
	return `chat-sticker-recent:${company ?? ''}:${userId ?? 0}`;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Danh sách id đã nhớ; chưa có, hỏng hay bộ nhớ bị chặn thì rỗng. Bỏ giá trị lạ, trùng, và cắt còn tối đa 24. */
export function readChatStickerRecents(store: Store | null | undefined, key: string): number[] {
	try {
		const raw = store?.getItem(key);
		if (!raw) return [];
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		const ids = parsed.filter((v): v is number => Number.isInteger(v) && (v as number) > 0);
		return [...new Set(ids)].slice(0, CHAT_STICKER_RECENT_MAX);
	} catch {
		return [];
	}
}

/** Ghi danh sách; bộ nhớ bị chặn (chế độ riêng tư) thì thôi, "Gần đây" vẫn đúng trong lượt này. */
export function writeChatStickerRecents(store: Store | null | undefined, key: string, ids: number[]): void {
	try {
		store?.setItem(key, JSON.stringify(ids.slice(0, CHAT_STICKER_RECENT_MAX)));
	} catch {
		// bộ nhớ bị chặn
	}
}

/** Vừa gửi sticker `id`: đưa lên đầu, bỏ bản trùng, tối đa 24. */
export function pushChatStickerRecent(ids: number[], id: number): number[] {
	return [id, ...ids.filter(x => x !== id)].slice(0, CHAT_STICKER_RECENT_MAX);
}

/** Bỏ sticker `id` (máy chủ báo sticker đã gỡ). */
export function dropChatStickerRecent(ids: number[], id: number): number[] {
	return ids.filter(x => x !== id);
}

/** Sticker "Gần đây" còn trong bảng chọn, giữ thứ tự mới nhất trước. */
export function visibleChatStickerRecents(ids: number[], packs: ChatStickerPack[]): ChatSticker[] {
	const byId = new Map<number, ChatSticker>();
	for (const p of packs) for (const s of p.stickers) byId.set(s.id, s);
	return ids.map(id => byId.get(id)).filter((s): s is ChatSticker => !!s);
}

/**
 * Cỡ sticker trong khung tin: cạnh dài `max` px, giữ tỉ lệ `width`×`height` để khung giữ chỗ trước khi ảnh tải xong (khung tin
 * không nhảy). Thiếu cỡ thì vuông.
 */
export function chatStickerBox(width: number | null | undefined, height: number | null | undefined, max: number = CHAT_STICKER_MESSAGE_PX): { width: number; height: number } {
	if (!width || !height || width <= 0 || height <= 0) return { width: max, height: max };
	const scale = max / Math.max(width, height);
	return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Mã lỗi của máy chủ trong lỗi đã bọc của `useAuthFetch` (`data.error.code`). */
export function chatErrorCode(err: unknown): string | null {
	const code = (err as { data?: { error?: { code?: unknown } } } | null)?.data?.error?.code;
	return typeof code === 'string' ? code : null;
}

/** Sticker không còn dùng được (đã gỡ, bộ đã gỡ, không mở cho công ty): bỏ khỏi "Gần đây" và tải lại bảng chọn. */
export function isChatStickerUnavailable(err: unknown): boolean {
	return chatErrorCode(err) === 'CHAT_STICKER_UNAVAILABLE';
}
