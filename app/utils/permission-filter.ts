/**
 * Lọc danh sách nhóm quyền theo chữ người quản trị gõ ở thẻ Quyền của màn Phân quyền.
 *
 * Màn đó có hàng chục nhóm, mỗi nhóm vài chục quyền, nên tìm bằng mắt rất lâu. Khi chữ gõ khớp
 * tên nhóm thì giữ cả nhóm, vì người gõ "bảo hiểm" muốn thấy mọi quyền của nhóm BHXH chứ không
 * chỉ quyền có chữ đó trong tên. Không khớp tên nhóm thì chỉ giữ các quyền có tên khớp, và nhóm
 * không còn quyền nào thì bỏ hẳn. So khớp bỏ dấu, bỏ hoa thường như mọi ô tìm khác.
 *
 * Đây là hàm thuần, không dùng gì của Vue, nên kiểm được bằng vitest.
 */
import type { PermissionGroupDto } from '~/types/role.types';
import { matchesSearch, searchKey } from '~/utils/text-search';

export function filterPermissionGroups(groups: PermissionGroupDto[], query: string): PermissionGroupDto[] {
	if (!searchKey(query)) return groups;
	const result: PermissionGroupDto[] = [];
	for (const group of groups) {
		if (matchesSearch(group.group, query)) {
			result.push(group);
			continue;
		}
		const permissions = group.permissions.filter(p => matchesSearch(p.name, query));
		if (permissions.length) result.push({ group: group.group, permissions });
	}
	return result;
}
