import type { ChatConversationItem } from '~/types/chat.types';
import type { EmployeeSummary } from '~/types/employee.types';
import { chatShortName } from '~/utils/chat.utils';
import { matchesSearch, removeDiacritics } from '~/utils/text-search';

/**
 * Danh bạ của Nhắn tin (`docs/backend/bridges/chat.md` mục 1, 2.2; thiết kế `20-chat.md` mục 22, chỗ chốt 42): mục "Đồng
 * nghiệp" dưới danh sách cuộc ở màn Nhắn tin và trong khung nhắn nhanh ở thanh trên cùng. Công ty khoảng 50 người nên
 * danh bạ tải một lần (`useDirectoryStore`), còn lọc, bỏ dấu, chia phòng và xếp làm tại máy bằng các hàm thuần ở đây.
 *
 * Từ 25/12/2026 (mục 23.3) thêm các hàm của bộ chọn người `ChatMemberPicker` (tạo nhóm, thêm thành viên): lọc theo phòng
 * và theo tên hoặc mã, chia theo chữ cái đầu của tên gọi, mục "Trò chuyện gần đây". Test ở `tests/chat-zalo-polish.test.ts`.
 */

/** Tên nhóm cuối cho người chưa được xếp phòng nào. */
export const CHAT_NO_DEPARTMENT = 'Chưa có phòng ban';

/** Một dòng trong danh bạ: ảnh, tên, và dòng phụ là chức vụ (không có chức vụ thì mã nhân viên). */
export interface ChatDirectoryPerson {
	id: number;
	fullName: string;
	avatarUrl: string | null;
	hint: string;
}

/** Một phòng ban trong danh bạ. `key` dùng cho `v-for`; người chưa có phòng có `departmentId` null. */
export interface ChatPeopleGroup {
	key: string;
	departmentId: number | null;
	label: string;
	people: ChatDirectoryPerson[];
}

type DirectoryEmployee = Pick<EmployeeSummary, 'id' | 'fullName' | 'employeeCode' | 'status' | 'department' | 'position'> & {
	avatarUrl?: string | null;
};

/** Dòng phụ của một người: chức vụ, không có thì mã nhân viên. */
export function chatPersonHint(e: Pick<DirectoryEmployee, 'position' | 'employeeCode'>): string {
	const position = e.position?.name?.trim();
	return position || e.employeeCode;
}

const collator = new Intl.Collator('vi');

/**
 * Xếp người theo tên gọi (chữ cuối của họ tên) rồi tới cả họ tên, theo thứ tự chữ tiếng Việt: người Việt tìm và gọi nhau
 * theo tên, nên "Nguyễn Hữu Bình" đứng trước "Lê Thu Hoa".
 */
export function compareChatPeople(a: Pick<ChatDirectoryPerson, 'fullName'>, b: Pick<ChatDirectoryPerson, 'fullName'>): number {
	return collator.compare(chatShortName(a.fullName), chatShortName(b.fullName)) || collator.compare(a.fullName, b.fullName);
}

/** Id người kia của mọi trò chuyện riêng đang có trong danh sách cuộc: những người này không lặp lại ở danh bạ. */
export function directPartnerIds(conversations: Pick<ChatConversationItem, 'type' | 'other'>[]): Set<number> {
	const ids = new Set<number>();
	for (const c of conversations) if (c.type === 'DIRECT' && c.other) ids.add(c.other.id);
	return ids;
}

/**
 * Dựng danh bạ chia phòng ban.
 *
 * - Bỏ chính mình, người đã nghỉ, và người trong `excludeIds` (đã có trò chuyện riêng ở danh sách cuộc).
 * - `search` lọc theo họ tên, không phân biệt dấu và hoa thường ("binh" ra "Nguyễn Hữu Bình").
 * - Phòng xếp theo tên tiếng Việt, người chưa có phòng ở nhóm cuối "Chưa có phòng ban"; phòng không còn ai thì bỏ.
 */
export function chatPeopleGroups(
	employees: DirectoryEmployee[],
	opts: { myId: number | null; excludeIds?: Set<number>; search?: string },
): ChatPeopleGroup[] {
	const search = opts.search ?? '';
	const groups = new Map<string, ChatPeopleGroup>();
	for (const e of employees) {
		if (e.id === opts.myId || e.status === 'INACTIVE' || opts.excludeIds?.has(e.id)) continue;
		if (!matchesSearch(e.fullName, search)) continue;
		const dept = e.department;
		const key = dept ? `d-${dept.id}` : 'none';
		let group = groups.get(key);
		if (!group) {
			group = { key, departmentId: dept?.id ?? null, label: dept?.name?.trim() || CHAT_NO_DEPARTMENT, people: [] };
			groups.set(key, group);
		}
		group.people.push({ id: e.id, fullName: e.fullName, avatarUrl: e.avatarUrl ?? null, hint: chatPersonHint(e) });
	}
	const list = [...groups.values()];
	for (const g of list) g.people.sort(compareChatPeople);
	return list.sort((a, b) => {
		if (a.departmentId === null) return b.departmentId === null ? 0 : 1;
		if (b.departmentId === null) return -1;
		return collator.compare(a.label, b.label);
	});
}

/** Tổng số người trong các nhóm (để biết danh bạ có rỗng không). */
export function chatPeopleCount(groups: ChatPeopleGroup[]): number {
	return groups.reduce((n, g) => n + g.people.length, 0);
}

// ─── Mục "Đồng nghiệp" đóng, mở ở màn Nhắn tin (chủ dự án yêu cầu 25/12/2026) ──

/** Khoá `localStorage` nhớ mục "Đồng nghiệp" đang mở hay đóng: `chat-people-open:<mã công ty>:<id người dùng>`. */
export function chatPeopleOpenKey(company: string | null | undefined, userId: number | null | undefined): string {
	return `chat-people-open:${company ?? ''}:${userId ?? 0}`;
}

type FlagStore = Pick<Storage, 'getItem' | 'setItem'>;

/** Lựa chọn đã nhớ (`'1'` mở, `'0'` đóng); chưa có, hỏng hay bộ nhớ bị chặn thì `null`. */
export function readChatPeopleOpen(store: FlagStore | null | undefined, key: string): boolean | null {
	try {
		const v = store?.getItem(key);
		return v === '1' ? true : v === '0' ? false : null;
	} catch {
		return null;
	}
}

/** Ghi lựa chọn vừa bấm; bộ nhớ bị chặn (chế độ riêng tư) thì thôi, vẫn đóng mở được trong lượt này. */
export function writeChatPeopleOpen(store: FlagStore | null | undefined, key: string, open: boolean): void {
	try {
		store?.setItem(key, open ? '1' : '0');
	} catch {
		// bộ nhớ bị chặn
	}
}

/**
 * Mục "Đồng nghiệp" có mở không. Đang gõ tìm thì luôn mở để hiện người khớp. Người dùng đã tự bấm đóng, mở thì theo lựa
 * chọn đã nhớ. Còn lại theo mặc định: chưa có cuộc nào thì mở, đã có ít nhất một cuộc thì đóng.
 */
export function chatPeopleOpen(opts: { search: string; remembered: boolean | null; hasConversations: boolean }): boolean {
	if (opts.search.trim()) return true;
	if (opts.remembered !== null) return opts.remembered;
	return !opts.hasConversations;
}

// ─── Bộ chọn người `ChatMemberPicker` (thiết kế `20-chat.md` mục 23.3) ──────

/** Một người trong bộ chọn người: dòng phụ "phòng · chức vụ", kèm mã và phòng để tìm, lọc. */
export interface ChatPickerPerson {
	id: number;
	fullName: string;
	employeeCode: string;
	avatarUrl: string | null;
	departmentId: number | null;
	departmentName: string | null;
	hint: string;
}

/** Một thẻ lọc phòng ban. `id` null là "Chưa có phòng ban". */
export interface ChatPickerDepartment {
	id: number | null;
	label: string;
	count: number;
}

/** Thẻ lọc đang chọn: `'all'` là "Tất cả", `null` là "Chưa có phòng ban", còn lại là id phòng. */
export type ChatPickerDepartmentFilter = 'all' | number | null;

/** Một chữ cái đầu và những người có tên gọi bắt đầu bằng chữ đó. */
export interface ChatLetterGroup {
	letter: string;
	people: ChatPickerPerson[];
}

/** Tên gọi không bắt đầu bằng chữ cái (số, ký hiệu) thì xếp chung ở nhóm cuối này. */
export const CHAT_LETTER_OTHER = '#';
/** Mục "Trò chuyện gần đây" có tối đa chừng này người. */
export const CHAT_RECENT_PEOPLE = 5;

/** Dòng phụ trong bộ chọn: "Phòng Dự án · Trưởng phòng"; thiếu phần nào bỏ phần đó, thiếu cả hai thì mã nhân viên. */
export function chatPickerHint(e: Pick<DirectoryEmployee, 'department' | 'position' | 'employeeCode'>): string {
	const parts = [e.department?.name?.trim(), e.position?.name?.trim()].filter((p): p is string => !!p);
	return parts.length ? parts.join(' · ') : e.employeeCode;
}

/** Người chọn được: bỏ chính mình và người đã nghỉ (như danh bạ), xếp theo tên gọi tiếng Việt. */
export function chatPickerPeople(employees: DirectoryEmployee[], opts: { myId: number | null }): ChatPickerPerson[] {
	return employees
		.filter(e => e.id !== opts.myId && e.status !== 'INACTIVE')
		.map(e => ({
			id: e.id,
			fullName: e.fullName,
			employeeCode: e.employeeCode,
			avatarUrl: e.avatarUrl ?? null,
			departmentId: e.department?.id ?? null,
			departmentName: e.department?.name?.trim() || null,
			hint: chatPickerHint(e),
		}))
		.sort(compareChatPeople);
}

/**
 * Thẻ lọc phòng ban: chỉ phòng đang có người chọn được, xếp theo tên tiếng Việt; người chưa có phòng thành thẻ cuối
 * "Chưa có phòng ban".
 */
export function chatPickerDepartments(people: ChatPickerPerson[]): ChatPickerDepartment[] {
	const map = new Map<number | null, ChatPickerDepartment>();
	for (const p of people) {
		const id = p.departmentId;
		const entry = map.get(id) ?? { id, label: id === null ? CHAT_NO_DEPARTMENT : (p.departmentName ?? CHAT_NO_DEPARTMENT), count: 0 };
		entry.count += 1;
		map.set(id, entry);
	}
	return [...map.values()].sort((a, b) => {
		if (a.id === null) return b.id === null ? 0 : 1;
		if (b.id === null) return -1;
		return collator.compare(a.label, b.label);
	});
}

/** Lọc theo thẻ phòng ban và chữ tìm (họ tên hoặc mã nhân viên, không phân biệt dấu, hoa thường). Giữ nguyên thứ tự. */
export function filterChatPickerPeople(
	people: ChatPickerPerson[],
	opts: { search?: string; department?: ChatPickerDepartmentFilter },
): ChatPickerPerson[] {
	const search = opts.search ?? '';
	// Không dùng `??`: `null` là thẻ "Chưa có phòng ban", không phải "Tất cả".
	const department = opts.department === undefined ? 'all' : opts.department;
	return people.filter(p => {
		if (department !== 'all' && p.departmentId !== department) return false;
		return matchesSearch(p.fullName, search) || matchesSearch(p.employeeCode, search);
	});
}

/**
 * Chữ cái đầu của tên gọi để chia mục: bỏ dấu thanh và dấu mũ ("Ân" về A, "Ơn" về O), riêng Đ là chữ riêng đứng sau D
 * như bảng chữ cái tiếng Việt. Không phải chữ cái thì về nhóm "#".
 */
export function chatPersonLetter(fullName: string): string {
	const first = Array.from(chatShortName(fullName))[0] ?? '';
	if (first === 'Đ' || first === 'đ') return 'Đ';
	const base = removeDiacritics(first).toUpperCase();
	return /^[A-Z]$/.test(base) ? base : CHAT_LETTER_OTHER;
}

/** Chia người theo chữ cái đầu của tên gọi, chữ xếp theo thứ tự tiếng Việt (A, B, C, D, Đ, E…), nhóm "#" ở cuối. */
export function chatLetterGroups(people: ChatPickerPerson[]): ChatLetterGroup[] {
	const map = new Map<string, ChatPickerPerson[]>();
	for (const p of people) {
		const letter = chatPersonLetter(p.fullName);
		const list = map.get(letter) ?? [];
		list.push(p);
		map.set(letter, list);
	}
	return [...map.entries()]
		.map(([letter, list]) => ({ letter, people: [...list].sort(compareChatPeople) }))
		.sort((a, b) => {
			if (a.letter === CHAT_LETTER_OTHER) return b.letter === CHAT_LETTER_OTHER ? 0 : 1;
			if (b.letter === CHAT_LETTER_OTHER) return -1;
			return collator.compare(a.letter, b.letter);
		});
}

/**
 * Mục "Trò chuyện gần đây": người kia của các trò chuyện riêng có tin mới nhất trước (không tính cuộc ghim lên đầu), tối
 * đa `limit` người. Chỉ lấy người còn chọn được (có trong `people`), nên người đã nghỉ bị bỏ và chỗ trống được bù bằng
 * cuộc kế tiếp.
 */
export function chatRecentPeople(
	conversations: Pick<ChatConversationItem, 'type' | 'other' | 'lastMessage'>[],
	people: ChatPickerPerson[],
	limit: number = CHAT_RECENT_PEOPLE,
): ChatPickerPerson[] {
	const byId = new Map(people.map(p => [p.id, p]));
	const direct = conversations
		.filter(c => c.type === 'DIRECT' && c.other && c.lastMessage)
		.sort((a, b) => new Date(b.lastMessage?.createdAt ?? 0).getTime() - new Date(a.lastMessage?.createdAt ?? 0).getTime());
	const out: ChatPickerPerson[] = [];
	for (const c of direct) {
		const person = c.other ? byId.get(c.other.id) : undefined;
		if (!person || out.some(p => p.id === person.id)) continue;
		out.push(person);
		if (out.length >= limit) break;
	}
	return out;
}
