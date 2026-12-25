import { defineStore } from 'pinia';
import { useChatService } from '~/services';
import { useAuthStore } from '~/stores/auth';
import type {
	AddChatMembersBody,
	ChatAttachment,
	ChatConversationDetail,
	ChatConversationItem,
	ChatConversationRemovedEvent,
	ChatConversationUpdatedEvent,
	ChatLinkPreview,
	ChatMessage,
	ChatMessageCreatedEvent,
	ChatMessageUpdatedEvent,
	ChatMessageView,
	ChatParticipantRole,
	ChatReactionKey,
	ChatReadUpdatedEvent,
	ChatSettingsBody,
	ChatSticker,
	ChatTypingEvent,
	ChatUnreadChangedEvent,
	CreateChatTaskBody,
} from '~/types/chat.types';
import {
	applyConversationSettings,
	applyIncomingMessage,
	applyMyReaction,
	applyPinChange,
	applyQuotedChange,
	applyThumbnailUrls,
	applyUpdatedMessage,
	attachmentsPreview,
	hasLocalCopy,
	imagesMissingUrl,
	isMuted,
	markConversationRead,
	maxServerSeq,
	mergeMessages,
	minServerSeq,
	newClientMessageId,
	resolveLocalMessage,
	stripMentionTokens,
	upsertConversations,
} from '~/utils/chat.utils';
import { applyTaskCards, taskIdsInView, tasksModuleEnabled } from '~/utils/chat-task.utils';

export type ChatListFilter = 'all' | 'unread';

/** Tin sắp gửi: nội dung đã đổi token nhắc tên, file đã tải lên, tin được trả lời. */
export interface ChatOutgoing {
	body: string;
	/** File đã tải lên (ảnh xem trước tại máy nằm ở `thumbnailUrl`). */
	attachments: ChatAttachment[];
	replyTo: ChatMessageView | null;
	mentionIds: number[];
	/** `false` khi người gửi bấm x ở khung xem trước link (bridge mục 2.13); không có là để máy chủ dùng mặc định. */
	linkPreview?: false;
	/** Khung xem trước đang hiện ở ô soạn, để tin tạm hiện khung ngay; tin thật của máy chủ thay vào sau. */
	preview?: ChatLinkPreview | null;
}

const PAGE_SIZE = 30;
const MESSAGE_PAGE = 50;
const SYNC_PAGE = 100;
/** Bridge mục 2.6: gọi `read` tối đa một lần mỗi 2 giây. */
const READ_THROTTLE_MS = 2000;
/** Bridge mục 3: "Bình đang soạn tin…" hiện 5 giây sau sự kiện cuối. */
const TYPING_MS = 5000;
/** Dồn các lần hỏi lại tổng chưa đọc trong khoảng này thành một. */
const UNREAD_DEBOUNCE_MS = 600;

/**
 * Module Nhắn tin lô 1A, 1B, 1C: danh sách cuộc, cuộc đang mở, tin ghim, tổng chưa đọc trên biểu tượng, giao việc.
 *
 * Dữ liệu theo người và công ty, nên `reset()` chạy khi đăng xuất hay đổi công ty (`resetCompanyScopedStores`). Mỗi lần
 * `reset()` tăng số phiên: request bắt đầu trước đó trả về sau thì bị bỏ, để người đăng nhập sau không thấy dữ liệu của
 * người trước. Sự kiện kênh `/chat` vào qua các hàm `on…`, do `useChatRealtime` gọi; mọi phép gộp là hàm thuần trong
 * `utils/chat.utils.ts`.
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
	/**
	 * Dòng tạm của cuộc đang mở khi đó là trò chuyện riêng chưa có tin (bridge 2.2). Nằm ngoài `conversations`: danh sách chỉ
	 * hiện cuộc đã có tin, người kia vẫn ở mục "Đồng nghiệp" cho tới tin đầu (chủ dự án yêu cầu 25/12/2026). Khung cuộc vẫn
	 * cần dòng này cho tên, ảnh, trạng thái chỉ đọc và ô soạn (`activeConversation`).
	 */
	const draftRow = ref<ChatConversationItem | null>(null);
	const messages = ref<ChatMessageView[]>([]);
	const hasOlder = ref(false);
	/** Đang xem đoạn tin cũ (mở từ trích dẫn, tin ghim, kết quả tìm): còn tin mới hơn chưa tải. */
	const hasNewer = ref(false);
	const loadingMessages = ref(false);
	const loadingOlder = ref(false);
	const loadingNewer = ref(false);
	/** Tin ghim của cuộc đang mở, ghim mới nhất trước (tối đa 5). */
	const pins = ref<ChatMessage[]>([]);
	/** Tin vừa mở tới để tô sáng (`aroundSeq`). */
	const highlightSeq = ref<number | null>(null);
	/** Cuộc đang mở vừa bị bỏ khỏi danh sách (bị mời ra, rời từ máy khác): khung đóng và báo. */
	const removedNotice = ref<number | null>(null);

	/** `${conversationId}:${employeeId}` → hết hạn lúc nào. */
	const typing = ref<Record<string, number>>({});
	const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();

	/** Lần gọi `read` gần nhất của cuộc đang mở, để giới hạn 2 giây. */
	let lastReadAt = 0;
	let lastReadSeq = 0;
	let readTimer: ReturnType<typeof setTimeout> | null = null;
	let unreadTimer: ReturnType<typeof setTimeout> | null = null;
	/** Lượt tải danh sách mới nhất: kết quả của lượt cũ hơn (gõ tìm nhanh) bị bỏ. */
	let listRequest = 0;
	/** Lượt mở cuộc mới nhất, cùng lý do. */
	let openRequest = 0;
	/**
	 * Khung đang giữ cuộc đang mở: mã riêng mà khung (trang Nhắn tin hay cửa sổ chat nổi) truyền vào `openConversation`.
	 * Khung gỡ ra gọi `closeConversation` có thể chạy SAU khi khung khác đã mở cùng cuộc đó (cửa sổ đang mở cuộc X mà người
	 * dùng vào `/nhan-tin/X`), nên chỉ khung đang giữ mới đóng được cuộc.
	 */
	let activeOwner: symbol | null = null;
	/** Số phiên: tăng mỗi lần `reset()`. Request bắt đầu ở phiên cũ trả về thì bỏ kết quả. */
	let session = 0;
	/** Ảnh xem trước tại máy của tin đã gửi, thu hồi khi rời cuộc hay `reset()`. */
	const blobUrls = new Set<string>();
	/** Việc dọn kèm theo `reset()` (hẹn giờ nối lại của kênh `/chat`). */
	const resetHooks = new Set<() => void>();

	function myId(): number | null {
		return useAuthStore().user?.id ?? null;
	}

	const activeConversation = computed<ChatConversationItem | null>(
		() =>
			conversations.value.find(c => c.id === activeId.value) ??
			(draftRow.value && draftRow.value.id === activeId.value ? draftRow.value : null),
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
			conversations.value = upsertConversations([], page.data);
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
			if (request === listRequest) loadingMore.value = false;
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
		const at = session;
		const page = await useChatService().listConversations({ ids: unique, limit: 50 });
		if (at !== session) return;
		mergeRows(page.data);
	}

	/** Nối lại socket: lấy mọi cuộc đổi sau lúc mất kết nối (bridge mục 3). */
	async function syncSince(since: string): Promise<void> {
		const at = session;
		let cursor: string | null = null;
		for (let i = 0; i < 5; i += 1) {
			const page = await useChatService().listConversations({ updatedSince: since, limit: 50, cursor });
			if (at !== session) return;
			mergeRows(page.data);
			cursor = page.nextCursor;
			if (!cursor) break;
		}
	}

	async function fetchUnreadCount(): Promise<void> {
		const at = session;
		const res = await useChatService().unreadCount();
		if (at !== session) return;
		unreadTotal.value = res.total;
	}

	/**
	 * Hỏi lại tổng chưa đọc, dồn nhiều tin liền nhau thành một lần. Dùng khi chưa có danh sách cuộc (đang ở trang khác) nên
	 * không biết cuộc có tắt thông báo không: cuộc tắt thông báo chỉ tính tin nhắc tên mình.
	 */
	function scheduleUnreadFetch(): void {
		if (unreadTimer) clearTimeout(unreadTimer);
		unreadTimer = setTimeout(() => {
			unreadTimer = null;
			void fetchUnreadCount().catch(() => undefined);
		}, UNREAD_DEBOUNCE_MS);
	}

	// ─── Cuộc đang mở ───────────────────────────────────────────────────────

	/**
	 * Dòng tạm cho trò chuyện riêng chưa có tin: máy chủ chưa đưa vào danh sách cho tới khi có tin đầu (bridge 2.2). Chỉ để
	 * ở `draftRow` cho khung cuộc, không thêm vào danh sách.
	 */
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

	/** Còn tin cũ hơn tin đầu đang có không: dừng ở `historyFromSeq` (người vào sau chỉ thấy từ lúc vào). */
	function olderExists(batchLength: number): boolean {
		const min = minServerSeq(messages.value);
		const floor = (activeDetail.value?.historyFromSeq ?? 0) + 1;
		return batchLength >= MESSAGE_PAGE && min !== null && min > floor;
	}

	function revokeBlobs(): void {
		for (const u of blobUrls) URL.revokeObjectURL(u);
		blobUrls.clear();
	}

	function clearActiveState(): void {
		activeDetail.value = null;
		draftRow.value = null;
		messages.value = [];
		hasOlder.value = false;
		hasNewer.value = false;
		pins.value = [];
		highlightSeq.value = null;
		lastReadAt = 0;
		lastReadSeq = 0;
		if (readTimer) clearTimeout(readTimer);
		readTimer = null;
		revokeBlobs();
	}

	/** Mở cuộc `id` cho khung `owner` (mã riêng của khung, xem `activeOwner`). */
	async function openConversation(id: number, owner: symbol | null = null): Promise<void> {
		const request = ++openRequest;
		activeId.value = id;
		activeOwner = owner;
		removedNotice.value = null;
		clearActiveState();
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
			hasOlder.value = olderExists(latest.length);
			void loadPins(id);
			if (!conversations.value.some(c => c.id === id)) {
				// Cuộc chưa có ở trang danh sách đang hiện (cuộn chưa tới, hoặc mới tạo): lấy đúng dòng đó. Trò chuyện riêng chưa
				// có tin thì máy chủ không trả dòng: dùng dòng tạm cho khung cuộc, danh sách để nguyên. Tin đầu gửi đi thì
				// `applyIncoming` hỏi lại dòng thật (`refreshConversations`) và cuộc hiện vào danh sách như thường.
				const page = await service.listConversations({ ids: [id], limit: 1 });
				if (request !== openRequest) return;
				const row = page.data[0];
				if (row?.lastMessage) conversations.value = upsertConversations(conversations.value, [row]);
				else draftRow.value = row ?? placeholderRow(detail);
			}
		} finally {
			if (request === openRequest) loadingMessages.value = false;
		}
	}

	/**
	 * Khung `owner` rời cuộc `id`. Không làm gì khi cuộc đang mở đã là cuộc khác (vừa chuyển sang), hoặc khi một khung khác
	 * đã mở lại chính cuộc này: tin đến vẫn được đánh dấu đã đọc ở khung đang hiện.
	 */
	function closeConversation(id: number, owner: symbol | null = null): void {
		if (activeId.value !== id || activeOwner !== owner) return;
		openRequest += 1;
		activeId.value = null;
		activeOwner = null;
		clearActiveState();
		loadingMessages.value = false;
	}

	/** Cuộn lên: tin cũ hơn tin đầu đang có. */
	async function loadOlder(): Promise<void> {
		const id = activeId.value;
		const before = minServerSeq(messages.value);
		if (!id || before === null || !hasOlder.value || loadingOlder.value) return;
		const request = openRequest;
		loadingOlder.value = true;
		try {
			const older = await useChatService().listMessages(id, { beforeSeq: before, limit: MESSAGE_PAGE });
			if (request !== openRequest) return;
			messages.value = mergeMessages(messages.value, older);
			hasOlder.value = olderExists(older.length);
		} finally {
			loadingOlder.value = false;
		}
	}

	/** Đang xem đoạn tin cũ mà cuộn xuống đáy: tải tin mới hơn tới khi gặp tin mới nhất. */
	async function loadNewer(): Promise<void> {
		const id = activeId.value;
		if (!id || !hasNewer.value || loadingNewer.value) return;
		const request = openRequest;
		loadingNewer.value = true;
		try {
			const batch = await useChatService().listMessages(id, { afterSeq: maxServerSeq(messages.value), limit: MESSAGE_PAGE });
			if (request !== openRequest) return;
			messages.value = mergeMessages(messages.value, batch);
			hasNewer.value = batch.length >= MESSAGE_PAGE;
		} finally {
			loadingNewer.value = false;
		}
	}

	/**
	 * Mở tới tin `seq` (bấm trích dẫn, tin ghim, kết quả tìm, ảnh trong kho): tin đang có sẵn thì chỉ tô sáng; không thì tải
	 * đoạn quanh tin đó (`aroundSeq`) thay cho đoạn đang xem. Trả `false` khi tin đó không còn ở cuộc.
	 */
	async function jumpTo(seq: number): Promise<boolean> {
		const id = activeId.value;
		if (!id) return false;
		highlightSeq.value = null;
		if (!messages.value.some(m => !m.localState && m.seq === seq)) {
			const request = openRequest;
			loadingMessages.value = true;
			try {
				const around = await useChatService().listMessages(id, { aroundSeq: seq, limit: MESSAGE_PAGE });
				if (request !== openRequest) return false;
				messages.value = mergeMessages(
					messages.value.filter(m => m.localState),
					around,
				);
				const floor = (activeDetail.value?.historyFromSeq ?? 0) + 1;
				const min = minServerSeq(messages.value);
				hasOlder.value = min !== null && min > floor;
				const lastSeq = Math.max(activeConversation.value?.lastSeq ?? 0, activeDetail.value?.lastSeq ?? 0);
				hasNewer.value = maxServerSeq(messages.value) < lastSeq;
			} finally {
				if (request === openRequest) loadingMessages.value = false;
			}
		}
		const found = messages.value.some(m => !m.localState && m.seq === seq);
		if (found) highlightSeq.value = seq;
		return found;
	}

	/** Bỏ đoạn tin cũ đang xem, về tin mới nhất (nút xuống cuối, hay lúc gửi tin). */
	async function jumpToLatest(): Promise<void> {
		const id = activeId.value;
		if (!id || !hasNewer.value) return;
		const request = openRequest;
		const latest = await useChatService().listMessages(id, { limit: MESSAGE_PAGE });
		if (request !== openRequest) return;
		messages.value = mergeMessages(
			messages.value.filter(m => m.localState),
			latest,
		);
		hasNewer.value = false;
		hasOlder.value = olderExists(latest.length);
	}

	function clearHighlight(): void {
		highlightSeq.value = null;
	}

	/** Nối lại socket: tin mới hơn tin cuối đang có của cuộc đang mở (bridge mục 3), rồi làm mới thẻ việc đang hiện. */
	async function syncActive(): Promise<void> {
		const id = activeId.value;
		if (!id || hasNewer.value) return;
		const request = openRequest;
		for (let i = 0; i < 10; i += 1) {
			const after = maxServerSeq(messages.value);
			const batch = await useChatService().listMessages(id, { afterSeq: after, limit: SYNC_PAGE });
			if (request !== openRequest) return;
			messages.value = mergeMessages(messages.value, batch);
			if (batch.length < SYNC_PAGE) break;
		}
		await refreshTaskCards().catch(() => undefined);
	}

	/**
	 * Việc đổi ở module Công việc trong lúc mất kết nối thì không có `message.updated`: hỏi lại thẻ của các việc đang hiện
	 * (lô 1C, `GET task-cards`, không bắt buộc). Công ty không có module Công việc thì bỏ qua (route trả 403).
	 */
	async function refreshTaskCards(): Promise<void> {
		const id = activeId.value;
		if (!id || !tasksModuleEnabled(useAuthStore().modules)) return;
		const ids = taskIdsInView(messages.value);
		if (!ids.length) return;
		const request = openRequest;
		const cards = await useChatService().taskCards(id, ids);
		if (request !== openRequest) return;
		messages.value = applyTaskCards(messages.value, cards);
	}

	/**
	 * Tải lại đúng đoạn tin đang hiện của cuộc đang mở (lô 1C): xoá tin của người đã nghỉ quá 500 tin thì máy chủ chỉ phát
	 * `conversation.updated`, không phát từng `message.updated`. Đi từ tin đầu đang có tới tin cuối đang có, mỗi lần 100 tin.
	 */
	async function reloadActiveMessages(): Promise<void> {
		const id = activeId.value;
		const first = minServerSeq(messages.value);
		if (!id || first === null) return;
		const last = maxServerSeq(messages.value);
		const request = openRequest;
		let after = first - 1;
		for (let i = 0; i < 10 && after < last; i += 1) {
			const batch = await useChatService().listMessages(id, { afterSeq: after, limit: SYNC_PAGE });
			if (request !== openRequest) return;
			messages.value = mergeMessages(messages.value, batch);
			if (batch.length < SYNC_PAGE) break;
			after = Math.max(...batch.map(m => m.seq));
		}
		pins.value = pins.value.filter(p => {
			const now = messages.value.find(m => m.id === p.id);
			return !now || (!now.erased && !now.recalled);
		});
	}

	async function loadPins(id: number): Promise<void> {
		const request = openRequest;
		try {
			const list = await useChatService().listPins(id);
			if (request !== openRequest || id !== activeId.value) return;
			pins.value = list;
		} catch {
			// Khung ghim chỉ là phần phụ; lỗi thì để trống, lần sau mở cuộc tải lại.
		}
	}

	/** Ảnh của tin vừa đến qua socket chưa có link (bridge mục 2.8): xin link thu nhỏ một lần cho các ảnh đó. */
	async function fillThumbnails(list: ChatMessage[]): Promise<void> {
		const ids = imagesMissingUrl(list);
		if (!ids.length) return;
		const request = openRequest;
		try {
			const res = await useChatService().attachmentUrls(ids, 'thumb');
			if (request !== openRequest) return;
			messages.value = applyThumbnailUrls(messages.value, res.urls);
			pins.value = applyThumbnailUrls(pins.value as ChatMessageView[], res.urls);
		} catch {
			// Không lấy được link thì khung ảnh vẫn giữ chỗ; mở lại cuộc là có link mới.
		}
	}

	// ─── Gửi tin ────────────────────────────────────────────────────────────

	async function deliver(conversationId: number, local: ChatMessageView): Promise<void> {
		const clientMessageId = local.clientMessageId ?? '';
		const at = session;
		try {
			// Tin sticker đứng riêng (bridge mục 2.14): chỉ `stickerId` và `replyToId`, không kèm chữ, file.
			const saved = await useChatService().sendMessage(conversationId, {
				clientMessageId,
				...(local.localStickerId ? { stickerId: local.localStickerId } : {}),
				...(local.body && !local.localStickerId ? { body: local.body } : {}),
				...(local.localAttachmentIds?.length && !local.localStickerId ? { attachmentIds: local.localAttachmentIds } : {}),
				...(local.localReplyToId ? { replyToId: local.localReplyToId } : {}),
				...(local.localLinkPreviewOff ? { linkPreview: false } : {}),
			});
			if (at !== session) return;
			if (conversationId === activeId.value) {
				messages.value = resolveLocalMessage(messages.value, clientMessageId, saved);
			}
			applyIncoming({ conversationId, message: saved }, true);
		} catch (err) {
			if (at !== session) throw err;
			// Mất mạng thì câu chung của `useAuthFetch` dài hai dòng; dưới một bong bóng chỉ cần nói ngắn. Lỗi của máy chủ
			// (cuộc đã chỉ đọc, tin được trả lời đã thu hồi…) thì giữ nguyên câu máy chủ trả.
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
		}
	}

	/**
	 * Gửi tin: hiện ngay (đang gửi), mã `clientMessageId` sinh trước để gửi lại không ra hai tin. Lỗi thì ném cho nơi gọi.
	 * Đang xem đoạn tin cũ thì về tin mới nhất trước, để tin vừa gửi nằm đúng chỗ.
	 */
	async function send(out: ChatOutgoing): Promise<void> {
		const id = activeId.value;
		const me = useAuthStore().user;
		const body = out.body.trim();
		if (!id || !me || (!body && !out.attachments.length)) return;
		const at = session;
		if (hasNewer.value) await jumpToLatest().catch(() => undefined);
		// Trong lúc về tin mới nhất mà đã đăng xuất, đổi người hay đổi cuộc: không gửi chữ của phiên cũ vào cuộc khác.
		if (at !== session || activeId.value !== id) return;
		const clientMessageId = newClientMessageId();
		for (const a of out.attachments) if (a.thumbnailUrl?.startsWith('blob:')) blobUrls.add(a.thumbnailUrl);
		const reply = out.replyTo;
		const local: ChatMessageView = {
			id: -Date.now(),
			conversationId: id,
			seq: Number.MAX_SAFE_INTEGER,
			kind: 'TEXT',
			sender: { id: me.id, fullName: me.fullName },
			body: body || null,
			mentionIds: out.mentionIds,
			preview: body ? stripMentionTokens(body) : attachmentsPreview(out.attachments),
			system: null,
			replyTo: reply
				? {
						id: reply.id,
						seq: reply.seq,
						senderName: reply.sender?.fullName ?? null,
						preview: reply.preview,
						unavailable: false,
					}
				: null,
			attachments: out.attachments,
			reactions: [],
			linkPreview: out.linkPreview === false ? null : (out.preview ?? null),
			sentVia: 'APP',
			editedAt: null,
			recalled: false,
			erased: false,
			pinnedAt: null,
			createdAt: new Date().toISOString(),
			clientMessageId,
			localState: 'sending',
			localAttachmentIds: out.attachments.map(a => a.id),
			localReplyToId: reply?.id ?? null,
			localLinkPreviewOff: out.linkPreview === false,
		};
		messages.value = [...messages.value, local];
		return deliver(id, local);
	}

	/**
	 * Gửi một sticker (25/12/2026, bridge mục 2.14): như `send`, tin tạm hiện ngay với ảnh sticker, mã `clientMessageId` sinh
	 * trước; `replyTo` là tin đang trả lời. Lỗi thì ném cho nơi gọi (sticker đã gỡ là `CHAT_STICKER_UNAVAILABLE`), tin tạm thành lỗi.
	 */
	async function sendSticker(sticker: ChatSticker, replyTo: ChatMessageView | null = null): Promise<void> {
		const id = activeId.value;
		const me = useAuthStore().user;
		if (!id || !me) return;
		const at = session;
		if (hasNewer.value) await jumpToLatest().catch(() => undefined);
		if (at !== session || activeId.value !== id) return;
		const local: ChatMessageView = {
			id: -Date.now(),
			conversationId: id,
			seq: Number.MAX_SAFE_INTEGER,
			kind: 'STICKER',
			sender: { id: me.id, fullName: me.fullName },
			body: null,
			mentionIds: [],
			preview: '[Sticker]',
			system: null,
			replyTo: replyTo
				? {
						id: replyTo.id,
						seq: replyTo.seq,
						senderName: replyTo.sender?.fullName ?? null,
						preview: replyTo.preview,
						unavailable: false,
					}
				: null,
			attachments: [],
			reactions: [],
			sticker,
			linkPreview: null,
			sentVia: 'APP',
			editedAt: null,
			recalled: false,
			erased: false,
			pinnedAt: null,
			createdAt: new Date().toISOString(),
			clientMessageId: newClientMessageId(),
			localState: 'sending',
			localReplyToId: replyTo?.id ?? null,
			localStickerId: sticker.id,
		};
		messages.value = [...messages.value, local];
		return deliver(id, local);
	}

	/**
	 * Giao việc trong cuộc đang mở (lô 1C): máy chủ tạo việc ở module Công việc rồi đăng thẻ. Không hiện thẻ tạm (chưa có số
	 * hiệu); thẻ thật vào khung khi máy chủ trả, hoặc sớm hơn qua socket `message.created`, gộp theo `id` nên không ra hai thẻ.
	 * `clientMessageId` do form sinh một lần và giữ khi gửi lại. Lỗi thì ném nguyên cho form hiện câu của máy chủ.
	 */
	async function assignTask(body: CreateChatTaskBody): Promise<ChatMessage | null> {
		const id = activeId.value;
		if (!id) return null;
		const at = session;
		if (hasNewer.value) await jumpToLatest().catch(() => undefined);
		if (at !== session || activeId.value !== id) return null;
		const saved = await useChatService().createTask(id, body);
		if (at !== session) return null;
		if (id === activeId.value && !hasNewer.value) messages.value = mergeMessages(messages.value, [saved]);
		applyIncoming({ conversationId: id, message: saved }, true);
		return saved;
	}

	/** Gửi lại tin lỗi với đúng mã cũ: máy chủ đã ghi rồi thì trả lại tin đó (200), không ra tin thứ hai. */
	function retry(clientMessageId: string): Promise<void> {
		const id = activeId.value;
		const target = messages.value.find(m => m.clientMessageId === clientMessageId && m.localState === 'failed');
		if (!id || !target) return Promise.resolve();
		const next: ChatMessageView = { ...target, localState: 'sending', localError: undefined };
		messages.value = messages.value.map(m => (m === target ? next : m));
		return deliver(id, next);
	}

	/** Bỏ tin gửi lỗi khỏi màn hình (chưa lên máy chủ). */
	function discard(clientMessageId: string): void {
		messages.value = messages.value.filter(m => !(m.clientMessageId === clientMessageId && m.localState === 'failed'));
	}

	async function postRead(id: number, seq: number): Promise<void> {
		lastReadAt = Date.now();
		lastReadSeq = Math.max(lastReadSeq, seq);
		const row = conversations.value.find(c => c.id === id);
		// Trừ ngay cho biểu tượng đỡ trễ; máy chủ phát `unread.changed` với số đúng ngay sau đó.
		if (row && seq >= row.lastSeq && (!isMuted(row) || row.mentionedMe)) {
			unreadTotal.value = Math.max(0, unreadTotal.value - row.unreadCount);
		}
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

	// ─── Thao tác trên một tin (lô 1B) ──────────────────────────────────────

	/** Áp bản tin mới của máy chủ (kết quả thao tác hay `message.updated`) vào khung, tin ghim và dòng danh sách. */
	function applyServerMessage(conversationId: number, m: ChatMessage): void {
		conversations.value = applyUpdatedMessage(conversations.value, { conversationId, message: m });
		if (conversationId !== activeId.value) return;
		if (messages.value.some(x => !x.localState && x.id === m.id)) {
			messages.value = mergeMessages(messages.value, [m]);
		}
		messages.value = applyQuotedChange(messages.value, m);
		const pinnedBefore = pins.value.some(p => p.id === m.id);
		if (pinnedBefore || m.pinnedAt) pins.value = applyPinChange(pins.value, m);
		void fillThumbnails([m]);
	}

	/** Kết quả của thao tác trên tin chỉ áp khi vẫn cùng phiên (chưa đăng xuất, chưa đổi công ty). */
	async function messageAction(call: () => Promise<ChatMessage>): Promise<void> {
		const at = session;
		const saved = await call();
		if (at !== session) return;
		applyServerMessage(saved.conversationId, saved);
	}

	async function editMessage(messageId: number, body: string): Promise<void> {
		if (!activeId.value) return;
		await messageAction(() => useChatService().editMessage(messageId, body));
	}

	function recallMessage(messageId: number): Promise<void> {
		return messageAction(() => useChatService().recallMessage(messageId));
	}

	/** Thả, đổi hay gỡ (`key` null) cảm xúc: hiện ngay tại máy, máy chủ trả bản đúng; lỗi thì trả lại như cũ. */
	async function react(messageId: number, key: ChatReactionKey | null): Promise<void> {
		const me = myId();
		const target = messages.value.find(m => !m.localState && m.id === messageId);
		if (!me || !target) return;
		const before = target.reactions ?? [];
		messages.value = messages.value.map(m =>
			m === target ? { ...m, reactions: applyMyReaction(before, me, key) } : m,
		);
		const at = session;
		try {
			const service = useChatService();
			const saved = key ? await service.react(messageId, key) : await service.unreact(messageId);
			if (at !== session) return;
			applyServerMessage(saved.conversationId, saved);
		} catch (err) {
			if (at === session) {
				messages.value = messages.value.map(m => (m.id === messageId && !m.localState ? { ...m, reactions: before } : m));
			}
			throw err;
		}
	}

	function pinMessage(messageId: number): Promise<void> {
		return messageAction(() => useChatService().pinMessage(messageId));
	}

	function unpinMessage(messageId: number): Promise<void> {
		return messageAction(() => useChatService().unpinMessage(messageId));
	}

	// ─── Cài đặt riêng, quản lý nhóm (lô 1B) ────────────────────────────────

	async function updateSettings(id: number, body: ChatSettingsBody): Promise<void> {
		const at = session;
		const row = conversations.value.find(c => c.id === id);
		const res = await useChatService().updateSettings(id, body);
		if (at !== session) return;
		conversations.value = applyConversationSettings(conversations.value, id, res);
		if (draftRow.value?.id === id) draftRow.value = { ...draftRow.value, mutedUntil: res.mutedUntil, pinnedAt: res.pinnedAt };
		// Đổi tắt thông báo thì số trên biểu tượng đổi theo (máy chủ cũng phát `unread.changed`).
		if ('mute' in body && row && row.unreadCount > 0) void fetchUnreadCount().catch(() => undefined);
	}

	/** Kết quả của mọi route quản lý nhóm là chi tiết nhóm: thay chi tiết đang mở, tải lại dòng danh sách. */
	function applyDetail(detail: ChatConversationDetail): void {
		if (detail.id === activeId.value) activeDetail.value = detail;
		void refreshConversations([detail.id]).catch(() => undefined);
	}

	/** Kết quả của route quản lý nhóm chỉ áp khi vẫn cùng phiên: id nhóm của công ty này có thể trùng id ở công ty khác. */
	async function groupAction(call: () => Promise<ChatConversationDetail>): Promise<void> {
		const at = session;
		const detail = await call();
		if (at !== session) return;
		applyDetail(detail);
	}

	function renameGroup(id: number, title: string): Promise<void> {
		return groupAction(() => useChatService().renameGroup(id, title));
	}

	function setGroupAvatar(id: number, file: File): Promise<void> {
		return groupAction(() => useChatService().setGroupAvatar(id, file));
	}

	function addMembers(id: number, body: AddChatMembersBody): Promise<void> {
		return groupAction(() => useChatService().addMembers(id, body));
	}

	function removeMember(id: number, employeeId: number): Promise<void> {
		return groupAction(() => useChatService().removeMember(id, employeeId));
	}

	function setMemberRole(id: number, employeeId: number, role: Exclude<ChatParticipantRole, 'OWNER'>): Promise<void> {
		return groupAction(() => useChatService().setMemberRole(id, employeeId, role));
	}

	function transferOwner(id: number, employeeId: number): Promise<void> {
		return groupAction(() => useChatService().transferOwner(id, employeeId));
	}

	function dissolveGroup(id: number): Promise<void> {
		return groupAction(() => useChatService().dissolveGroup(id));
	}

	/** Rời nhóm: bỏ khỏi danh sách ngay (máy chủ cũng phát `conversation.removed` cho mọi máy của mình). */
	async function leaveGroup(id: number): Promise<void> {
		const at = session;
		await useChatService().leaveGroup(id);
		if (at !== session) return;
		dropConversation(id);
	}

	function dropConversation(id: number): void {
		const row = conversations.value.find(c => c.id === id);
		conversations.value = conversations.value.filter(c => c.id !== id);
		if (row && row.unreadCount > 0) {
			if (!isMuted(row)) unreadTotal.value = Math.max(0, unreadTotal.value - row.unreadCount);
			scheduleUnreadFetch();
		}
	}

	// ─── Sự kiện kênh `/chat` ───────────────────────────────────────────────

	/** Áp tin mới vào danh sách và tổng chưa đọc. `seen`: cuộc đang mở và người dùng đang nhìn màn hình. */
	function applyIncoming(event: ChatMessageCreatedEvent, seen: boolean): void {
		const me = myId();
		const fromOther = event.message.sender?.id !== me && event.message.kind !== 'SYSTEM';
		if (!listLoaded.value) {
			// Chưa có danh sách để biết cuộc có tắt thông báo không: hỏi máy chủ số đúng.
			if (fromOther && !seen) scheduleUnreadFetch();
			return;
		}
		const res = applyIncomingMessage(conversations.value, event, { myId: me, openId: seen ? activeId.value : null });
		conversations.value = res.list;
		if (res.missing) {
			if (fromOther && !seen) scheduleUnreadFetch();
			void refreshConversations([event.conversationId]).catch(() => undefined);
		} else {
			unreadTotal.value += res.unreadDelta;
		}
	}

	function onMessageCreated(event: ChatMessageCreatedEvent, visible: boolean): void {
		const isActive = event.conversationId === activeId.value;
		applyIncoming(event, isActive && visible && !hasNewer.value);
		if (!isActive) return;
		const m = event.message;
		// Đang xem đoạn tin cũ: tin mới chưa gộp vào (sẽ có khi cuộn xuống hay bấm xuống cuối).
		if (hasNewer.value) return;
		if (m.sender?.id === myId() && hasLocalCopy(messages.value, m.clientMessageId)) {
			// Tin của chính máy này về qua socket trước response của POST: thay luôn tin tạm theo `clientMessageId`.
			messages.value = resolveLocalMessage(messages.value, m.clientMessageId ?? '', m);
		} else {
			messages.value = mergeMessages(messages.value, [m]);
		}
		clearTyping(event.conversationId, m.sender?.id ?? 0);
		if (m.pinnedAt) pins.value = applyPinChange(pins.value, m);
		void fillThumbnails([m]);
	}

	function onMessageUpdated(event: ChatMessageUpdatedEvent): void {
		applyServerMessage(event.conversationId, event.message);
	}

	function onConversationUpdated(event: ChatConversationUpdatedEvent): void {
		void refreshConversations([event.conversationId]).catch(() => undefined);
		if (event.conversationId === activeId.value) {
			const at = session;
			void useChatService()
				.getConversation(event.conversationId)
				.then(detail => {
					if (at === session && detail.id === activeId.value) activeDetail.value = detail;
				})
				.catch(() => undefined);
			// Lô 1C: xoá nhiều tin một lúc chỉ có sự kiện này, nên cuộc đang mở tải lại các tin đang hiện.
			void reloadActiveMessages().catch(() => undefined);
		}
	}

	/** Mình không còn ở cuộc (bị mời ra, rời từ máy khác): bỏ khỏi danh sách; đang mở thì đóng và báo. */
	function onConversationRemoved(event: ChatConversationRemovedEvent): void {
		dropConversation(event.conversationId);
		if (event.conversationId === activeId.value) {
			openRequest += 1;
			clearActiveState();
			loadingMessages.value = false;
			removedNotice.value = event.conversationId;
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

	/** Đăng ký việc dọn kèm theo `reset()`; trả hàm gỡ. */
	function onReset(fn: () => void): () => void {
		resetHooks.add(fn);
		return () => resetHooks.delete(fn);
	}

	function reset(): void {
		session += 1;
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
		activeOwner = null;
		clearActiveState();
		removedNotice.value = null;
		loadingMessages.value = false;
		loadingOlder.value = false;
		loadingNewer.value = false;
		for (const t of typingTimers.values()) clearTimeout(t);
		typingTimers.clear();
		typing.value = {};
		if (unreadTimer) clearTimeout(unreadTimer);
		unreadTimer = null;
		for (const fn of resetHooks) fn();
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
		hasNewer,
		loadingMessages,
		loadingOlder,
		loadingNewer,
		pins,
		highlightSeq,
		removedNotice,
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
		loadNewer,
		jumpTo,
		jumpToLatest,
		clearHighlight,
		syncActive,
		refreshTaskCards,
		reloadActiveMessages,
		loadPins,
		send,
		sendSticker,
		assignTask,
		retry,
		discard,
		markActiveRead,
		editMessage,
		recallMessage,
		react,
		pinMessage,
		unpinMessage,
		updateSettings,
		renameGroup,
		setGroupAvatar,
		addMembers,
		removeMember,
		setMemberRole,
		transferOwner,
		dissolveGroup,
		leaveGroup,
		onMessageCreated,
		onMessageUpdated,
		onConversationUpdated,
		onConversationRemoved,
		onReadUpdated,
		onUnreadChanged,
		onTyping,
		typingIn,
		onReset,
		reset,
	};
});
