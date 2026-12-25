/**
 * ============================================================
 * Test suite: Nhắn tin, lối vào nhanh (thiết kế `20-chat.md` mục 22)
 * ============================================================
 *
 * Vì sao cần:
 * - Danh bạ trong màn Nhắn tin và khung nhắn nhanh dựng tại máy (`app/utils/chat-people.utils.ts`). Sai chỗ lọc thì hiện
 *   chính mình hay người đã nghỉ (bấm vào là lỗi), người đã có cuộc riêng lặp hai lần; sai chỗ bỏ dấu thì gõ "binh" không
 *   ra "Bình"; sai chỗ xếp thì "Chưa có phòng ban" chen giữa các phòng.
 * - Cửa sổ chat nổi và trang Nhắn tin dùng chung một cuộc đang mở trong store. Khung gỡ ra mà đóng nhầm cuộc khung khác
 *   vừa mở lại (cửa sổ đang mở cuộc X, người dùng vào `/nhan-tin/X`) thì tin đến không được đánh dấu đã đọc và không hiện
 *   ngay ở khung đang xem. Store phải gắn việc mở, đóng với từng khung.
 * - Thu nhỏ cửa sổ thì cuộc phải đóng thật, để tin đến tính chưa đọc.
 * - Store cửa sổ phải xoá khi đăng xuất, kẻo người sau thấy cửa sổ của người trước.
 *
 * Ký hiệu: [EDGE] trường hợp biên
 * ============================================================
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { ChatConversationDetail, ChatConversationItem, ChatMessage } from '~/types/chat.types';
import type { EmployeeSummary } from '~/types/employee.types';
import {
	CHAT_NO_DEPARTMENT,
	chatPeopleCount,
	chatPeopleGroups,
	chatPersonHint,
	compareChatPeople,
	directPartnerIds,
} from '~/utils/chat-people.utils';
import { CHAT_DOCK_MIN_WIDTH, isChatPath } from '~/composables/useChatDockPlace';

const service = vi.hoisted(() => ({
	getConversation: vi.fn(),
	listMessages: vi.fn(),
	listPins: vi.fn(),
	listConversations: vi.fn(),
	markRead: vi.fn(),
	unreadCount: vi.fn(),
	attachmentUrls: vi.fn(),
}));

vi.mock('~/services', () => ({ useChatService: () => service }));
vi.mock('~/stores/auth', () => ({
	useAuthStore: () => ({ user: { id: 2, fullName: 'Trần Thị Lan' }, modules: [] }),
}));

// Import sau `vi.mock` (vitest tự đưa mock lên đầu file).
import { useChatStore } from '~/stores/chat';
import { useChatDockStore } from '~/stores/chat-dock';

const LAN = { id: 2, fullName: 'Trần Thị Lan' };
const BINH = { id: 3, fullName: 'Nguyễn Hữu Bình' };

// ─── Danh bạ ─────────────────────────────────────────────────────────────

const DU_AN = { id: 1, name: 'Phòng Dự án', isActive: true, employeeCount: 4 };
const KINH_DOANH = { id: 2, name: 'Phòng Kinh doanh', isActive: true, employeeCount: 2 };
const BAN_GIAM_DOC = { id: 3, name: 'Ban Giám đốc', isActive: true, employeeCount: 0 };

function emp(id: number, fullName: string, over: Partial<EmployeeSummary> = {}): EmployeeSummary {
	return {
		id,
		employeeCode: `NV${id}`,
		fullName,
		email: `nv${id}@demo.vn`,
		department: DU_AN,
		status: 'ACTIVE',
		terminationDate: null,
		role: 'EMPLOYEE',
		employmentType: 'FULL_TIME',
		position: null,
		avatarUrl: null,
		...over,
	} as EmployeeSummary;
}

const DIRECTORY: EmployeeSummary[] = [
	emp(2, 'Trần Thị Lan', { position: { id: 1, name: 'Trưởng phòng' } }),
	emp(3, 'Nguyễn Hữu Bình'),
	emp(4, 'Lê Thu Hoa', { position: { id: 2, name: 'Lập trình viên' } }),
	emp(5, 'Phạm Văn Minh', { status: 'INACTIVE' }),
	emp(6, 'Đỗ Văn Nam', { department: KINH_DOANH }),
	emp(7, 'Vũ Thị An', { department: KINH_DOANH }),
	emp(1, 'Chat Demo Admin', { department: null, employeeCode: 'EMP001' }),
];

function names(groups: ReturnType<typeof chatPeopleGroups>): Array<[string, string[]]> {
	return groups.map(g => [g.label, g.people.map(p => p.fullName)]);
}

describe('Danh bạ Nhắn tin: chatPeopleGroups', () => {
	it('chia phòng ban, phòng xếp theo tên, người chưa có phòng ở nhóm cuối, bỏ chính mình và người đã nghỉ', () => {
		const groups = chatPeopleGroups(DIRECTORY, { myId: 6 });
		expect(names(groups)).toEqual([
			['Phòng Dự án', ['Nguyễn Hữu Bình', 'Lê Thu Hoa', 'Trần Thị Lan']],
			['Phòng Kinh doanh', ['Vũ Thị An']],
			[CHAT_NO_DEPARTMENT, ['Chat Demo Admin']],
		]);
		expect(CHAT_NO_DEPARTMENT).toBe('Chưa có phòng ban');
	});

	it('bỏ người đã có trò chuyện riêng trong danh sách cuộc', () => {
		const groups = chatPeopleGroups(DIRECTORY, { myId: 2, excludeIds: new Set([3]) });
		expect(groups.flatMap(g => g.people.map(p => p.id))).not.toContain(3);
		expect(groups.flatMap(g => g.people.map(p => p.id))).toContain(4);
	});

	it('tìm không phân biệt dấu và hoa thường: "binh" ra Bình, "DO VAN" ra Đỗ Văn Nam', () => {
		expect(names(chatPeopleGroups(DIRECTORY, { myId: 2, search: 'binh' }))).toEqual([['Phòng Dự án', ['Nguyễn Hữu Bình']]]);
		expect(names(chatPeopleGroups(DIRECTORY, { myId: 2, search: 'DO VAN' }))).toEqual([['Phòng Kinh doanh', ['Đỗ Văn Nam']]]);
	});

	it('[EDGE] tìm không ra ai thì không còn nhóm nào (phòng rỗng bị bỏ)', () => {
		const groups = chatPeopleGroups(DIRECTORY, { myId: 2, search: 'không có ai' });
		expect(groups).toEqual([]);
		expect(chatPeopleCount(groups)).toBe(0);
	});

	it('[EDGE] chữ tìm toàn khoảng trắng coi như không tìm', () => {
		expect(chatPeopleCount(chatPeopleGroups(DIRECTORY, { myId: 2, search: '   ' }))).toBe(5);
	});

	it('xếp phòng theo thứ tự chữ tiếng Việt: "Ban Giám đốc" trước "Phòng…"', () => {
		const groups = chatPeopleGroups([...DIRECTORY, emp(8, 'Hoàng Văn Giám', { department: BAN_GIAM_DOC })], { myId: 2 });
		expect(groups.map(g => g.label)).toEqual(['Ban Giám đốc', 'Phòng Dự án', 'Phòng Kinh doanh', CHAT_NO_DEPARTMENT]);
	});

	it('dòng phụ là chức vụ, không có chức vụ thì mã nhân viên', () => {
		expect(chatPersonHint({ position: { id: 2, name: 'Lập trình viên' }, employeeCode: 'NV4' })).toBe('Lập trình viên');
		expect(chatPersonHint({ position: null, employeeCode: 'NV3' })).toBe('NV3');
		expect(chatPersonHint({ position: { id: 9, name: '  ' }, employeeCode: 'NV9' })).toBe('NV9');
	});

	it('trong một phòng xếp theo tên gọi, trùng tên thì theo cả họ tên; chữ có dấu xếp đúng chỗ', () => {
		const list = [{ fullName: 'Trần Văn Ân' }, { fullName: 'Lê An' }, { fullName: 'Nguyễn Bình' }, { fullName: 'Đỗ An' }];
		expect([...list].sort(compareChatPeople).map(p => p.fullName)).toEqual(['Đỗ An', 'Lê An', 'Trần Văn Ân', 'Nguyễn Bình']);
	});

	it('mang theo ảnh đã ký của danh bạ', () => {
		const groups = chatPeopleGroups([emp(3, 'Nguyễn Hữu Bình', { avatarUrl: 'https://cdn/x.png?sig=1' })], { myId: 2 });
		expect(groups[0]?.people[0]?.avatarUrl).toBe('https://cdn/x.png?sig=1');
	});
});

describe('directPartnerIds', () => {
	it('chỉ lấy người kia của trò chuyện riêng, bỏ nhóm', () => {
		const ids = directPartnerIds([
			{ type: 'DIRECT', other: { id: 3, fullName: 'Bình', avatarUrl: null, status: 'ACTIVE' } },
			{ type: 'GROUP', other: null },
			{ type: 'DIRECT', other: { id: 5, fullName: 'Minh', avatarUrl: null, status: 'INACTIVE' } },
		]);
		expect([...ids].sort()).toEqual([3, 5]);
	});
});

describe('Chỗ hiện cửa sổ chat nổi', () => {
	it('màn Nhắn tin và trang con không có cửa sổ', () => {
		expect(isChatPath('/nhan-tin')).toBe(true);
		expect(isChatPath('/nhan-tin/41')).toBe(true);
		expect(isChatPath('/attendance/my')).toBe(false);
		expect(isChatPath('/nhan-tin-cu')).toBe(false);
	});

	it('mốc màn hẹp là 768px', () => {
		expect(CHAT_DOCK_MIN_WIDTH).toBe(768);
	});
});

// ─── Store cửa sổ ─────────────────────────────────────────────────────────

describe('useChatDockStore', () => {
	beforeEach(() => setActivePinia(createPinia()));

	it('mở người khác thì thay; thu nhỏ, mở lại, đóng', () => {
		const dock = useChatDockStore();
		dock.open(7);
		dock.open(41);
		expect(dock.conversationId).toBe(41);
		dock.minimize();
		expect(dock.minimized).toBe(true);
		dock.restore();
		expect(dock.minimized).toBe(false);
		dock.close();
		expect(dock.conversationId).toBeNull();
	});

	it('mở một cuộc khi đang thu nhỏ thì mở to luôn', () => {
		const dock = useChatDockStore();
		dock.open(7);
		dock.minimize();
		dock.open(41);
		expect(dock.minimized).toBe(false);
	});

	it('[EDGE] chưa có cửa sổ thì thu nhỏ không làm gì', () => {
		const dock = useChatDockStore();
		dock.minimize();
		expect(dock.minimized).toBe(false);
	});

	it('reset (đăng xuất, đăng nhập người khác) xoá cửa sổ của người trước', () => {
		const dock = useChatDockStore();
		dock.open(7);
		dock.minimize();
		dock.reset();
		expect(dock.conversationId).toBeNull();
		expect(dock.minimized).toBe(false);
	});
});

// ─── Store Nhắn tin: mở, đóng cuộc theo từng khung ───────────────────────

function msg(seq: number, sender = LAN, over: Partial<ChatMessage> = {}): ChatMessage {
	return {
		id: 100 + seq,
		conversationId: 7,
		seq,
		kind: 'TEXT',
		sender,
		body: `tin ${seq}`,
		mentionIds: [],
		preview: `tin ${seq}`,
		system: null,
		sentVia: 'APP',
		editedAt: null,
		recalled: false,
		erased: false,
		pinnedAt: null,
		createdAt: `2026-12-25T08:${String(seq).padStart(2, '0')}:00.000Z`,
		...over,
	};
}

function detail(id: number): ChatConversationDetail {
	return {
		id,
		type: 'DIRECT',
		title: null,
		avatarUrl: null,
		lastSeq: 3,
		dissolvedAt: null,
		myRole: 'MEMBER',
		historyFromSeq: 0,
		members: [
			{ employee: { ...LAN, avatarUrl: null, status: 'ACTIVE' }, role: 'MEMBER', lastReadSeq: 3, joinedAt: '2026-12-01T00:00:00.000Z' },
			{ employee: { ...BINH, avatarUrl: null, status: 'ACTIVE' }, role: 'MEMBER', lastReadSeq: 3, joinedAt: '2026-12-01T00:00:00.000Z' },
		],
	};
}

function row(id: number): ChatConversationItem {
	return {
		id,
		type: 'DIRECT',
		title: null,
		avatarUrl: null,
		other: { ...BINH, avatarUrl: null, status: 'ACTIVE' },
		lastMessage: { id: 103, seq: 3, kind: 'TEXT', preview: 'tin 3', senderId: 2, senderName: LAN.fullName, createdAt: '2026-12-25T08:03:00.000Z' },
		unreadCount: 0,
		mentionedMe: false,
		mutedUntil: null,
		pinnedAt: null,
		myRole: 'MEMBER',
		memberCount: 2,
		readOnly: false,
		readOnlyReason: null,
		lastSeq: 3,
		lastReadSeq: 3,
	};
}

describe('useChatStore: khung gỡ ra không đóng cuộc của khung khác', () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		vi.clearAllMocks();
		service.getConversation.mockImplementation(async (id: number) => detail(id));
		service.listMessages.mockImplementation(async () => [msg(1, LAN), msg(2, BINH), msg(3, LAN)]);
		service.listPins.mockResolvedValue([]);
		service.listConversations.mockResolvedValue({ data: [row(7)], nextCursor: null });
		service.markRead.mockImplementation(async (_id: number, seq: number) => ({ lastReadSeq: seq }));
		service.unreadCount.mockResolvedValue({ total: 0, conversations: 0 });
		service.attachmentUrls.mockResolvedValue({ urls: {}, expiresIn: 3600 });
	});

	it('cửa sổ đang mở cuộc X, trang /nhan-tin/X mở cùng cuộc, rồi cửa sổ mới gỡ: cuộc vẫn mở ở trang, tin đến đã đọc', async () => {
		const store = useChatStore();
		const dockPane = Symbol('cửa sổ');
		const pagePane = Symbol('trang');
		await store.loadConversations();
		await store.openConversation(7, dockPane);
		await store.openConversation(7, pagePane);

		// Cửa sổ ẩn đi SAU khi trang đã mở: không được đóng cuộc của trang.
		store.closeConversation(7, dockPane);
		expect(store.activeId).toBe(7);
		expect(store.messages.map(m => m.seq)).toEqual([1, 2, 3]);

		// Bình gửi tin: hiện ngay ở khung trang, không cộng chưa đọc, và được báo đã đọc.
		store.onMessageCreated({ conversationId: 7, message: msg(4, BINH) }, true);
		expect(store.messages.map(m => m.seq)).toEqual([1, 2, 3, 4]);
		expect(store.conversations[0]?.unreadCount).toBe(0);
		expect(store.unreadTotal).toBe(0);
		store.markActiveRead();
		expect(service.markRead).toHaveBeenCalledWith(7, 4);

		// Trang gỡ thì cuộc đóng như thường.
		store.closeConversation(7, pagePane);
		expect(store.activeId).toBeNull();
	});

	it('khung cũ gỡ trước khi khung mới mở: đóng rồi mở lại như thường', async () => {
		const store = useChatStore();
		const dockPane = Symbol('cửa sổ');
		const pagePane = Symbol('trang');
		await store.openConversation(7, dockPane);
		store.closeConversation(7, dockPane);
		expect(store.activeId).toBeNull();
		await store.openConversation(7, pagePane);
		expect(store.activeId).toBe(7);
		expect(store.messages).toHaveLength(3);
	});

	it('[EDGE] lệnh đóng không kèm mã khung cũng không đóng cuộc khung khác đang giữ', async () => {
		const store = useChatStore();
		await store.openConversation(7, Symbol('trang'));
		store.closeConversation(7);
		expect(store.activeId).toBe(7);
	});

	it('[EDGE] đóng cuộc khác cuộc đang mở thì không làm gì', async () => {
		const store = useChatStore();
		const pane = Symbol('trang');
		await store.openConversation(7, pane);
		store.closeConversation(8, pane);
		expect(store.activeId).toBe(7);
	});

	it('thu nhỏ cửa sổ (khung gỡ): tin đến tính chưa đọc ở dòng và trên biểu tượng', async () => {
		const store = useChatStore();
		const dockPane = Symbol('cửa sổ');
		await store.loadConversations();
		await store.openConversation(7, dockPane);
		store.closeConversation(7, dockPane);
		expect(store.activeId).toBeNull();

		store.onMessageCreated({ conversationId: 7, message: msg(4, BINH) }, true);
		store.onMessageCreated({ conversationId: 7, message: msg(5, BINH) }, true);
		expect(store.conversations[0]?.unreadCount).toBe(2);
		expect(store.unreadTotal).toBe(2);
		expect(service.markRead).not.toHaveBeenCalled();
	});

	it('reset (đăng xuất) quên khung đang giữ: phiên sau mở, đóng cuộc như thường', async () => {
		const store = useChatStore();
		await store.openConversation(7, Symbol('trang của người trước'));
		store.reset();
		const pane = Symbol('trang');
		await store.openConversation(7, pane);
		store.closeConversation(7, pane);
		expect(store.activeId).toBeNull();
	});
});
