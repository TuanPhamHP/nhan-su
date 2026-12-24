import { formatVnWeekdayDate, vnCalendarDaysBetween } from '~/utils/date';
import type {
	ChatConversationItem,
	ChatMessage,
	ChatMessageCreatedEvent,
	ChatMessageView,
} from '~/types/chat.types';

/**
 * Hàm thuần của module Nhắn tin (`docs/backend/bridges/chat.md`): chữ hiện trên danh sách và khung cuộc, ghép tin theo
 * người gửi, gộp tin từ socket vào danh sách. Không gọi API, không đụng store, có test ở `tests/chat-lot-1a.test.ts`.
 */

/** Một tin tối đa 4000 ký tự sau khi cắt khoảng trắng hai đầu (bridge mục 2.5). */
export const CHAT_BODY_MAX = 4000;
/** Hai tin liền nhau của cùng một người cách nhau quá chừng này thì tách nhóm, hiện lại tên và giờ. */
const GROUP_GAP_MS = 5 * 60 * 1000;

/** Tên gọi: chữ cuối của họ tên ("Nguyễn Hữu Bình" → "Bình"), như push "Lan: …" của máy chủ. */
export function chatShortName(fullName: string | null | undefined): string {
	const parts = String(fullName ?? '').trim().split(/\s+/).filter(Boolean);
	return parts[parts.length - 1] ?? '';
}

/** Tên cuộc: nhóm là tên nhóm, trò chuyện riêng là tên người kia. */
export function conversationTitle(c: Pick<ChatConversationItem, 'title' | 'other'>): string {
	return c.title?.trim() || c.other?.fullName || 'Cuộc trò chuyện';
}

/** Ảnh của cuộc: trò chuyện riêng thì máy chủ đã đặt `avatarUrl` là ảnh người kia. */
export function conversationAvatar(c: Pick<ChatConversationItem, 'avatarUrl' | 'other'>): string | null {
	return c.avatarUrl ?? c.other?.avatarUrl ?? null;
}

/** "99+" khi quá 99 (máy chủ trả tối đa 100). */
export function unreadBadge(count: number): string {
	return count > 99 ? '99+' : String(count);
}

/**
 * Dòng tin cuối dưới tên cuộc. Tin của mình thêm "Bạn: ", nhóm thêm tên gọi người gửi; tin hệ thống để nguyên câu máy
 * chủ dựng sẵn ("Lan đã tạo nhóm…").
 */
export function conversationPreview(c: Pick<ChatConversationItem, 'type' | 'lastMessage'>, myId: number | null): string {
	const last = c.lastMessage;
	if (!last) return 'Chưa có tin nhắn';
	if (last.kind === 'SYSTEM' || last.senderId == null) return last.preview;
	if (myId != null && last.senderId === myId) return `Bạn: ${last.preview}`;
	if (c.type === 'GROUP') return `${chatShortName(last.senderName)}: ${last.preview}`;
	return last.preview;
}

/** Câu thay ô soạn khi cuộc chỉ đọc. */
export function readOnlyNotice(c: Pick<ChatConversationItem, 'readOnlyReason' | 'other'>): string {
	if (c.readOnlyReason === 'OTHER_INACTIVE') return `${c.other?.fullName ?? 'Người này'} đã nghỉ việc`;
	if (c.readOnlyReason === 'DISSOLVED') return 'Nhóm đã giải tán, bạn chỉ xem được tin cũ';
	return 'Bạn chỉ xem được cuộc trò chuyện này';
}

/** "Bình đang soạn tin…", "Bình và Hoa đang soạn tin…", "Bình và 2 người khác đang soạn tin…". */
export function typingLabel(names: string[]): string {
	const list = names.filter(Boolean);
	if (!list.length) return '';
	if (list.length === 1) return `${list[0]} đang soạn tin…`;
	if (list.length === 2) return `${list[0]} và ${list[1]} đang soạn tin…`;
	return `${list[0]} và ${list.length - 1} người khác đang soạn tin…`;
}

/** Token nhắc tên `@[Tên](57)` hiện thành `@Tên` (lô 1B mới có ô nhắc tên). */
export function stripMentionTokens(body: string): string {
	return body.replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1');
}

/** Chữ trong bong bóng. Tin chưa biết hiện (lô sau) thì dùng `preview` máy chủ dựng sẵn. */
export function messageText(m: Pick<ChatMessage, 'kind' | 'body' | 'preview' | 'recalled' | 'erased'>): string {
	if (m.recalled) return 'Tin nhắn đã được thu hồi';
	if (m.erased) return 'Tin nhắn đã bị xoá';
	if (m.kind === 'TEXT' && m.body != null) return stripMentionTokens(m.body);
	return m.preview;
}

/** Ô soạn có gửi được không: 1–4000 ký tự sau khi cắt hai đầu. */
export function canSendBody(text: string): boolean {
	const n = text.trim().length;
	return n > 0 && n <= CHAT_BODY_MAX;
}

/**
 * Mã tin sinh TRƯỚC khi gửi (8–64 ký tự `A-Za-z0-9_-`). Trang chạy HTTPS hay localhost nên có `randomUUID`; phòng
 * trình duyệt cũ thì ghép giờ với số ngẫu nhiên, vẫn đúng dạng.
 */
export function newClientMessageId(): string {
	const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
	if (c?.randomUUID) return c.randomUUID();
	return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

// ─── Giờ ─────────────────────────────────────────────────────────────────────

const VN_CLOCK = new Intl.DateTimeFormat('en-GB', {
	timeZone: 'Asia/Ho_Chi_Minh',
	hour: '2-digit',
	minute: '2-digit',
	hour12: false,
});
const VN_DAY_MONTH = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit' });
const VN_DAY_MONTH_YEAR = new Intl.DateTimeFormat('en-GB', {
	timeZone: 'Asia/Ho_Chi_Minh',
	day: '2-digit',
	month: '2-digit',
	year: '2-digit',
});
const VN_WEEKDAY = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'short' });
const WEEKDAY_VI: Record<string, string> = { Mon: 'T2', Tue: 'T3', Wed: 'T4', Thu: 'T5', Fri: 'T6', Sat: 'T7', Sun: 'CN' };

/** "08:05" theo giờ Việt Nam, dù máy đặt múi giờ nào. */
export function formatChatClock(at: string | Date): string {
	return VN_CLOCK.format(new Date(at));
}

/**
 * Giờ ở cột phải danh sách cuộc, như Zalo: hôm nay "08:05", hôm qua "Hôm qua", trong tuần "T2", cùng năm "21/12",
 * năm khác "21/12/25". Tính theo lịch Việt Nam.
 */
export function formatChatListTime(at: string, now: Date = new Date()): string {
	const days = vnCalendarDaysBetween(at, now);
	if (days <= 0) return formatChatClock(at);
	if (days === 1) return 'Hôm qua';
	if (days < 7) return WEEKDAY_VI[VN_WEEKDAY.format(new Date(at))] ?? VN_DAY_MONTH.format(new Date(at));
	const sameYear = new Date(at).getUTCFullYear() === now.getUTCFullYear();
	return (sameYear ? VN_DAY_MONTH : VN_DAY_MONTH_YEAR).format(new Date(at));
}

/** Vạch ngày giữa khung cuộc: "Hôm nay", "Hôm qua", "Thứ hai, 21/12/2026". */
export function formatChatDayLabel(at: string, now: Date = new Date()): string {
	const days = vnCalendarDaysBetween(at, now);
	if (days <= 0) return 'Hôm nay';
	if (days === 1) return 'Hôm qua';
	const text = formatVnWeekdayDate(at);
	return text.charAt(0).toUpperCase() + text.slice(1);
}

// ─── Tin trong một cuộc ─────────────────────────────────────────────────────

function isLocal(m: ChatMessageView): boolean {
	return !!m.localState;
}

/** `seq` lớn nhất của tin đã lên máy chủ, 0 khi chưa có tin nào. Dùng cho `afterSeq` khi nối lại và cho `read`. */
export function maxServerSeq(messages: ChatMessageView[]): number {
	let max = 0;
	for (const m of messages) if (!isLocal(m) && m.seq > max) max = m.seq;
	return max;
}

/** `seq` nhỏ nhất đang có, để cuộn lên lấy `beforeSeq`. */
export function minServerSeq(messages: ChatMessageView[]): number | null {
	let min: number | null = null;
	for (const m of messages) if (!isLocal(m) && (min === null || m.seq < min)) min = m.seq;
	return min;
}

/**
 * Gộp tin máy chủ vào danh sách đang hiện: bỏ trùng theo `id`, xếp theo `seq` tăng dần, tin tạm (đang gửi, gửi lỗi)
 * luôn đứng cuối theo thứ tự gõ. Dùng chung cho tải trang đầu, cuộn lên, đồng bộ khi nối lại và tin đến qua socket,
 * nên gọi nhiều lần với cùng tin không bao giờ ra hai bong bóng.
 */
export function mergeMessages(list: ChatMessageView[], incoming: ChatMessage[]): ChatMessageView[] {
	const byId = new Map<number, ChatMessageView>();
	const local: ChatMessageView[] = [];
	for (const m of list) {
		if (isLocal(m)) local.push(m);
		else byId.set(m.id, m);
	}
	for (const m of incoming) {
		const prev = byId.get(m.id);
		byId.set(m.id, prev?.clientMessageId ? { ...m, clientMessageId: prev.clientMessageId } : { ...m });
	}
	const server = [...byId.values()].sort((a, b) => a.seq - b.seq);
	return [...server, ...local];
}

/** Tin tạm `clientMessageId` đã lên máy chủ: bỏ bong bóng tạm, gộp tin thật (có thể đã đến trước qua socket). */
export function resolveLocalMessage(
	list: ChatMessageView[],
	clientMessageId: string,
	saved: ChatMessage,
): ChatMessageView[] {
	const rest = list.filter(m => !(isLocal(m) && m.clientMessageId === clientMessageId));
	return mergeMessages(rest, [{ ...saved, clientMessageId } as ChatMessageView]);
}

/** Một khối để vẽ khung cuộc: vạch ngày, tin hệ thống ở giữa, hay nhóm bong bóng liền nhau của một người. */
export type ChatRenderItem =
	| { type: 'day'; key: string; label: string }
	| { type: 'system'; key: string; message: ChatMessageView }
	| {
			type: 'group';
			key: string;
			senderId: number;
			senderName: string;
			mine: boolean;
			messages: ChatMessageView[];
	  };

function messageKey(m: ChatMessageView): string {
	return m.clientMessageId && isLocal(m) ? `c-${m.clientMessageId}` : `m-${m.id}`;
}

/**
 * Ghép tin theo người gửi như Zalo: tin liền nhau của cùng một người trong cùng ngày, cách nhau không quá 5 phút, chung
 * một khối (một ảnh, một tên); sang ngày mới thì chèn vạch ngày; tin hệ thống đứng riêng ở giữa.
 */
export function groupMessages(messages: ChatMessageView[], myId: number | null, now: Date = new Date()): ChatRenderItem[] {
	const items: ChatRenderItem[] = [];
	let lastDay = '';
	let current: Extract<ChatRenderItem, { type: 'group' }> | null = null;
	let lastAt = 0;
	for (const m of messages) {
		const day = formatChatDayLabel(m.createdAt, now);
		if (day !== lastDay) {
			items.push({ type: 'day', key: `d-${messageKey(m)}`, label: day });
			lastDay = day;
			current = null;
		}
		if (m.kind === 'SYSTEM' || !m.sender) {
			items.push({ type: 'system', key: messageKey(m), message: m });
			current = null;
			continue;
		}
		const at = new Date(m.createdAt).getTime();
		if (current && current.senderId === m.sender.id && at - lastAt <= GROUP_GAP_MS) {
			current.messages.push(m);
		} else {
			current = {
				type: 'group',
				key: `g-${messageKey(m)}`,
				senderId: m.sender.id,
				senderName: m.sender.fullName,
				mine: myId != null && m.sender.id === myId,
				messages: [m],
			};
			items.push(current);
		}
		lastAt = at;
	}
	return items;
}

// ─── Danh sách cuộc ─────────────────────────────────────────────────────────

/** Thời điểm để xếp: tin cuối; dòng tạm chưa có tin (vừa mở trò chuyện riêng) đứng đầu. */
function sortKey(c: ChatConversationItem): number {
	return c.lastMessage ? new Date(c.lastMessage.createdAt).getTime() : Number.MAX_SAFE_INTEGER;
}

/** Xếp như máy chủ: tin mới nhất lên đầu. */
export function sortConversations(list: ChatConversationItem[]): ChatConversationItem[] {
	return [...list].sort((a, b) => sortKey(b) - sortKey(a) || b.id - a.id);
}

/** Thay các dòng vừa tải lại (`?ids=`, `?updatedSince=`) vào danh sách, thêm dòng chưa có, rồi xếp lại. */
export function upsertConversations(list: ChatConversationItem[], rows: ChatConversationItem[]): ChatConversationItem[] {
	const byId = new Map(list.map(c => [c.id, c]));
	for (const row of rows) byId.set(row.id, row);
	return sortConversations([...byId.values()]);
}

export interface IncomingMessageResult {
	list: ChatConversationItem[];
	/** Cuộc chưa có trong danh sách: nơi gọi tải dòng đó bằng `?ids=`. */
	missing: boolean;
	/** Số cộng vào tổng chưa đọc trên biểu tượng (0 hoặc 1). */
	unreadDelta: number;
}

/**
 * Tin mới qua socket `message.created`: cập nhật tin cuối, đưa cuộc lên đầu. Tin của người khác ở cuộc đang không mở
 * thì chưa đọc + 1. Cùng tin đến hai lần (socket và đồng bộ khi nối lại) thì lần sau không cộng nữa nhờ so `seq`.
 */
export function applyIncomingMessage(
	list: ChatConversationItem[],
	event: ChatMessageCreatedEvent,
	ctx: { myId: number | null; openId: number | null },
): IncomingMessageResult {
	const idx = list.findIndex(c => c.id === event.conversationId);
	if (idx < 0) return { list, missing: true, unreadDelta: 0 };
	const c = list[idx] as ChatConversationItem;
	const m = event.message;
	if (c.lastMessage && c.lastMessage.seq >= m.seq) return { list, missing: false, unreadDelta: 0 };

	const mine = ctx.myId != null && m.sender?.id === ctx.myId;
	const counts = !mine && m.kind !== 'SYSTEM' && ctx.openId !== c.id;
	const next: ChatConversationItem = {
		...c,
		lastSeq: Math.max(c.lastSeq, m.seq),
		lastReadSeq: mine ? Math.max(c.lastReadSeq, m.seq) : c.lastReadSeq,
		unreadCount: counts ? Math.min(c.unreadCount + 1, 100) : c.unreadCount,
		lastMessage: {
			id: m.id,
			seq: m.seq,
			kind: m.kind,
			preview: m.preview,
			senderId: m.sender?.id ?? null,
			senderName: m.sender?.fullName ?? null,
			createdAt: m.createdAt,
		},
	};
	const rest = list.filter((_, i) => i !== idx);
	return { list: sortConversations([next, ...rest]), missing: false, unreadDelta: counts ? 1 : 0 };
}

/** Đã đọc cuộc `id` tới `seq`: số chưa đọc của dòng về 0 khi đã đọc hết. */
export function markConversationRead(list: ChatConversationItem[], id: number, seq: number): ChatConversationItem[] {
	return list.map(c =>
		c.id === id
			? { ...c, lastReadSeq: Math.max(c.lastReadSeq, seq), unreadCount: seq >= c.lastSeq ? 0 : c.unreadCount }
			: c,
	);
}
