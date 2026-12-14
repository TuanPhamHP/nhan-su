import { useTasksService } from '~/services/tasks.service';
import type {
	MoveTaskBody,
	TaskAction,
	TaskColumnRule,
	TaskConflictSnapshot,
	TaskDetail,
	TaskListItem,
	TaskStatus,
	TaskTransitionOption,
} from '~/types/tasks.types';
import {
	ACTION_LABELS,
	ACTION_TARGET,
	STATUS_LABELS,
	actionNeedsDialog,
	ambiguousTransitions,
	needsBlockerWarning,
	needsChecklistWarning,
	statusName,
	taskErrorInfo,
	transitionKind,
	type TransitionKind,
} from '~/utils/tasks.utils';

/**
 * Một chỗ chạy mọi thao tác ghi lên việc: nút trên dòng, nút đầu khung chi tiết, menu ba chấm,
 * kéo thẻ, sửa trên ô. Nhờ vậy hộp nhập lý do, câu báo lỗi, xử lý lệch phiên bản chỉ viết một lần.
 *
 * Hộp thoại do `TaskActionDialogHost` vẽ (gắn một lần ở mỗi trang công việc); ở đây chỉ giữ
 * yêu cầu đang chờ và trả kết quả bằng Promise, nên nơi gọi viết thẳng `await`.
 */

export type TaskDialogRequest =
	/**
	 * Hỏi lý do, điểm, hay hỏi lại trước khi chuyển. `transition` có khi người dùng bấm một bước của quy trình (tên bước
	 * là tiêu đề hộp); `action` là thao tác cũ tương ứng, để chọn câu hỏi (lý do trả lại, lý do huỷ…).
	 */
	| {
			kind: 'transition';
			task: TaskListItem;
			action: TaskAction | null;
			transition?: TaskTransitionOption | null;
			/** Máy chủ bắt lý do mà không có bước nào để đọc `needsReason` (kéo thẻ ở bảng cũ). */
			needsReason?: boolean;
			resolve: (v: TaskDialogResult | null) => void;
	  }
	/** Kéo thẻ sang cột có nhiều bước (409 `TASK_TRANSITION_AMBIGUOUS`): hỏi chọn bước nào. */
	| {
			kind: 'chooseTransition';
			task: TaskListItem;
			targetName: string;
			options: Array<{ id: number; name: string }>;
			resolve: (v: TaskDialogResult | null) => void;
	  }
	| { kind: 'due'; task: TaskListItem; presetDate?: string; resolve: (v: TaskDialogResult | null) => void }
	| { kind: 'reassign'; task: TaskListItem; resolve: (v: TaskDialogResult | null) => void }
	/** Người thực hiện xin dời hạn: hạn đề xuất, lý do bắt buộc. */
	| { kind: 'requestDue'; task: TaskListItem; resolve: (v: TaskDialogResult | null) => void }
	/** Người duyệt không duyệt phiếu xin dời hạn: ghi chú tuỳ chọn. */
	| { kind: 'rejectDue'; task: TaskDetail; resolve: (v: TaskDialogResult | null) => void }
	/** Thêm việc con vào việc cha đang Chờ nghiệm thu: hỏi lại vì việc cha sẽ về Đang làm (bridge mục 3.3a). */
	| { kind: 'confirmChild'; task: TaskListItem; resolve: (v: TaskDialogResult | null) => void };

export interface TaskDialogResult {
	reason?: string;
	qualityScore?: number;
	dueDate?: string;
	assigneeId?: number;
	/** Hộp Đổi người thực hiện: có khi người dùng đổi luôn người nghiệm thu. */
	reviewerId?: number;
	/** Hộp chọn bước: bước người dùng chọn. */
	transitionId?: number;
}

/** Hộp Xem quy trình đang mở (ảnh 2 của người dùng): của một việc, hay chỉ một quy trình. */
export interface WorkflowViewRequest {
	workflowId: number;
	task: TaskListItem | null;
}

export type TaskActionResult =
	| { ok: true; task: TaskDetail }
	| {
			ok: false;
			cancelled: boolean;
			conflict: TaskConflictSnapshot | null;
			message: string | null;
			/**
			 * Màn đang hiện đã cũ dù không lệch phiên bản: còn việc con chưa xong (`TASK_SUBTASKS_OPEN`), việc cha đã đóng
			 * (`TASK_PARENT_CLOSED`). Hai lỗi này không có `details.task`, nơi gọi tải lại việc để nút, cột theo luật mới.
			 */
			stale?: boolean;
	  };

/**
 * Lỗi luật việc cha và việc con (bridge mục 3.3a), và bước không còn trong quy trình (quy trình vừa sửa, id bước đổi
 * sau mỗi lần lưu, bridge mục 34.3): hiện thẳng câu máy chủ rồi tải lại việc.
 */
const STALE_CODES = new Set(['TASK_SUBTASKS_OPEN', 'TASK_PARENT_CLOSED', 'TASK_TRANSITION_NOT_FOUND']);

const dialog = ref<TaskDialogRequest | null>(null);
const workflowView = ref<WorkflowViewRequest | null>(null);
const busy = ref(false);
/**
 * Việc vừa đổi do một thao tác không đi qua nơi gọi (bấm Hoàn tác trong toast sau Báo xong). Trang và khung
 * chi tiết theo dõi để thay dòng ngay, không đợi tải lại.
 */
const externalChange = ref<TaskDetail | null>(null);
/** Giữ nút Hoàn tác trong khoảng này sau Báo xong (bridge mục 23). */
const UNDO_MS = 10_000;
/** Câu cho trình đọc màn hình sau mỗi lần chuyển (vùng `aria-live` ở `TaskActionDialogHost`). */
const liveMessage = ref('');

function openDialog<K extends TaskDialogRequest['kind']>(
	request: Omit<Extract<TaskDialogRequest, { kind: K }>, 'resolve'>,
): Promise<TaskDialogResult | null> {
	return new Promise(resolve => {
		dialog.value?.resolve(null);
		dialog.value = { ...request, resolve } as TaskDialogRequest;
	});
}

export function useTaskActions() {
	const service = useTasksService();
	const toast = useToast();

	function announce(text: string) {
		liveMessage.value = '';
		nextTick(() => {
			liveMessage.value = text;
		});
	}

	/**
	 * Hiện lỗi bằng toast; lệch phiên bản và trạng thái đã đổi là cảnh báo, không phải lỗi. Lỗi luật việc cha, việc con
	 * là lỗi thường với câu của máy chủ, kèm cờ `stale` để nơi gọi tải lại việc.
	 */
	function reportError(err: unknown): { conflict: TaskConflictSnapshot | null; message: string; stale: boolean } {
		const info = taskErrorInfo(err);
		if (info.code === 'TASK_VERSION_CONFLICT' || info.code === 'TASK_STATUS_INVALID') {
			toast.warning(info.message);
		} else {
			toast.error(info.message);
		}
		return { conflict: info.task, message: info.message, stale: !!info.code && STALE_CODES.has(info.code) };
	}

	function done(task: TaskDetail, text: string): TaskActionResult {
		announce(text);
		if (task.warning) toast.warning(task.warning);
		return { ok: true, task };
	}

	/**
	 * Thao tác có phải mở hộp trước khi gửi không: cần lý do hay điểm; báo xong, tự đóng việc mà còn mục
	 * kiểm tra chưa tick; bắt đầu, báo xong, nghiệm thu khi việc còn phải chờ việc khác chưa xong (hộp hỏi
	 * lại, API không chặn).
	 */
	function dialogFirst(task: TaskListItem, action: TaskAction): boolean {
		return (
			actionNeedsDialog(action) ||
			needsChecklistWarning(action, task.checklist) ||
			needsBlockerWarning(action, task.dependencies?.openBlockers)
		);
	}

	/** Bấm Hoàn tác trong toast sau Báo xong: rút lại bằng `version` mới nhất. */
	async function undoSubmit(updated: TaskDetail) {
		try {
			const back = await service.transition(updated.id, { action: 'withdraw', version: updated.version });
			toast.success(`Đã rút lại báo xong ${updated.code}`);
			externalChange.value = back;
			announce(`Đã rút lại báo xong ${updated.title}, việc về Đang làm.`);
		} catch (err) {
			reportError(err);
		}
	}

	/** Câu báo sau thao tác; Báo xong có nút Hoàn tác khi máy chủ còn cho rút lại. */
	function successToast(action: TaskAction, task: TaskListItem, updated: TaskDetail) {
		if (action === 'submit' && updated.allowedActions.includes('withdraw')) {
			toast.success(`${ACTION_LABELS[action]}: ${task.code}`, {
				duration: UNDO_MS,
				action: { label: 'Hoàn tác', run: () => undoSubmit(updated) },
			});
			return;
		}
		toast.success(`${ACTION_LABELS[action]}: ${task.code}`);
	}

	/** Chuyển trạng thái bằng nút hoặc menu. Thao tác cần lý do hay điểm thì mở hộp trước. */
	async function runAction(task: TaskListItem, action: TaskAction): Promise<TaskActionResult> {
		let extra: TaskDialogResult = {};
		if (dialogFirst(task, action)) {
			const answer = await openDialog<'transition'>({ kind: 'transition', task, action });
			if (!answer) return { ok: false, cancelled: true, conflict: null, message: null };
			extra = answer;
		}
		busy.value = true;
		try {
			const updated = await service.transition(task.id, {
				action,
				version: task.version,
				reason: extra.reason,
				qualityScore: extra.qualityScore,
			});
			successToast(action, task, updated);
			return done(updated, `Đã chuyển ${task.title} sang ${updated.statusLabel}.`);
		} catch (err) {
			return { ok: false, cancelled: false, ...reportError(err) };
		} finally {
			busy.value = false;
		}
	}

	/**
	 * Bước của quy trình có phải mở hộp trước khi gửi không: bước bắt lý do hay có ô điểm; bước tương ứng báo xong, đóng
	 * thẳng mà còn mục kiểm tra chưa tick; bắt đầu, báo xong, nghiệm thu khi việc còn phải chờ việc khác chưa xong.
	 */
	function transitionDialogFirst(task: TaskListItem, tr: TaskTransitionOption): boolean {
		const action = kindAction(transitionKind(task, tr));
		return (
			tr.needsReason ||
			tr.needsScore ||
			(!!action && (needsChecklistWarning(action, task.checklist) || needsBlockerWarning(action, task.dependencies?.openBlockers)))
		);
	}

	/**
	 * Bấm một bước của quy trình (menu ở nút trạng thái, nút chính đầu khung): gửi `transitionId` (bridge mục 34.3). Bước
	 * cần lý do hay điểm thì mở hộp trước.
	 */
	async function runTransition(task: TaskListItem, tr: TaskTransitionOption): Promise<TaskActionResult> {
		let extra: TaskDialogResult = {};
		const kind = transitionKind(task, tr);
		if (transitionDialogFirst(task, tr)) {
			const answer = await openDialog<'transition'>({ kind: 'transition', task, action: kindAction(kind), transition: tr });
			if (!answer) return { ok: false, cancelled: true, conflict: null, message: null };
			extra = answer;
		}
		busy.value = true;
		try {
			const updated = await service.transition(task.id, {
				transitionId: tr.id,
				version: task.version,
				reason: extra.reason,
				qualityScore: tr.needsScore ? extra.qualityScore : undefined,
			});
			if (kind === 'submit' && updated.allowedActions.includes('withdraw')) {
				toast.success(`${tr.name}: ${task.code}`, {
					duration: UNDO_MS,
					action: { label: 'Hoàn tác', run: () => undoSubmit(updated) },
				});
			} else {
				toast.success(`${tr.name}: ${task.code}`);
			}
			return done(updated, `Đã chuyển ${task.title} sang ${statusName(updated)}.`);
		} catch (err) {
			return { ok: false, cancelled: false, ...reportError(err) };
		} finally {
			busy.value = false;
		}
	}

	/**
	 * Hỏi lý do, điểm trước khi kéo thẻ sang cột. Có bước cụ thể thì hỏi theo bước đó; không có (máy chủ cũ) thì theo
	 * thao tác cũ của cột. Trả `{}` khi không cần hỏi, `null` khi người dùng bấm Huỷ.
	 */
	async function askBeforeMove(
		task: TaskListItem,
		rule: TaskColumnRule,
		chosen: TaskTransitionOption | null,
	): Promise<TaskDialogResult | null> {
		if (chosen) {
			if (!transitionDialogFirst(task, chosen)) return {};
			return openDialog<'transition'>({
				kind: 'transition',
				task,
				action: kindAction(transitionKind(task, chosen)),
				transition: chosen,
			});
		}
		if ((rule.action && dialogFirst(task, rule.action)) || rule.needsReason) {
			return openDialog<'transition'>({ kind: 'transition', task, action: rule.action, needsReason: rule.needsReason });
		}
		return {};
	}

	/** Hộp chọn bước khi có nhiều bước sang cùng cột. Trả id bước, hay `null` khi bấm Huỷ. */
	async function chooseTransition(
		task: TaskListItem,
		targetName: string,
		options: Array<{ id: number; name: string }>,
	): Promise<number | null> {
		const answer = await openDialog<'chooseTransition'>({ kind: 'chooseTransition', task, targetName, options });
		return answer?.transitionId ?? null;
	}

	/**
	 * Kéo thẻ sang cột khác hoặc đổi thứ tự. Bảng của một dự án gửi `workflowStatusId` (cột là trạng thái quy trình, luật
	 * đọc ở `statusRules`); bảng trộn nhiều dự án gửi `status` (cột là nhóm, luật ở `columnRules`).
	 *
	 * Có nhiều bước sang cột đích (TESTING sang READY FOR RELEASE: "Pass test" và "Duyệt nhanh") thì hỏi chọn trước khi
	 * gửi; máy chủ vẫn trả 409 `TASK_TRANSITION_AMBIGUOUS` (luật cột cũ, quy trình vừa đổi) thì hỏi theo danh sách trong
	 * lỗi rồi gửi lại kèm `transitionId`. Cột cần lý do hay điểm thì mở hộp tại chỗ; bấm Huỷ trong hộp thì trả về
	 * `cancelled` để thẻ về chỗ cũ.
	 */
	async function moveTask(
		task: TaskListItem,
		body: Omit<MoveTaskBody, 'version' | 'reason' | 'qualityScore' | 'transitionId'>,
	): Promise<TaskActionResult> {
		const byStatusId = body.workflowStatusId != null;
		const changing = byStatusId
			? body.workflowStatusId !== task.workflowStatus?.id
			: !!body.status && body.status !== task.status;
		let extra: TaskDialogResult = {};
		let transitionId: number | undefined;
		const cancelled: TaskActionResult = { ok: false, cancelled: true, conflict: null, message: null };
		const optionsOf = (ids: number[]) =>
			ids.map(id => ({ id, name: task.transitions?.find(t => t.id === id)?.name ?? `Bước ${id}` }));
		const findTransition = (id: number | undefined) => (id ? (task.transitions?.find(t => t.id === id) ?? null) : null);
		let targetName = '';

		if (changing) {
			const rule = byStatusId ? task.statusRules?.[String(body.workflowStatusId)] : body.status ? task.columnRules[body.status] : undefined;
			targetName = byStatusId
				? (task.transitions?.find(t => t.to.id === body.workflowStatusId)?.to.name ?? 'cột này')
				: STATUS_LABELS[body.status as TaskStatus];
			if (!rule || !rule.allowed) {
				const message = rule?.reason ?? `Không chuyển được việc này sang ${targetName}.`;
				toast.warning(message);
				announce(message);
				return { ok: false, cancelled: false, conflict: null, message };
			}
			const ids = rule.transitionIds ?? [];
			let chosen = ids.length === 1 ? findTransition(ids[0]) : null;
			if (ids.length > 1) {
				const picked = await chooseTransition(task, targetName, optionsOf(ids));
				if (!picked) return cancelled;
				transitionId = picked;
				chosen = findTransition(picked);
			}
			const answer = await askBeforeMove(task, rule, chosen);
			if (!answer) return cancelled;
			extra = answer;
		}

		const send = () =>
			service.move(task.id, {
				...body,
				transitionId,
				version: task.version,
				reason: extra.reason,
				qualityScore: extra.qualityScore,
			});

		busy.value = true;
		try {
			let updated: TaskDetail;
			try {
				updated = await send();
			} catch (err) {
				const info = taskErrorInfo(err);
				const options = ambiguousTransitions(info.details);
				if (info.code !== 'TASK_TRANSITION_AMBIGUOUS' || transitionId || !options.length) throw err;
				busy.value = false;
				const picked = await chooseTransition(task, targetName || 'cột này', options);
				if (!picked) return cancelled;
				transitionId = picked;
				const chosen = findTransition(picked);
				if (chosen && transitionDialogFirst(task, chosen) && !extra.reason && !extra.qualityScore) {
					const answer = await askBeforeMove(task, { allowed: true, action: null, needsReason: false, reason: null, code: null }, chosen);
					if (!answer) return cancelled;
					extra = answer;
				}
				busy.value = true;
				updated = await send();
			}
			// Thả lại đúng cột cũ là đổi thứ tự, không phải chuyển trạng thái: nói rõ để người kéo trên điện
			// thoại biết thẻ chưa sang cột khác.
			const text = changing
				? `Đã chuyển ${task.title} sang ${statusName(updated)}.`
				: `Đã đổi thứ tự ${task.title}, việc vẫn ở cột ${byStatusId ? statusName(updated) : updated.statusLabel}.`;
			return done(updated, text);
		} catch (err) {
			return { ok: false, cancelled: false, ...reportError(err) };
		} finally {
			busy.value = false;
		}
	}

	/** Mở hộp Xem quy trình của một việc (từ menu nút trạng thái, menu ba chấm, khung việc). */
	function viewWorkflow(task: TaskListItem) {
		if (!task.workflowId) return;
		workflowView.value = { workflowId: task.workflowId, task };
	}

	function closeWorkflow() {
		workflowView.value = null;
	}

	/**
	 * Đổi hạn qua hộp có ô lý do (F-04). Việc chưa có hạn là đặt hạn lần đầu: lý do không bắt buộc, không tính
	 * là đổi hạn (bridge mục 25).
	 */
	async function changeDue(task: TaskListItem, presetDate?: string): Promise<TaskActionResult> {
		const answer = await openDialog<'due'>({ kind: 'due', task, presetDate });
		const firstDue = !task.dueDate;
		if (!answer?.dueDate || (!firstDue && !answer.reason)) return { ok: false, cancelled: true, conflict: null, message: null };
		busy.value = true;
		try {
			const updated = await service.changeDue(task.id, {
				dueDate: answer.dueDate,
				reason: answer.reason || undefined,
				version: task.version,
			});
			toast.success(firstDue ? `Đã đặt hạn ${task.code}` : `Đã đổi hạn ${task.code}`);
			return done(updated, firstDue ? `Đã đặt hạn ${task.title}.` : `Đã đổi hạn ${task.title}.`);
		} catch (err) {
			return { ok: false, cancelled: false, ...reportError(err) };
		} finally {
			busy.value = false;
		}
	}

	/**
	 * Đổi người thực hiện bằng hộp chọn người (từ menu ba chấm), kèm người nghiệm thu nếu đổi luôn. Nơi gọi
	 * thay dòng bằng `task` trả về ngay, không đợi tải lại.
	 */
	async function reassign(task: TaskListItem): Promise<TaskActionResult> {
		const answer = await openDialog<'reassign'>({ kind: 'reassign', task });
		if (!answer?.assigneeId) return { ok: false, cancelled: true, conflict: null, message: null };
		if (answer.assigneeId === task.assignee.id && !answer.reviewerId) return { ok: false, cancelled: true, conflict: null, message: null };
		const changingAssignee = answer.assigneeId !== task.assignee.id;
		const result = await updateFields(task, {
			assigneeId: changingAssignee ? answer.assigneeId : undefined,
			// Lý do chỉ đi kèm khi đổi người làm (bridge mục 30): ghi lịch sử và gửi người bị đổi đi.
			reason: changingAssignee ? answer.reason : undefined,
			reviewerId: answer.reviewerId,
		});
		if (result.ok) {
			toast.success(
				answer.assigneeId !== task.assignee.id
					? `Đã chuyển ${task.code} cho ${result.task.assignee.fullName}`
					: `Đã đổi người nghiệm thu ${task.code} thành ${result.task.reviewer.fullName}`,
			);
		}
		return result;
	}

	/** Sửa trên ô (ưu tiên, người thực hiện, tiêu đề...): gửi kèm `version` đang hiện. */
	async function updateFields(
		task: TaskListItem,
		fields: {
			title?: string;
			description?: string;
			priority?: TaskListItem['priority'];
			points?: number | null;
			startDate?: string;
			assigneeId?: number;
			reason?: string;
			reviewerId?: number;
			groupId?: number | null;
			sprintId?: number | null;
		},
	): Promise<TaskActionResult> {
		busy.value = true;
		try {
			const updated = await service.update(task.id, { version: task.version, ...fields });
			return done(updated, `Đã lưu ${task.title}.`);
		} catch (err) {
			return { ok: false, cancelled: false, ...reportError(err) };
		} finally {
			busy.value = false;
		}
	}

	// ─── Phiếu xin dời hạn (bridge mục 25) ──────────────────────────────────

	/** Chạy một lệnh ghi lên phiếu xin dời hạn, báo bằng toast và câu đọc màn hình. Lỗi hiện thẳng `message` máy chủ. */
	async function dueRequestCall(call: () => Promise<TaskDetail>, success: string, live: string): Promise<TaskActionResult> {
		busy.value = true;
		try {
			const updated = await call();
			toast.success(success);
			return done(updated, live);
		} catch (err) {
			return { ok: false, cancelled: false, ...reportError(err) };
		} finally {
			busy.value = false;
		}
	}

	/** Người thực hiện xin dời hạn: hộp có Hạn nộp đề xuất và Lý do bắt buộc. */
	async function requestDue(task: TaskListItem): Promise<TaskActionResult> {
		const answer = await openDialog<'requestDue'>({ kind: 'requestDue', task });
		if (!answer?.dueDate || !answer.reason) return { ok: false, cancelled: true, conflict: null, message: null };
		const { dueDate, reason } = answer;
		return dueRequestCall(
			() => service.requestDue(task.id, { dueDate, reason }),
			`Đã gửi xin dời hạn ${task.code}`,
			`Đã gửi xin dời hạn ${task.title}, chờ người giao duyệt.`,
		);
	}

	async function approveDueRequest(task: TaskDetail): Promise<TaskActionResult> {
		const req = task.pendingDueRequest;
		if (!req) return { ok: false, cancelled: true, conflict: null, message: null };
		return dueRequestCall(
			() => service.approveDueRequest(task.id, req.id),
			`Đã duyệt dời hạn ${task.code}`,
			`Đã duyệt dời hạn ${task.title}.`,
		);
	}

	/** Không duyệt: hộp ghi chú tuỳ chọn, ghi chú gửi kèm thông báo cho người xin. */
	async function rejectDueRequest(task: TaskDetail): Promise<TaskActionResult> {
		const req = task.pendingDueRequest;
		if (!req) return { ok: false, cancelled: true, conflict: null, message: null };
		const answer = await openDialog<'rejectDue'>({ kind: 'rejectDue', task });
		if (!answer) return { ok: false, cancelled: true, conflict: null, message: null };
		return dueRequestCall(
			() => service.rejectDueRequest(task.id, req.id, answer.reason),
			`Đã không duyệt dời hạn ${task.code}`,
			`Đã không duyệt dời hạn ${task.title}.`,
		);
	}

	/**
	 * Trước khi thêm việc con: việc cha đang Chờ nghiệm thu thì hỏi lại, vì máy chủ sẽ đưa việc cha về Đang làm. Trạng
	 * thái khác thì không hỏi. Trả `true` khi được thêm.
	 */
	async function confirmAddChild(parent: TaskListItem): Promise<boolean> {
		if (parent.status !== 'IN_REVIEW') return true;
		return !!(await openDialog<'confirmChild'>({ kind: 'confirmChild', task: parent }));
	}

	async function cancelDueRequest(task: TaskDetail): Promise<TaskActionResult> {
		const req = task.pendingDueRequest;
		if (!req) return { ok: false, cancelled: true, conflict: null, message: null };
		return dueRequestCall(
			() => service.cancelDueRequest(task.id, req.id),
			`Đã huỷ phiếu xin dời hạn ${task.code}`,
			`Đã huỷ phiếu xin dời hạn ${task.title}.`,
		);
	}

	return {
		dialog,
		busy,
		liveMessage,
		externalChange,
		runAction,
		runTransition,
		moveTask,
		workflowView,
		viewWorkflow,
		closeWorkflow,
		changeDue,
		reassign,
		updateFields,
		requestDue,
		approveDueRequest,
		rejectDueRequest,
		cancelDueRequest,
		confirmAddChild,
		reportError,
		announce,
	};
}

/** Thao tác cũ ứng với một loại bước (dời trong nhóm, khôi phục việc đã huỷ thì không có). */
export function kindAction(kind: TransitionKind): TaskAction | null {
	return kind === 'move' || kind === 'restore' ? null : kind;
}

/** Trạng thái đích của một thao tác, để menu ghi "Chuyển sang …". */
export function actionTargetLabel(action: TaskAction): string {
	return STATUS_LABELS[ACTION_TARGET[action] as TaskStatus];
}
