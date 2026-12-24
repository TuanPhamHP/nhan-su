import type { Socket } from 'socket.io-client';
import { useSocket, useSocketStatus } from './useSocket';
import { useAuthStore } from '~/stores/auth';
import { useChatStore } from '~/stores/chat';
import type {
	ChatConversationUpdatedEvent,
	ChatMessageCreatedEvent,
	ChatReadUpdatedEvent,
	ChatSocketError,
	ChatTypingEvent,
	ChatUnreadChangedEvent,
} from '~/types/chat.types';

/**
 * Kênh thời gian thực `/chat` (`docs/backend/bridges/chat.md` mục 3, `docs/realtime-websocket.md`).
 *
 * Client không `join` phòng nào: máy chủ đẩy tới phòng riêng của từng thành viên ngay khi kết nối. Composable này chỉ
 * gắn sự kiện vào store (mỗi socket một lần, như `useTaskRealtime`) và lo nối lại; kết nối do Manager dùng chung giữ.
 *
 * Nối lại: lần `ready` sau lần đầu nghĩa là vừa mất kết nối. Máy chủ không giữ tin hộ, nên lấy lại các cuộc đổi từ lúc
 * mất kết nối (`updatedSince`), tin mới của cuộc đang mở (`afterSeq`) và tổng chưa đọc.
 */
const NAMESPACE = '/chat';
/** Lùi mốc `updatedSince` một chút cho chắc, phòng đồng hồ máy và máy chủ lệch nhau. */
const SINCE_MARGIN_MS = 30_000;
/** Gửi `typing` tối đa một lần mỗi 2 giây mỗi cuộc (máy chủ cũng tự giới hạn). */
const TYPING_EMIT_MS = 2000;

const boundSockets = new WeakSet<Socket>();
const readySockets = new WeakSet<Socket>();
/** Socket đã từng `ready` ít nhất một lần: `ready` lần sau là nối lại. */
const everReady = new WeakSet<Socket>();
let disconnectedAt: number | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryCount = 0;
const lastTypingEmit = new Map<number, number>();

function visible(): boolean {
	return typeof document === 'undefined' || document.visibilityState === 'visible';
}

/**
 * Máy chủ chủ động ngắt (token hết hạn lúc nối lại, quá nhanh): Manager KHÔNG tự thử lại. Gọi một API REST trước để
 * `useAuthFetch` làm mới token nếu cần (auth của socket đọc lại cookie mỗi lần nối), rồi mới nối.
 */
function scheduleReconnect(s: Socket, delayMs: number): void {
	if (retryTimer || retryCount >= 6) return;
	retryTimer = setTimeout(async () => {
		retryTimer = null;
		if (!useAuthStore().isAuthenticated || s.connected) return;
		retryCount += 1;
		await useChatStore()
			.fetchUnreadCount()
			.catch(() => undefined);
		if (useAuthStore().isAuthenticated && !s.connected) s.connect();
	}, delayMs);
}

async function resync(since: number | null): Promise<void> {
	const store = useChatStore();
	const jobs: Promise<unknown>[] = [store.fetchUnreadCount(), store.syncActive()];
	if (store.listLoaded && since) jobs.push(store.syncSince(new Date(since - SINCE_MARGIN_MS).toISOString()));
	await Promise.allSettled(jobs);
}

function bind(s: Socket): void {
	if (boundSockets.has(s)) return;
	boundSockets.add(s);
	const store = useChatStore();

	s.on('ready', () => {
		readySockets.add(s);
		retryCount = 0;
		if (everReady.has(s)) void resync(disconnectedAt);
		everReady.add(s);
		disconnectedAt = null;
	});
	s.on('disconnect', reason => {
		readySockets.delete(s);
		if (disconnectedAt === null) disconnectedAt = Date.now();
		if (reason === 'io server disconnect') scheduleReconnect(s, 2000 * (retryCount + 1));
	});
	s.on('connect_error', () => {
		if (disconnectedAt === null) disconnectedAt = Date.now();
		// Lỗi ở tầng kênh (không phải mất mạng) thì Manager không tự thử lại.
		if (!s.active) scheduleReconnect(s, 2000 * (retryCount + 1));
	});
	s.on('error', (e: ChatSocketError) => {
		if (e?.code === 'RATE_LIMITED') scheduleReconnect(s, 30_000);
	});

	s.on('message.created', (e: ChatMessageCreatedEvent) => store.onMessageCreated(e, visible()));
	s.on('conversation.updated', (e: ChatConversationUpdatedEvent) => store.onConversationUpdated(e));
	s.on('read.updated', (e: ChatReadUpdatedEvent) => store.onReadUpdated(e));
	s.on('unread.changed', (e: ChatUnreadChangedEvent) => store.onUnreadChanged(e));
	s.on('typing', (e: ChatTypingEvent) => store.onTyping(e));
}

export function useChatRealtime() {
	const status = useSocketStatus(NAMESPACE);

	function getSocket(): Socket | null {
		try {
			const s = useSocket(NAMESPACE);
			bind(s);
			if (!s.connected && !s.active) s.connect();
			return s;
		} catch {
			// Chưa đăng nhập xong: trang vẫn chạy, chỉ không tự cập nhật.
			return null;
		}
	}

	/** Mở kênh và gắn sự kiện; gọi lại nhiều lần không sao. Trả `false` khi Manager chưa sẵn sàng. */
	function start(): boolean {
		return getSocket() !== null;
	}

	/** Báo "đang soạn tin" cho thành viên khác, tối đa một lần mỗi 2 giây mỗi cuộc. */
	function emitTyping(conversationId: number): void {
		const now = Date.now();
		if (now - (lastTypingEmit.get(conversationId) ?? 0) < TYPING_EMIT_MS) return;
		const s = getSocket();
		if (!s || !readySockets.has(s)) return;
		lastTypingEmit.set(conversationId, now);
		s.emit('typing', { conversationId });
	}

	/** Đang mất kết nối (đã từng nối được, hoặc đang thử lại): hiện "Đang kết nối lại…". */
	const reconnecting = computed(() => status.value === 'reconnecting');

	return { start, emitTyping, status, reconnecting };
}
