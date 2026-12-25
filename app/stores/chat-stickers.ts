import { defineStore } from 'pinia';
import { useChatService } from '~/services';
import { useAuthStore } from '~/stores/auth';
import type { ChatSticker, ChatStickerPack } from '~/types/chat.types';
import {
	CHAT_STICKER_STALE_MS,
	chatStickerRecentKey,
	dropChatStickerRecent,
	pushChatStickerRecent,
	readChatStickerRecents,
	visibleChatStickerRecents,
	writeChatStickerRecents,
} from '~/utils/chat-sticker.utils';

function safeLocal(): Storage | null {
	try {
		return window.localStorage;
	} catch {
		return null;
	}
}

/**
 * Sticker của Nhắn tin (25/12/2026, bridge mục 2.14): các bộ công ty mình được dùng và "Gần đây" của người đang đăng nhập.
 * Dùng chung cho ô soạn ở màn Nhắn tin và cửa sổ chat nổi.
 *
 * - Danh sách bộ tải một lần; mở bảng chọn mà lần tải trước đã quá 5 phút thì tải lại (người vận hành đổi ở control plane thì
 *   máy chủ áp sau 30 giây). Máy chủ báo sticker đã gỡ thì tải lại ngay (`load({ force: true })`).
 * - "Gần đây" đọc, ghi `localStorage` theo mã công ty và id người dùng (`chatStickerRecentKey`); đổi người, đổi công ty thì đọc
 *   lại theo khoá mới.
 * - Theo người và công ty, nên `reset()` chạy cùng `useChatStore().reset()` khi đăng xuất hay đổi công ty.
 */
export const useChatStickerStore = defineStore('chat-stickers', () => {
	const packs = ref<ChatStickerPack[]>([]);
	const loaded = ref(false);
	const loading = ref(false);
	const error = ref<string | null>(null);
	let loadedAt = 0;
	let inflight: Promise<void> | null = null;
	/** Số phiên: tăng mỗi lần `reset()`; kết quả tải của phiên cũ trả về sau thì bỏ. */
	let session = 0;

	const recentIds = ref<number[]>([]);
	/** Khoá `localStorage` đang đọc, để biết khi nào phải đọc lại (đổi người, đổi công ty). */
	let recentKey: string | null = null;

	function currentKey(): string {
		const auth = useAuthStore();
		return chatStickerRecentKey(auth.company?.code, auth.user?.id);
	}

	/** Đọc "Gần đây" của người đang đăng nhập nếu chưa đọc theo đúng khoá này. */
	function syncRecents(): void {
		const key = currentKey();
		if (key === recentKey) return;
		recentKey = key;
		recentIds.value = readChatStickerRecents(safeLocal(), key);
	}

	/** Sticker "Gần đây" còn trong bảng chọn, mới nhất trước. */
	const recents = computed<ChatSticker[]>(() => visibleChatStickerRecents(recentIds.value, packs.value));

	/**
	 * Tải danh sách bộ. Mặc định chỉ tải khi chưa có hay đã quá 5 phút; `force` thì tải lại ngay. Nhiều chỗ gọi cùng lúc thì chờ
	 * chung một lần tải. Lỗi thì ném cho nơi gọi (bảng chọn hiện nút Thử lại).
	 */
	function load(opts: { force?: boolean } = {}): Promise<void> {
		syncRecents();
		const fresh = loaded.value && Date.now() - loadedAt < CHAT_STICKER_STALE_MS;
		if (!opts.force && fresh) return Promise.resolve();
		if (inflight) return inflight;
		const at = session;
		loading.value = true;
		error.value = null;
		inflight = (async () => {
			try {
				const list = await useChatService().stickerPacks();
				if (at !== session) return;
				packs.value = list;
				loaded.value = true;
				loadedAt = Date.now();
			} catch (err) {
				if (at === session) error.value = err instanceof Error ? err.message : 'Chưa tải được sticker.';
				throw err;
			} finally {
				if (at === session) loading.value = false;
				inflight = null;
			}
		})();
		return inflight;
	}

	/** Vừa gửi sticker `id`: lên đầu "Gần đây". */
	function recordRecent(id: number): void {
		syncRecents();
		recentIds.value = pushChatStickerRecent(recentIds.value, id);
		if (recentKey) writeChatStickerRecents(safeLocal(), recentKey, recentIds.value);
	}

	/** Máy chủ báo sticker `id` không còn dùng được: bỏ khỏi "Gần đây". */
	function forgetRecent(id: number): void {
		syncRecents();
		recentIds.value = dropChatStickerRecent(recentIds.value, id);
		if (recentKey) writeChatStickerRecents(safeLocal(), recentKey, recentIds.value);
	}

	function reset(): void {
		session += 1;
		packs.value = [];
		loaded.value = false;
		loading.value = false;
		error.value = null;
		loadedAt = 0;
		inflight = null;
		recentIds.value = [];
		recentKey = null;
	}

	return { packs, loaded, loading, error, recents, load, recordRecent, forgetRecent, syncRecents, reset };
});
