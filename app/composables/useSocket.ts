import { computed, reactive, type ComputedRef } from 'vue';
import { Manager, type Socket } from 'socket.io-client';

// Xem @docs/realtime-websocket.md — Rule 1: 1 Manager module-scope, feature dùng `useSocket(namespace)`.

type TokenGetter = () => string | null;

/**
 * Trạng thái kết nối của một kênh, để giao diện hiện "Đang kết nối lại…" (Nhắn tin lô 1A, chuyển từ C-02).
 *
 * - `connecting`: vừa tạo, đang nối lần đầu.
 * - `connected`: đang nối.
 * - `reconnecting`: rớt mạng, máy chủ khởi động lại, hay nối lỗi (`connect_error`); Manager tự thử lại, kênh nào cần
 *   nối lại bằng tay (máy chủ chủ động ngắt) thì composable của kênh đó tự gọi `connect()`.
 * - `idle`: chưa có socket, hoặc chính client đóng (đăng xuất).
 */
export type SocketStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting';

let manager: Manager | null = null;
let tokenGetter: TokenGetter | null = null;
let currentOrigin: string | null = null;
const namespaceSockets = new Map<string, Socket>();
const statuses = reactive<Record<string, SocketStatus>>({});

function normalizeNamespace(ns: string): string {
	return ns.startsWith('/') ? ns : `/${ns}`;
}

export function initSocketManager(origin: string, getToken: TokenGetter): Manager {
	// Cùng origin → cập nhật getToken (auth callback đọc lại lần connect kế) và tái sử dụng manager.
	if (manager && currentOrigin === origin) {
		tokenGetter = getToken;
		return manager;
	}
	if (manager) resetSocketManager();

	currentOrigin = origin;
	tokenGetter = getToken;
	manager = new Manager(origin, {
		autoConnect: true,
		transports: ['websocket'],
		reconnection: true,
	});
	return manager;
}

export function resetSocketManager(): void {
	for (const s of namespaceSockets.values()) {
		s.removeAllListeners();
		s.disconnect();
	}
	namespaceSockets.clear();
	for (const ns of Object.keys(statuses)) delete statuses[ns];
	// Manager không expose close() public trong type — dùng cast để tránh leak connection.
	(manager as unknown as { _close?: () => void } | null)?._close?.();
	manager = null;
	tokenGetter = null;
	currentOrigin = null;
}

/** Theo dõi `connect`, `disconnect`, `connect_error` của một kênh vào `statuses`. */
function trackStatus(ns: string, socket: Socket): void {
	statuses[ns] = socket.connected ? 'connected' : 'connecting';
	socket.on('connect', () => {
		statuses[ns] = 'connected';
	});
	socket.on('disconnect', reason => {
		// Client tự đóng (đăng xuất, `socket.disconnect()`) thì không phải mất kết nối.
		statuses[ns] = reason === 'io client disconnect' ? 'idle' : 'reconnecting';
	});
	socket.on('connect_error', () => {
		statuses[ns] = 'reconnecting';
	});
}

export function useSocket(namespace: string): Socket {
	const ns = normalizeNamespace(namespace);
	const cached = namespaceSockets.get(ns);
	if (cached) return cached;

	if (!manager || !tokenGetter) {
		throw new Error(
			`[useSocket] Socket Manager chưa sẵn sàng. Đảm bảo user đã đăng nhập trước khi gọi useSocket('${ns}').`,
		);
	}

	// auth dạng callback → mỗi lần (re)connect socket sẽ đọc lại token mới nhất từ cookie
	// (auth.fetch có thể vừa refresh access_token mà không đụng tới authStore.token).
	const getToken = tokenGetter;
	const socket = manager.socket(ns, {
		auth: (cb: (data: Record<string, unknown>) => void) => cb({ token: getToken() ?? '' }),
	});
	namespaceSockets.set(ns, socket);
	trackStatus(ns, socket);
	return socket;
}

/** Trạng thái kết nối của kênh `namespace` (xem `SocketStatus`). Chưa ai mở kênh đó thì là `idle`. */
export function useSocketStatus(namespace: string): ComputedRef<SocketStatus> {
	const ns = normalizeNamespace(namespace);
	return computed(() => statuses[ns] ?? 'idle');
}
