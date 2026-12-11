import type {
	SaveTaskWorkflowBody,
	TaskStatus,
	TaskTransitionActor,
	TaskWorkflowDetail,
} from '~/types/tasks.types';

/**
 * Hàm thuần dựng sơ đồ quy trình (`@vue-flow/core`) cho hộp Xem quy trình và trình sửa (bridge mục 34.5), và đổi mô hình
 * đang sửa thành body lưu sơ đồ. Không import thư viện sơ đồ ở đây để kiểm thử chạy không cần trình duyệt.
 */

/** Một trạng thái đang sửa. `key` là mã tạm: trạng thái đã có dùng id dạng chữ, trạng thái mới `new-1`, `new-2`… */
export interface EditStatus {
	key: string;
	id?: number;
	name: string;
	category: TaskStatus;
	posX: number;
	posY: number;
	/** Số việc đang ở trạng thái (mọi dự án dùng quy trình); trạng thái mới là 0. */
	taskCount: number;
}

export interface EditTransition {
	key: string;
	name: string;
	fromAny: boolean;
	fromKeys: string[];
	toKey: string;
	actors: TaskTransitionActor[];
	requireReason: boolean;
	onlySelfTask: boolean;
}

export interface EditModel {
	name: string;
	description: string;
	version: number;
	initialKey: string;
	statuses: EditStatus[];
	transitions: EditTransition[];
	/** Trạng thái đã có bị xoá mà còn việc: dời sang trạng thái (mã tạm) cùng nhóm. */
	statusMoves: Array<{ fromStatusId: number; toKey: string }>;
}

export const START_NODE_ID = '__start';
export const anyNodeId = (transitionKey: string) => `__any-${transitionKey}`;

/**
 * Hệ số giãn khi vẽ: vị trí lưu (`posX`, `posY`) là toạ độ gọn của máy chủ (ô cách nhau khoảng 200 điểm), vẽ thẳng thì
 * nhãn tên bước nằm lọt dưới ô. Sơ đồ giãn ra khi vẽ, trình sửa chia lại khi người dùng kéo ô, nên vị trí lưu vẫn cùng
 * thang với máy chủ và các nơi khác.
 */
export const GRAPH_SCALE = { x: 1.5, y: 1.25 } as const;

/** Bề rộng, cao gần đúng của ô trạng thái, để đặt ô Bắt đầu, nhãn Bất kỳ cạnh ô. */
export const NODE_W = 168;
export const NODE_H = 44;

export function editModelOf(w: TaskWorkflowDetail): EditModel {
	const statuses = [...w.statuses].sort((a, b) => a.sortOrder - b.sortOrder);
	const initial = statuses.find(s => s.isInitial) ?? statuses[0];
	return {
		name: w.name,
		description: w.description ?? '',
		version: w.version,
		initialKey: initial ? String(initial.id) : '',
		statuses: statuses.map(s => ({
			key: String(s.id),
			id: s.id,
			name: s.name,
			category: s.category,
			posX: s.posX,
			posY: s.posY,
			taskCount: s.taskCount,
		})),
		transitions: w.transitions.map(t => ({
			key: `t${t.id}`,
			name: t.name,
			fromAny: t.fromAny,
			fromKeys: t.fromAny ? [] : t.fromStatusIds.map(String),
			toKey: String(t.toStatusId),
			actors: [...t.actors],
			requireReason: t.requireReason,
			onlySelfTask: t.onlySelfTask,
		})),
		statusMoves: [],
	};
}

/** Body `PUT /task-workflows/:id`. Thứ tự trạng thái là thứ tự cột trên bảng việc. */
export function saveBodyOf(m: EditModel): SaveTaskWorkflowBody {
	const keys = new Set(m.statuses.map(s => s.key));
	return {
		version: m.version,
		name: m.name.trim(),
		description: m.description.trim(),
		initialStatusKey: m.initialKey,
		statuses: m.statuses.map(s => ({
			...(s.id ? { id: s.id } : {}),
			key: s.key,
			name: s.name.trim(),
			category: s.category,
			posX: Math.round(s.posX),
			posY: Math.round(s.posY),
		})),
		transitions: m.transitions.map(t => ({
			name: t.name.trim(),
			fromAny: t.fromAny,
			fromKeys: t.fromAny ? [] : t.fromKeys.filter(k => keys.has(k)),
			toKey: t.toKey,
			actors: t.actors,
			requireReason: t.requireReason,
			onlySelfTask: t.onlySelfTask,
		})),
		statusMoves: m.statusMoves.filter(x => keys.has(x.toKey)),
	};
}

/**
 * Xoá một trạng thái khỏi mô hình: bỏ khỏi nguồn, đích của bước (bước mất đích thì bỏ hẳn), trạng thái đầu chuyển sang
 * trạng thái nhóm Chưa làm hay Đang làm đầu tiên còn lại. Trạng thái đã có mà còn việc thì ghi nơi dời `moveToKey`.
 */
export function removeStatus(m: EditModel, key: string, moveToKey: string | null): EditModel {
	const target = m.statuses.find(s => s.key === key);
	if (!target) return m;
	const statuses = m.statuses.filter(s => s.key !== key);
	const transitions = m.transitions
		.filter(t => t.toKey !== key)
		.map(t => ({ ...t, fromKeys: t.fromKeys.filter(k => k !== key) }))
		.filter(t => t.fromAny || t.fromKeys.length > 0);
	// Trạng thái khác đang dời việc sang trạng thái bị xoá thì dời tiếp sang nơi mới.
	let statusMoves = m.statusMoves.map(x => (x.toKey === key && moveToKey ? { ...x, toKey: moveToKey } : x));
	if (target.id && target.taskCount > 0 && moveToKey) statusMoves = [...statusMoves, { fromStatusId: target.id, toKey: moveToKey }];
	let initialKey = m.initialKey;
	if (initialKey === key) {
		initialKey = statuses.find(s => s.category === 'TODO' || s.category === 'IN_PROGRESS')?.key ?? statuses[0]?.key ?? '';
	}
	return { ...m, statuses, transitions, statusMoves, initialKey };
}

/** Câu chỉ chỗ sai trước khi gửi (máy chủ vẫn kiểm lại theo bridge mục 34.5). Rỗng là lưu được. */
export function validateModel(m: EditModel): string[] {
	const errors: string[] = [];
	if (!m.name.trim()) errors.push('Nhập tên quy trình.');
	if (!m.statuses.length) errors.push('Quy trình cần ít nhất một trạng thái.');
	if (!m.statuses.some(s => s.category === 'DONE')) errors.push('Cần ít nhất một trạng thái nhóm Hoàn thành.');
	if (!m.statuses.some(s => s.category === 'CANCELLED')) errors.push('Cần ít nhất một trạng thái nhóm Đã huỷ.');
	const initial = m.statuses.find(s => s.key === m.initialKey);
	if (!initial) errors.push('Chọn trạng thái đầu cho việc mới.');
	else if (initial.category !== 'TODO' && initial.category !== 'IN_PROGRESS') {
		errors.push(`Trạng thái đầu "${initial.name}" phải thuộc nhóm Chưa làm hoặc Đang làm.`);
	}
	const seen = new Map<string, string>();
	for (const s of m.statuses) {
		const n = s.name.trim();
		if (!n) errors.push('Có trạng thái chưa có tên.');
		const fold = n.toLowerCase();
		if (n && seen.has(fold)) errors.push(`Hai trạng thái trùng tên "${n}".`);
		seen.set(fold, n);
	}
	for (const t of m.transitions) {
		const to = m.statuses.find(s => s.key === t.toKey);
		const label = t.name.trim() || 'chưa có tên';
		if (!t.name.trim()) errors.push('Có bước chuyển chưa có tên.');
		if (!to) errors.push(`Bước "${label}" chưa có trạng thái đích.`);
		if (!t.fromAny && !t.fromKeys.length) errors.push(`Bước "${label}" chưa có trạng thái nguồn.`);
		if (!t.fromAny && t.fromKeys.includes(t.toKey)) errors.push(`Bước "${label}" đi từ chính trạng thái đích.`);
		if (!t.actors.length) errors.push(`Bước "${label}" chưa chọn ai được bấm.`);
	}
	return [...new Set(errors)];
}

// ─── Sơ đồ ────────────────────────────────────────────────────────────────────

export type Side = 'top' | 'right' | 'bottom' | 'left';

export interface GraphNode {
	id: string;
	type: 'status' | 'start' | 'any';
	position: { x: number; y: number };
	data: {
		name: string;
		category?: TaskStatus;
		/** Ô trạng thái hiện tại của việc (hộp Xem quy trình). */
		current?: boolean;
		isInitial?: boolean;
		taskCount?: number;
		/** Ô Bất kỳ: bước nó thuộc về. */
		transitionKey?: string;
	};
	draggable: boolean;
	connectable: boolean;
	selectable: boolean;
}

export interface GraphEdge {
	id: string;
	source: string;
	target: string;
	sourceHandle: Side;
	targetHandle: Side;
	label?: string;
	type: 'smoothstep';
	markerEnd: 'arrowclosed';
	data: { transitionKey: string | null };
	selectable: boolean;
}

/**
 * Chọn cạnh nối của hai ô: theo hướng từ ô nguồn tới ô đích. Hai bước nối cùng một cặp ô (kể cả ngược chiều) thì bước
 * thứ hai đi vòng dưới, bước thứ ba vòng trên, để mũi tên và nhãn không đè lên nhau.
 */
export function edgeSides(
	from: { x: number; y: number },
	to: { x: number; y: number },
	parallelIndex: number,
): [Side, Side] {
	if (parallelIndex % 3 === 1) return ['bottom', 'bottom'];
	if (parallelIndex % 3 === 2) return ['top', 'top'];
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? ['right', 'left'] : ['left', 'right'];
	return dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom'];
}

/**
 * Dựng ô và mũi tên: mỗi trạng thái một ô; ô "Bắt đầu" bên trái trạng thái đầu; mỗi bước đi từ "Bất kỳ" có một nhãn
 * "Bất kỳ" nhỏ ngay trên ô đích; mỗi cặp (bước, trạng thái nguồn) một mũi tên có nhãn tên bước khi `showLabels`.
 */
export function buildGraph(
	m: Pick<EditModel, 'statuses' | 'transitions' | 'initialKey'>,
	opts: { showLabels: boolean; currentKey?: string | null; editable?: boolean },
): { nodes: GraphNode[]; edges: GraphEdge[] } {
	const editable = !!opts.editable;
	const pos = new Map(m.statuses.map(s => [s.key, { x: s.posX * GRAPH_SCALE.x, y: s.posY * GRAPH_SCALE.y }] as const));
	const nodes: GraphNode[] = m.statuses.map(s => ({
		id: s.key,
		type: 'status',
		position: pos.get(s.key)!,
		data: {
			name: s.name || 'Chưa có tên',
			category: s.category,
			current: !!opts.currentKey && opts.currentKey === s.key,
			isInitial: s.key === m.initialKey,
			taskCount: s.taskCount,
		},
		draggable: editable,
		connectable: editable,
		selectable: editable,
	}));
	const edges: GraphEdge[] = [];
	const initial = pos.get(m.initialKey);
	if (initial) {
		nodes.push({
			id: START_NODE_ID,
			type: 'start',
			position: { x: initial.x - 120, y: initial.y + 6 },
			data: { name: 'Bắt đầu' },
			draggable: false,
			connectable: editable,
			selectable: false,
		});
		edges.push({
			id: `start-${m.initialKey}`,
			source: START_NODE_ID,
			target: m.initialKey,
			sourceHandle: 'right',
			targetHandle: 'left',
			type: 'smoothstep',
			markerEnd: 'arrowclosed',
			data: { transitionKey: null },
			selectable: false,
		});
	}
	const pairCount = new Map<string, number>();
	const anyPerTarget = new Map<string, number>();
	for (const t of m.transitions) {
		const to = pos.get(t.toKey);
		if (!to) continue;
		const label = opts.showLabels ? t.name || 'Chưa có tên' : undefined;
		if (t.fromAny) {
			const idx = anyPerTarget.get(t.toKey) ?? 0;
			anyPerTarget.set(t.toKey, idx + 1);
			const id = anyNodeId(t.key);
			nodes.push({
				id,
				type: 'any',
				position: { x: to.x + idx * 76, y: to.y - 64 },
				data: { name: 'Bất kỳ', transitionKey: t.key },
				draggable: false,
				connectable: false,
				selectable: editable,
			});
			edges.push({
				id: `t:${t.key}:any`,
				source: id,
				target: t.toKey,
				sourceHandle: 'bottom',
				targetHandle: 'top',
				label,
				type: 'smoothstep',
				markerEnd: 'arrowclosed',
				data: { transitionKey: t.key },
				selectable: editable,
			});
			continue;
		}
		for (const fromKey of t.fromKeys) {
			const from = pos.get(fromKey);
			if (!from) continue;
			const pair = [fromKey, t.toKey].sort().join('|');
			const idx = pairCount.get(pair) ?? 0;
			pairCount.set(pair, idx + 1);
			const [sourceHandle, targetHandle] = edgeSides(from, to, idx);
			edges.push({
				id: `t:${t.key}:${fromKey}`,
				source: fromKey,
				target: t.toKey,
				sourceHandle,
				targetHandle,
				label,
				type: 'smoothstep',
				markerEnd: 'arrowclosed',
				data: { transitionKey: t.key },
				selectable: editable,
			});
		}
	}
	return { nodes, edges };
}

/** Bước đi vào, đi ra một trạng thái (tab Chữ, panel bên phải). */
export function transitionsOf(m: Pick<EditModel, 'transitions'>, key: string): { incoming: EditTransition[]; outgoing: EditTransition[] } {
	return {
		incoming: m.transitions.filter(t => t.toKey === key),
		outgoing: m.transitions.filter(t => (t.fromAny ? t.toKey !== key : t.fromKeys.includes(key))),
	};
}

/** Chỗ đặt ô trạng thái mới: dưới ô thấp nhất, lệch phải chút để không đè. */
export function nextStatusPosition(statuses: Array<{ posX: number; posY: number }>): { posX: number; posY: number } {
	if (!statuses.length) return { posX: 40, posY: 200 };
	const maxY = Math.max(...statuses.map(s => s.posY));
	const minX = Math.min(...statuses.map(s => s.posX));
	return { posX: minX + 200, posY: maxY + 120 };
}
