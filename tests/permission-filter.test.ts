/**
 * ============================================================
 * Test suite: lọc nhóm quyền ở màn Phân quyền (`app/utils/permission-filter.ts`)
 * ============================================================
 *
 * Vì sao cần: thẻ Quyền có hàng chục nhóm, người quản trị gõ tên quyền hoặc tên nhóm để tìm. Gõ
 * tên nhóm mà chỉ còn vài quyền thì họ tưởng nhóm thiếu quyền; gõ không dấu mà không ra thì họ
 * tưởng ô tìm hỏng. Nút "Chọn tất cả" chạy trên nhóm đã lọc, nên nhóm trả về phải chỉ chứa đúng
 * các quyền đang hiện.
 *
 * Ký hiệu: [EDGE] trường hợp biên
 * ============================================================
 */

import { describe, expect, it } from 'vitest';
import type { PermissionGroupDto } from '~/types/role.types';
import { filterPermissionGroups } from '~/utils/permission-filter';

const GROUPS: PermissionGroupDto[] = [
	{
		group: 'BHXH',
		permissions: [
			{ id: 1, code: 'insurance:read', name: 'Xem bảo hiểm xã hội' },
			{ id: 2, code: 'insurance:manage', name: 'Quản lý bảo hiểm xã hội' },
		],
	},
	{
		group: 'Bù công',
		permissions: [
			{ id: 3, code: 'makeup:read', name: 'Xem đơn bù công' },
			{ id: 4, code: 'makeup:approve', name: 'Duyệt đơn bù công' },
		],
	},
	{
		group: 'Báo cáo',
		permissions: [
			{ id: 5, code: 'report:read', name: 'Xem báo cáo' },
			{ id: 6, code: 'report:export', name: 'Xuất báo cáo' },
		],
	},
];

describe('filterPermissionGroups', () => {
	it('[EDGE] chữ rỗng hoặc chỉ có khoảng trắng thì giữ nguyên danh sách', () => {
		expect(filterPermissionGroups(GROUPS, '')).toBe(GROUPS);
		expect(filterPermissionGroups(GROUPS, '   ')).toBe(GROUPS);
	});

	it('khớp tên nhóm thì giữ đủ mọi quyền của nhóm', () => {
		const result = filterPermissionGroups(GROUPS, 'bu cong');
		expect(result.map(g => g.group)).toEqual(['Bù công']);
		expect(result[0]?.permissions.map(p => p.id)).toEqual([3, 4]);
	});

	it('khớp tên quyền thì chỉ giữ quyền đó, nhóm không còn quyền nào thì bỏ', () => {
		const result = filterPermissionGroups(GROUPS, 'duyệt');
		expect(result).toEqual([{ group: 'Bù công', permissions: [GROUPS[1]!.permissions[1]] }]);
	});

	it('một từ khớp quyền ở nhiều nhóm thì giữ đúng thứ tự nhóm', () => {
		const result = filterPermissionGroups(GROUPS, 'XEM');
		expect(result.map(g => g.group)).toEqual(['BHXH', 'Bù công', 'Báo cáo']);
		expect(result.map(g => g.permissions.map(p => p.id))).toEqual([[1], [3], [5]]);
	});

	it('[EDGE] không khớp gì thì trả mảng rỗng và không sửa mảng gốc', () => {
		expect(filterPermissionGroups(GROUPS, 'tài sản')).toEqual([]);
		expect(GROUPS[2]!.permissions).toHaveLength(2);
	});
});
