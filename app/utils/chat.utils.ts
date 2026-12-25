import { mentionSegments } from '~/utils/chat-mention.utils';
import { formatVnDate, vnCalendarDaysBetween } from '~/utils/date';
import { photoKind } from '~/utils/image-compress';
import { splitBareUrls } from '~/utils/task-linkify';
import type {
	ChatAttachment,
	ChatConversationDetail,
	ChatConversationItem,
	ChatMessage,
	ChatMessageCreatedEvent,
	ChatMessageView,
	ChatPerson,
	ChatReaction,
	ChatReactionKey,
} from '~/types/chat.types';

/**
 * Hàm thuần của module Nhắn tin (`docs/backend/bridges/chat.md`): chữ hiện trên danh sách và khung cuộc, ghép tin theo
 * người gửi, gộp tin từ socket vào danh sách. Không gọi API, không đụng store, có test ở `tests/chat-lot-1a.test.ts` và
 * `tests/chat-lot-1b.test.ts`.
 */

/** Một tin tối đa 4000 ký tự sau khi cắt khoảng trắng hai đầu (bridge mục 2.5). */
export const CHAT_BODY_MAX = 4000;
/** `d` của biểu tượng Nhắn tin (heroicons outline chat-bubble-oval-left-ellipsis): ở thanh trên cùng và mục ghim thanh bên. */
export const CHAT_ICON_PATH =
	'M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z';
/** Hai tin liền nhau của cùng một người cách nhau quá chừng này thì tách nhóm, hiện lại tên và ảnh. */
const GROUP_GAP_MS = 5 * 60 * 1000;
/** Hai tin liền nhau trong cùng ngày cách nhau từ chừng này thì chèn vạch giờ (thiết kế mục 23, chỗ chốt 48). */
export const CHAT_TIME_GAP_MS = 60 * 60 * 1000;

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

/**
 * Chữ trong bong bóng. Tin chỉ có ảnh, file thì không có chữ (bong bóng chỉ vẽ ảnh, file). Tin chưa biết hiện (lô sau)
 * thì dùng `preview` máy chủ dựng sẵn.
 */
export function messageText(
	m: Pick<ChatMessage, 'kind' | 'body' | 'preview' | 'recalled' | 'erased'> & { attachments?: ChatAttachment[] },
): string {
	if (m.recalled) return 'Tin nhắn đã được thu hồi';
	if (m.erased) return 'Tin nhắn đã bị xoá';
	if (m.kind === 'TEXT' && m.body != null) return stripMentionTokens(m.body);
	if (m.kind === 'TEXT' && m.attachments?.length) return '';
	return m.preview;
}

/** Khung trích của tin trả lời: "Tin nhắn không còn" khi tin gốc đã thu hồi, đã xoá, hay nằm trước phần mình được xem. */
export function replyQuote(r: NonNullable<ChatMessage['replyTo']>): { name: string; text: string } {
	if (r.unavailable) return { name: '', text: 'Tin nhắn không còn' };
	return { name: r.senderName ?? '', text: stripMentionTokens(r.preview ?? '') };
}

/**
 * Link `http(s)` đầu tiên trong chữ của một tin (xem trước link, bridge mục 2.13). Đi đúng đường của `ChatMessageText`: bỏ
 * qua token nhắc tên `@[Tên](id)`, rồi nhận link bằng `splitBareUrls`, nên ô soạn và tin hiện ra nhận cùng một link (dấu câu
 * cuối không thuộc link). Không có link thì `null`.
 */
export function firstChatLink(text: string): string | null {
	for (const seg of mentionSegments(text)) {
		if (seg.type === 'mention') continue;
		const hit = splitBareUrls(seg.text).find(p => p.href);
		if (hit?.href) return hit.href;
	}
	return null;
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
const VN_YEAR = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric' });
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

/**
 * Vạch ngày giữa khung cuộc, như Zalo (thiết kế mục 23, chỗ chốt 48): "Hôm nay", "Hôm qua", còn lại "T2 21/12/2026" (Chủ
 * nhật là "CN"). Tính theo lịch Việt Nam.
 */
export function formatChatDayLabel(at: string, now: Date = new Date()): string {
	const days = vnCalendarDaysBetween(at, now);
	if (days <= 0) return 'Hôm nay';
	if (days === 1) return 'Hôm qua';
	const weekday = WEEKDAY_VI[VN_WEEKDAY.format(new Date(at))] ?? '';
	return `${weekday} ${formatVnDate(at)}`.trim();
}

/** Vạch giờ khi hai tin cách nhau lâu: "15:35 Hôm qua", "10:05 Hôm nay", "15:35 T4 23/12/2026". */
export function formatChatTimeMark(at: string, now: Date = new Date()): string {
	return `${formatChatClock(at)} ${formatChatDayLabel(at, now)}`;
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
		const next: ChatMessageView = keepAttachmentUrls(prev, { ...m });
		if (prev?.clientMessageId && !next.clientMessageId) next.clientMessageId = prev.clientMessageId;
		byId.set(m.id, next);
	}
	const server = [...byId.values()].sort((a, b) => a.seq - b.seq);
	return [...server, ...local];
}

/**
 * Bản tin mới (socket `message.updated`, `message.created`) không mang link ảnh: giữ link ảnh thu nhỏ đã có của cùng file,
 * để ảnh không chớp mất trong lúc chờ `GET /attachments/urls`.
 */
export function keepAttachmentUrls<T extends ChatMessage>(prev: ChatMessage | undefined, next: T): T {
	const before = prev?.attachments;
	if (!before?.length || !next.attachments?.length) return next;
	const urls = new Map(before.map(a => [a.id, a.thumbnailUrl]));
	return {
		...next,
		attachments: next.attachments.map(a => (a.thumbnailUrl ? a : { ...a, thumbnailUrl: urls.get(a.id) ?? null })),
	};
}

/** Id các ảnh chưa có link thu nhỏ trong những tin này (tin vừa đến qua socket), để gọi `attachments/urls` một lần. */
export function imagesMissingUrl(messages: ChatMessage[]): number[] {
	const ids: number[] = [];
	for (const m of messages) {
		for (const a of m.attachments ?? []) if (a.kind === 'IMAGE' && !a.thumbnailUrl) ids.push(a.id);
	}
	return ids;
}

/** Gắn link ảnh thu nhỏ vừa ký vào các tin đang hiện. Tin không có ảnh nào trong `urls` giữ nguyên đối tượng. */
export function applyThumbnailUrls(list: ChatMessageView[], urls: Record<string, string>): ChatMessageView[] {
	return list.map(m => {
		if (!m.attachments?.some(a => urls[String(a.id)])) return m;
		return {
			...m,
			attachments: m.attachments.map(a => (urls[String(a.id)] ? { ...a, thumbnailUrl: urls[String(a.id)] ?? null } : a)),
		};
	});
}

/** Tin tạm `clientMessageId` đã lên máy chủ: bỏ bong bóng tạm, gộp tin thật (có thể đã đến trước qua socket). */
export function resolveLocalMessage(
	list: ChatMessageView[],
	clientMessageId: string,
	saved: ChatMessage,
): ChatMessageView[] {
	const localCopy = list.find(m => isLocal(m) && m.clientMessageId === clientMessageId);
	const rest = list.filter(m => !(isLocal(m) && m.clientMessageId === clientMessageId));
	// Ảnh vừa gửi: chưa có link ký (tin về qua socket) thì tạm dùng ảnh xem trước tại máy của tin tạm.
	const real = keepAttachmentUrls(localCopy, { ...saved, clientMessageId } as ChatMessageView);
	return mergeMessages(rest, [real]);
}

/** Tin của mình về qua socket mang `clientMessageId` của một tin tạm đang hiện (đang gửi, hay gửi lỗi mà máy chủ đã ghi). */
export function hasLocalCopy(list: ChatMessageView[], clientMessageId: string | null | undefined): boolean {
	return !!clientMessageId && list.some(m => isLocal(m) && m.clientMessageId === clientMessageId);
}

/** Một khối để vẽ khung cuộc: vạch ngày, vạch giờ, tin hệ thống ở giữa, hay nhóm bong bóng liền nhau của một người. */
export type ChatRenderItem =
	| { type: 'day'; key: string; label: string; today: boolean }
	| { type: 'time'; key: string; label: string }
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
 *
 * Từ 25/12/2026 (mục 23, chỗ chốt 48): trong cùng ngày, hai tin liền nhau (kể cả tin hệ thống) cách nhau từ 60 phút thì
 * chèn vạch giờ "15:35 Hôm qua" trước tin sau và tách khối. Đầu ngày đã có vạch ngày nên không chèn thêm vạch giờ.
 */
export function groupMessages(messages: ChatMessageView[], myId: number | null, now: Date = new Date()): ChatRenderItem[] {
	const items: ChatRenderItem[] = [];
	let lastDay = '';
	let current: Extract<ChatRenderItem, { type: 'group' }> | null = null;
	/** Giờ của tin liền trước (mọi loại tin). */
	let lastAt = 0;
	for (const m of messages) {
		const at = new Date(m.createdAt).getTime();
		const gap = at - lastAt;
		lastAt = at;
		const day = formatChatDayLabel(m.createdAt, now);
		if (day !== lastDay) {
			items.push({ type: 'day', key: `d-${messageKey(m)}`, label: day, today: vnCalendarDaysBetween(m.createdAt, now) <= 0 });
			lastDay = day;
			current = null;
		} else if (gap >= CHAT_TIME_GAP_MS) {
			items.push({ type: 'time', key: `t-${messageKey(m)}`, label: formatChatTimeMark(m.createdAt, now) });
			current = null;
		}
		if (m.kind === 'SYSTEM' || !m.sender) {
			items.push({ type: 'system', key: messageKey(m), message: m });
			current = null;
			continue;
		}
		if (current && current.senderId === m.sender.id && gap <= GROUP_GAP_MS) {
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
	}
	return items;
}

/** Một ngày trong khung cuộc: vạch ngày và các khối của ngày đó. */
export interface ChatDaySection {
	key: string;
	/** Chữ của vạch ngày; rỗng khi khối đứng trước mọi vạch ngày (không xảy ra với danh sách từ `groupMessages`). */
	label: string;
	/** Vạch ngày dính ở mép trên khung tin khi đang cuộn qua ngày này. "Hôm nay" không dính. */
	sticky: boolean;
	items: Exclude<ChatRenderItem, { type: 'day' }>[];
}

/**
 * Chia các khối của `groupMessages` theo ngày (chủ dự án yêu cầu 25/12/2026): mỗi ngày một phần riêng, nên vạch ngày dính
 * (`position: sticky`) chỉ dính trong phần của ngày đó, sang ngày sau thì vạch mới đẩy vạch cũ lên như Zalo. Vạch "Hôm nay"
 * không dính; vạch giờ nằm trong phần như một khối thường, không dính.
 */
export function chatDaySections(items: ChatRenderItem[]): ChatDaySection[] {
	const sections: ChatDaySection[] = [];
	let current: ChatDaySection | null = null;
	for (const item of items) {
		if (item.type === 'day') {
			current = { key: item.key, label: item.label, sticky: !item.today, items: [] };
			sections.push(current);
			continue;
		}
		if (!current) {
			current = { key: 'd-head', label: '', sticky: false, items: [] };
			sections.push(current);
		}
		current.items.push(item);
	}
	return sections;
}

/**
 * Dòng hệ thống ghim, bỏ ghim (`MESSAGE_PINNED`, `MESSAGE_UNPINNED`) có `messageSeq` thì hiện link "Xem" nhảy tới tin được
 * ghim (mục 23, chỗ chốt 46). Người không được xem tin đó nhận `system` không có `messageSeq`: trả `null`, không có link.
 */
export function systemJumpSeq(m: Pick<ChatMessage, 'kind' | 'system'>): number | null {
	if (m.kind !== 'SYSTEM' || !m.system) return null;
	if (m.system.event !== 'MESSAGE_PINNED' && m.system.event !== 'MESSAGE_UNPINNED') return null;
	const seq = m.system.messageSeq;
	return typeof seq === 'number' && Number.isInteger(seq) && seq > 0 ? seq : null;
}

// ─── Danh sách cuộc ─────────────────────────────────────────────────────────

/** Thời điểm để xếp: tin cuối; dòng tạm chưa có tin (vừa mở trò chuyện riêng) đứng đầu nhóm của nó. */
function sortKey(c: ChatConversationItem): number {
	return c.lastMessage ? new Date(c.lastMessage.createdAt).getTime() : Number.MAX_SAFE_INTEGER;
}

/**
 * Xếp như máy chủ (bridge mục 2.1): cuộc đã ghim lên đầu, rồi tin mới nhất trước. Trong nhóm cuộc ghim cũng xếp theo tin
 * mới nhất, nên có tin mới ở cuộc khác thì cuộc ghim vẫn đứng đầu.
 */
export function sortConversations(list: ChatConversationItem[]): ChatConversationItem[] {
	return [...list].sort(
		(a, b) => Number(!!b.pinnedAt) - Number(!!a.pinnedAt) || sortKey(b) - sortKey(a) || b.id - a.id,
	);
}

/** Đang tắt thông báo (`mutedUntil` còn ở tương lai). */
export function isMuted(c: Pick<ChatConversationItem, 'mutedUntil'>, now: Date = new Date()): boolean {
	return !!c.mutedUntil && new Date(c.mutedUntil).getTime() > now.getTime();
}

/** Máy chủ ghi "đến khi bật lại" là năm 9999. */
function mutedForever(mutedUntil: string): boolean {
	return new Date(mutedUntil).getUTCFullYear() >= 9999;
}

/** Dòng nhỏ trong khung thông tin: "Đã tắt thông báo đến khi bật lại", "Đã tắt thông báo tới 15:30", "… tới 15:30 ngày 25/12". */
export function muteStatusLabel(mutedUntil: string | null, now: Date = new Date()): string {
	if (!mutedUntil || !isMuted({ mutedUntil }, now)) return '';
	if (mutedForever(mutedUntil)) return 'Đã tắt thông báo đến khi bật lại';
	const days = vnCalendarDaysBetween(now.toISOString(), mutedUntil);
	const clock = formatChatClock(mutedUntil);
	return days <= 0 ? `Đã tắt thông báo tới ${clock}` : `Đã tắt thông báo tới ${clock} ngày ${VN_DAY_MONTH.format(new Date(mutedUntil))}`;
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
 * Tin của người khác ở cuộc đang không mở có cộng vào tổng trên biểu tượng không: cuộc đang tắt thông báo chỉ cộng tin
 * nhắc tên mình (bridge mục 2.6, 3).
 */
export function countsTowardBadge(
	c: Pick<ChatConversationItem, 'mutedUntil'>,
	m: Pick<ChatMessage, 'mentionIds'>,
	myId: number | null,
	now: Date = new Date(),
): boolean {
	if (!isMuted(c, now)) return true;
	return myId != null && m.mentionIds.includes(myId);
}

/**
 * Tin mới qua socket `message.created`: cập nhật tin cuối, đưa cuộc lên đầu (sau cuộc ghim). Tin của người khác ở cuộc
 * đang không mở thì chưa đọc của dòng + 1; tổng trên biểu tượng + 1 trừ khi cuộc đang tắt thông báo mà tin không nhắc
 * mình. Tin nhắc mình thì dòng có dấu `@`. Cùng tin đến hai lần (socket và đồng bộ khi nối lại) thì lần sau không cộng
 * nữa nhờ so `seq`.
 */
export function applyIncomingMessage(
	list: ChatConversationItem[],
	event: ChatMessageCreatedEvent,
	ctx: { myId: number | null; openId: number | null; now?: Date },
): IncomingMessageResult {
	const idx = list.findIndex(c => c.id === event.conversationId);
	if (idx < 0) return { list, missing: true, unreadDelta: 0 };
	const c = list[idx] as ChatConversationItem;
	const m = event.message;
	if (c.lastMessage && c.lastMessage.seq >= m.seq) return { list, missing: false, unreadDelta: 0 };

	const mine = ctx.myId != null && m.sender?.id === ctx.myId;
	const counts = !mine && m.kind !== 'SYSTEM' && ctx.openId !== c.id;
	const mentioned = counts && ctx.myId != null && (m.mentionIds ?? []).includes(ctx.myId);
	const next: ChatConversationItem = {
		...c,
		lastSeq: Math.max(c.lastSeq, m.seq),
		lastReadSeq: mine ? Math.max(c.lastReadSeq, m.seq) : c.lastReadSeq,
		unreadCount: counts ? Math.min(c.unreadCount + 1, 100) : c.unreadCount,
		mentionedMe: c.mentionedMe || mentioned,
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
	const badge = counts && countsTowardBadge(c, { mentionIds: m.mentionIds ?? [] }, ctx.myId, ctx.now);
	return { list: sortConversations([next, ...rest]), missing: false, unreadDelta: badge ? 1 : 0 };
}

/** Socket `message.updated`: tin đó là tin cuối của cuộc thì đổi dòng tin cuối (sửa, thu hồi). */
export function applyUpdatedMessage(list: ChatConversationItem[], event: ChatMessageCreatedEvent): ChatConversationItem[] {
	const m = event.message;
	return list.map(c =>
		c.id === event.conversationId && c.lastMessage?.id === m.id
			? { ...c, lastMessage: { ...c.lastMessage, preview: m.preview, kind: m.kind } }
			: c,
	);
}

/** Cài đặt riêng vừa đổi (`PATCH /settings`): thay hai trường rồi xếp lại, vì ghim làm đổi chỗ. */
export function applyConversationSettings(
	list: ChatConversationItem[],
	id: number,
	settings: { mutedUntil: string | null; pinnedAt: string | null },
): ChatConversationItem[] {
	return sortConversations(list.map(c => (c.id === id ? { ...c, ...settings } : c)));
}

/** Đã đọc cuộc `id` tới `seq`: số chưa đọc của dòng về 0 khi đã đọc hết, dấu `@` cũng tắt. */
export function markConversationRead(list: ChatConversationItem[], id: number, seq: number): ChatConversationItem[] {
	return list.map(c => {
		if (c.id !== id) return c;
		const all = seq >= c.lastSeq;
		return {
			...c,
			lastReadSeq: Math.max(c.lastReadSeq, seq),
			unreadCount: all ? 0 : c.unreadCount,
			mentionedMe: all ? false : c.mentionedMe,
		};
	});
}

// ─── Tin ghim (lô 1B) ────────────────────────────────────────────────────────

/** Một tin vừa đổi (`message.updated`, kết quả của ghim, thu hồi): cập nhật danh sách tin ghim, ghim mới nhất trước. */
export function applyPinChange(pins: ChatMessage[], m: ChatMessage): ChatMessage[] {
	const rest = pins.filter(p => p.id !== m.id);
	if (!m.pinnedAt || m.recalled || m.erased) return rest;
	return [m, ...rest].sort((a, b) => new Date(b.pinnedAt ?? 0).getTime() - new Date(a.pinnedAt ?? 0).getTime());
}

/** Tin gốc vừa sửa hay thu hồi: khung trích của các tin trả lời nó đổi theo ("Tin nhắn không còn" khi đã thu hồi). */
export function applyQuotedChange(list: ChatMessageView[], m: ChatMessage): ChatMessageView[] {
	if (!list.some(x => x.replyTo?.id === m.id)) return list;
	const gone = m.recalled || m.erased;
	return list.map(x => {
		if (x.replyTo?.id !== m.id) return x;
		// Mình không được xem tin gốc (vào nhóm sau) thì giữ nguyên "Tin nhắn không còn".
		if (x.replyTo.unavailable) return x;
		return {
			...x,
			replyTo: gone
				? { ...x.replyTo, senderName: null, preview: null, unavailable: true }
				: { ...x.replyTo, preview: m.preview.slice(0, 80) },
		};
	});
}

// ─── Cảm xúc (lô 1B) ─────────────────────────────────────────────────────────

/** Thứ tự 5 khoá như bảng tin. */
export const CHAT_REACTION_KEYS: ChatReactionKey[] = ['heart', 'thumbsup', 'haha', 'sad', 'wow'];

/** Cảm xúc mình đã thả ở tin này, `null` khi chưa thả. */
export function myReaction(reactions: ChatReaction[] | undefined, myId: number | null): ChatReactionKey | null {
	if (myId == null) return null;
	return reactions?.find(r => r.employeeIds.includes(myId))?.key ?? null;
}

export interface ChatReactionChip {
	key: ChatReactionKey;
	count: number;
	mine: boolean;
	employeeIds: number[];
}

/** Hàng cảm xúc dưới bong bóng: bỏ khoá không còn ai, xếp theo thứ tự của bảng tin, đánh dấu khoá của mình để tô. */
export function reactionChips(reactions: ChatReaction[] | undefined, myId: number | null): ChatReactionChip[] {
	return CHAT_REACTION_KEYS.flatMap(key => {
		const r = reactions?.find(x => x.key === key);
		if (!r || !r.employeeIds.length) return [];
		return [{ key, count: r.employeeIds.length, mine: myId != null && r.employeeIds.includes(myId), employeeIds: r.employeeIds }];
	});
}

/**
 * Đổi cảm xúc của mình tại máy trước khi máy chủ trả (hiện ngay): bỏ id mình khỏi mọi khoá, rồi thêm vào khoá mới (cuối
 * danh sách, đúng thứ tự thả). `key` null là gỡ.
 */
export function applyMyReaction(
	reactions: ChatReaction[] | undefined,
	myId: number,
	key: ChatReactionKey | null,
): ChatReaction[] {
	const out: ChatReaction[] = [];
	for (const r of reactions ?? []) {
		const ids = r.employeeIds.filter(id => id !== myId);
		if (r.key === key) ids.push(myId);
		if (ids.length) out.push({ key: r.key, count: ids.length, employeeIds: ids });
	}
	if (key && !out.some(r => r.key === key)) out.push({ key, count: 1, employeeIds: [myId] });
	return out;
}

// ─── Ảnh, file (lô 1B) ───────────────────────────────────────────────────────

/**
 * Giới hạn từ 25/12/2026 (bridge mục 2.8, `20-chat.md` mục 25): mỗi ảnh tối đa 5 MB, file khác tối đa 20 MB; mỗi tin tối đa
 * 15 tệp tính cả ảnh lẫn file, trong đó file không phải ảnh tối đa 10. Ảnh JPG, PNG quá 5 MB thì web tự thu nhỏ trước khi tải
 * lên (`preparePhoto`), GIF, WebP thì không.
 */
export const CHAT_FILE_MAX_BYTES = 20 * 1024 * 1024;
export const CHAT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const CHAT_ATTACHMENTS_PER_MESSAGE = 15;
export const CHAT_NON_IMAGE_FILES_PER_MESSAGE = 10;
/** Câu của máy chủ khi tin quá số tệp (`CHAT_ATTACHMENT_INVALID`), web dùng lại để hai bên nói giống nhau. */
export const CHAT_ATTACHMENT_LIMIT_TEXT = 'Mỗi tin gửi tối đa 15 ảnh và file, trong đó tối đa 10 file';
/** Máy chủ nhận diện theo nội dung file; danh sách này chỉ để lọc sẵn trong hộp chọn file và báo sớm. */
export const CHAT_FILE_ACCEPT = '.pdf,.jpg,.jpeg,.png,.gif,.webp,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip';
const ACCEPT_EXTS = CHAT_FILE_ACCEPT.split(',');
/** Nút "Gửi ảnh" ở thanh công cụ ô soạn (mục 23, chỗ chốt 50): hộp chọn file chỉ cho chọn ảnh. */
export const CHAT_IMAGE_ACCEPT = '.jpg,.jpeg,.png,.gif,.webp';
const IMAGE_EXTS = CHAT_IMAGE_ACCEPT.split(',');
/** Ảnh nhóm: JPG hoặc PNG tối đa 2 MB (bridge mục 2.10). */
export const CHAT_GROUP_AVATAR_ACCEPT = '.jpg,.jpeg,.png';
export const CHAT_GROUP_AVATAR_MAX_BYTES = 2 * 1024 * 1024;

/** "81 KB", "1,2 MB". */
export function formatChatFileSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${(bytes / 1024 / 1024).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB`;
}

type ChatPickedFile = { name: string; size: number; type?: string };

/**
 * Ảnh theo đuôi hay kiểu MIME. Máy chủ nhận diện ảnh theo nội dung (kể cả ảnh chọn bằng nút Đính kèm file); ở máy chỉ đoán
 * để áp trần 5 MB, tự thu nhỏ và đếm "tối đa 10 file" cho đúng.
 */
export function isChatImageFile(file: { name: string; type?: string }): boolean {
	const name = file.name.toLowerCase();
	return IMAGE_EXTS.some(ext => name.endsWith(ext)) || !!file.type?.startsWith('image/');
}

/** Ảnh JPG, PNG: thu nhỏ được bằng canvas (`preparePhoto`). GIF, WebP thì không (mất ảnh động, nền trong suốt). */
export function isChatShrinkableImage(file: { name: string; type?: string }): boolean {
	const kind = photoKind({ name: file.name, type: file.type ?? '' });
	return kind === 'jpeg' || kind === 'png';
}

/** Ảnh JPG, PNG quá 5 MB: web thu nhỏ trước khi tải lên; ảnh trong mức giữ nguyên. */
export function chatImageNeedsShrink(file: ChatPickedFile): boolean {
	return file.size > CHAT_IMAGE_MAX_BYTES && isChatShrinkableImage(file);
}

/**
 * Kiểm một file ngay trước khi tải lên (ảnh JPG, PNG lớn thì kiểm bản đã thu nhỏ): đuôi không gửi được (video, chương
 * trình…), ảnh quá 5 MB, file khác quá 20 MB. Câu lỗi nêu tên file. File đổi đuôi (`.exe` thành `.pdf`) lọt qua đây nhưng
 * máy chủ kiểm theo nội dung và trả `CHAT_ATTACHMENT_INVALID`.
 */
export function checkChatFile(file: ChatPickedFile): string | null {
	const name = file.name.toLowerCase();
	if (!ACCEPT_EXTS.some(ext => name.endsWith(ext))) {
		return `"${file.name}" không gửi được. Chỉ gửi được ảnh, PDF, Word, Excel, PowerPoint và ZIP.`;
	}
	if (isChatImageFile(file)) {
		if (file.size <= CHAT_IMAGE_MAX_BYTES) return null;
		const tail = isChatShrinkableImage(file)
			? ' Ảnh đã thu nhỏ mà vẫn quá nặng, bạn chọn ảnh khác.'
			: ' Web chỉ tự thu nhỏ được ảnh JPG, PNG, bạn chọn ảnh nhỏ hơn.';
		return `"${file.name}" nặng ${formatChatFileSize(file.size)}, vượt mức 5 MB mỗi ảnh.${tail}`;
	}
	if (file.size > CHAT_FILE_MAX_BYTES) {
		return `"${file.name}" nặng ${formatChatFileSize(file.size)}, vượt mức 20 MB mỗi file.`;
	}
	return null;
}

/**
 * File chọn từ nút "Gửi ảnh": hộp chọn file đã lọc sẵn ảnh, nhưng người dùng vẫn chuyển được sang "Mọi file". File không
 * phải ảnh thì báo để dùng nút "Đính kèm file"; ảnh thì kiểm tiếp như mọi file.
 */
export function checkChatImage(file: ChatPickedFile): string | null {
	if (!isChatImageFile(file)) return `"${file.name}" không phải ảnh. Bạn gửi file bằng nút Đính kèm file.`;
	return checkChatFile(file);
}

/**
 * Kiểm lúc vừa chọn (ô soạn báo lỗi ngay ở dòng file đó): như `checkChatImage` (nút "Gửi ảnh") hay `checkChatFile`, riêng
 * ảnh JPG, PNG quá 5 MB thì chưa báo vì web sẽ thu nhỏ; bản đã thu nhỏ được kiểm lại bằng `checkChatFile` trước khi tải lên.
 */
export function checkChatPick(file: ChatPickedFile, opts: { imagesOnly?: boolean } = {}): string | null {
	const probe = chatImageNeedsShrink(file) ? { ...file, size: CHAT_IMAGE_MAX_BYTES } : file;
	return opts.imagesOnly ? checkChatImage(probe) : checkChatFile(probe);
}

/**
 * Chọn những tệp vừa chọn được vào hàng chờ, giữ đúng thứ tự: tổng (cả tệp đang chờ) tối đa 15; file không phải ảnh tối đa
 * 10, file thứ 11 bị bỏ nhưng ảnh phía sau vẫn vào tới tổng 15. `existing` là tệp đang chờ gửi (không tính tệp lỗi). Có tệp
 * bị bỏ thì kèm câu báo.
 */
export function planChatAttachments(
	existing: { isImage: boolean }[],
	incoming: { isImage: boolean }[],
): { accept: boolean[]; notice: string | null } {
	let total = existing.length;
	let files = existing.filter(f => !f.isImage).length;
	let overTotal = 0;
	let overFiles = 0;
	const accept = incoming.map(f => {
		if (total >= CHAT_ATTACHMENTS_PER_MESSAGE) {
			overTotal += 1;
			return false;
		}
		if (!f.isImage && files >= CHAT_NON_IMAGE_FILES_PER_MESSAGE) {
			overFiles += 1;
			return false;
		}
		total += 1;
		if (!f.isImage) files += 1;
		return true;
	});
	const skipped = overTotal + overFiles;
	if (!skipped) return { accept, notice: null };
	const what = overTotal ? `${skipped} tệp` : `${skipped} file`;
	return { accept, notice: `${CHAT_ATTACHMENT_LIMIT_TEXT}. ${what} chưa được thêm, bạn gửi tin này rồi chọn tiếp.` };
}

/**
 * Câu lỗi khi tải lên một file bị máy chủ từ chối. Quá cỡ (413 `FILE_TOO_LARGE`) thì dựng theo `details.maxBytes` (5 MB là
 * trần của ảnh, 20 MB của file khác) và nêu tên file, vì câu chung của trần 20 MB không có tên; lỗi khác giữ câu máy chủ.
 */
export function chatUploadErrorText(err: unknown, fileName: string): string {
	const e = err as { message?: string; data?: { error?: { code?: string; details?: { maxBytes?: unknown } } } } | null;
	const maxBytes = e?.data?.error?.details?.maxBytes;
	if (e?.data?.error?.code === 'FILE_TOO_LARGE' && typeof maxBytes === 'number' && maxBytes > 0) {
		const unit = maxBytes <= CHAT_IMAGE_MAX_BYTES ? 'ảnh' : 'file';
		return `"${fileName}" vượt mức ${formatChatFileSize(maxBytes)} mỗi ${unit}. Bạn chọn ${unit} nhỏ hơn rồi thử lại.`;
	}
	return err instanceof Error && err.message ? err.message : `Chưa tải lên được "${fileName}".`;
}

/**
 * Kiểm ảnh nhóm ở máy trước khi gửi (`POST /conversations/:id/avatar`): chỉ JPG, PNG, tối đa 2 MB. Máy chủ vẫn kiểm theo
 * nội dung file.
 */
export function checkChatGroupAvatar(file: { name: string; size: number; type?: string }): string | null {
	const name = file.name.toLowerCase();
	const byName = CHAT_GROUP_AVATAR_ACCEPT.split(',').some(ext => name.endsWith(ext));
	const byType = file.type ? file.type === 'image/jpeg' || file.type === 'image/png' : true;
	if (!byName || !byType) return 'Ảnh nhóm chỉ nhận JPG hoặc PNG.';
	if (file.size > CHAT_GROUP_AVATAR_MAX_BYTES) {
		return `Ảnh nhóm nặng ${formatChatFileSize(file.size)}, vượt mức 2 MB.`;
	}
	return null;
}

/**
 * Cỡ khung ảnh thu nhỏ trong bong bóng, giữ đúng tỉ lệ `width`×`height` để giữ chỗ trước khi ảnh tải xong (khung không
 * nhảy). Ảnh quá dài hay quá dẹt thì kẹp lại trong khoảng `min`..`max`; chưa biết cỡ thì khung vuông.
 */
export function thumbnailBox(
	width: number | null,
	height: number | null,
	opts: { max: number; min?: number },
): { width: number; height: number } {
	const max = opts.max;
	const min = opts.min ?? Math.round(max / 3);
	if (!width || !height || width <= 0 || height <= 0) return { width: max, height: max };
	const scale = Math.min(max / width, max / height, 1);
	let w = width * scale;
	let h = height * scale;
	if (w < min) {
		h = Math.min(max, h * (min / w));
		w = min;
	}
	if (h < min) {
		w = Math.min(max, w * (min / h));
		h = min;
	}
	return { width: Math.round(w), height: Math.round(h) };
}

/**
 * Lưới ảnh của một tin (chủ dự án yêu cầu 25/12/2026, như Zalo): 1 ảnh như cũ; 2 ảnh hai ô ngang; 3 ảnh một ô lớn bên trái và
 * hai ô nhỏ chồng nhau bên phải; từ 4 ảnh lưới 2×2, chỉ hiện 4 ảnh đầu, ô thứ tư phủ "+n" với n = tổng số ảnh − 4.
 */
export function chatImageGrid(count: number): { layout: 'single' | 'two' | 'three' | 'four'; shown: number; more: number } {
	if (count <= 1) return { layout: 'single', shown: Math.max(0, count), more: 0 };
	if (count === 2) return { layout: 'two', shown: 2, more: 0 };
	if (count === 3) return { layout: 'three', shown: 3, more: 0 };
	return { layout: 'four', shown: 4, more: count - 4 };
}

/** Nhóm ngày ở cột ảnh nhỏ của album: "Hôm nay", "Hôm qua", "22/12" trong năm nay, "22/12/2025" năm khác. Lịch Việt Nam. */
export function formatAlbumDay(at: string, now: Date = new Date()): string {
	const days = vnCalendarDaysBetween(at, now);
	if (days <= 0) return 'Hôm nay';
	if (days === 1) return 'Hôm qua';
	const sameYear = VN_YEAR.format(new Date(at)) === VN_YEAR.format(now);
	return sameYear ? VN_DAY_MONTH.format(new Date(at)) : formatVnDate(at);
}

/**
 * Gộp ảnh vào album: bỏ trùng theo `id`, xếp từ cũ tới mới theo tin (`seq`) rồi theo thứ tự ảnh trong tin (`id`). Máy chủ trả
 * mới trước theo trang (`GET /conversations/:id/attachments?kind=IMAGE`), album thì đi từ cũ tới mới như dòng tin.
 */
export function mergeGalleryItems<T extends { id: number; seq: number }>(list: T[], incoming: T[]): T[] {
	const byId = new Map<number, T>();
	for (const x of list) byId.set(x.id, x);
	for (const x of incoming) byId.set(x.id, { ...byId.get(x.id), ...x });
	return [...byId.values()].sort((a, b) => a.seq - b.seq || a.id - b.id);
}

/** Dòng tin cuối của tin tạm chỉ có file, như máy chủ dựng: "[Hình ảnh]", "[3 hình ảnh]", "[Tệp] bao-gia.pdf". */
export function attachmentsPreview(attachments: Pick<ChatAttachment, 'kind' | 'fileName'>[]): string {
	if (!attachments.length) return '';
	const images = attachments.filter(a => a.kind === 'IMAGE');
	if (images.length === attachments.length) return images.length === 1 ? '[Hình ảnh]' : `[${images.length} hình ảnh]`;
	const file = attachments.find(a => a.kind === 'FILE');
	return attachments.length === 1 && file ? `[Tệp] ${file.fileName}` : `[${attachments.length} tệp]`;
}

// ─── Đã xem (F-13) ──────────────────────────────────────────────────────────

/** Nhóm tới chừng này người thì hiện ảnh nhỏ người đã xem; lớn hơn chỉ hiện số. */
export const CHAT_SEEN_AVATAR_MAX = 20;

export type ChatSeenInfo =
	| { kind: 'direct' }
	| { kind: 'avatars'; people: ChatPerson[] }
	| { kind: 'count'; count: number };

/**
 * "Đã xem" dưới tin cuối của mình (tin `seq`). Trò chuyện riêng: người kia đã đọc tới đó. Nhóm tới 20 người: ảnh nhỏ những
 * người đã đọc tới đó. Nhóm lớn hơn: "Đã xem: n". Chưa ai xem thì `null`.
 */
export function seenInfo(
	detail: Pick<ChatConversationDetail, 'type' | 'members'> | null,
	seq: number,
	myId: number | null,
): ChatSeenInfo | null {
	if (!detail) return null;
	const readers = detail.members.filter(m => m.employee.id !== myId && m.lastReadSeq >= seq);
	if (!readers.length) return null;
	if (detail.type === 'DIRECT') return { kind: 'direct' };
	if (detail.members.length <= CHAT_SEEN_AVATAR_MAX) return { kind: 'avatars', people: readers.map(r => r.employee) };
	return { kind: 'count', count: readers.length };
}
