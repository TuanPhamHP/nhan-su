<script setup lang="ts">
	import { storeToRefs } from 'pinia';
	import ExpenseActionDialog, { type ExpenseActionKind } from '~/components/modules/expense/ExpenseActionDialog.vue';
	import ExpenseBeneficiaryDialog from '~/components/modules/expense/ExpenseBeneficiaryDialog.vue';
	import ExpenseStatusBadge from '~/components/modules/expense/ExpenseStatusBadge.vue';
	import ExpenseSubmissions from '~/components/modules/expense/ExpenseSubmissions.vue';
	import ExpenseSubmitDialog from '~/components/modules/expense/ExpenseSubmitDialog.vue';
	import ExpenseTimeline from '~/components/modules/expense/ExpenseTimeline.vue';
	import ApproverChain from '~/components/modules/general-request/ApproverChain.vue';
	import RecruitConfirmModal from '~/components/modules/recruitment/RecruitConfirmModal.vue';
	// `app/services/` không được Nuxt auto-import, chỉ `composables/` và `utils/`.
	import { useExpenseService } from '~/services/expense.service';
	import type { ExpenseAttachment, ExpenseRequestDetail } from '~/types/expense.types';
	import { formatDate } from '~/utils/date';
	import { expenseApproverHint, expenseCodeText, formatVnd } from '~/utils/expense.utils';
	import { dueText, fileSizeText } from '~/utils/general-request.utils';

	/**
	 * Khung chi tiết phiếu tạm ứng, đề nghị thanh toán, trượt từ phải (UI-03). Không phủ nền tối; màn hẹp hơn 1.024 điểm
	 * ảnh thì chiếm cả màn hình, Esc hay nút X thì đóng. Đường dẫn `?id=` của trang mở khung này, nên thông báo mở đúng
	 * phiếu.
	 *
	 * Lô A, B: phần đọc tối thiểu và nút của người lập (Sửa, Gửi duyệt hoặc Nộp lại, Thu hồi, Xoá nháp).
	 *
	 * Lô C: khung rộng hơn để đủ chỗ cho dòng chi, chứng từ, các bước duyệt, dòng thời gian, các lần gửi và phần đổi, khối
	 * tài khoản nhận tiền (tô nổi bật khi khác hồ sơ người lập), giấy in PDF, và nút của người duyệt. Mọi nút hiện theo cờ
	 * `can*` của máy chủ, không tự suy luật duyệt từ vai trò. Mỗi thao tác trả lại chi tiết mới và khung thay thẳng dữ liệu
	 * đó; màn đã cũ (409, cờ đã đổi) thì báo đúng câu máy chủ rồi tải lại.
	 */
	const props = defineProps<{ requestId: number | null }>();
	const emit = defineEmits<{
		close: [];
		/** Phiếu vừa đổi (gửi, thu hồi, duyệt, sửa tài khoản): trang tải lại danh sách. */
		changed: [detail: ExpenseRequestDetail];
		/** Phiếu nháp vừa xoá. */
		deleted: [];
	}>();

	const toast = useToast();
	const service = useExpenseService();
	const authStore = useAuthStore();
	const directoryStore = useDirectoryStore();
	const { employees: directoryEmployees } = storeToRefs(directoryStore);

	// ─── Hộp thoại ────────────────────────────────────────────────────────────────
	type Dialog = 'submit' | 'delete' | 'cancel' | 'beneficiary' | ExpenseActionKind;
	const dialog = ref<Dialog | null>(null);
	const acting = ref(false);
	const actionKind = computed<ExpenseActionKind | null>(() =>
		dialog.value && ['approve', 'reject', 'return', 'transfer', 'reassign', 'override'].includes(dialog.value)
			? (dialog.value as ExpenseActionKind)
			: null,
	);

	const detail = ref<ExpenseRequestDetail | null>(null);
	const loading = ref(false);
	const panelRef = ref<HTMLElement | null>(null);
	let lastFocus: HTMLElement | null = null;
	/** Lần tải mới nhất; người dùng bấm phiếu khác khi lần trước chưa xong thì bỏ kết quả cũ. */
	let loadSeq = 0;

	/**
	 * Tải chi tiết. `soft`: giữ dữ liệu đang hiện trong lúc tải lại (sau một thao tác bị máy chủ từ chối vì màn đã cũ),
	 * tải xong thì báo trang để danh sách cũng tải lại.
	 */
	async function load(id: number, soft = false) {
		const seq = ++loadSeq;
		loading.value = !soft;
		if (!soft) detail.value = null;
		try {
			const data = await service.findOne(id);
			if (seq !== loadSeq) return;
			detail.value = data;
			if (soft) emit('changed', data);
		} catch (e) {
			if (seq !== loadSeq) return;
			toast.error(e instanceof Error ? e.message : 'Chưa mở được phiếu này, bạn thử lại sau ít phút.');
			emit('close');
		} finally {
			if (seq === loadSeq) loading.value = false;
		}
	}

	watch(
		() => props.requestId,
		(id, prev) => {
			dialog.value = null;
			if (id) {
				if (!prev) {
					lastFocus = document.activeElement as HTMLElement | null;
					nextTick(() => panelRef.value?.focus());
				}
				load(id);
			} else {
				loadSeq++;
				detail.value = null;
				loading.value = false;
				if (prev) {
					lastFocus?.focus?.();
					lastFocus = null;
				}
			}
		},
		{ immediate: true },
	);

	function onKey(e: KeyboardEvent) {
		// Hộp thoại bên trong đang mở thì Esc là của hộp đó.
		if (e.key !== 'Escape' || !props.requestId || e.defaultPrevented || dialog.value) return;
		e.preventDefault();
		emit('close');
	}
	onMounted(() => window.addEventListener('keydown', onKey));
	onBeforeUnmount(() => window.removeEventListener('keydown', onKey));

	// ─── Nút của người lập ────────────────────────────────────────────────────────
	const hasOwnerActions = computed(
		() => !!detail.value && (detail.value.canEdit || detail.value.canSubmit || detail.value.canDelete || detail.value.canCancel),
	);

	function edit() {
		if (detail.value) navigateTo(`/tam-ung-thanh-toan/phieu/${detail.value.id}`);
	}

	function onSubmitted(next: ExpenseRequestDetail) {
		dialog.value = null;
		detail.value = next;
		toast.success(next.code ? `Đã gửi phiếu ${next.code}.` : 'Đã gửi phiếu.');
		emit('changed', next);
	}

	async function removeDraft() {
		if (!detail.value) return;
		acting.value = true;
		try {
			await service.remove(detail.value.id);
			dialog.value = null;
			toast.success('Đã xoá phiếu nháp.');
			emit('deleted');
		} catch (e) {
			dialog.value = null;
			toast.error(e instanceof Error ? e.message : 'Chưa xoá được phiếu nháp.');
		} finally {
			acting.value = false;
		}
	}

	async function cancelRequest() {
		if (!detail.value) return;
		acting.value = true;
		try {
			const next = await service.cancel(detail.value.id);
			dialog.value = null;
			detail.value = next;
			toast.success('Đã thu hồi phiếu.');
			emit('changed', next);
		} catch (e) {
			dialog.value = null;
			toast.error(e instanceof Error ? e.message : 'Chưa thu hồi được phiếu.');
			// Cờ có thể đã cũ (vừa có người đồng ý): tải lại để nút khớp máy chủ.
			if (props.requestId) load(props.requestId, true);
		} finally {
			acting.value = false;
		}
	}

	// ─── Nút của người duyệt (theo cờ máy chủ) ────────────────────────────────────
	const hasReviewerActions = computed(() => {
		const d = detail.value;
		return !!d && (d.canApprove || d.canReject || d.canReturn || d.canTransfer || d.canReassign || d.canOverride);
	});
	const approverHint = computed(() => (detail.value ? expenseApproverHint(detail.value) : null));
	const currentDue = computed(() => {
		const step = detail.value?.currentStep;
		return step ? dueText(step.dueAt, step.overdue) : null;
	});

	/** Danh bạ chỉ cần khi chọn người nhận lượt: tải lúc mở hộp chuyển lượt, đổi người duyệt. */
	function openAction(kind: ExpenseActionKind) {
		if (kind === 'transfer' || kind === 'reassign') {
			directoryStore.load().catch((e: unknown) => {
				toast.error(e instanceof Error ? e.message : 'Chưa tải được danh sách nhân viên.');
			});
		}
		dialog.value = kind;
	}

	const people = computed(() =>
		directoryEmployees.value.map(e => ({ id: e.id, fullName: e.fullName, hint: e.department?.name ?? e.employeeCode })),
	);

	function onActionDone(next: ExpenseRequestDetail, message: string) {
		dialog.value = null;
		detail.value = next;
		toast.success(message);
		emit('changed', next);
	}

	/** Màn đã cũ (người khác vừa xử lý, cờ đã đổi ở máy chủ): câu máy chủ đã hiện ở hộp, giờ tải lại chi tiết. */
	function onStale() {
		dialog.value = null;
		if (props.requestId) load(props.requestId, true);
	}

	function onBeneficiaryUpdated(next: ExpenseRequestDetail) {
		const restarted = next.round !== detail.value?.round;
		dialog.value = null;
		detail.value = next;
		toast.success(restarted ? 'Đã sửa tài khoản nhận tiền. Phiếu quay lại duyệt từ bước đầu.' : 'Đã sửa tài khoản nhận tiền.');
		emit('changed', next);
	}

	// ─── Chứng từ và giấy in ──────────────────────────────────────────────────────
	const attachmentBusy = ref<number | null>(null);

	/** Chỗ gắn của chứng từ: dòng theo thứ tự trên phiếu, hoặc chứng từ chung. */
	function attachmentPlace(attachment: ExpenseAttachment): string {
		if (attachment.lineId == null) return 'Chứng từ chung';
		const line = detail.value?.lines.find(l => l.id === attachment.lineId);
		return line ? `Dòng ${line.order}: ${line.content}` : 'Dòng đã bỏ';
	}

	const sortedAttachments = computed(() => {
		const lines = detail.value?.lines ?? [];
		const orderOf = (a: ExpenseAttachment) =>
			a.lineId == null ? Number.MAX_SAFE_INTEGER : (lines.find(l => l.id === a.lineId)?.order ?? Number.MAX_SAFE_INTEGER - 1);
		return [...(detail.value?.attachments ?? [])].sort((a, b) => orderOf(a) - orderOf(b) || a.id - b.id);
	});

	/** Link chứng từ sống một giờ nên xin lúc bấm. Mở cửa sổ trước khi chờ mạng, kẻo trình duyệt chặn cửa sổ bật lên. */
	async function openAttachment(attachment: ExpenseAttachment) {
		if (!detail.value) return;
		attachmentBusy.value = attachment.id;
		const win = window.open('', '_blank');
		// Tab mở trước để không bị chặn; cắt tham chiếu ngược về trang này như `noopener`.
		if (win) win.opener = null;
		try {
			const { url } = await service.attachmentUrl(detail.value.id, attachment.id);
			if (win) win.location.href = url;
			else window.location.href = url;
		} catch (e) {
			win?.close();
			toast.error(e instanceof Error ? e.message : 'Chưa mở được chứng từ.');
		} finally {
			attachmentBusy.value = null;
		}
	}

	const printing = ref(false);

	/** Giấy in cần token nên tải bằng `fetch` rồi mở blob ở tab mới (thẻ `<a href>` không gửi được token). */
	async function printPdf() {
		if (!detail.value || printing.value) return;
		printing.value = true;
		const win = window.open('', '_blank');
		// Tab mở trước để không bị chặn; cắt tham chiếu ngược về trang này như `noopener`.
		if (win) win.opener = null;
		try {
			const blob = await service.printPdf(detail.value.id);
			const url = URL.createObjectURL(blob);
			if (win) win.location.href = url;
			else window.open(url, '_blank');
			setTimeout(() => URL.revokeObjectURL(url), 60_000);
		} catch (e) {
			win?.close();
			toast.error(e instanceof Error ? e.message : 'Chưa tạo được giấy in.');
		} finally {
			printing.value = false;
		}
	}

	const submitterText = computed(() => {
		const employee = detail.value?.employee;
		return employee ? `${employee.fullName} · ${employee.code}` : 'Không rõ người lập';
	});
</script>

<template>
	<Teleport to="body">
		<Transition
			enter-active-class="transition duration-200 ease-out"
			enter-from-class="translate-x-full"
			enter-to-class="translate-x-0"
			leave-active-class="transition duration-150 ease-in"
			leave-from-class="translate-x-0"
			leave-to-class="translate-x-full"
		>
			<aside
				v-if="requestId"
				ref="panelRef"
				tabindex="-1"
				role="dialog"
				:aria-label="detail ? `Chi tiết phiếu ${expenseCodeText(detail.code)}` : 'Chi tiết phiếu'"
				data-testid="expense-panel"
				class="fixed inset-y-0 right-0 z-[56] flex w-full flex-col bg-white shadow-2xl outline-none lg:w-[760px] lg:border-l lg:border-gray-200 dark:bg-gray-900 dark:lg:border-gray-700"
			>
				<!-- Đầu khung -->
				<div class="flex items-start justify-between gap-3 border-b border-gray-200 px-4 py-4 dark:border-gray-700 sm:px-5">
					<div class="min-w-0">
						<template v-if="detail">
							<p class="text-xs font-medium text-gray-500 dark:text-gray-400">
								{{ expenseCodeText(detail.code) }} · {{ detail.kindLabel }}
								<template v-if="detail.legacyCode"> · Số cũ {{ detail.legacyCode }}</template>
							</p>
							<h2 class="mt-0.5 break-words text-lg font-semibold text-gray-900 dark:text-white">{{ detail.title }}</h2>
						</template>
						<template v-else>
							<div class="h-3 w-32 animate-pulse rounded bg-gray-100 dark:bg-gray-800" />
							<div class="mt-2 h-5 w-56 animate-pulse rounded bg-gray-100 dark:bg-gray-800" />
						</template>
					</div>
					<div class="flex flex-shrink-0 items-center gap-1">
						<button
							v-if="detail"
							type="button"
							class="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-gray-600 hover:bg-gray-100 hover:text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:opacity-50 dark:text-gray-300 dark:hover:bg-gray-800"
							:disabled="printing"
							aria-label="In giấy đề nghị"
							data-testid="expense-print"
							@click="printPdf"
						>
							<Icon :name="printing ? 'heroicons:arrow-path' : 'heroicons:printer'" class="h-5 w-5" :class="printing ? 'animate-spin' : ''" />
							<span class="hidden sm:inline">In giấy</span>
						</button>
						<button
							type="button"
							class="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:hover:bg-gray-800"
							aria-label="Đóng khung chi tiết"
							data-testid="expense-panel-close"
							@click="emit('close')"
						>
							<Icon name="heroicons:x-mark" class="h-5 w-5" />
						</button>
					</div>
				</div>

				<!-- Đang tải -->
				<div v-if="loading" class="space-y-3 p-5" data-testid="expense-panel-loading">
					<div v-for="i in 5" :key="i" class="h-12 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />
				</div>

				<div v-else-if="detail" class="flex-1 space-y-5 overflow-y-auto px-4 py-5 pb-24 sm:px-5 sm:pb-6">
					<!-- Khối của người duyệt, theo cờ máy chủ -->
					<div
						v-if="hasReviewerActions"
						class="rounded-xl border border-brand-200 bg-brand-50/60 p-4 dark:border-brand-900/50 dark:bg-brand-900/10"
						data-testid="expense-reviewer-actions"
					>
						<p v-if="approverHint" class="text-sm font-medium text-gray-900 dark:text-white">{{ approverHint }}</p>
						<p
							v-if="currentDue"
							class="mt-0.5 text-xs"
							:class="detail.currentStep?.overdue ? 'font-medium text-rose-600 dark:text-rose-400' : 'text-gray-500 dark:text-gray-400'"
						>
							{{ currentDue }}
						</p>
						<div class="mt-3 flex flex-wrap gap-2">
							<CommonAppButton v-if="detail.canApprove" size="sm" data-testid="expense-action-approve" @click="openAction('approve')">
								Đồng ý
							</CommonAppButton>
							<CommonAppButton
								v-if="detail.canReject"
								size="sm"
								variant="danger_outline"
								data-testid="expense-action-reject"
								@click="openAction('reject')"
							>
								Từ chối
							</CommonAppButton>
							<CommonAppButton
								v-if="detail.canReturn"
								size="sm"
								variant="secondary"
								data-testid="expense-action-return"
								@click="openAction('return')"
							>
								Trả lại
							</CommonAppButton>
							<CommonAppButton
								v-if="detail.canTransfer"
								size="sm"
								variant="secondary"
								data-testid="expense-action-transfer"
								@click="openAction('transfer')"
							>
								Chuyển lượt
							</CommonAppButton>
							<CommonAppButton
								v-if="detail.canReassign"
								size="sm"
								variant="secondary"
								data-testid="expense-action-reassign"
								@click="openAction('reassign')"
							>
								Đổi người duyệt
							</CommonAppButton>
							<CommonAppButton
								v-if="detail.canOverride"
								size="sm"
								variant="primary_outline"
								data-testid="expense-action-override"
								@click="openAction('override')"
							>
								Duyệt thay
							</CommonAppButton>
						</div>
					</div>

					<!-- Nút của người lập, theo cờ máy chủ -->
					<div v-if="hasOwnerActions" class="flex flex-wrap gap-2" data-testid="expense-owner-actions">
						<CommonAppButton v-if="detail.canEdit" size="sm" variant="secondary" data-testid="expense-action-edit" @click="edit">
							<Icon name="heroicons:pencil-square" class="mr-1 h-4 w-4" />
							Sửa
						</CommonAppButton>
						<CommonAppButton v-if="detail.canSubmit" size="sm" data-testid="expense-action-submit" @click="dialog = 'submit'">
							{{ detail.status === 'RETURNED' ? 'Nộp lại' : 'Gửi duyệt' }}
						</CommonAppButton>
						<CommonAppButton
							v-if="detail.canCancel"
							size="sm"
							variant="danger_outline"
							data-testid="expense-action-cancel"
							@click="dialog = 'cancel'"
						>
							Thu hồi
						</CommonAppButton>
						<CommonAppButton
							v-if="detail.canDelete"
							size="sm"
							variant="danger_outline"
							data-testid="expense-action-delete"
							@click="dialog = 'delete'"
						>
							Xoá nháp
						</CommonAppButton>
					</div>

					<!-- Trạng thái và tổng tiền -->
					<div class="rounded-xl border border-gray-200 p-4 dark:border-gray-700">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<ExpenseStatusBadge :status="detail.status" :status-label="detail.statusLabel" />
							<span class="text-xs text-gray-500 dark:text-gray-400">{{ detail.category.name }}</span>
						</div>
						<p class="mt-3 text-xs text-gray-500 dark:text-gray-400">Tổng tiền</p>
						<p class="text-2xl font-bold text-gray-900 dark:text-white">{{ formatVnd(detail.amount) }}</p>
						<p class="mt-0.5 text-sm text-gray-500 dark:text-gray-400">{{ detail.amountInWords }}</p>
						<p v-if="detail.currentStep" class="mt-2 text-sm text-gray-700 dark:text-gray-200">
							Đang chờ bước {{ detail.currentStep.order }}: {{ detail.currentStep.name }}
							<span class="text-gray-500 dark:text-gray-400">
								· {{ detail.currentStep.approvers.map(p => p.fullName).join(', ') || 'chưa có người giữ lượt' }}
							</span>
						</p>
					</div>

					<!-- Người lập -->
					<dl class="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
						<div>
							<dt class="text-xs text-gray-500 dark:text-gray-400">Người lập</dt>
							<dd class="mt-0.5 font-medium text-gray-900 dark:text-white">{{ submitterText }}</dd>
						</div>
						<div>
							<dt class="text-xs text-gray-500 dark:text-gray-400">Phòng</dt>
							<dd class="mt-0.5 text-gray-900 dark:text-white">{{ detail.department?.name ?? '—' }}</dd>
						</div>
						<div>
							<dt class="text-xs text-gray-500 dark:text-gray-400">Ngày gửi</dt>
							<dd class="mt-0.5 text-gray-900 dark:text-white">
								{{ detail.submittedAt ? formatDate(detail.submittedAt) : 'Chưa gửi' }}
							</dd>
						</div>
						<div v-if="detail.paymentDeadline">
							<dt class="text-xs text-gray-500 dark:text-gray-400">Hạn thanh toán</dt>
							<dd class="mt-0.5 text-gray-900 dark:text-white">{{ formatDate(detail.paymentDeadline) }}</dd>
						</div>
						<div v-if="detail.description" class="sm:col-span-2">
							<dt class="text-xs text-gray-500 dark:text-gray-400">Mô tả</dt>
							<dd class="mt-0.5 whitespace-pre-line break-words text-gray-900 dark:text-white">{{ detail.description }}</dd>
						</div>
					</dl>

					<!-- Tài khoản nhận tiền -->
					<section
						class="rounded-xl border p-4"
						:class="
							detail.beneficiaryDiffersFromProfile
								? 'border-amber-300 bg-amber-50 dark:border-amber-700/60 dark:bg-amber-900/15'
								: 'border-gray-200 dark:border-gray-700'
						"
						data-testid="expense-beneficiary-block"
						:data-differs="detail.beneficiaryDiffersFromProfile ? 'true' : 'false'"
					>
						<div class="flex flex-wrap items-start justify-between gap-2">
							<h3 class="text-sm font-semibold text-gray-900 dark:text-white">Tài khoản nhận tiền</h3>
							<CommonAppButton
								v-if="detail.canEditBeneficiary"
								size="sm"
								variant="secondary"
								data-testid="expense-action-beneficiary"
								@click="dialog = 'beneficiary'"
							>
								<Icon name="heroicons:pencil-square" class="mr-1 h-4 w-4" />
								Sửa tài khoản nhận tiền
							</CommonAppButton>
						</div>
						<p
							v-if="detail.beneficiaryDiffersFromProfile"
							class="mt-2 flex items-start gap-2 text-sm font-medium text-amber-900 dark:text-amber-200"
							data-testid="expense-beneficiary-differs"
						>
							<Icon name="heroicons:exclamation-triangle" class="mt-0.5 h-4 w-4 flex-shrink-0" />
							Tài khoản nhận tiền khác hồ sơ của người lập. Bạn đối chiếu kỹ trước khi duyệt.
						</p>
						<dl class="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
							<div>
								<dt class="text-xs text-gray-500 dark:text-gray-400">Người nhận</dt>
								<dd class="mt-0.5 break-words font-medium text-gray-900 dark:text-white">{{ detail.beneficiaryName || '—' }}</dd>
							</div>
							<div>
								<dt class="text-xs text-gray-500 dark:text-gray-400">Số tài khoản</dt>
								<dd class="mt-0.5 break-all font-medium text-gray-900 dark:text-white">{{ detail.bankAccountNumber || '—' }}</dd>
							</div>
							<div>
								<dt class="text-xs text-gray-500 dark:text-gray-400">Ngân hàng</dt>
								<dd class="mt-0.5 break-words text-gray-900 dark:text-white">{{ detail.bankName || '—' }}</dd>
							</div>
							<div>
								<dt class="text-xs text-gray-500 dark:text-gray-400">Chi nhánh</dt>
								<dd class="mt-0.5 break-words text-gray-900 dark:text-white">{{ detail.bankBranch || '—' }}</dd>
							</div>
						</dl>
					</section>

					<!-- Các dòng chi -->
					<section>
						<h3 class="text-sm font-semibold text-gray-900 dark:text-white">Các dòng chi</h3>
						<p v-if="!detail.lines.length" class="mt-2 text-sm text-gray-500 dark:text-gray-400">Phiếu chưa có dòng chi nào.</p>
						<ul
							v-else
							class="mt-2 divide-y divide-gray-100 rounded-xl border border-gray-200 dark:divide-gray-800 dark:border-gray-700"
							data-testid="expense-lines"
						>
							<li v-for="line in detail.lines" :key="line.id" class="flex items-start justify-between gap-3 px-4 py-3">
								<div class="min-w-0">
									<p class="break-words text-sm text-gray-900 dark:text-white">{{ line.order }}. {{ line.content }}</p>
									<p v-if="line.invoiceNumber" class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
										Số hoá đơn {{ line.invoiceNumber }}
									</p>
									<p v-if="line.note" class="mt-0.5 break-words text-xs text-gray-500 dark:text-gray-400">{{ line.note }}</p>
								</div>
								<span class="whitespace-nowrap text-sm font-medium text-gray-900 dark:text-white">{{ formatVnd(line.amount) }}</span>
							</li>
							<li class="flex items-center justify-between gap-3 bg-gray-50 px-4 py-3 dark:bg-gray-800/50">
								<span class="text-sm font-semibold text-gray-700 dark:text-gray-200">Cộng</span>
								<span class="whitespace-nowrap text-sm font-semibold text-gray-900 dark:text-white">{{ formatVnd(detail.amount) }}</span>
							</li>
						</ul>
					</section>

					<!-- Chứng từ -->
					<section>
						<h3 class="text-sm font-semibold text-gray-900 dark:text-white">
							Chứng từ
							<span class="font-normal text-gray-500 dark:text-gray-400">({{ detail.attachments.length }})</span>
						</h3>
						<p v-if="!detail.attachments.length" class="mt-2 text-sm text-gray-500 dark:text-gray-400">Phiếu chưa có chứng từ nào.</p>
						<ul v-else class="mt-2 space-y-2" data-testid="expense-attachments">
							<li
								v-for="attachment in sortedAttachments"
								:key="attachment.id"
								class="flex items-center justify-between gap-3 rounded-lg border border-gray-100 bg-gray-50 px-3 py-2 dark:border-gray-700 dark:bg-gray-800"
							>
								<div class="flex min-w-0 items-center gap-2">
									<Icon
										:name="attachment.mimeType === 'application/pdf' ? 'heroicons:document-text' : 'heroicons:photo'"
										class="h-4 w-4 flex-shrink-0 text-gray-400"
									/>
									<div class="min-w-0">
										<p class="truncate text-sm font-medium text-gray-900 dark:text-white" :title="attachment.fileName">
											{{ attachment.fileName }}
										</p>
										<p class="truncate text-xs text-gray-500 dark:text-gray-400">
											{{ attachmentPlace(attachment) }} · {{ fileSizeText(attachment.size) }}
										</p>
									</div>
								</div>
								<CommonAppButton
									size="sm"
									variant="secondary"
									:loading="attachmentBusy === attachment.id"
									data-testid="expense-attachment-open"
									@click="openAttachment(attachment)"
								>
									Xem
								</CommonAppButton>
							</li>
						</ul>
					</section>

					<!-- Các bước duyệt -->
					<section v-if="detail.status !== 'DRAFT'">
						<h3 class="mb-3 text-sm font-semibold text-gray-900 dark:text-white">
							Các bước duyệt
							<span v-if="detail.round > 1" class="font-normal text-gray-500 dark:text-gray-400">(vòng {{ detail.round }})</span>
						</h3>
						<div data-testid="expense-steps">
							<ApproverChain
								:steps="detail.steps"
								:creator-name="detail.employee?.fullName"
								:current-step-order="detail.currentStep?.order ?? null"
							/>
						</div>
					</section>

					<!-- Dòng thời gian -->
					<section v-if="detail.status !== 'DRAFT'">
						<h3 class="mb-3 text-sm font-semibold text-gray-900 dark:text-white">Dòng thời gian</h3>
						<ExpenseTimeline :timeline="detail.timeline" :round="detail.round" :steps="detail.steps" />
					</section>

					<!-- Các lần gửi -->
					<section v-if="detail.submittedAt">
						<h3 class="mb-3 text-sm font-semibold text-gray-900 dark:text-white">Các lần gửi</h3>
						<ExpenseSubmissions :request-id="detail.id" :reload-key="`${detail.round}-${detail.updatedAt}`" />
					</section>
				</div>
			</aside>
		</Transition>
	</Teleport>

	<ExpenseSubmitDialog
		v-if="dialog === 'submit' && detail"
		:request-id="detail.id"
		:resubmit="detail.status === 'RETURNED'"
		@submitted="onSubmitted"
		@close="dialog = null"
	/>
	<RecruitConfirmModal
		v-if="dialog === 'delete' && detail"
		title="Xoá phiếu nháp?"
		:description="`Phiếu nháp “${detail.title}” cùng các dòng và chứng từ sẽ bị xoá, không lấy lại được.`"
		confirm-label="Xoá nháp"
		:loading="acting"
		@confirm="removeDraft"
		@close="dialog = null"
	/>
	<RecruitConfirmModal
		v-if="dialog === 'cancel' && detail"
		title="Thu hồi phiếu?"
		:description="`Phiếu ${expenseCodeText(detail.code)} sẽ dừng duyệt và chuyển sang Đã thu hồi. Muốn xin lại thì bạn lập phiếu mới.`"
		confirm-label="Thu hồi"
		:loading="acting"
		@confirm="cancelRequest"
		@close="dialog = null"
	/>
	<ExpenseActionDialog
		v-if="actionKind && detail"
		:kind="actionKind"
		:detail="detail"
		:people="people"
		:self-id="authStore.user?.id ?? null"
		@updated="onActionDone"
		@stale="onStale"
		@close="dialog = null"
	/>
	<ExpenseBeneficiaryDialog
		v-if="dialog === 'beneficiary' && detail"
		:detail="detail"
		@updated="onBeneficiaryUpdated"
		@stale="onStale"
		@close="dialog = null"
	/>
</template>
