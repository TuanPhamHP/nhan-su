/**
 * Quy trình tuỳ biến của module Công việc (bridge tasks mục 34, 11/12/2026): hàm thuần của nút trạng thái, menu bước,
 * sơ đồ quy trình và body lưu sơ đồ.
 */
import { describe, expect, it } from 'vitest';
import type { TaskTransitionOption, TaskWorkflowDetail } from '~/types/tasks.types';
import {
	START_NODE_ID,
	buildGraph,
	edgeSides,
	editModelOf,
	removeStatus,
	saveBodyOf,
	validateModel,
} from '~/utils/task-workflow-graph';
import {
	STATUS_TONE,
	ambiguousTransitions,
	primaryTransitions,
	statusName,
	taskErrorInfo,
	transitionKind,
	transitionLabel,
} from '~/utils/tasks.utils';

const ref = (id: number, name: string, category: TaskTransitionOption['to']['category']) => ({
	id,
	name,
	category,
	categoryLabel: '',
});
const tr = (id: number, name: string, to: TaskTransitionOption['to'], extra: Partial<TaskTransitionOption> = {}): TaskTransitionOption => ({
	id,
	name,
	to,
	fromAny: false,
	needsReason: false,
	needsScore: false,
	...extra,
});

/** Quy trình kiểu Jira rút gọn như sandbox: TO DO, IN PROGRESS, RE-OPEN, READY FOR TEST, TESTING, DONE, CLOSED. */
const JIRA: TaskWorkflowDetail = {
	id: 3,
	name: 'Phần mềm',
	description: null,
	isDefault: false,
	version: 4,
	archivedAt: null,
	canManage: true,
	projects: [],
	projectCount: 0,
	statuses: [
		{ id: 16, name: 'TO DO', category: 'TODO', categoryLabel: 'Chưa làm', isInitial: true, sortOrder: 1, posX: 40, posY: 300, taskCount: 10 },
		{ id: 18, name: 'IN PROGRESS', category: 'IN_PROGRESS', categoryLabel: 'Đang làm', isInitial: false, sortOrder: 2, posX: 260, posY: 300, taskCount: 2 },
		{ id: 19, name: 'RE-OPEN', category: 'IN_PROGRESS', categoryLabel: 'Đang làm', isInitial: false, sortOrder: 3, posX: 460, posY: 440, taskCount: 0 },
		{ id: 21, name: 'TESTING', category: 'IN_REVIEW', categoryLabel: 'Chờ nghiệm thu', isInitial: false, sortOrder: 4, posX: 660, posY: 300, taskCount: 0 },
		{ id: 23, name: 'DONE', category: 'DONE', categoryLabel: 'Hoàn thành', isInitial: false, sortOrder: 5, posX: 1060, posY: 300, taskCount: 2 },
		{ id: 24, name: 'CLOSED', category: 'CANCELLED', categoryLabel: 'Đã huỷ', isInitial: false, sortOrder: 6, posX: 460, posY: 120, taskCount: 3 },
	],
	transitions: [
		{ id: 58, name: 'Bắt đầu làm việc', fromAny: false, fromStatusIds: [16], toStatusId: 18, actors: ['ASSIGNEE'], actorLabels: [], requireReason: false, onlySelfTask: false },
		{ id: 63, name: 'Fail on test', fromAny: false, fromStatusIds: [21], toStatusId: 19, actors: ['PROJECT_MEMBER'], actorLabels: [], requireReason: false, onlySelfTask: false },
		{ id: 64, name: 'Fix lỗi', fromAny: false, fromStatusIds: [19], toStatusId: 18, actors: ['ASSIGNEE'], actorLabels: [], requireReason: false, onlySelfTask: false },
		{ id: 68, name: 'Transition to CLOSED', fromAny: true, fromStatusIds: [], toStatusId: 24, actors: ['PROJECT_MANAGER'], actorLabels: [], requireReason: false, onlySelfTask: false },
		{ id: 70, name: 'Đẩy test', fromAny: false, fromStatusIds: [18, 19], toStatusId: 21, actors: ['ASSIGNEE'], actorLabels: [], requireReason: false, onlySelfTask: false },
	],
};

describe('nút trạng thái, menu bước', () => {
	it('hiện tên trạng thái quy trình, máy chủ cũ thì nhãn nhóm', () => {
		expect(statusName({ statusLabel: 'Chờ nghiệm thu', workflowStatus: { name: 'TESTING' } })).toBe('TESTING');
		expect(statusName({ statusLabel: 'Chờ nghiệm thu' })).toBe('Chờ nghiệm thu');
	});

	it('menu ghi "tên bước → trạng thái", bước tên trùng đích hay "Transition to X" chỉ còn "→ X"', () => {
		expect(transitionLabel({ name: 'Bắt đầu làm việc', to: { name: 'IN PROGRESS' } })).toEqual({ name: 'Bắt đầu làm việc', to: 'IN PROGRESS' });
		expect(transitionLabel({ name: 'Transition to CLOSED', to: { name: 'CLOSED' } })).toEqual({ name: '', to: 'CLOSED' });
		expect(transitionLabel({ name: 'pending', to: { name: 'PENDING' } })).toEqual({ name: '', to: 'PENDING' });
	});

	it('màu theo nhóm: Đang làm và Chờ nghiệm thu cùng xanh dương, Đã huỷ đỏ nhạt', () => {
		expect(STATUS_TONE.IN_PROGRESS.badge).toBe(STATUS_TONE.IN_REVIEW.badge);
		expect(STATUS_TONE.IN_REVIEW.badge).toContain('blue');
		expect(STATUS_TONE.DONE.badge).toContain('emerald');
		expect(STATUS_TONE.CANCELLED.badge).toContain('rose');
		expect(STATUS_TONE.TODO.badge).toContain('slate');
	});

	it('loại bước lấy action máy chủ ghi trong statusRules, không có thì suy từ nhóm hai đầu', () => {
		const testing = ref(21, 'TESTING', 'IN_REVIEW');
		const reopen = ref(19, 'RE-OPEN', 'IN_PROGRESS');
		expect(transitionKind({ status: 'IN_REVIEW', statusRules: { '19': { action: 'return' } } }, tr(63, 'Fail on test', reopen))).toBe('return');
		expect(transitionKind({ status: 'IN_REVIEW' }, tr(63, 'Fail on test', reopen))).toBe('withdraw');
		expect(transitionKind({ status: 'IN_REVIEW' }, tr(63, 'Fail on test', reopen, { needsReason: true }))).toBe('return');
		expect(transitionKind({ status: 'IN_PROGRESS' }, tr(1, 'Đẩy test', testing))).toBe('submit');
		expect(transitionKind({ status: 'IN_REVIEW' }, tr(2, 'Sang test', ref(22, 'READY', 'IN_REVIEW')))).toBe('move');
		expect(transitionKind({ status: 'CANCELLED' }, tr(3, 'back to pipe', ref(18, 'IN PROGRESS', 'IN_PROGRESS')))).toBe('restore');
	});

	it('nút chính: hai bước đầu theo thứ tự quy trình, bỏ bước "Bất kỳ" và bước sang Đã huỷ', () => {
		// Quản lý dự án ở TESTING (ảnh người dùng xem 11/12/2026): trước đây ra "Transition to DONE", "Fail on test".
		const testing = {
			transitions: [
				tr(104, 'Pass test, sẵn sàng release', ref(17, 'READY FOR RELEASE', 'IN_REVIEW')),
				tr(106, 'Fail on test', ref(16, 'RE-OPEN', 'IN_PROGRESS')),
				tr(113, 'Transition to CLOSED', ref(19, 'CLOSED', 'CANCELLED'), { fromAny: true, needsReason: true }),
				tr(114, 'Transition to DONE', ref(18, 'DONE', 'DONE'), { fromAny: true }),
				tr(115, 'Duyệt nhanh', ref(17, 'READY FOR RELEASE', 'IN_REVIEW')),
			],
		};
		expect(primaryTransitions(testing).map(t => t.id)).toEqual([104, 106]);
		expect(primaryTransitions(testing, 1).map(t => t.id)).toEqual([104]);
		// Chỉ còn bước Bất kỳ và Huỷ thì không có nút chính, mọi bước nằm trong menu.
		const todo = {
			transitions: [
				tr(9, 'Huỷ', ref(5, 'Đã huỷ', 'CANCELLED'), { needsReason: true }),
				tr(114, 'Transition to DONE', ref(18, 'DONE', 'DONE'), { fromAny: true }),
			],
		};
		expect(primaryTransitions(todo)).toEqual([]);
	});

	it('đọc danh sách bước trong lỗi 409 TASK_TRANSITION_AMBIGUOUS', () => {
		const err = {
			status: 409,
			data: {
				error: {
					code: 'TASK_TRANSITION_AMBIGUOUS',
					message: 'Có nhiều bước',
					details: { transitions: [{ id: 61, name: 'Pass test', toStatusId: 22 }, { id: 70, name: 'Duyệt nhanh', toStatusId: 22 }, { bad: 1 }] },
				},
			},
		};
		const info = taskErrorInfo(err);
		expect(info.code).toBe('TASK_TRANSITION_AMBIGUOUS');
		expect(ambiguousTransitions(info.details).map(x => x.name)).toEqual(['Pass test', 'Duyệt nhanh']);
	});
});

describe('sơ đồ quy trình', () => {
	it('mỗi trạng thái một ô, ô Bắt đầu trỏ vào trạng thái đầu, bước Bất kỳ có nhãn riêng', () => {
		const m = editModelOf(JIRA);
		const g = buildGraph(m, { showLabels: true, currentKey: '21' });
		const statusNodes = g.nodes.filter(n => n.type === 'status');
		expect(statusNodes).toHaveLength(6);
		expect(statusNodes.find(n => n.id === '21')?.data.current).toBe(true);
		expect(g.nodes.find(n => n.id === START_NODE_ID)).toBeTruthy();
		expect(g.edges.find(e => e.source === START_NODE_ID)?.target).toBe('16');
		const any = g.nodes.filter(n => n.type === 'any');
		expect(any).toHaveLength(1);
		expect(any[0]!.data.name).toBe('Bất kỳ');
		// Bước hai nguồn: hai mũi tên cùng nhãn.
		expect(g.edges.filter(e => e.data.transitionKey === 't70')).toHaveLength(2);
		expect(g.edges.find(e => e.data.transitionKey === 't58')?.label).toBe('Bắt đầu làm việc');
	});

	it('tắt nhãn thì mũi tên không có chữ', () => {
		const g = buildGraph(editModelOf(JIRA), { showLabels: false });
		expect(g.edges.every(e => e.label === undefined)).toBe(true);
	});

	it('hai bước nối cùng cặp ô đi vòng khác nhau', () => {
		expect(edgeSides({ x: 0, y: 0 }, { x: 200, y: 0 }, 0)).toEqual(['right', 'left']);
		expect(edgeSides({ x: 200, y: 0 }, { x: 0, y: 0 }, 1)).toEqual(['bottom', 'bottom']);
		expect(edgeSides({ x: 0, y: 0 }, { x: 0, y: 300 }, 0)).toEqual(['bottom', 'top']);
	});
});

describe('lưu sơ đồ', () => {
	it('body giữ id trạng thái cũ, trạng thái mới chỉ có key, bước trỏ bằng key', () => {
		const m = editModelOf(JIRA);
		m.statuses.push({ key: 'new-1', name: 'READY FOR TEST', category: 'IN_REVIEW', posX: 500.4, posY: 300, taskCount: 0 });
		m.transitions.push({ key: 'nt-1', name: 'Publish', fromAny: false, fromKeys: ['18'], toKey: 'new-1', actors: ['ASSIGNEE'], requireReason: false, onlySelfTask: false });
		const body = saveBodyOf(m);
		expect(body.version).toBe(4);
		expect(body.initialStatusKey).toBe('16');
		expect(body.statuses[0]).toEqual({ id: 16, key: '16', name: 'TO DO', category: 'TODO', posX: 40, posY: 300 });
		expect(body.statuses.at(-1)).toEqual({ key: 'new-1', name: 'READY FOR TEST', category: 'IN_REVIEW', posX: 500, posY: 300 });
		expect(body.transitions.find(t => t.name === 'Transition to CLOSED')).toMatchObject({ fromAny: true, fromKeys: [], toKey: '24' });
		expect(body.transitions.find(t => t.name === 'Publish')).toMatchObject({ fromKeys: ['18'], toKey: 'new-1' });
	});

	it('xoá trạng thái còn việc ghi nơi dời, bỏ bước trỏ vào nó, bỏ nguồn của bước khác', () => {
		const m = removeStatus(editModelOf(JIRA), '19', '18');
		expect(m.statuses.map(s => s.key)).not.toContain('19');
		expect(m.transitions.find(t => t.key === 't63')).toBeUndefined();
		expect(m.transitions.find(t => t.key === 't64')).toBeUndefined();
		expect(m.transitions.find(t => t.key === 't70')?.fromKeys).toEqual(['18']);
		// RE-OPEN không có việc (taskCount 0): không cần dời.
		expect(m.statusMoves).toEqual([]);
		const m2 = removeStatus(editModelOf(JIRA), '18', '19');
		expect(m2.statusMoves).toEqual([{ fromStatusId: 18, toKey: '19' }]);
		expect(saveBodyOf(m2).statusMoves).toEqual([{ fromStatusId: 18, toKey: '19' }]);
	});

	it('xoá trạng thái đầu thì trạng thái đầu chuyển sang trạng thái Chưa làm, Đang làm còn lại', () => {
		const m = removeStatus(editModelOf(JIRA), '16', null);
		expect(m.initialKey).toBe('18');
	});

	it('bắt lỗi trước khi gửi: thiếu nhóm Đã huỷ, trạng thái đầu sai nhóm, trùng tên, bước thiếu người bấm', () => {
		const ok = editModelOf(JIRA);
		expect(validateModel(ok)).toEqual([]);
		const noCancel = removeStatus(editModelOf(JIRA), '24', null);
		expect(validateModel(noCancel)).toContain('Cần ít nhất một trạng thái nhóm Đã huỷ.');
		const badInitial = { ...editModelOf(JIRA), initialKey: '23' };
		expect(validateModel(badInitial).join(' ')).toContain('phải thuộc nhóm Chưa làm hoặc Đang làm');
		const dup = editModelOf(JIRA);
		dup.statuses[1]!.name = 'to do';
		expect(validateModel(dup).join(' ')).toContain('trùng tên');
		const noActor = editModelOf(JIRA);
		noActor.transitions[0]!.actors = [];
		expect(validateModel(noActor).join(' ')).toContain('chưa chọn ai được bấm');
	});
});
