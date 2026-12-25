import { computed, onScopeDispose, ref, watch } from 'vue';
import type { ChatLinkPreview } from '~/types/chat.types';
import { firstChatLink } from '~/utils/chat.utils';

/** Gõ xong link thì chờ chừng này rồi mới hỏi máy chủ (bridge mục 2.13). */
export const CHAT_LINK_PREVIEW_DELAY_MS = 500;

/**
 * Khung xem trước link của ô soạn Nhắn tin (bridge mục 2.13, thiết kế `20-chat.md` chỗ chốt 55, 58).
 *
 * - Thấy link `http(s)` đầu tiên trong chữ đang gõ (`firstChatLink`, cùng cách tin hiện link) thì chờ 500 ms rồi gọi
 *   `fetcher`. Link đổi thì gọi lại; kết quả của link cũ về muộn bị bỏ (mỗi lần đổi link tăng số lượt). Xoá link thì bỏ khung.
 * - `null`, lỗi (kể cả 429 `CHAT_LINK_PREVIEW_RATE_LIMIT`) thì không hiện khung, không báo lỗi.
 * - `dismiss` (bấm x) ẩn khung của link đang có; tin gửi đi mà link đầu tiên chính là link đó thì kèm `linkPreview: false`
 *   (`flagFor`). Đổi sang link khác thì khung hiện lại.
 * - `enabled` false (đang sửa tin) thì không xét link. `reset` sau khi gửi hay đổi cuộc.
 *
 * Tách khỏi component để kiểm bằng vitest với giờ giả (`tests/chat-link-preview.test.ts`).
 */
export function useChatLinkPreview(opts: {
	text: () => string;
	enabled: () => boolean;
	fetcher: (url: string) => Promise<ChatLinkPreview | null>;
	delayMs?: number;
}) {
	const delay = opts.delayMs ?? CHAT_LINK_PREVIEW_DELAY_MS;
	/** Link đầu tiên đang xét. */
	const link = ref<string | null>(null);
	const data = ref<ChatLinkPreview | null>(null);
	/** Link người dùng đã bấm x. */
	const dismissed = ref<string | null>(null);
	let timer: ReturnType<typeof setTimeout> | null = null;
	/** Lượt hỏi mới nhất: kết quả của lượt cũ hơn về sau thì bỏ. */
	let ticket = 0;

	function clearTimer(): void {
		if (timer) clearTimeout(timer);
		timer = null;
	}

	function update(): void {
		const next = opts.enabled() ? firstChatLink(opts.text()) : null;
		if (next === link.value) return;
		clearTimer();
		ticket += 1;
		link.value = next;
		data.value = null;
		if (!next || next === dismissed.value) return;
		const mine = ticket;
		timer = setTimeout(async () => {
			timer = null;
			try {
				const res = await opts.fetcher(next);
				if (mine === ticket) data.value = res;
			} catch {
				// Trang không đọc được, quá lượt (429), mất mạng: không hiện khung, không báo lỗi.
			}
		}, delay);
	}

	watch(() => [opts.text(), opts.enabled()] as const, update);

	/** Khung đang hiện: có kết quả, đúng link đang gõ, người dùng chưa bấm x. */
	const preview = computed<ChatLinkPreview | null>(() =>
		data.value && link.value && link.value !== dismissed.value ? data.value : null,
	);

	/** Bấm x: ẩn khung của link đang có. */
	function dismiss(): void {
		if (!link.value) return;
		dismissed.value = link.value;
		data.value = null;
	}

	/** Cờ gửi kèm tin: `false` khi link đầu tiên của tin là link người dùng đã bấm x; còn lại để máy chủ dùng mặc định. */
	function flagFor(body: string): false | undefined {
		const first = firstChatLink(body);
		return first && first === dismissed.value ? false : undefined;
	}

	/** Gửi xong, đổi cuộc: bỏ hết, kể cả link đã bấm x. */
	function reset(): void {
		clearTimer();
		ticket += 1;
		link.value = null;
		data.value = null;
		dismissed.value = null;
	}

	onScopeDispose(clearTimer);

	return { link, preview, dismiss, flagFor, reset };
}
