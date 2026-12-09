/**
 * Luật việc cha và việc con (bridge mục 2.1, 3.3a, 08/12/2026): khung chi tiết nói vì sao không có nút Báo xong, Nghiệm
 * thu, Đóng việc, Mở lại bằng đúng câu của máy chủ. Chọn cột theo `columnRules[...].code`, không theo chữ, nên câu về quyền
 * của người không liên quan không bao giờ lọt vào. Dữ liệu chép từ `GET /tasks/:code` trên máy chủ thật (sandbox).
 */
import { describe, expect, it } from 'vitest';
import { subtaskBlockReason } from '~/utils/tasks.utils';
import type { TaskAction, TaskColumnRuleCode, TaskListItem } from '~/types/tasks.types';

const rule = (allowed: boolean, action: TaskAction | null, reason: string | null, code: TaskColumnRuleCode | null) => ({
	allowed,
	action,
	needsReason: false,
	reason,
	code,
});
const task = (rules: TaskListItem['columnRules']) => ({ columnRules: rules });

const SUBMIT = 'Còn 1 việc con chưa xong. Việc con phải hoàn thành hoặc huỷ hết thì mới báo xong được việc này.';
const CLOSE = 'Còn 1 việc con chưa xong. Việc con phải hoàn thành hoặc huỷ hết thì mới đóng được việc này.';
const ACCEPT = 'Còn 1 việc con chưa xong. Việc con phải hoàn thành hoặc huỷ hết thì mới nghiệm thu được việc này.';
const PARENT_DONE = 'Việc cha đã hoàn thành. Bạn mở lại việc cha trước rồi mới mở lại được việc con.';

describe('subtaskBlockReason', () => {
	it('người làm việc cha còn việc con: câu báo xong của máy chủ', () => {
		expect(subtaskBlockReason(task({ IN_REVIEW: rule(false, 'submit', SUBMIT, 'TASK_SUBTASKS_OPEN') }))).toBe(SUBMIT);
	});

	it('việc tự giao bị chặn cả hai: nói theo Đóng việc', () => {
		expect(
			subtaskBlockReason(
				task({ IN_REVIEW: rule(false, 'submit', SUBMIT, 'TASK_SUBTASKS_OPEN'), DONE: rule(false, 'self_close', CLOSE, 'TASK_SUBTASKS_OPEN') }),
			),
		).toBe(CLOSE);
	});

	it('người nghiệm thu việc cha Chờ nghiệm thu còn việc con: câu nghiệm thu', () => {
		expect(subtaskBlockReason(task({ DONE: rule(false, 'accept', ACCEPT, 'TASK_SUBTASKS_OPEN') }))).toBe(ACCEPT);
	});

	it('người giao (sai vai) trên việc cha còn việc con: không có dòng lý do', () => {
		expect(
			subtaskBlockReason(task({ IN_REVIEW: rule(false, 'submit', 'Chỉ người thực hiện mới báo xong việc này.', 'TASK_ACTION_NOT_ALLOWED') })),
		).toBeNull();
	});

	it('câu có chữ "việc con" nhưng mã là sai người: vẫn không hiện (cách dò chữ cũ sẽ hiện nhầm)', () => {
		expect(
			subtaskBlockReason(
				task({ IN_REVIEW: rule(false, 'submit', 'Chỉ người thực hiện mới báo xong việc này khi việc con đã xong.', 'TASK_ACTION_NOT_ALLOWED') }),
			),
		).toBeNull();
	});

	it('việc con của việc cha đã hoàn thành: câu mở lại; người không có quyền mở lại thì thôi', () => {
		expect(subtaskBlockReason(task({ IN_PROGRESS: rule(false, 'reopen', PARENT_DONE, 'TASK_PARENT_CLOSED') }))).toBe(PARENT_DONE);
		expect(
			subtaskBlockReason(
				task({ IN_PROGRESS: rule(false, 'reopen', 'Chỉ người nghiệm thu hoặc quản lý dự án mới mở lại được việc đã hoàn thành.', 'TASK_ACTION_NOT_ALLOWED') }),
			),
		).toBeNull();
	});

	it('việc con xong hết, thả được: không có câu', () => {
		expect(subtaskBlockReason(task({ DONE: rule(true, 'accept', null, null) }))).toBeNull();
	});
});
