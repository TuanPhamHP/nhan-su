/**
 * ============================================================
 * Test suite: Nhắn tin, giờ chỉ ở tin cuối cụm (thiết kế `20-chat.md` mục 27, chỗ chốt 83)
 * ============================================================
 *
 * Vì sao cần:
 * - Mười tin gửi liền trong một phút từng có mười dòng "15:39". Giờ chỉ còn ở tin cuối của mỗi cụm do `groupMessages` ghép,
 *   nên sai cụm là sai giờ: người khác chen vào, hai tin cách nhau quá 5 phút, tin hệ thống chen giữa đều phải cắt cụm, và
 *   đoạn nào cũng phải còn giờ của mình.
 * - Tin không có giờ phải không để lại dòng rỗng trong bong bóng, nhưng "(đã sửa)" vẫn ở đúng tin đã sửa, và rê chuột vào
 *   khối tin (kể cả ảnh, file có `title` riêng) vẫn thấy giờ đầy đủ.
 * - Thẻ việc luôn có giờ ở chân thẻ dù đứng giữa cụm; tin đã thu hồi mà là tin cuối cụm vẫn có giờ.
 *
 * Cách kiểm: dựng `ChatMessageGroup` thật cho từng cụm của `groupMessages`, đọc giờ trên từng dòng tin. Ngày giờ cố định:
 * hôm nay là Thứ Sáu 25/12/2026, 15:40 giờ Việt Nam.
 *
 * Ký hiệu: [EDGE] trường hợp biên
 * ============================================================
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, getCurrentInstance, h, onBeforeUnmount, onMounted } from 'vue';

Object.assign(globalThis, {
	onMounted: (fn: () => void) => (getCurrentInstance() ? onMounted(fn) : undefined),
	onBeforeUnmount: (fn: () => void) => (getCurrentInstance() ? onBeforeUnmount(fn) : undefined),
});

import ChatMessageGroup from '~/components/modules/chat/ChatMessageGroup.vue';
import type { ChatAttachment, ChatMessageView, ChatTaskCard } from '~/types/chat.types';
import type { ChatConversationContext } from '~/utils/chat-permissions.utils';
import { groupMessages } from '~/utils/chat.utils';

const LAN = { id: 2, fullName: 'Trần Thị Lan' };
const BINH = { id: 3, fullName: 'Nguyễn Hữu Bình' };

/** Thứ Sáu 25/12/2026, 15:40 giờ Việt Nam. */
const NOW = new Date('2026-12-25T08:40:00.000Z');

const CTX: ChatConversationContext = { myId: LAN.id, type: 'GROUP', myRole: 'MEMBER', readOnly: false };

const STUBS = {
	Icon: defineComponent({ render: () => h('i') }),
	CommonAppAvatar: defineComponent({ render: () => h('span', { 'data-avatar-stub': '' }) }),
	NuxtLink: defineComponent({ props: { to: { type: String, default: '' } }, setup: (_, { slots }) => () => h('a', slots.default?.()) }),
};

beforeAll(() => {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(NOW);
});

afterAll(() => {
	vi.useRealTimers();
});

/** Giờ Việt Nam "HH:mm" của hôm nay thành mốc ISO. */
function today(clock: string, seconds = 0): string {
	const [hh, mm] = clock.split(':').map(Number);
	return new Date(Date.UTC(2026, 11, 25, (hh ?? 0) - 7, mm ?? 0, seconds)).toISOString();
}

function msg(seq: number, createdAt: string, sender: { id: number; fullName: string } | null = LAN, over: Partial<ChatMessageView> = {}): ChatMessageView {
	return {
		id: 100 + seq,
		conversationId: 7,
		seq,
		kind: sender ? 'TEXT' : 'SYSTEM',
		sender,
		body: sender ? `tin ${seq}` : null,
		mentionIds: [],
		preview: sender ? `tin ${seq}` : 'Trần Thị Lan đã ghim một tin nhắn',
		system: null,
		sentVia: 'APP',
		editedAt: null,
		recalled: false,
		erased: false,
		pinnedAt: null,
		createdAt,
		...over,
	};
}

function image(id: number): ChatAttachment {
	return { id, kind: 'IMAGE', fileName: `anh-${id}.png`, mimeType: 'image/png', size: 1000, width: 800, height: 600, thumbnailUrl: null };
}

const TASK: ChatTaskCard = {
	id: 1,
	code: 'CV-1',
	title: 'Gửi báo giá cho khách',
	status: 'TODO',
	statusName: null,
	assignee: { id: BINH.id, fullName: BINH.fullName },
	dueDate: null,
	deleted: false,
};

function mountGroup(messages: ChatMessageView[], mine: boolean): VueWrapper {
	return mount(ChatMessageGroup, {
		props: {
			messages,
			mine,
			senderName: messages[0]?.sender?.fullName ?? '',
			avatarUrl: null,
			showName: true,
			myId: LAN.id,
			ctx: CTX,
			names: new Map<number, string>(),
			highlightSeq: null,
			seen: null,
		},
		global: { stubs: STUBS },
	});
}

interface RowView {
	seq: number;
	/** Chữ giờ trên dòng tin (trong bong bóng, dưới ảnh, file, hay ở chân thẻ việc); `null` khi không có. */
	time: string | null;
	/** `title` của khối tin. */
	title: string | null;
	edited: boolean;
	/** Bong bóng có dòng giờ, "(đã sửa)". */
	meta: boolean;
}

function rowsOf(w: VueWrapper): RowView[] {
	return w.findAll('[data-chat-message-row]').map(row => {
		const time = row.find('[data-chat-time]');
		return {
			seq: Number(row.attributes('data-chat-seq')),
			time: time.exists() ? time.text() : null,
			title: row.find('[data-chat-block]').attributes('title') ?? null,
			edited: row.find('[data-chat-edited]').exists(),
			meta: row.find('[data-chat-bubble-meta]').exists(),
		};
	});
}

/** Dựng mọi cụm của `groupMessages`, trả `seq` của các tin có giờ (theo thứ tự hiện). */
function timedSeqs(messages: ChatMessageView[]): number[] {
	const out: number[] = [];
	for (const item of groupMessages(messages, LAN.id, NOW)) {
		if (item.type !== 'group') continue;
		const w = mountGroup(item.messages, item.mine);
		for (const r of rowsOf(w)) if (r.time) out.push(r.seq);
		w.unmount();
	}
	return out;
}

/** Cụm theo `seq`, để đối chiếu với tin có giờ. */
function clusters(messages: ChatMessageView[]): number[][] {
	return groupMessages(messages, LAN.id, NOW).flatMap(i => (i.type === 'group' ? [i.messages.map(m => m.seq)] : []));
}

// ─── Cụm bị cắt ở đâu thì giờ ở đó ──────────────────────────────────────────

describe('cụm bị cắt khi người khác chen vào', () => {
	it('A nhắn 2 tin, B chen 1 tin, A nhắn tiếp 2 tin: 3 cụm, mỗi cụm có giờ ở tin cuối (W-96)', () => {
		const list = [
			msg(1, today('15:30')),
			msg(2, today('15:30', 20)),
			msg(3, today('15:31'), BINH),
			msg(4, today('15:32')),
			msg(5, today('15:32', 30)),
		];
		expect(clusters(list)).toEqual([[1, 2], [3], [4, 5]]);
		expect(timedSeqs(list)).toEqual([2, 3, 5]);
	});

	it('hai người nhắn qua lại từng tin thì tin nào cũng có giờ', () => {
		const list = [msg(1, today('15:30'), LAN), msg(2, today('15:30', 10), BINH), msg(3, today('15:30', 20), LAN), msg(4, today('15:30', 30), BINH)];
		expect(timedSeqs(list)).toEqual([1, 2, 3, 4]);
	});
});

describe('cụm bị cắt khi hai tin cách nhau quá 5 phút', () => {
	it('cùng một người, cách 6 phút: hai cụm, hai giờ (W-97)', () => {
		const list = [msg(1, today('15:30')), msg(2, today('15:36'))];
		expect(clusters(list)).toEqual([[1], [2]]);
		expect(timedSeqs(list)).toEqual([1, 2]);
	});

	it('[EDGE] cách đúng 5 phút vẫn chung cụm, chỉ tin sau có giờ', () => {
		const list = [msg(1, today('15:30')), msg(2, today('15:35'))];
		expect(clusters(list)).toEqual([[1, 2]]);
		expect(timedSeqs(list)).toEqual([2]);
	});

	it('[EDGE] cách từ 60 phút thì có vạch giờ và cụm mới, mỗi cụm có giờ (W-97)', () => {
		const list = [msg(1, today('08:21')), msg(2, today('08:22')), msg(3, today('15:35'))];
		const items = groupMessages(list, LAN.id, NOW);
		expect(items.map(i => i.type)).toEqual(['day', 'group', 'time', 'group']);
		expect(timedSeqs(list)).toEqual([2, 3]);
	});
});

describe('cụm bị cắt khi có tin hệ thống', () => {
	it('dòng ghim chen giữa hai tin của cùng một người: hai đoạn có giờ riêng (W-102)', () => {
		const list = [msg(1, today('15:30')), msg(2, today('15:30', 30)), msg(3, today('15:31'), null), msg(4, today('15:31', 30))];
		expect(clusters(list)).toEqual([[1, 2], [4]]);
		expect(timedSeqs(list)).toEqual([2, 4]);
	});
});

// ─── Chỉ tin cuối cụm có giờ ────────────────────────────────────────────────

describe('chỉ tin cuối cụm có giờ', () => {
	const TEN = Array.from({ length: 10 }, (_, i) => msg(i + 1, today('15:39', i * 5)));

	it('mười tin của mình trong cùng phút chỉ có giờ ở tin thứ mười (W-95)', () => {
		expect(clusters(TEN)).toEqual([[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]]);
		const rows = rowsOf(mountGroup(TEN, true));
		expect(rows.filter(r => r.time).map(r => [r.seq, r.time])).toEqual([[10, '15:39']]);
	});

	it('rê vào tin thứ ba thấy "15:39 Hôm nay"; tin cuối đã có giờ thì không có title (W-95)', () => {
		const rows = rowsOf(mountGroup(TEN, true));
		expect(rows[2]?.title).toBe('15:39 Hôm nay');
		expect(rows[9]?.title).toBeNull();
	});

	it('tin không có giờ không để lại dòng rỗng trong bong bóng', () => {
		const rows = rowsOf(mountGroup(TEN, true));
		expect(rows.slice(0, 9).every(r => !r.meta)).toBe(true);
		expect(rows[9]?.meta).toBe(true);
	});

	it('tin của người khác theo cùng luật, ảnh đại diện vẫn ở tin cuối (W-105)', () => {
		const w = mountGroup([msg(1, today('15:30'), BINH), msg(2, today('15:31'), BINH)], false);
		const rows = rowsOf(w);
		expect(rows.map(r => r.time)).toEqual([null, '15:31']);
		const avatarRows = w.findAll('[data-chat-message-row]').map(r => r.find('[data-avatar-stub]').exists());
		expect(avatarRows).toEqual([false, true]);
	});

	it('tin mới vào cụm thì giờ chuyển từ tin cuối cũ sang tin mới (W-101)', async () => {
		const first = [msg(1, today('15:30'), BINH), msg(2, today('15:31'), BINH)];
		const w = mountGroup(first, false);
		expect(rowsOf(w).map(r => r.time)).toEqual([null, '15:31']);
		await w.setProps({ messages: [...first, msg(3, today('15:32'), BINH)] });
		expect(rowsOf(w).map(r => r.time)).toEqual([null, null, '15:32']);
		expect(rowsOf(w)[1]?.title).toBe('15:31 Hôm nay');
	});

	it('[EDGE] tin đang gửi ở cuối cụm có giờ, kèm "Đang gửi…" dưới cụm (W-101)', () => {
		const w = mountGroup(
			[msg(1, today('15:30')), msg(2, today('15:31'), LAN, { id: -1, localState: 'sending', clientMessageId: 'abc12345' })],
			true,
		);
		const rows = w.findAll('[data-chat-message-row]');
		expect(rows.map(r => r.find('[data-chat-time]').exists())).toEqual([false, true]);
		expect(w.find('[data-chat-sending]').text()).toBe('Đang gửi…');
	});
});

describe('"(đã sửa)", ảnh, thẻ việc, tin thu hồi', () => {
	it('tin đã sửa ở giữa cụm vẫn có "(đã sửa)", không có giờ (W-99)', () => {
		const rows = rowsOf(
			mountGroup([msg(1, today('15:30')), msg(2, today('15:30', 30), LAN, { editedAt: today('15:33') }), msg(3, today('15:31'))], true),
		);
		expect(rows[1]).toMatchObject({ edited: true, time: null, meta: true, title: '15:30 Hôm nay' });
		expect(rows[2]).toMatchObject({ edited: false, time: '15:31' });
	});

	it('tin chỉ có ảnh ở giữa cụm không có giờ, rê vào ảnh thấy giờ; ở cuối cụm thì có giờ dưới ảnh (W-98)', () => {
		const photo = (seq: number, at: string) => msg(seq, at, LAN, { body: null, attachments: [image(seq)] });
		const w = mountGroup([photo(1, today('15:30')), msg(2, today('15:30', 30)), photo(3, today('15:31'))], true);
		const rows = rowsOf(w);
		expect(rows.map(r => r.time)).toEqual([null, null, '15:31']);
		const imgs = w.findAll('[data-chat-image]');
		expect(imgs[0]?.attributes('title')).toBe('anh-1.png · 15:30 Hôm nay');
		expect(imgs[1]?.attributes('title')).toBe('anh-3.png');
		// Giờ của tin cuối nằm dưới ảnh, không trong bong bóng (tin không có chữ nên không có bong bóng).
		const last = w.findAll('[data-chat-message-row]')[2];
		expect(last?.find('[data-chat-bubble-meta]').exists()).toBe(false);
		expect(last?.find('[data-chat-block] > time[data-chat-time]').text()).toBe('15:31');
	});

	it('thẻ việc ở giữa cụm vẫn có giờ ở chân thẻ (W-100)', () => {
		const card = msg(2, today('15:30', 30), LAN, { kind: 'TASK', body: null, preview: 'Giao việc CV-1', task: TASK });
		const w = mountGroup([msg(1, today('15:30')), card, msg(3, today('15:31'))], true);
		const rows = rowsOf(w);
		expect(rows.map(r => r.time)).toEqual([null, '15:30', '15:31']);
		expect(w.findAll('[data-chat-message-row]')[1]?.find('[data-chat-task-card] [data-chat-time]').exists()).toBe(true);
		expect(rows[1]?.title).toBeNull();
	});

	it('thu hồi tin cuối cụm thì dòng mờ vẫn có giờ; thu hồi tin giữa cụm thì không (W-103)', () => {
		const rows = rowsOf(
			mountGroup(
				[msg(1, today('15:30'), LAN, { recalled: true, body: null }), msg(2, today('15:31'), LAN, { recalled: true, body: null })],
				true,
			),
		);
		expect(rows.map(r => r.time)).toEqual([null, '15:31']);
		expect(rows[0]?.title).toBe('15:30 Hôm nay');
	});

	it('[EDGE] tin đã sửa rồi thu hồi không còn "(đã sửa)"', () => {
		const rows = rowsOf(mountGroup([msg(1, today('15:30'), LAN, { editedAt: today('15:31'), recalled: true, body: null })], true));
		expect(rows[0]).toMatchObject({ edited: false, time: '15:30' });
	});
});
