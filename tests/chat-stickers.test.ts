/**
 * ============================================================
 * Test suite: Nhắn tin, sticker (bridge mục 2.14, `20-chat.md` mục 26, 25/12/2026)
 * ============================================================
 *
 * Vì sao cần:
 * - "Gần đây" lưu ở `localStorage` theo công ty và người dùng: sai khoá thì người này thấy sticker của người kia, hay công ty
 *   này lẫn sang công ty khác (id nhân viên trùng giữa các công ty). Dữ liệu hỏng hay bộ nhớ bị chặn không được làm vỡ bảng chọn.
 * - Sticker đã gỡ (bộ gỡ, không còn mở cho công ty) không được hiện ở "Gần đây"; máy chủ báo `CHAT_STICKER_UNAVAILABLE` thì
 *   phải nhận ra để bỏ khỏi "Gần đây".
 * - Tin sticker không có chữ: menu không được có Sửa, Sao chép; loại tin lạ vẫn hiện `preview`.
 *
 * Ký hiệu: [EDGE] trường hợp biên
 * ============================================================
 */

import { describe, expect, it } from 'vitest';
import type { ChatMessageView, ChatSticker, ChatStickerPack } from '~/types/chat.types';
import { messageActions } from '~/utils/chat-permissions.utils';
import {
	CHAT_STICKER_RECENT_MAX,
	chatErrorCode,
	chatStickerBox,
	chatStickerRecentKey,
	dropChatStickerRecent,
	isChatStickerUnavailable,
	pushChatStickerRecent,
	readChatStickerRecents,
	visibleChatStickerRecents,
	writeChatStickerRecents,
} from '~/utils/chat-sticker.utils';
import { messageText } from '~/utils/chat.utils';

function memory(): Pick<Storage, 'getItem' | 'setItem'> & { data: Map<string, string> } {
	const data = new Map<string, string>();
	return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

const st = (id: number, packId = 1): ChatSticker => ({ id, packId, url: `https://api/v1/public/stickers/${id}`, width: 512, height: 512, animated: false });
const pack = (id: number, ids: number[]): ChatStickerPack => ({ id, name: `Bộ ${id}`, description: null, cover: st(ids[0] ?? 0, id), stickers: ids.map(i => st(i, id)) });

describe('chatStickerRecentKey, readChatStickerRecents, writeChatStickerRecents', () => {
	it('khoá theo mã công ty và id người dùng', () => {
		expect(chatStickerRecentKey('chatdemo', 2)).toBe('chat-sticker-recent:chatdemo:2');
		expect(chatStickerRecentKey('cty-sth', 2)).not.toBe(chatStickerRecentKey('cty-ongo', 2));
		expect(chatStickerRecentKey(null, undefined)).toBe('chat-sticker-recent::0');
	});

	it('ghi rồi đọc lại đúng thứ tự; mỗi người một danh sách', () => {
		const store = memory();
		const lan = chatStickerRecentKey('chatdemo', 2);
		const binh = chatStickerRecentKey('chatdemo', 3);
		writeChatStickerRecents(store, lan, [5, 3, 9]);
		expect(readChatStickerRecents(store, lan)).toEqual([5, 3, 9]);
		expect(readChatStickerRecents(store, binh)).toEqual([]);
	});

	it('[EDGE] dữ liệu hỏng, giá trị lạ, trùng: bỏ qua, không ném lỗi; cắt còn tối đa 24', () => {
		const store = memory();
		const key = 'k';
		store.data.set(key, 'không phải JSON');
		expect(readChatStickerRecents(store, key)).toEqual([]);
		store.data.set(key, JSON.stringify({ a: 1 }));
		expect(readChatStickerRecents(store, key)).toEqual([]);
		store.data.set(key, JSON.stringify([4, '5', -1, 4, 1.5, 7, null]));
		expect(readChatStickerRecents(store, key)).toEqual([4, 7]);
		store.data.set(key, JSON.stringify(Array.from({ length: 30 }, (_, i) => i + 1)));
		expect(readChatStickerRecents(store, key)).toHaveLength(CHAT_STICKER_RECENT_MAX);
	});

	it('[EDGE] bộ nhớ bị chặn (chế độ riêng tư): đọc ra rỗng, ghi không ném lỗi', () => {
		const blocked: Pick<Storage, 'getItem' | 'setItem'> = {
			getItem: () => {
				throw new Error('SecurityError');
			},
			setItem: () => {
				throw new Error('QuotaExceededError');
			},
		};
		expect(readChatStickerRecents(blocked, 'k')).toEqual([]);
		expect(() => writeChatStickerRecents(blocked, 'k', [1])).not.toThrow();
		expect(readChatStickerRecents(null, 'k')).toEqual([]);
	});
});

describe('pushChatStickerRecent, dropChatStickerRecent', () => {
	it('sticker vừa gửi lên đầu, bỏ bản trùng', () => {
		expect(pushChatStickerRecent([3, 5, 9], 5)).toEqual([5, 3, 9]);
		expect(pushChatStickerRecent([], 7)).toEqual([7]);
	});

	it(`tối đa ${CHAT_STICKER_RECENT_MAX}, bỏ cái cũ nhất`, () => {
		const full = Array.from({ length: CHAT_STICKER_RECENT_MAX }, (_, i) => i + 1);
		const next = pushChatStickerRecent(full, 100);
		expect(next).toHaveLength(CHAT_STICKER_RECENT_MAX);
		expect(next[0]).toBe(100);
		expect(next).not.toContain(CHAT_STICKER_RECENT_MAX);
	});

	it('bỏ sticker máy chủ báo đã gỡ', () => {
		expect(dropChatStickerRecent([5, 3, 9], 3)).toEqual([5, 9]);
		expect(dropChatStickerRecent([5], 8)).toEqual([5]);
	});
});

describe('visibleChatStickerRecents: chỉ sticker còn trong bảng chọn', () => {
	it('giữ thứ tự mới nhất trước, bỏ sticker của bộ đã gỡ', () => {
		const packs = [pack(1, [11, 12, 13]), pack(2, [21, 22])];
		expect(visibleChatStickerRecents([22, 99, 11, 13], packs).map(s => s.id)).toEqual([22, 11, 13]);
	});

	it('[EDGE] chưa có bộ nào thì "Gần đây" rỗng', () => {
		expect(visibleChatStickerRecents([1, 2], [])).toEqual([]);
	});
});

describe('chatStickerBox: cỡ sticker trong khung tin', () => {
	it('cạnh dài 128 px, giữ tỉ lệ', () => {
		expect(chatStickerBox(512, 512)).toEqual({ width: 128, height: 128 });
		expect(chatStickerBox(512, 256)).toEqual({ width: 128, height: 64 });
		expect(chatStickerBox(200, 400)).toEqual({ width: 64, height: 128 });
		expect(chatStickerBox(64, 64)).toEqual({ width: 128, height: 128 });
	});

	it('[EDGE] thiếu cỡ thì vuông', () => {
		expect(chatStickerBox(null, 300)).toEqual({ width: 128, height: 128 });
		expect(chatStickerBox(0, 0, 120)).toEqual({ width: 120, height: 120 });
	});
});

describe('chatErrorCode, isChatStickerUnavailable', () => {
	it('đọc mã lỗi trong lỗi đã bọc của useAuthFetch', () => {
		const err = Object.assign(new Error('Sticker này không còn dùng được'), {
			status: 400,
			data: { error: { code: 'CHAT_STICKER_UNAVAILABLE', message: 'Sticker này không còn dùng được' } },
		});
		expect(chatErrorCode(err)).toBe('CHAT_STICKER_UNAVAILABLE');
		expect(isChatStickerUnavailable(err)).toBe(true);
	});

	it('[EDGE] lỗi khác, mất mạng, giá trị lạ thì không phải', () => {
		expect(isChatStickerUnavailable(Object.assign(new Error('x'), { data: { error: { code: 'CHAT_STICKER_ALONE' } } }))).toBe(false);
		expect(isChatStickerUnavailable(new Error('mất mạng'))).toBe(false);
		expect(chatErrorCode(null)).toBeNull();
	});
});

describe('Tin sticker trong menu và chữ dự phòng', () => {
	const ctx = { myId: 2, type: 'DIRECT' as const, myRole: 'MEMBER' as const, readOnly: false };
	const base: Pick<ChatMessageView, 'kind' | 'sender' | 'body' | 'recalled' | 'erased' | 'pinnedAt' | 'createdAt' | 'localState'> = {
		kind: 'STICKER',
		sender: { id: 2, fullName: 'Trần Thị Lan' },
		body: null,
		recalled: false,
		erased: false,
		pinnedAt: null,
		createdAt: new Date().toISOString(),
	};

	it('tin sticker của mình: trả lời, cảm xúc, thu hồi, ghim được; không có Sửa, Sao chép', () => {
		const a = messageActions(base, ctx);
		expect(a).toMatchObject({ reply: true, react: true, recall: true, pin: true, edit: false, copy: false });
	});

	it('[EDGE] loại tin lạ hay tin sticker thiếu ảnh thì hiện preview, không ẩn tin', () => {
		expect(messageText({ kind: 'STICKER', body: null, preview: '[Sticker]', recalled: false, erased: false })).toBe('[Sticker]');
		expect(messageText({ kind: 'POLL' as ChatMessageView['kind'], body: null, preview: '[Bình chọn]', recalled: false, erased: false })).toBe(
			'[Bình chọn]',
		);
		expect(messageText({ kind: 'STICKER', body: null, preview: '[Sticker]', recalled: true, erased: false })).toBe('Tin nhắn đã được thu hồi');
	});
});
