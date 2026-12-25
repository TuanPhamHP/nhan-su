import type { ChatConversationItem } from '~/types/chat.types';
import type { EmployeeSummary } from '~/types/employee.types';
import { chatShortName } from '~/utils/chat.utils';
import { matchesSearch } from '~/utils/text-search';

/**
 * Danh bạ của Nhắn tin (`docs/backend/bridges/chat.md` mục 1, 2.2; thiết kế `20-chat.md` mục 22, chỗ chốt 42): mục "Đồng
 * nghiệp" dưới danh sách cuộc ở màn Nhắn tin và trong khung nhắn nhanh ở thanh trên cùng. Công ty khoảng 50 người nên
 * danh bạ tải một lần (`useDirectoryStore`), còn lọc, bỏ dấu, chia phòng và xếp làm tại máy bằng các hàm thuần ở đây.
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
