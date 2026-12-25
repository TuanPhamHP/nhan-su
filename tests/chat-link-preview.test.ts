/**
 * ============================================================
 * Test suite: Nhắn tin, xem trước link (bridge mục 2.13, thiết kế `20-chat.md` chỗ chốt 55–61)
 * ============================================================
 *
 * Vì sao cần:
 * - Ô soạn và tin hiện ra phải nhận cùng một link (`firstChatLink` đi đúng đường của `ChatMessageText`), không thì khung xem
 *   trước ở ô soạn là của một link, tin gửi đi lại xem trước link khác, hay dấu chấm cuối câu dính vào link.
 * - Gõ link thay đổi liên tục: chỉ hỏi máy chủ sau nửa giây dừng gõ, và kết quả của link cũ về muộn không được đè khung của
 *   link mới. Bấm x thì tin gửi đi phải kèm `linkPreview: false` cho đúng link đó. Lỗi 429 không được làm hỏng ô soạn.
 *
 * Ký hiệu: [EDGE] trường hợp biên
 * ============================================================
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import { CHAT_LINK_PREVIEW_DELAY_MS, useChatLinkPreview } from '~/composables/useChatLinkPreview';
import type { ChatLinkPreview } from '~/types/chat.types';
import { firstChatLink } from '~/utils/chat.utils';
import { splitBareUrls } from '~/utils/task-linkify';

describe('firstChatLink: link đầu tiên của tin', () => {
	it('không có link thì null', () => {
		expect(firstChatLink('chưa có link nào')).toBeNull();
		expect(firstChatLink('')).toBeNull();
	});

	it('lấy link http(s) đầu tiên, bỏ dấu câu cuối', () => {
		expect(firstChatLink('Xem https://fptplay.vn/xem-video/nu-hoang-ly-hon-69573ed209140221f68befab/tap-2.')).toBe(
			'https://fptplay.vn/xem-video/nu-hoang-ly-hon-69573ed209140221f68befab/tap-2',
		);
		expect(firstChatLink('http://a.vn/1 và https://b.vn/2')).toBe('http://a.vn/1');
		expect(firstChatLink('(https://github.com/nestjs/nest)')).toBe('https://github.com/nestjs/nest');
		expect(firstChatLink('link: https://example.com/?w82=123, nhé')).toBe('https://example.com/?w82=123');
	});

	it('bỏ qua token nhắc tên, như tin hiện ra', () => {
		expect(firstChatLink('@[Nguyễn Hữu Bình](3) mở https://github.com/nestjs/nest nhé')).toBe('https://github.com/nestjs/nest');
	});

	it('[EDGE] không có scheme, scheme khác, quá ngắn thì không phải link', () => {
		expect(firstChatLink('www.example.com')).toBeNull();
		expect(firstChatLink('ftp://example.com/a')).toBeNull();
		expect(firstChatLink('https://')).toBeNull();
	});

	it('[EDGE] trùng với link `splitBareUrls` của tin hiện ra', () => {
		const samples = ['a https://x.vn/a?b=1#c! b', 'xem:https://a.vn/x;', 'https://a.vn/"q"', 'chữ https://a.vn/đường-dẫn tiếp'];
		for (const s of samples) expect(firstChatLink(s)).toBe(splitBareUrls(s).find(p => p.href)?.href ?? null);
	});
});

function card(url: string): ChatLinkPreview {
	return { url, title: `Tiêu đề ${url}`, description: 'Mô tả', siteName: 'Trang', imageUrl: null };
}

function setup(fetcher: (url: string) => Promise<ChatLinkPreview | null>) {
	const text = ref('');
	const enabled = ref(true);
	const scope = effectScope();
	const api = scope.run(() => useChatLinkPreview({ text: () => text.value, enabled: () => enabled.value, fetcher }));
	if (!api) throw new Error('không dựng được');
	return { text, enabled, api, scope };
}

/** Gõ chữ rồi chờ `watch` chạy. */
async function type(text: { value: string }, value: string): Promise<void> {
	text.value = value;
	await nextTick();
}

/** Cho các promise đang chờ (kết quả `fetcher`) chạy xong. */
async function settle(): Promise<void> {
	for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

/** Qua `ms` mili giây giả rồi cho các promise chạy xong. */
async function wait(ms: number): Promise<void> {
	await vi.advanceTimersByTimeAsync(ms);
	await settle();
}

describe('useChatLinkPreview: khung xem trước của ô soạn', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('chờ 500 ms sau khi có link rồi mới gọi, có kết quả thì hiện khung', async () => {
		const fetcher = vi.fn(async (url: string) => card(url));
		const { text, api } = setup(fetcher);
		await type(text, 'xem https://a.vn/x nhé');
		await wait(CHAT_LINK_PREVIEW_DELAY_MS - 1);
		expect(fetcher).not.toHaveBeenCalled();
		await wait(1);
		expect(fetcher).toHaveBeenCalledWith('https://a.vn/x');
		expect(api.preview.value?.url).toBe('https://a.vn/x');
	});

	it('gõ tiếp chữ mà link không đổi thì không gọi lại; đang gõ link thì chỉ gọi link cuối', async () => {
		const fetcher = vi.fn(async (url: string) => card(url));
		const { text } = setup(fetcher);
		await type(text, 'https://a.vn/x');
		await wait(600);
		await type(text, 'https://a.vn/x thêm chữ');
		await wait(600);
		expect(fetcher).toHaveBeenCalledTimes(1);
		await type(text, 'https://b.vn/1');
		await wait(200);
		await type(text, 'https://b.vn/12');
		await wait(200);
		await type(text, 'https://b.vn/123');
		await wait(600);
		expect(fetcher.mock.calls.map(c => c[0])).toEqual(['https://a.vn/x', 'https://b.vn/123']);
	});

	it('kết quả của link cũ về muộn bị bỏ', async () => {
		const resolvers = new Map<string, (v: ChatLinkPreview | null) => void>();
		const fetcher = vi.fn((url: string) => new Promise<ChatLinkPreview | null>(res => resolvers.set(url, res)));
		const { text, api } = setup(fetcher);
		await type(text, 'https://a.vn/cu');
		await wait(500);
		await type(text, 'https://b.vn/moi');
		await wait(500);
		resolvers.get('https://b.vn/moi')?.(card('https://b.vn/moi'));
		await wait(0);
		resolvers.get('https://a.vn/cu')?.(card('https://a.vn/cu'));
		await wait(0);
		expect(api.preview.value?.url).toBe('https://b.vn/moi');
	});

	it('[EDGE] xoá link trong lúc đang chờ kết quả thì không hiện khung', async () => {
		let resolve: (v: ChatLinkPreview | null) => void = () => undefined;
		const fetcher = vi.fn(() => new Promise<ChatLinkPreview | null>(res => (resolve = res)));
		const { text, api } = setup(fetcher);
		await type(text, 'https://a.vn/x');
		await wait(500);
		await type(text, 'không còn link');
		resolve(card('https://a.vn/x'));
		await wait(0);
		expect(api.preview.value).toBeNull();
	});

	it('xoá link thì bỏ khung', async () => {
		const { text, api } = setup(async url => card(url));
		await type(text, 'https://a.vn/x');
		await wait(500);
		expect(api.preview.value).not.toBeNull();
		await type(text, 'hết link');
		expect(api.preview.value).toBeNull();
	});

	it('bấm x: ẩn khung, tin có link đó gửi `linkPreview: false`; đổi sang link khác thì khung hiện lại', async () => {
		const fetcher = vi.fn(async (url: string) => card(url));
		const { text, api } = setup(fetcher);
		await type(text, 'https://a.vn/x');
		await wait(500);
		api.dismiss();
		expect(api.preview.value).toBeNull();
		expect(api.flagFor('gửi https://a.vn/x nhé')).toBe(false);
		expect(api.flagFor('gửi https://b.vn/y nhé')).toBeUndefined();
		expect(api.flagFor('không có link')).toBeUndefined();
		await type(text, 'https://b.vn/y');
		await wait(500);
		expect(api.preview.value?.url).toBe('https://b.vn/y');
		// Quay lại link đã bấm x: vẫn ẩn, không gọi lại.
		await type(text, 'https://a.vn/x');
		await wait(500);
		expect(api.preview.value).toBeNull();
		expect(fetcher).toHaveBeenCalledTimes(2);
	});

	it('null hay lỗi 429 thì không hiện khung, không ném lỗi ra ngoài', async () => {
		const err = Object.assign(new Error('Thử lại sau'), { status: 429 });
		const fetcher = vi.fn(async (url: string) => {
			if (url.includes('null')) return null;
			throw err;
		});
		const { text, api } = setup(fetcher);
		await type(text, 'https://a.vn/null');
		await wait(500);
		expect(api.preview.value).toBeNull();
		await type(text, 'https://a.vn/quaso');
		await wait(500);
		expect(api.preview.value).toBeNull();
		expect(fetcher).toHaveBeenCalledTimes(2);
	});

	it('đang sửa tin (enabled false) thì không xét link', async () => {
		const fetcher = vi.fn(async (url: string) => card(url));
		const { text, enabled, api } = setup(fetcher);
		enabled.value = false;
		await type(text, 'https://a.vn/x');
		await wait(600);
		expect(fetcher).not.toHaveBeenCalled();
		expect(api.preview.value).toBeNull();
	});

	it('reset (gửi xong, đổi cuộc) bỏ khung và quên link đã bấm x', async () => {
		const fetcher = vi.fn(async (url: string) => card(url));
		const { text, api } = setup(fetcher);
		await type(text, 'https://a.vn/x');
		await wait(500);
		api.dismiss();
		api.reset();
		expect(api.flagFor('https://a.vn/x')).toBeUndefined();
		await type(text, '');
		await type(text, 'https://a.vn/x');
		await wait(500);
		expect(api.preview.value?.url).toBe('https://a.vn/x');
	});

	it('[EDGE] gỡ khỏi trang trước khi hết 500 ms thì không gọi', async () => {
		const fetcher = vi.fn(async (url: string) => card(url));
		const { text, scope } = setup(fetcher);
		await type(text, 'https://a.vn/x');
		scope.stop();
		await wait(600);
		expect(fetcher).not.toHaveBeenCalled();
	});
});
