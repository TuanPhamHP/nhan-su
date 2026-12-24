import { defineStore } from 'pinia';
import { useChatService } from '~/services';
import { useAuthStore } from '~/stores/auth';
import type {
	ChatConversationDetail,
	ChatConversationItem,
	ChatConversationUpdatedEvent,
	ChatMessage,
	ChatMessageCreatedEvent,
	ChatMessageView,
	ChatReadUpdatedEvent,
	ChatTypingEvent,
	ChatUnreadChangedEvent,
} from '~/types/chat.types';
import {
	applyIncomingMessage,
	markConversationRead,
	maxServerSeq,
	mergeMessages,
	minServerSeq,
	newClientMessageId,
	resolveLocalMessage,
	upsertConversations,
} from '~/utils/chat.utils';

export type ChatListFilter = 'all' | 'unread';

const PAGE_SIZE = 30;
const MESSAGE_PAGE = 50;
const SYNC_PAGE = 100;
/** Bridge mục 2.6: gọi `read` tối đa một lần mỗi 2 giây. */
const READ_THROTTLE_MS = 2000;
/** Bridge mục 3: "Bình đang soạn tin…" hiện 5 giây sau sự kiện cuối. */
const TYPING_MS = 5000;

/**
 * Module Nhắn tin lô 1A: danh sách cuộc, cuộc đang mở, tổng chưa đọc trên biểu tượng.
 *
 * Dữ liệu theo người và công ty, nên `reset()` chạy khi đăng xuất hay đổi công ty (`resetCompanyScopedStores`). Sự kiện
 * kênh `/chat` vào qua các hàm `on…`, do `useChatRealtime` gọi; mọi phép gộp là hàm thuần trong `utils/chat.utils.ts`.
 */
export const useChatStore = defineStore('chat', () => {
	// ─── Danh sách cuộc ─────────────────────────────────────────────────────
	const conversations = ref<ChatConversationItem[]>([]);
	const nextCursor = ref<string | null>(null);
	const listLoaded = ref(false);
	const listLoading = ref(false);
	const loadingMore = ref(false);
	const filter = ref<ChatListFilter>('all');
	const search = ref('');
	/** Số trên biểu tượng Nhắn tin. */
	const unreadTotal = ref(0);

	// ─── Cuộc đang mở ───────────────────────────────────────────────────────
	const activeId = ref<number | null>(null);
	const activeDetail = ref<ChatConversationDetail | null>(null);
	const messages = ref<ChatMessageView[]>([]);
	const hasOlder = ref(false);
	const loadingMessages = ref(false);
	const loadingOlder = ref(false);

	/** `${conversationId}:${employeeId}` → hết hạn lúc nào. */
	const typing = ref<Record<string, number>>({});
	const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();

	/** Số tin đang gửi theo cuộc. Tin của chính mình về qua socket lúc này thì giữ lại, chờ response (xem `onMessageCreated`). */
	const pendingSends = new Map<number, number>();
	const deferredOwn = new Map<number, ChatMessage[]>();
	/** Lần gọi `read` gần nhất của cuộc đang mở, để giới hạn 2 giây. */
	let lastReadAt = 0;
	let lastReadSeq = 0;
	let readTimer: ReturnType<typeof setTimeout> | null = null;
	/** Lượt tải danh sách mới nhất: kết quả của lượt cũ hơn (gõ tìm nhanh) bị bỏ. */
	let listRequest = 0;
	/** Lượt mở cuộc mới nhất, cùng lý do. */
	let openRequest = 0;

	function myId(): number | null {
		return useAuthStore().user?.id ?? null;
	}

	const activeConversation = computed<ChatConversationItem | null>(
		() => conversations.value.find(c => c.id === activeId.value) ?? null,
	);

	// ─── Danh sách ──────────────────────────────────────────────────────────

	async function loadConversations(): Promise<void> {
		const request = ++listRequest;
		listLoading.value = true;
		try {
			const page = await useChatService().listConversations({
				limit: PAGE_SIZE,
				search: search.value,
				unread: filter.value === 'unread',
			});
			if (request !== listRequest) return;
			// Giữ dòng tạm của cuộc đang mở (trò chuyện riêng chưa có tin) khi tải lại danh sách Tất cả.
			const keep = conversations.value.filter(c => !c.lastMessage && c.id === activeId.value && !search.value);
			conversations.value = upsertConversations(keep, page.data);
			nextCursor.value = page.nextCursor;
			listLoaded.value = true;
		} finally {
			if (request === listRequest) listLoading.value = false;
		}
	}

	async function loadMoreConversations(): Promise<void> {
		if (!nextCursor.value || loadingMore.value) return;
		const request = listRequest;
		loadingMore.value = true;
		try {
			const page = await useChatService().listConversations({
				limit: PAGE_SIZE,
				cursor: nextCursor.value,
				search: search.value,
				unread: filter.value === 'unread',
			});
			if (request !== listRequest) return;
			conversations.value = upsertConversations(conversations.value, page.data);
			nextCursor.value = page.nextCursor;
		} finally {
			loadingMore.value = false;
		}
	}

	function setFilter(next: ChatListFilter): Promise<void> {
		filter.value = next;
		return loadConversations();
	}

	function setSearch(next: string): Promise<void> {
		search.value = next;
		return loadConversations();
	}

	/**
	 * Thay các dòng vừa tải lại vào danh sách. Đang tìm kiếm thì chỉ cập nhật dòng đang hiện (dòng mới chưa chắc khớp chữ
	 * tìm); đang lọc Chưa đọc thì chỉ thêm dòng còn tin chưa đọc.
	 */
	function mergeRows(rows: ChatConversationItem[]): void {
		const shown = new Set(conversations.value.map(c => c.id));
		const accepted = rows.filter(r => {
			if (shown.has(r.id)) return true;
			if (search.value.trim()) return false;
			if (filter.value === 'unread') return r.unreadCount > 0;
			return true;
		});
		if (accepted.length) conversations.value = upsertConversations(conversations.value, accepted);
	}

	async function refreshConversations(ids: number[]): Promise<void> {
		const unique = [...new Set(ids)].slice(0, 50);
		if (!unique.length) return;
		const page = await useChatService().listConversations({ ids: unique, limit: 50 });
		mergeRows(page.data);
	}

	/** Nối lại socket: lấy mọi cuộc đổi sau lúc mất kết nối (bridge mục 3). */
	async function syncSince(since: string): Promise<void> {
		let cursor: string | null = null;
		for (let i = 0; i < 5; i += 1) {
			const page = await useChatService().listConversations({ updatedSince: since, limit: 50, cursor });
			mergeRows(page.data);
			cursor = page.nextCursor;
			if (!cursor) break;
		}
	}

	async function fetchUnreadCount(): Promise<void> {
		const res = await useChatService().unreadCount();
		unreadTotal.value = res.total;
	}

	// ─── Cuộc đang mở ───────────────────────────────────────────────────────

	/** Dòng tạm cho trò chuyện riêng chưa có tin: máy chủ chưa đưa vào danh sách cho tới khi có tin đầu (bridge 2.2). */
	function placeholderRow(detail: ChatConversationDetail): ChatConversationItem {
		const me = myId();
		const other = detail.type === 'DIRECT' ? (detail.members.find(m => m.employee.id !== me)?.employee ?? null) : null;
		const inactive = other?.status === 'INACTIVE';
		return {
			id: detail.id,
			type: detail.type,
			title: detail.title,
			avatarUrl: detail.avatarUrl ?? other?.avatarUrl ?? null,
			other,
			lastMessage: null,
			unreadCount: 0,
			mentionedMe: false,
			mutedUntil: null,
			pinnedAt: null,
			myRole: detail.myRole,
			memberCount: detail.members.length,
			readOnly: !!detail.dissolvedAt || inactive,
			readOnlyReason: detail.dissolvedAt ? 'DISSOLVED' : inactive ? 'OTHER_INACTIVE' : null,
			lastSeq: detail.lastSeq,
			lastReadSeq: detail.lastSeq,
		};
	}

	async function openConversation(id: number): Promise<void> {
		const request = ++openRequest;
		activeId.value = id;
		activeDetail.value = null;
		messages.value = [];
		hasOlder.value = false;
		// Tải lại từ máy chủ nên đã có mọi tin đang giữ.
		deferredOwn.delete(id);
		lastReadAt = 0;
		lastReadSeq = 0;
		if (readTimer) clearTimeout(readTimer);
		readTimer = null;
		loadingMessages.value = true;
		try {
			const service = useChatService();
			const [detail, latest] = await Promise.all([
				service.getConversation(id),
				service.listMessages(id, { limit: MESSAGE_PAGE }),
			]);
			if (request !== openRequest) return;
			activeDetail.value = detail;
			messages.value = mergeMessages([], latest);
			hasOlder.value = latest.length >= MESSAGE_PAGE;
			if (!conversations.value.some(c => c.id === id)) {
				// Cuộc chưa có ở trang danh sách đang hiện (cuộn chưa tới, hoặc mới tạo): lấy đúng dòng đó.
				const page = await service.listConversations({ ids: [id], limit: 1 });
				if (request !== openRequest) return;
				const row = page.data[0] ?? placeholderRow(detail);
				conversations.value = upsertConversations(conversations.value, [row]);
			}
		} finally {
			if (request === openRequest) loadingMessages.value = false;
		}
	}

	/** Rời cuộc `id`. Cuộc đang mở đã là cuộc khác (vừa chuyển sang) thì không làm gì. */
	function closeConversation(id: number): void {
		if (activeId.value !== id) return;
		openRequest += 1;
		activeId.value = null;
		activeDetail.value = null;
		messages.value = [];
		hasOlder.value = false;
		loadingMessages.value = false;
		if (readTimer) clearTimeout(readTimer);
		readTimer = null;
		// Dòng tạm chưa có tin thì bỏ khi rời cuộc, như máy chủ không hiện trò chuyện riêng chưa có tin.
		conversations.value = conversations.value.filter(c => c.lastMessage);
	}

	/** Cuộn lên: tin cũ hơn tin đầu đang có. */
	async function loadOlder(): Promise<void> {
		const id = activeId.value;
		const before = minServerSeq(messages.value);
		if (!id || before === null || !hasOlder.value || loadingOlder.value) return;
		loadingOlder.value = true;
		try {
			const older = await useChatService().listMessages(id, { beforeSeq: before, limit: MESSAGE_PAGE });
			if (id !== activeId.value) return;
			messages.value = mergeMessages(messages.value, older);
			hasOlder.value = older.length >= MESSAGE_PAGE;
		} finally {
			loadingOlder.value = false;
		}
	}

	/** Nối lại socket: tin mới hơn tin cuối đang có của cuộc đang mở (bridge mục 3). */
	async function syncActive(): Promise<void> {
		const id = activeId.value;
		if (!id) return;
		for (let i = 0; i < 10; i += 1) {
			const after = maxServerSeq(messages.value);
			const batch = await useChatService().listMessages(id, { afterSeq: after, limit: SYNC_PAGE });
			if (id !== activeId.value) return;
			messages.value = mergeMessages(messages.value, batch);
			if (batch.length < SYNC_PAGE) break;
		}
	}

	/**
	 * Hết tin đang gửi và không còn tin gửi lỗi: đưa vào các tin của chính mình đã về qua socket trong lúc chờ (gửi từ
	 * máy khác). Còn tin gửi lỗi thì vẫn giữ: rất có thể máy chủ đã ghi rồi mà response rớt mạng, hiện ra lúc này là hai
	 * bong bóng cùng chữ; bấm gửi lại sẽ nhận đúng tin đó (200), còn bỏ tin lỗi thì tin thật hiện ra.
	 */
	function flushDeferred(conversationId: number): void {
		if (pendingSends.has(conversationId)) return;
		if (conversationId === activeId.value && messages.value.some(m => m.localState === 'failed')) return;
		const held = deferredOwn.get(conversationId);
		deferredOwn.delete(conversationId);
		if (held?.length && conversationId === activeId.value) messages.value = mergeMessages(messages.value, held);
	}

	function trackPending(conversationId: number, delta: number): void {
		const next = (pendingSends.get(conversationId) ?? 0) + delta;
		if (next > 0) pendingSends.set(conversationId, next);
		else pendingSends.delete(conversationId);
		flushDeferred(conversationId);
	}

	async function deliver(conversationId: number, clientMessageId: string, body: string): Promise<void> {
		trackPending(conversationId, 1);
		try {
			const saved = await useChatService().sendMessage(conversationId, { clientMessageId, body });
			if (conversationId === activeId.value) {
				messages.value = resolveLocalMessage(messages.value, clientMessageId, saved);
			}
			applyIncoming({ conversationId, message: saved }, true);
		} catch (err) {
			// Mất mạng thì câu chung của `useAuthFetch` dài hai dòng; dưới một bong bóng chỉ cần nói ngắn. Lỗi của máy chủ
			// (cuộc đã chỉ đọc…) thì giữ nguyên câu máy chủ trả.
			const offline = (err as { status?: number } | null)?.status == null;
			const localError = offline
				? 'Chưa gửi được vì mạng gián đoạn.'
				: err instanceof Error
					? err.message
					: 'Chưa gửi được tin.';
			if (conversationId === activeId.value) {
				messages.value = messages.value.map(m =>
					m.clientMessageId === clientMessageId && m.localState ? { ...m, localState: 'failed', localError } : m,
				);
			}
			throw err;
		} finally {
			trackPending(conversationId, -1);
		}
	}

	/** Gửi tin: hiện ngay (đang gửi), mã `clientMessageId` sinh trước để gửi lại không ra hai tin. Lỗi thì ném cho nơi gọi. */
	function send(text: string): Promise<void> {
		const id = activeId.value;
		const me = useAuthStore().user;
		const body = text.trim();
		if (!id || !me || !body) return Promise.resolve();
		const clientMessageId = newClientMessageId();
		const local: ChatMessageView = {
			id: -Date.now(),
			conversationId: id,
			seq: Number.MAX_SAFE_INTEGER,
			kind: 'TEXT',
			sender: { id: me.id, fullName: me.fullName },
			body,
			mentionIds: [],
			preview: body,
			system: null,
			sentVia: 'APP',
			editedAt: null,
			recalled: false,
			erased: false,
			pinnedAt: null,
			createdAt: new Date().toISOString(),
			clientMessageId,
			localState: 'sending',
		};
		messages.value = [...messages.value, local];
		return deliver(id, clientMessageId, body);
	}

	/** Gửi lại tin lỗi với đúng mã cũ: máy chủ đã ghi rồi thì trả lại tin đó (200), không ra tin thứ hai. */
	function retry(clientMessageId: string): Promise<void> {
		const id = activeId.value;
		const target = messages.value.find(m => m.clientMessageId === clientMessageId && m.localState === 'failed');
		if (!id || !target?.body) return Promise.resolve();
		messages.value = messages.value.map(m =>
			m === target ? { ...m, localState: 'sending', localError: undefined } : m,
		);
		return deliver(id, clientMessageId, target.body);
	}

	/** Bỏ tin gửi lỗi khỏi màn hình (chưa lên máy chủ). */
	function discard(clientMessageId: string): void {
		messages.value = messages.value.filter(m => !(m.clientMessageId === clientMessageId && m.localState === 'failed'));
		if (activeId.value) flushDeferred(activeId.value);
	}

	async function postRead(id: number, seq: number): Promise<void> {
		lastReadAt = Date.now();
		lastReadSeq = Math.max(lastReadSeq, seq);
		const row = conversations.value.find(c => c.id === id);
		// Trừ ngay cho biểu tượng đỡ trễ; máy chủ phát `unread.changed` với số đúng ngay sau đó.
		if (row && seq >= row.lastSeq) unreadTotal.value = Math.max(0, unreadTotal.value - row.unreadCount);
		conversations.value = markConversationRead(conversations.value, id, seq);
		await useChatService().markRead(id, seq);
	}

	/**
	 * Người dùng đang thấy tin cuối của cuộc đang mở: báo đã đọc tới `seq` lớn nhất, tối đa một lần mỗi 2 giây (lần gọi
	 * trong khoảng chờ dồn thành một lần ở cuối khoảng).
	 */
	function markActiveRead(): void {
		const id = activeId.value;
		if (!id) return;
		const seq = maxServerSeq(messages.value);
		const row = conversations.value.find(c => c.id === id);
		const known = Math.max(lastReadSeq, row?.lastReadSeq ?? 0);
		if (!seq || (seq <= known && !(row && row.unreadCount > 0))) return;
		const wait = READ_THROTTLE_MS - (Date.now() - lastReadAt);
		if (wait <= 0) {
			void postRead(id, seq).catch(() => undefined);
			return;
		}
		if (readTimer) return;
		readTimer = setTimeout(() => {
			readTimer = null;
			if (activeId.value === id) markActiveRead();
		}, wait);
	}

	// ─── Sự kiện kênh `/chat` ───────────────────────────────────────────────

	/** Áp tin mới vào danh sách và tổng chưa đọc. `seen`: cuộc đang mở và người dùng đang nhìn màn hình. */
	function applyIncoming(event: ChatMessageCreatedEvent, seen: boolean): void {
		const me = myId();
		const fromOther = event.message.sender?.id !== me && event.message.kind !== 'SYSTEM';
		if (!listLoaded.value) {
			if (fromOther && !seen) unreadTotal.value += 1;
			return;
		}
		const res = applyIncomingMessage(conversations.value, event, { myId: me, openId: seen ? activeId.value : null });
		conversations.value = res.list;
		if (res.missing) {
			if (fromOther && !seen) unreadTotal.value += 1;
			void refreshConversations([event.conversationId]).catch(() => undefined);
		} else {
			unreadTotal.value += res.unreadDelta;
		}
	}

	function onMessageCreated(event: ChatMessageCreatedEvent, visible: boolean): void {
		const isActive = event.conversationId === activeId.value;
		applyIncoming(event, isActive && visible);
		if (!isActive) return;
		const mine = event.message.sender?.id === myId();
		const holding = pendingSends.has(event.conversationId) || messages.value.some(m => m.localState === 'failed');
		if (mine && holding) {
			// Response của lần gửi chưa về: tin này có thể chính là tin tạm đang hiện. Giữ lại tới khi response về để không
			// hiện hai bong bóng (payload không mang `clientMessageId` để ghép).
			deferredOwn.set(event.conversationId, [...(deferredOwn.get(event.conversationId) ?? []), event.message]);
			return;
		}
		messages.value = mergeMessages(messages.value, [event.message]);
		clearTyping(event.conversationId, event.message.sender?.id ?? 0);
	}

	function onConversationUpdated(event: ChatConversationUpdatedEvent): void {
		void refreshConversations([event.conversationId]).catch(() => undefined);
		if (event.conversationId === activeId.value) {
			void useChatService()
				.getConversation(event.conversationId)
				.then(detail => {
					if (detail.id === activeId.value) activeDetail.value = detail;
				})
				.catch(() => undefined);
		}
	}

	function onReadUpdated(event: ChatReadUpdatedEvent): void {
		const detail = activeDetail.value;
		if (!detail || detail.id !== event.conversationId) return;
		activeDetail.value = {
			...detail,
			members: detail.members.map(m =>
				m.employee.id === event.employeeId ? { ...m, lastReadSeq: Math.max(m.lastReadSeq, event.lastReadSeq) } : m,
			),
		};
	}

	/**
	 * Mình vừa đọc ở máy này hay máy khác: đặt lại tổng, và tải lại các dòng còn số chưa đọc (đọc ở tab khác thì dòng ở
	 * tab này chưa biết).
	 */
	function onUnreadChanged(event: ChatUnreadChangedEvent): void {
		unreadTotal.value = event.total;
		if (!listLoaded.value) return;
		const stale = conversations.value.filter(c => c.unreadCount > 0).map(c => c.id);
		if (stale.length) void refreshConversations(stale).catch(() => undefined);
	}

	function clearTyping(conversationId: number, employeeId: number): void {
		const key = `${conversationId}:${employeeId}`;
		const timer = typingTimers.get(key);
		if (timer) clearTimeout(timer);
		typingTimers.delete(key);
		if (key in typing.value) {
			const next = { ...typing.value };
			delete next[key];
			typing.value = next;
		}
	}

	function onTyping(event: ChatTypingEvent): void {
		if (event.employeeId === myId()) return;
		const key = `${event.conversationId}:${event.employeeId}`;
		const timer = typingTimers.get(key);
		if (timer) clearTimeout(timer);
		typing.value = { ...typing.value, [key]: Date.now() + TYPING_MS };
		typingTimers.set(
			key,
			setTimeout(() => clearTyping(event.conversationId, event.employeeId), TYPING_MS),
		);
	}

	/** Ai đang soạn trong cuộc `id` (id nhân viên). */
	function typingIn(id: number): number[] {
		const prefix = `${id}:`;
		return Object.keys(typing.value)
			.filter(k => k.startsWith(prefix))
			.map(k => Number(k.slice(prefix.length)));
	}

	function reset(): void {
		listRequest += 1;
		openRequest += 1;
		conversations.value = [];
		nextCursor.value = null;
		listLoaded.value = false;
		listLoading.value = false;
		loadingMore.value = false;
		filter.value = 'all';
		search.value = '';
		unreadTotal.value = 0;
		activeId.value = null;
		activeDetail.value = null;
		messages.value = [];
		hasOlder.value = false;
		loadingMessages.value = false;
		loadingOlder.value = false;
		for (const t of typingTimers.values()) clearTimeout(t);
		typingTimers.clear();
		typing.value = {};
		pendingSends.clear();
		deferredOwn.clear();
		if (readTimer) clearTimeout(readTimer);
		readTimer = null;
		lastReadAt = 0;
		lastReadSeq = 0;
	}

	return {
		conversations,
		nextCursor,
		listLoaded,
		listLoading,
		loadingMore,
		filter,
		search,
		unreadTotal,
		activeId,
		activeDetail,
		activeConversation,
		messages,
		hasOlder,
		loadingMessages,
		loadingOlder,
		typing,
		loadConversations,
		loadMoreConversations,
		setFilter,
		setSearch,
		refreshConversations,
		syncSince,
		fetchUnreadCount,
		openConversation,
		closeConversation,
		loadOlder,
		syncActive,
		send,
		retry,
		discard,
		markActiveRead,
		onMessageCreated,
		onConversationUpdated,
		onReadUpdated,
		onUnreadChanged,
		onTyping,
		typingIn,
		reset,
	};
});
