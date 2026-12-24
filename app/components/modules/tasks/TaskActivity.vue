<script setup lang="ts">
	import { sanitizeTaskComment } from '~/utils/task-html';
	import { splitAgentMark } from '~/utils/agent-source';
	import AgentSourceLabel from '~/components/modules/agent/AgentSourceLabel.vue';
	import { useAuthStore } from '~/stores/auth';
	import { storeToRefs } from 'pinia';
	import RecruitConfirmModal from '~/components/modules/recruitment/RecruitConfirmModal.vue';
	import TaskCommentEditor from '~/components/modules/tasks/TaskCommentEditor.vue';
	import TaskLinkForm from '~/components/modules/tasks/TaskLinkForm.vue';
	import { useDirectoryStore } from '~/stores/directory';
	import { useTasksService } from '~/services/tasks.service';
	import { activityQueryValue, activityTabOf } from '~/utils/task-nav';
	import { jiraHistoryLines, jiraSourceOf } from '~/utils/task-jira-history';
	import type {
		MentionCandidate,
		TaskActivityItem,
		TaskActivityKind,
		TaskAttachment,
		TaskComment,
		TaskDetail,
		TaskEvent,
	} from '~/types/tasks.types';
	import { formatDateTime, formatTimeAgo } from '~/utils/date';
	import {
		TASK_FILE_ACCEPT,
		TASK_FILE_MAX_MB,
		isBlankHtml,
		linkHost,
		mentionIdsFromHtml,
		safeLinkHref,
		shortDate,
		taskErrorInfo,
		taskFileSize,
		vnToday,
	} from '~/utils/tasks.utils';

	/**
	 * Hoạt động của việc: Tất cả, Bình luận, Lịch sử, mặc định Bình luận (mục 9.2). Ô bình luận dính đáy khung.
	 * Bản nháp giữ trong trình duyệt theo từng việc, lỡ đóng khung vẫn còn.
	 *
	 * Nhắc người không xem được việc: máy chủ vẫn nhận bình luận nhưng người đó không nhận thông báo
	 * (T-06), nên ngay dưới ô soạn hiện câu cảnh báo kèm nút "Thêm làm người theo dõi".
	 */
	const props = defineProps<{ task: TaskDetail; disabled?: boolean; /** Ô soạn dời xuống chân khung (dính đáy). */ composerTo?: string }>();
	const emit = defineEmits<{
		taskChanged: [task: TaskDetail];
		openFile: [attachment: TaskAttachment];
		/** File, link đang chờ gửi kèm bình luận: máy chủ đã nhận nhưng chưa gắn bình luận nào. */
		pendingChange: [ids: number[]];
	}>();

	const service = useTasksService();
	const toast = useToast();
	const directoryStore = useDirectoryStore();
	const { employees } = storeToRefs(directoryStore);
	const today = vnToday();

	/**
	 * Thẻ đang xem nằm trên đường dẫn (`?activity=all|history`, Bình luận thì không ghi), ở khung lẫn trang đầy đủ
	 * (bridge mục 22.1): tải lại trang hay gửi đường dẫn thì mở đúng thẻ. Đổi thẻ thay đường dẫn tại chỗ
	 * (`router.replace`); đóng khung hay đổi việc thì `useTaskPanel` bỏ tham số này.
	 *
	 * Commit 59989a2 (27/11/2026) từng chuyển thẻ vào state riêng của khung để mỗi thẻ giữ phần đã tải, nên mất đọc
	 * `activity`; user chốt 23/12/2026 giữ tham số. Ở đây thẻ đọc từ đường dẫn, còn phần đã tải vẫn giữ theo thẻ
	 * như 59989a2: quay lại thẻ cũ thì hiện ngay, chỉ tải lại khi thẻ đó đã bị đánh dấu cũ (có bình luận mới, việc
	 * vừa đổi). Trang phía sau chỉ đọc đúng tham số của nó (`task`, bộ lọc…), nên đổi `activity` không làm nó tải lại.
	 */
	type Kind = TaskActivityKind;
	interface Loaded {
		items: TaskActivityItem[];
		page: number;
		totalPages: number;
		stale: boolean;
	}
	const route = useRoute();
	const router = useRouter();
	const kind = computed<Kind>(() => activityTabOf(route.query.activity));
	/** Ghi thẻ lên đường dẫn; Bình luận là mặc định nên bỏ tham số. */
	function setKind(k: Kind) {
		if (k === kind.value) return Promise.resolve();
		return router.replace({ query: { ...route.query, activity: activityQueryValue(k) } });
	}
	const loaded = reactive<Partial<Record<Kind, Loaded>>>({});
	const items = computed(() => loaded[kind.value]?.items ?? []);
	const page = computed(() => loaded[kind.value]?.page ?? 1);
	const totalPages = computed(() => loaded[kind.value]?.totalPages ?? 1);
	const loadingKind = ref<Kind | null>(null);
	const loading = computed(() => loadingKind.value === kind.value);
	const loadError = ref('');

	const TABS: Array<{ key: Kind; label: string }> = [
		{ key: 'all', label: 'Tất cả' },
		{ key: 'comments', label: 'Bình luận' },
		{ key: 'history', label: 'Lịch sử' },
	];
	const ALL_KINDS: Kind[] = ['all', 'comments', 'history'];

	async function load(reset = true) {
		const k = kind.value;
		const taskId = props.task.id;
		loadingKind.value = k;
		loadError.value = '';
		try {
			const prev = loaded[k];
			const next = reset || !prev ? 1 : prev.page + 1;
			const res = await service.activity(taskId, { kind: k, page: next, limit: 30 });
			if (taskId !== props.task.id) return;
			// Máy chủ trả mới trước; ô soạn ở đáy nên hiện theo thứ tự thời gian, cũ ở trên.
			const chunk = [...res.data].reverse();
			loaded[k] = { items: next === 1 || !prev ? chunk : [...chunk, ...prev.items], page: next, totalPages: res.meta.totalPages, stale: false };
		} catch (err) {
			if (k === kind.value) loadError.value = taskErrorInfo(err, 'Chưa tải được hoạt động.').message;
		} finally {
			if (loadingKind.value === k) loadingKind.value = null;
		}
	}

	/** Bấm một thẻ: chỉ đổi đường dẫn, phần tải do `watch` bên dưới lo (F5, gửi đường dẫn cũng đi đúng đường đó). */
	function selectKind(k: Kind) {
		loadError.value = '';
		setKind(k);
	}

	/** Đánh dấu các thẻ đã cũ; thẻ đang xem thì tải lại ngay, thẻ kia đợi lúc được mở. */
	function refresh(kinds: Kind[]) {
		for (const k of kinds) {
			const cur = loaded[k];
			if (cur) cur.stale = true;
		}
		if (kinds.includes(kind.value)) load(true);
	}

	// Bình luận mình vừa gửi cũng về qua kênh thời gian thực: bỏ tiếng vọng đó, khỏi tải lại lần hai.
	let sentAt = 0;
	function onRemoteComment() {
		if (Date.now() - sentAt > 3000) refresh(['comments', 'all']);
	}

	/**
	 * Đổi việc thì bỏ phần đã tải của việc cũ và lấy lại bản nháp; đổi thẻ (bấm, Quay lại) thì tải thẻ đó nếu chưa có
	 * hoặc đã cũ. Lần đầu (`onMounted`) tải thẻ đang ghi trên đường dẫn, nên F5 hay gửi đường dẫn mở đúng thẻ.
	 */
	watch(
		() => [props.task.id, kind.value] as const,
		([id], [prevId]) => {
			if (prevId !== id) {
				for (const k of Object.keys(loaded) as Kind[]) delete loaded[k];
				restoreDraft();
			}
			loadError.value = '';
			const cur = loaded[kind.value];
			if (!cur || cur.stale) load(true);
		},
	);
	onMounted(() => {
		restoreDraft();
		load(true);
	});

	defineExpose({
		reload: () => refresh(ALL_KINDS),
		/** Việc vừa đổi (trạng thái, hạn, trường…): Lịch sử và Tất cả có thêm dòng. */
		historyChanged: () => refresh(['history', 'all']),
		onRemoteComment,
	});

	// ─── Bản nháp ───────────────────────────────────────────────────────────
	const draft = ref('');
	// Khoá theo công ty và người dùng: máy dùng chung thì người sau không thấy nháp của người trước.
	const auth = useAuthStore();
	const draftKey = computed(() => `task-comment-draft:${auth.company?.code ?? ''}:${auth.user?.id ?? 0}:${props.task.id}`);
	function restoreDraft() {
		try {
			draft.value = localStorage.getItem(draftKey.value) ?? '';
		} catch {
			draft.value = '';
		}
	}
	let draftTimer: ReturnType<typeof setTimeout> | null = null;
	watch(draft, v => {
		if (draftTimer) clearTimeout(draftTimer);
		draftTimer = setTimeout(() => {
			try {
				if (isBlankHtml(v)) localStorage.removeItem(draftKey.value);
				else localStorage.setItem(draftKey.value, v);
			} catch {
				// Bộ nhớ bị chặn: vẫn gửi được, chỉ không giữ nháp.
			}
		}, 400);
	});

	// ─── Nhắc tên ───────────────────────────────────────────────────────────
	const known = ref<Record<number, MentionCandidate>>({});
	function onMentioned(c: MentionCandidate) {
		known.value = { ...known.value, [c.id]: c };
	}
	const watcherIds = computed(() => new Set(props.task.watchers.map(w => w.id)));
	const cannotView = computed(() =>
		mentionIdsFromHtml(draft.value)
			.map(id => known.value[id])
			.filter((c): c is MentionCandidate => !!c && !c.canView && !watcherIds.value.has(c.id)),
	);
	const addingWatcher = ref<number | null>(null);
	async function addAsWatcher(c: MentionCandidate) {
		addingWatcher.value = c.id;
		try {
			const updated = await service.addWatchers(props.task.id, [c.id]);
			known.value = { ...known.value, [c.id]: { ...c, canView: true } };
			toast.success(`Đã thêm ${c.fullName} làm người theo dõi`);
			emit('taskChanged', updated);
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
		} finally {
			addingWatcher.value = null;
		}
	}

	// ─── File đính kèm của bình luận ────────────────────────────────────────
	const pending = ref<TaskAttachment[]>([]);
	watch(
		() => pending.value.map(a => a.id),
		ids => emit('pendingChange', ids),
	);
	const uploading = ref(0);
	const showDropzone = ref(false);
	const dropFile = ref<File | File[] | null>(null);

	async function uploadFiles(files: File[]) {
		for (const file of files) {
			if (file.size > TASK_FILE_MAX_MB * 1024 * 1024) {
				toast.error(`File ${file.name} quá ${TASK_FILE_MAX_MB} MB, bạn chọn file nhỏ hơn.`);
				continue;
			}
			uploading.value += 1;
			try {
				pending.value.push(await service.uploadAttachment(props.task.id, file));
			} catch (err) {
				toast.error(taskErrorInfo(err).message);
			} finally {
				uploading.value -= 1;
			}
		}
	}

	/** Nút kẹp giấy, Gắn link theo cờ của máy chủ (`permissions.attach`): việc đã huỷ vẫn bình luận được nhưng không gắn. */
	const canAttach = computed(() => props.task.permissions.attach);

	/** Gắn link vào bình luận: tạo link trước, gửi id kèm bình luận như file (bridge mục 4 "Link"). */
	const showLinkForm = ref(false);
	function onLinkPending(a: TaskAttachment) {
		pending.value.push(a);
		showLinkForm.value = false;
	}

	/**
	 * Bỏ một file, link đang chờ gửi. Máy chủ đã nhận nó (chưa gắn bình luận nào), để lại thì nó hiện ở khu File & link
	 * của việc, nên gỡ luôn trên máy chủ.
	 */
	async function dropPending(a: TaskAttachment) {
		pending.value = pending.value.filter(x => x.id !== a.id);
		try {
			await service.removeAttachment(props.task.id, a.id);
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
		}
	}

	watch(dropFile, v => {
		const files = Array.isArray(v) ? v : v ? [v] : [];
		if (!files.length) return;
		dropFile.value = null;
		showDropzone.value = false;
		uploadFiles(files);
	});

	// ─── Gửi, sửa, xoá ──────────────────────────────────────────────────────
	const sending = ref(false);
	const editorRef = ref<InstanceType<typeof TaskCommentEditor> | null>(null);

	async function send() {
		if (sending.value || uploading.value) return;
		if (isBlankHtml(draft.value) && !pending.value.length) {
			toast.warning('Bạn chưa viết gì để gửi.');
			return;
		}
		sending.value = true;
		try {
			const mentionIds = mentionIdsFromHtml(draft.value);
			await service.addComment(props.task.id, {
				body: isBlankHtml(draft.value) ? '' : draft.value,
				mentionIds: mentionIds.length ? mentionIds : undefined,
				attachmentIds: pending.value.length ? pending.value.map(a => a.id) : undefined,
			});
			draft.value = '';
			pending.value = [];
			sentAt = Date.now();
			try {
				localStorage.removeItem(draftKey.value);
			} catch {
				// bỏ qua
			}
			// Đang ở Lịch sử thì sang Bình luận để thấy bình luận vừa gửi (watch tải thẻ đó); Tất cả, Bình luận thì tải lại tại chỗ.
			for (const k of ['comments', 'all'] as Kind[]) {
				const cur = loaded[k];
				if (cur) cur.stale = true;
			}
			if (kind.value === 'history') await setKind('comments');
			else await load(true);
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
		} finally {
			sending.value = false;
		}
	}

	const editingId = ref<number | null>(null);
	const editBody = ref('');
	function startEdit(c: TaskComment) {
		menuFor.value = null;
		editingId.value = c.id;
		editBody.value = c.body ?? '';
	}
	async function saveEdit(c: TaskComment) {
		if (isBlankHtml(editBody.value)) {
			toast.warning('Bình luận không được để trống. Muốn bỏ thì bấm Xoá.');
			return;
		}
		try {
			const mentionIds = mentionIdsFromHtml(editBody.value);
			const updated = await service.updateComment(props.task.id, c.id, { body: editBody.value, mentionIds });
			replaceComment(updated);
			editingId.value = null;
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
		}
	}
	const confirmDelete = ref<TaskComment | null>(null);
	function remove(c: TaskComment) {
		menuFor.value = null;
		confirmDelete.value = c;
	}
	async function doRemove() {
		const c = confirmDelete.value;
		confirmDelete.value = null;
		if (!c) return;
		try {
			await service.removeComment(props.task.id, c.id);
			replaceComment({ ...c, deleted: true, body: null, attachments: [] });
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
		}
	}
	function replaceComment(updated: TaskComment) {
		const it = items.value.find(i => i.comment?.id === updated.id);
		if (it) it.comment = updated;
	}

	const menuFor = ref<number | null>(null);

	/** Chip file, link trong bình luận đã gửi. */
	/** Link mã issue Jira trong Lịch sử: màu, gạch chân như link trong bình luận; mã ngắn nên không ngắt giữa "CMS-" và số. */
	const JIRA_LINK = 'whitespace-nowrap text-brand-600 underline hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300';
	const CHIP =
		'inline-flex max-w-full items-center gap-1 rounded-md border border-gray-200 px-2 py-1 text-xs text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800';

	// ─── Hiển thị ───────────────────────────────────────────────────────────
	function safeHtml(html: string | null): string {
		if (!html) return '';
		// Bình luận cũ có thể là chữ thường không có thẻ: giữ xuống dòng.
		const value = /<[a-z][\s\S]*>/i.test(html) ? html : html.replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]!).replace(/\n/g, '<br>');
		return sanitizeTaskComment(value);
	}

	/** Bình luận do trợ lý soạn: bỏ đuôi `⟦Trợ lý AI⟧ …`, hiện nhãn thay. */
	function commentView(body: string | null) {
		const m = splitAgentMark(body);
		return { html: safeHtml(m.text), viaAgent: m.viaAgent, trace: m.trace };
	}

	function personName(id: unknown): string {
		const n = Number(id);
		return employees.value.find(e => e.id === n)?.fullName ?? 'người khác';
	}

	const FIELD_LABELS: Record<string, string> = {
		title: 'tiêu đề',
		description: 'mô tả',
		priority: 'ưu tiên',
		points: 'điểm',
		startDate: 'ngày bắt đầu',
	};

	/**
	 * Câu riêng thay cho "{loại sự kiện}, {chi tiết}":
	 * - Việc cha đang Chờ nghiệm thu tự về Đang làm vì có người thêm hay mở lại một việc con (bridge mục 3.3a): ghi theo
	 *   việc con gây ra, không ghi như một lần đổi trạng thái thường.
	 * - Thêm, gỡ link.
	 */
	function eventSentence(e: TaskEvent): string | null {
		const p = (e.payload ?? {}) as Record<string, unknown>;
		if (e.type === 'STATUS_CHANGED' && p.action === 'auto_return') {
			const child = typeof p.byChild === 'string' && p.byChild ? ` ${p.byChild}` : '';
			return `${p.childReopened ? 'mở lại' : 'thêm'} việc con${child}, việc quay về Đang làm`;
		}
		// Link (bridge mục 4 "Link", 09/12/2026): ghi "thêm link …", "gỡ link …" thay cho câu của file.
		if ((e.type === 'ATTACHMENT_ADDED' || e.type === 'ATTACHMENT_REMOVED') && p.kind === 'LINK') {
			const name = typeof p.fileName === 'string' && p.fileName ? ` ${p.fileName}` : '';
			return `${e.type === 'ATTACHMENT_ADDED' ? 'thêm' : 'gỡ'} link${name}`;
		}
		return null;
	}

	/** Loại dòng đổi trạng thái: hiện "TESTING → RE-OPEN (Fail on test)" (bridge mục 34.6). */
	const STATUS_EVENTS = new Set<TaskEvent['type']>(['STATUS_CHANGED', 'SUBMITTED', 'ACCEPTED', 'RETURNED', 'REOPENED', 'CANCELLED', 'WITHDRAWN']);

	/**
	 * Tên trạng thái quy trình hai đầu kèm tên bước: "TESTING → RE-OPEN (Fail on test)". Việc cũ trước quy trình tuỳ biến
	 * có `fromName`, `toName` là nhãn nhóm; bước do hệ thống tự chuyển không có tên bước.
	 */
	function statusMove(e: TaskEvent): string {
		if (!STATUS_EVENTS.has(e.type)) return '';
		const from = e.fromName ?? e.fromStatusLabel;
		const to = e.toName ?? e.toStatusLabel;
		if (!from || !to) return '';
		return `${from} → ${to}${e.transitionName ? ` (${e.transitionName})` : ''}`;
	}

	function eventDetail(e: TaskEvent): string {
		const move = statusMove(e);
		const rest = eventDetailBase(e, !!move);
		return [move, rest].filter(Boolean).join('. ');
	}

	/** `hasMove`: đã ghi hai đầu trạng thái, bỏ câu "từ … sang …", "việc về Đang làm" cho khỏi lặp. */
	function eventDetailBase(e: TaskEvent, hasMove: boolean): string {
		const p = (e.payload ?? {}) as Record<string, unknown>;
		const rawReason = splitAgentMark(typeof p.reason === 'string' ? p.reason : '');
		const reason = rawReason.viaAgent ? `${rawReason.text} (soạn qua Trợ lý AI)` : rawReason.text;
		switch (e.type) {
			case 'WITHDRAWN':
				return hasMove ? '' : 'việc về Đang làm';
			case 'DUE_REQUESTED':
				return `xin dời hạn sang ${shortDate(String(p.to ?? ''), today)}${reason ? `. Lý do: ${reason}` : ''}`;
			case 'DUE_REQUEST_DECIDED': {
				const note = typeof p.note === 'string' && p.note ? `. Ghi chú: ${splitAgentMark(p.note).text}` : '';
				if (p.cancelled) return 'phiếu xin dời hạn đã huỷ';
				return `${p.approved ? 'duyệt' : 'không duyệt'} phiếu xin dời hạn${note}`;
			}
			case 'RETURNED':
			case 'REOPENED':
			case 'CANCELLED':
				return [p.byParent ? 'huỷ theo việc cha' : '', reason ? `Lý do: ${reason}` : ''].filter(Boolean).join('. ');
			case 'ACCEPTED': {
				const parts: string[] = [];
				if (typeof p.qualityScore === 'number') parts.push(`chất lượng ${p.qualityScore} sao`);
				if (p.onBehalfOf) parts.push('nghiệm thu thay người nghiệm thu');
				return parts.join(', ');
			}
			case 'DUE_CHANGED':
				return `hạn từ ${shortDate(String(p.from ?? ''), today)} sang ${shortDate(String(p.to ?? ''), today)}${reason ? `. Lý do: ${reason}` : ''}`;
			case 'ASSIGNEE_CHANGED':
				return `từ ${personName(p.from)} sang ${personName(p.to)}${reason ? `. Lý do: ${reason}` : ''}`;
			case 'REVIEWER_CHANGED':
				return `từ ${personName(p.from)} sang ${personName(p.to)}`;
			case 'FIELD_CHANGED': {
				const changes = (p.changes ?? {}) as Record<string, unknown>;
				const names = Object.keys(changes).map(k => FIELD_LABELS[k] ?? k);
				return names.length ? `sửa ${names.join(', ')}` : '';
			}
			case 'ATTACHMENT_ADDED':
			case 'ATTACHMENT_REMOVED':
				return typeof p.fileName === 'string' ? p.fileName : '';
			default:
				if (!hasMove && e.fromStatusLabel && e.toStatusLabel) return `từ ${e.fromStatusLabel} sang ${e.toStatusLabel}`;
				return '';
		}
	}

	onMounted(() => {
		if (!employees.value.length) directoryStore.load().catch(() => {});
	});
</script>

<template>
	<section class="space-y-3" aria-label="Hoạt động">
		<div class="flex items-center justify-between gap-2">
			<h3 class="text-sm font-semibold text-gray-900 dark:text-gray-100">Hoạt động</h3>
			<div class="flex rounded-lg bg-gray-100 p-0.5 text-xs dark:bg-gray-800" role="tablist" aria-label="Lọc hoạt động">
				<button
					v-for="t in TABS"
					:key="t.key"
					type="button"
					role="tab"
					:aria-selected="kind === t.key"
					class="rounded-md px-2.5 py-1 font-medium focus:outline-none focus:ring-2 focus:ring-brand-500"
					:class="kind === t.key ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-900 dark:text-white' : 'text-gray-600 dark:text-gray-400'"
					@click="selectKind(t.key)"
				>
					{{ t.label }}
				</button>
			</div>
		</div>

		<CommonAppButton v-if="page < totalPages" variant="soft" size="xs" :disabled="loading" @click="load(false)">Xem hoạt động cũ hơn</CommonAppButton>

		<div v-if="loading && !items.length" class="space-y-2">
			<div v-for="i in 3" :key="i" class="h-12 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-800" />
		</div>
		<div v-else-if="loadError" class="flex items-center gap-2 text-sm text-rose-600 dark:text-rose-400">
			{{ loadError }}
			<button type="button" class="font-medium underline" @click="load(true)">Thử lại</button>
		</div>
		<p v-else-if="!items.length" class="text-sm text-gray-500 dark:text-gray-400">
			{{
				kind === 'history'
					? 'Chưa có thay đổi nào.'
					: kind === 'all'
						? 'Chưa có hoạt động nào.'
						: 'Chưa có bình luận. Bạn là người đầu tiên trao đổi về việc này.'
			}}
		</p>

		<ol class="space-y-3" data-testid="task-activity">
			<li v-for="it in items" :key="`${it.kind}-${it.comment?.id ?? it.event?.id}`">
				<!-- Bình luận -->
				<div v-if="it.comment" class="flex gap-2.5" :data-comment-id="it.comment.id">
					<CommonAppAvatar :src="it.comment.author.avatarUrl" :name="it.comment.author.fullName" size="sm" />
					<div class="min-w-0 flex-1">
						<div class="flex items-center gap-2">
							<span class="text-sm font-medium text-gray-900 dark:text-gray-100">{{ it.comment.author.fullName }}</span>
							<time class="text-xs text-gray-500 dark:text-gray-400" :title="formatDateTime(it.comment.createdAt)">{{ formatTimeAgo(it.comment.createdAt) }}</time>
							<span v-if="it.comment.editedAt && !it.comment.deleted" class="text-xs text-gray-400" :title="formatDateTime(it.comment.editedAt)">đã sửa</span>
							<div v-if="it.comment.canEdit && !it.comment.deleted && !disabled" class="relative ml-auto">
								<button
									type="button"
									class="flex h-7 w-7 items-center justify-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:hover:bg-gray-800"
									:aria-label="'Sửa hoặc xoá bình luận'"
									:aria-expanded="menuFor === it.comment.id"
									@click="menuFor = menuFor === it.comment.id ? null : it.comment.id"
								>
									<Icon name="heroicons:ellipsis-horizontal" class="h-5 w-5" />
								</button>
								<div
									v-if="menuFor === it.comment.id"
									class="absolute right-0 z-20 mt-1 w-32 rounded-lg border border-gray-200 bg-white py-1 text-sm shadow-lg dark:border-gray-700 dark:bg-gray-900"
									role="menu"
								>
									<button type="button" role="menuitem" class="block w-full px-3 py-1.5 text-left hover:bg-gray-50 dark:hover:bg-gray-800" @click="startEdit(it.comment)">Sửa</button>
									<button type="button" role="menuitem" class="block w-full px-3 py-1.5 text-left text-rose-600 hover:bg-gray-50 dark:hover:bg-gray-800" @click="remove(it.comment)">Xoá</button>
								</div>
							</div>
						</div>
						<p v-if="it.comment.deleted" class="mt-1 text-sm italic text-gray-400">Bình luận đã xoá</p>
						<div v-else-if="editingId === it.comment.id" class="mt-1 rounded-lg border border-gray-300 dark:border-gray-600">
							<TaskCommentEditor v-model="editBody" :task-id="task.id" autofocus @submit="saveEdit(it.comment)" />
							<div class="flex justify-end gap-2 border-t border-gray-100 px-2 py-1.5 dark:border-gray-800">
								<CommonAppButton size="sm" variant="secondary" @click="editingId = null">Huỷ</CommonAppButton>
								<CommonAppButton size="sm" @click="saveEdit(it.comment)">Lưu</CommonAppButton>
							</div>
						</div>
						<template v-else>
							<!-- eslint-disable-next-line vue/no-v-html -- đã lọc bằng sanitizeTaskComment -->
							<div
								class="tt-prose mt-0.5 break-words text-sm text-gray-800 dark:text-gray-200 [&_.task-mention]:font-medium [&_.task-mention]:text-brand-700 dark:[&_.task-mention]:text-brand-300 [&_a]:text-brand-600 [&_a]:underline"
								v-html="commentView(it.comment.body).html"
							/>
							<AgentSourceLabel v-if="commentView(it.comment.body).viaAgent" class="mt-1" :trace="commentView(it.comment.body).trace" />
						</template>
						<ul v-if="it.comment.attachments.length" class="mt-1 flex flex-wrap gap-1.5">
							<li v-for="a in it.comment.attachments" :key="a.id" class="max-w-full">
								<!-- Link: mở thẳng ở tab mới, chỉ có href khi là http(s). -->
								<a
									v-if="a.kind === 'LINK'"
									:href="safeLinkHref(a.linkUrl) ?? undefined"
									target="_blank"
									rel="noopener noreferrer"
									:class="CHIP"
									:title="a.linkUrl ?? undefined"
									data-testid="comment-link-chip"
								>
									<Icon name="heroicons:link" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
									<span class="truncate">{{ a.fileName }}</span>
								</a>
								<button v-else type="button" :class="CHIP" @click="emit('openFile', a)">
									<Icon name="heroicons:paper-clip" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
									<span class="truncate">{{ a.fileName }}</span>
								</button>
							</li>
						</ul>
					</div>
				</div>

				<!-- Sự kiện lịch sử -->
				<div v-else-if="it.event" class="flex gap-2.5 text-sm">
					<span class="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-gray-300 dark:bg-gray-600" aria-hidden="true" />
					<div class="min-w-0 flex-1">
						<p class="break-words text-gray-600 dark:text-gray-300">
							<!-- `{{ ' ' }}`: Vue bỏ khoảng trắng xuống dòng giữa tên và câu, trước đây hiện "PC Admintạo việc". -->
							<span class="font-medium text-gray-800 dark:text-gray-100">{{ it.event.actor?.fullName ?? 'Hệ thống' }}</span>{{ ' ' }}
							<template v-if="eventSentence(it.event)">{{ eventSentence(it.event) }}</template>
							<template v-else>{{ it.event.typeLabel.toLowerCase() }}<template v-if="eventDetail(it.event)">, {{ eventDetail(it.event) }}</template></template>
							<!-- Việc nhập từ Jira (bridge 37.2): mã issue là link khi có `payload.jira.url`, việc nhập cũ chỉ có chữ. -->
							<template v-if="jiraSourceOf(it.event)">
								{{ ' · nhập từ Jira ' }}<a
									v-if="jiraSourceOf(it.event)!.href"
									:href="jiraSourceOf(it.event)!.href!"
									target="_blank"
									rel="noopener noreferrer"
									:class="JIRA_LINK"
									data-testid="jira-source-link"
								>{{ jiraSourceOf(it.event)!.key }}</a><span v-else class="whitespace-nowrap" data-testid="jira-source-key">{{ jiraSourceOf(it.event)!.key }}</span>
							</template>
							<time class="ml-1 text-xs text-gray-400" :title="formatDateTime(it.event.createdAt)">{{ formatTimeAgo(it.event.createdAt) }}</time>
						</p>
						<ul v-if="jiraHistoryLines(it.event).length" class="mt-0.5 space-y-0.5 break-words text-xs text-gray-500 dark:text-gray-400" data-testid="jira-history-lines">
							<li v-for="line in jiraHistoryLines(it.event)" :key="line.id" :data-testid="`jira-line-${line.id}`">
								<span v-if="line.label" class="text-gray-400 dark:text-gray-500">{{ line.label }}:{{ ' ' }}</span>
								<template v-if="'links' in line">
									<template v-for="(l, i) in line.links" :key="`${l.key}-${i}`">
										<template v-if="i">{{ '; ' }}</template>
										<template v-if="l.phrase">{{ l.phrase }}{{ ' ' }}</template>
										<a v-if="l.href" :href="l.href" target="_blank" rel="noopener noreferrer" :class="JIRA_LINK">{{ l.key }}</a>
										<template v-else>{{ l.key }}</template>
										<template v-if="l.summary">{{ ` (${l.summary})` }}</template>
									</template>
								</template>
								<template v-else>{{ line.text }}</template>
							</li>
						</ul>
					</div>
				</div>
			</li>
		</ol>

		<!-- Ô bình luận dính đáy khung: dời sang chân khung chi tiết, ngoài vùng cuộn. -->
		<Teleport v-if="task.permissions.comment && !disabled" defer :to="composerTo || 'body'" :disabled="!composerTo">
		<div data-testid="task-comment-box">
			<div class="rounded-lg border border-gray-300 bg-white focus-within:ring-2 focus-within:ring-brand-500 dark:border-gray-600 dark:bg-gray-800">
				<TaskCommentEditor
					ref="editorRef"
					v-model="draft"
					:task-id="task.id"
					@submit="send"
					@files="uploadFiles"
					@mentioned="onMentioned"
				>
					<template #toolbar>
						<template v-if="canAttach">
							<button
								type="button"
								class="rounded p-1.5 text-gray-500 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:hover:bg-gray-700"
								aria-label="Đính kèm file"
								:aria-expanded="showDropzone"
								@click="showDropzone = !showDropzone"
							>
								<Icon name="heroicons:paper-clip" class="h-4 w-4" />
							</button>
							<!--
								Đính kèm link. Nút chèn link vào chữ của thanh soạn thảo cũng là biểu tượng link, nên nút này luôn có chữ
								"Gắn link" để không nhầm.
							-->
							<CommonAppButton variant="soft" size="xs" class="ml-0.5" :aria-expanded="showLinkForm" data-testid="comment-link-add" @click="showLinkForm = !showLinkForm">
								<Icon name="heroicons:link" class="h-3.5 w-3.5" aria-hidden="true" />Gắn link
							</CommonAppButton>
						</template>
					</template>
				</TaskCommentEditor>
				<div v-if="showDropzone" class="border-t border-gray-100 p-2 dark:border-gray-700">
					<UiFileDropzone v-model="dropFile" :accept="TASK_FILE_ACCEPT" :max-size-mb="TASK_FILE_MAX_MB" multiple />
				</div>
				<div v-if="showLinkForm" class="border-t border-gray-100 p-2 dark:border-gray-700">
					<TaskLinkForm :task-id="task.id" in-comment @added="onLinkPending" @cancel="showLinkForm = false" />
				</div>
				<ul v-if="pending.length || uploading" class="flex flex-wrap gap-1.5 border-t border-gray-100 px-2 py-1.5 dark:border-gray-700" data-testid="comment-pending">
					<li v-for="a in pending" :key="a.id" class="inline-flex max-w-full items-center gap-1 rounded-md bg-gray-100 py-0.5 pl-2 pr-1 text-xs dark:bg-gray-700">
						<Icon :name="a.kind === 'LINK' ? 'heroicons:link' : 'heroicons:paper-clip'" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
						<span class="truncate">{{ a.fileName }}</span>
						<span v-if="a.kind === 'LINK' && linkHost(a.linkUrl) !== a.fileName" class="hidden shrink-0 text-gray-500 sm:inline">· {{ linkHost(a.linkUrl) }}</span>
						<span v-else class="shrink-0 text-gray-500">· {{ taskFileSize(a.size) }}</span>
						<button
							type="button"
							class="shrink-0 rounded p-0.5 text-gray-400 hover:text-rose-600 focus:outline-none focus:ring-2 focus:ring-brand-500"
							:aria-label="`Bỏ ${a.kind === 'LINK' ? 'link' : 'file'} ${a.fileName}`"
							:data-testid="`comment-pending-remove-${a.id}`"
							@click="dropPending(a)"
						>
							<Icon name="heroicons:x-mark" class="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					</li>
					<li v-if="uploading" class="text-xs text-gray-500">Đang tải {{ uploading }} file…</li>
				</ul>
				<div class="flex items-center justify-between gap-2 border-t border-gray-100 px-2 py-1.5 dark:border-gray-700">
					<span class="hidden text-xs text-gray-400 sm:inline">Ctrl+Enter để gửi</span>
					<CommonAppButton size="sm" :loading="sending" :disabled="!!uploading" class="ml-auto" data-testid="task-comment-send" @click="send">Gửi</CommonAppButton>
				</div>
			</div>
			<div
				v-for="c in cannotView"
				:key="c.id"
				data-testid="mention-warning"
				class="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-200"
			>
				<span class="flex-1">{{ c.fullName }} không xem được việc này nên sẽ không nhận thông báo.</span>
				<CommonAppButton
					v-if="task.permissions.manageWatchers"
					size="sm"
					variant="outline"
					:loading="addingWatcher === c.id"
					@click="addAsWatcher(c)"
				>
					Thêm {{ c.fullName }} làm người theo dõi
				</CommonAppButton>
			</div>
		</div>
		</Teleport>
		<RecruitConfirmModal
			v-if="confirmDelete"
			title="Xoá bình luận"
			description="Mọi người sẽ thấy dòng Bình luận đã xoá ở chỗ này."
			confirm-label="Xoá"
			@confirm="doRemove"
			@close="confirmDelete = null"
		/>
	</section>
</template>
