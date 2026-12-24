/**
 * Thanh lọc Công việc chọn nhiều và nhớ kiểu Danh sách/Bảng việc (bridge tasks mục 38, 23/12/2026).
 */
import { describe, expect, it } from 'vitest';
import {
	OPEN_STATUS_VALUES,
	codeListParam,
	dueListParam,
	filterButtonLabel,
	filterButtonTitle,
	idListParam,
	joinFilterValues,
	sameFilterValues,
	splitFilterValues,
	sprintFilterParams,
	toggleFilterValue,
} from '~/utils/task-filter-values';
import { isTaskWorkMode, pickInitialMode, readTaskWorkMode, taskWorkModeKey, writeTaskWorkMode } from '~/utils/task-work-mode';

describe('tách, ghép giá trị chọn nhiều', () => {
	it('tách: bỏ khoảng trắng, rỗng, trùng; giữ thứ tự', () => {
		expect(splitFilterValues('4, 7,,4')).toEqual(['4', '7']);
		expect(splitFilterValues('')).toEqual([]);
		expect(splitFilterValues(null)).toEqual([]);
		// Bộ lọc lưu kiểu cũ: một giá trị.
		expect(splitFilterValues('5')).toEqual(['5']);
	});
	it('ghép: bỏ trùng, rỗng', () => {
		expect(joinFilterValues(['4', '', '7', '4'])).toBe('4,7');
		expect(joinFilterValues([])).toBe('');
	});
	it('bấm một lựa chọn: thêm nếu chưa có, bỏ nếu đã có', () => {
		expect(toggleFilterValue('', '4')).toBe('4');
		expect(toggleFilterValue('4', '7')).toBe('4,7');
		expect(toggleFilterValue('4,7', '4')).toBe('7');
		expect(toggleFilterValue('7', '7')).toBe('');
	});
	it('so hai bộ không kể thứ tự', () => {
		expect(sameFilterValues(['IN_REVIEW', 'TODO', 'IN_PROGRESS'], OPEN_STATUS_VALUES)).toBe(true);
		expect(sameFilterValues(['TODO', 'IN_PROGRESS'], OPEN_STATUS_VALUES)).toBe(false);
	});
});

describe('tham số gửi API', () => {
	it('id: chỉ số dương, bỏ trùng; không còn id thì không gửi', () => {
		expect(idListParam('12,15,12')).toBe('12,15');
		expect(idListParam('4,a,0,-1, 7')).toBe('4,7');
		expect(idListParam('')).toBeUndefined();
		expect(idListParam('abc')).toBeUndefined();
	});
	it('id: tối đa 50 như máy chủ', () => {
		const many = Array.from({ length: 60 }, (_, i) => String(i + 1)).join(',');
		expect(idListParam(many)?.split(',')).toHaveLength(50);
	});
	it('mã trạng thái, ưu tiên: bỏ trùng, giữ nguyên chuỗi', () => {
		expect(codeListParam('TODO,IN_PROGRESS,TODO')).toBe('TODO,IN_PROGRESS');
		expect(codeListParam('')).toBeUndefined();
	});
	it('hạn: nhiều giá trị, bỏ giá trị lạ (máy chủ trả 400)', () => {
		expect(dueListParam('overdue,today')).toBe('overdue,today');
		expect(dueListParam('overdue,tomorrow,range')).toBe('overdue');
		expect(dueListParam('tomorrow')).toBeUndefined();
	});
	it('đợt: id vào sprintIds, "backlog" thành backlog=true', () => {
		expect(sprintFilterParams('5,backlog,7')).toEqual({ sprintIds: '5,7', backlog: true });
		expect(sprintFilterParams('backlog')).toEqual({ sprintIds: undefined, backlog: true });
		expect(sprintFilterParams('5')).toEqual({ sprintIds: '5', backlog: undefined });
		expect(sprintFilterParams('')).toEqual({ sprintIds: undefined, backlog: undefined });
	});
});

describe('chữ trên ô đóng', () => {
	const options = [
		{ value: '4', label: 'Tìm hiểu nghiệp vụ' },
		{ value: '7', label: 'Khách hàng' },
		{ value: '9', label: 'Nhập dữ liệu' },
	];
	it('không chọn: "Mọi …"; một: tên; nhiều: "Tên đầu +n"', () => {
		expect(filterButtonLabel('', options, 'Mọi giai đoạn')).toBe('Mọi giai đoạn');
		expect(filterButtonLabel('7', options, 'Mọi giai đoạn')).toBe('Khách hàng');
		expect(filterButtonLabel('7,4,9', options, 'Mọi giai đoạn')).toBe('Khách hàng +2');
	});
	it('khớp lối chọn nhanh thì ghi tên lối đó', () => {
		const statuses = [
			{ value: 'TODO', label: 'Nhóm Chưa làm' },
			{ value: 'IN_PROGRESS', label: 'Nhóm Đang làm' },
			{ value: 'IN_REVIEW', label: 'Nhóm Chờ nghiệm thu' },
			{ value: 'DONE', label: 'Nhóm Hoàn thành' },
		];
		const quick = [{ label: 'Chưa xong', values: OPEN_STATUS_VALUES }];
		expect(filterButtonLabel('TODO,IN_PROGRESS,IN_REVIEW', statuses, 'Mọi trạng thái', quick)).toBe('Chưa xong');
		expect(filterButtonLabel('TODO,DONE', statuses, 'Mọi trạng thái', quick)).toBe('Nhóm Chưa làm +1');
	});
	it('giá trị không có trong danh sách hiện nguyên; title liệt kê đủ', () => {
		expect(filterButtonLabel('99', options, 'Mọi giai đoạn')).toBe('99');
		expect(filterButtonTitle('4,7', options, 'Mọi giai đoạn')).toBe('Tìm hiểu nghiệp vụ, Khách hàng');
		expect(filterButtonTitle('', options, 'Mọi giai đoạn')).toBe('Mọi giai đoạn');
	});
});

describe('nhớ kiểu Danh sách/Bảng việc', () => {
	const memory = () => {
		const data = new Map<string, string>();
		return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
	};
	it('khoá theo công ty và người dùng', () => {
		expect(taskWorkModeKey('OGO', 7)).toBe('tasks-work-mode:OGO:7');
		expect(taskWorkModeKey(null, null)).toBe('tasks-work-mode::0');
	});
	it('ghi rồi đọc lại; giá trị lạ, bộ nhớ bị chặn thì không có', () => {
		const s = memory();
		expect(readTaskWorkMode(s, 'k')).toBeNull();
		writeTaskWorkMode(s, 'k', 'list');
		expect(readTaskWorkMode(s, 'k')).toBe('list');
		s.data.set('k', 'timeline');
		expect(readTaskWorkMode(s, 'k')).toBeNull();
		const blocked = {
			getItem: () => {
				throw new Error('chặn');
			},
			setItem: () => {
				throw new Error('chặn');
			},
		};
		expect(readTaskWorkMode(blocked, 'k')).toBeNull();
		expect(() => writeTaskWorkMode(blocked, 'k', 'board')).not.toThrow();
		expect(isTaskWorkMode('board')).toBe(true);
		expect(isTaskWorkMode('calendar')).toBe(false);
	});
	it('kiểu lúc mở màn: đường dẫn có mode thì theo đường dẫn; Tiến độ, Lịch giữ nguyên; còn lại theo kiểu nhớ', () => {
		expect(pickInitialMode('board', false, 'list')).toBe('list');
		expect(pickInitialMode('list', false, 'board')).toBe('board');
		expect(pickInitialMode('board', true, 'list')).toBe('board');
		expect(pickInitialMode('timeline', false, 'list')).toBe('timeline');
		expect(pickInitialMode('calendar', false, 'board')).toBe('calendar');
		expect(pickInitialMode('board', false, null)).toBe('board');
	});
});
