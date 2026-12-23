/**
 * Thẻ "Việc chờ xếp và Đợt" kiểu màn Backlog của Jira (23/12/2026): mỗi khối tải từng trang có Tải thêm, đầu khối ghi
 * "n việc · x điểm", gập từng khối nhớ theo dự án trong trình duyệt.
 */
import { describe, expect, it } from 'vitest';
import {
	SPRINT_ZONE_PAGE,
	mergeTaskPages,
	readCollapsedZones,
	sprintCollapseKey,
	writeCollapsedZones,
	zoneRemaining,
	zoneSummary,
} from '~/utils/task-sprint-plan';

describe('mergeTaskPages: nối trang của một khối', () => {
	it('giữ thứ tự, bỏ việc trùng giữa hai trang', () => {
		const out = mergeTaskPages([
			[{ id: 1 }, { id: 2 }],
			[{ id: 2 }, { id: 3 }],
		]);
		expect(out.map(t => t.id)).toEqual([1, 2, 3]);
	});
	it('không có trang thì rỗng', () => {
		expect(mergeTaskPages([])).toEqual([]);
	});
	it('một trang 100 việc là giới hạn của API', () => {
		expect(SPRINT_ZONE_PAGE).toBe(100);
	});
});

describe('zoneRemaining: còn bao nhiêu việc chưa tải', () => {
	it('tổng trừ số đã tải, không âm', () => {
		expect(zoneRemaining(100, 130)).toBe(30);
		expect(zoneRemaining(130, 130)).toBe(0);
		// Vừa kéo thêm việc vào khối mà tổng chưa kịp đổi: không ra số âm.
		expect(zoneRemaining(131, 130)).toBe(0);
	});
});

describe('zoneSummary: dòng số liệu đầu khối', () => {
	it('đã tải hết, hay điểm lấy từ máy chủ: "n việc · x điểm"', () => {
		expect(zoneSummary({ total: 12, points: 30, loaded: 12 })).toBe('12 việc · 30 điểm');
		expect(zoneSummary({ total: 130, points: 210, loaded: 100, pointsComplete: true })).toBe('130 việc · 210 điểm');
		expect(zoneSummary({ total: 0, points: 0, loaded: 0 })).toBe('0 việc · 0 điểm');
	});
	it('điểm cộng từ phần đã tải mà còn việc chưa tải thì nói rõ', () => {
		expect(zoneSummary({ total: 130, points: 180, loaded: 100 })).toBe('130 việc · 180 điểm của 100 việc đã tải');
	});
});

describe('Gập khối nhớ theo dự án', () => {
	const memory = () => {
		const data = new Map<string, string>();
		return {
			getItem: (k: string) => data.get(k) ?? null,
			setItem: (k: string, v: string) => void data.set(k, v),
			data,
		};
	};

	it('khoá có mã công ty, người dùng, dự án', () => {
		expect(sprintCollapseKey('OGO', 7, 3)).toBe('tasks-sprint-collapsed:OGO:7:3');
		expect(sprintCollapseKey(null, null, 3)).toBe('tasks-sprint-collapsed::0:3');
	});

	it('ghi rồi đọc lại đúng các khối đang gập', () => {
		const store = memory();
		writeCollapsedZones(store, 'k', new Set(['s-4', 'backlog']));
		expect([...readCollapsedZones(store, 'k')].sort()).toEqual(['backlog', 's-4']);
	});

	it('không có, hỏng, sai kiểu hay bộ nhớ bị chặn thì mọi khối mở', () => {
		const store = memory();
		expect(readCollapsedZones(store, 'k').size).toBe(0);
		store.data.set('k', '{hỏng');
		expect(readCollapsedZones(store, 'k').size).toBe(0);
		store.data.set('k', '{"a":1}');
		expect(readCollapsedZones(store, 'k').size).toBe(0);
		store.data.set('k', '["s-1", 2, null]');
		expect([...readCollapsedZones(store, 'k')]).toEqual(['s-1']);
		const blocked = {
			getItem: () => {
				throw new Error('chặn');
			},
			setItem: () => {
				throw new Error('chặn');
			},
		};
		expect(readCollapsedZones(blocked, 'k').size).toBe(0);
		expect(() => writeCollapsedZones(blocked, 'k', new Set(['s-1']))).not.toThrow();
		expect(readCollapsedZones(null, 'k').size).toBe(0);
	});
});
