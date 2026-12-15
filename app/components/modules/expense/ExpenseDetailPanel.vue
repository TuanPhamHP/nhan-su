<script setup lang="ts">
	import ExpenseStatusBadge from '~/components/modules/expense/ExpenseStatusBadge.vue';
	import ExpenseSubmitDialog from '~/components/modules/expense/ExpenseSubmitDialog.vue';
	import RecruitConfirmModal from '~/components/modules/recruitment/RecruitConfirmModal.vue';
	// `app/services/` không được Nuxt auto-import, chỉ `composables/` và `utils/`.
	import { useExpenseService } from '~/services/expense.service';
	import type { ExpenseRequestDetail } from '~/types/expense.types';
	import { formatDate } from '~/utils/date';
	import { expenseCodeText, formatVnd } from '~/utils/expense.utils';

	/**
	 * Khung chi tiết phiếu tạm ứng, đề nghị thanh toán, trượt từ phải (lô A, V-13). Cùng kiểu với khung chi tiết việc
	 * (`TaskDetailPanel`): không phủ nền tối, màn hẹp hơn 1.024 điểm ảnh thì chiếm cả màn hình, Esc hay nút X thì đóng.
	 *
	 * Lô A chỉ có phần đọc tối thiểu: số hiệu, loại, tiêu đề, trạng thái, tổng tiền, người lập, các dòng chi. Không tải
	 * được (phiếu không có, không được xem, mất mạng) thì báo đúng câu máy chủ bằng toast rồi đóng khung, không để màn
	 * trắng.
	 *
	 * Lô B thêm nút của người lập, hiện theo cờ máy chủ chứ không tự suy: Sửa (`canEdit`), Gửi duyệt hoặc Nộp lại
	 * (`canSubmit`), Xoá nháp (`canDelete`), Thu hồi (`canCancel`); hai nút cuối hỏi xác nhận. Nút của người duyệt để lô C.
	 */
	const props = defineProps<{ requestId: number | null }>();
	const emit = defineEmits<{
		close: [];
		/** Phiếu vừa đổi (gửi, thu hồi): trang tải lại danh sách. */
		changed: [detail: ExpenseRequestDetail];
		/** Phiếu nháp vừa xoá. */
		deleted: [];
	}>();

	const toast = useToast();
	const service = useExpenseService();

	const detail = ref<ExpenseRequestDetail | null>(null);
	const loading = ref(false);
	const panelRef = ref<HTMLElement | null>(null);
	let lastFocus: HTMLElement | null = null;
	/** Lần tải mới nhất; người dùng bấm phiếu khác khi lần trước chưa xong thì bỏ kết quả cũ. */
	let loadSeq = 0;

	async function load(id: number) {
		const seq = ++loadSeq;
		loading.value = true;
		detail.value = null;
		try {
			const data = await service.findOne(id);
			if (seq === loadSeq) detail.value = data;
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
	const dialog = ref<'submit' | 'delete' | 'cancel' | null>(null);
	const acting = ref(false);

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
			if (props.requestId) load(props.requestId);
		} finally {
			acting.value = false;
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
				class="fixed inset-y-0 right-0 z-[56] flex w-full flex-col bg-white shadow-2xl outline-none lg:w-[560px] lg:border-l lg:border-gray-200 dark:bg-gray-900 dark:lg:border-gray-700"
			>
				<!-- Đầu khung -->
				<div class="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4 dark:border-gray-700">
					<div class="min-w-0">
						<template v-if="detail">
							<p class="text-xs font-medium text-gray-500 dark:text-gray-400">
								{{ expenseCodeText(detail.code) }} · {{ detail.kindLabel }}
							</p>
							<h2 class="mt-0.5 text-lg font-semibold text-gray-900 dark:text-white">{{ detail.title }}</h2>
						</template>
						<template v-else>
							<div class="h-3 w-32 animate-pulse rounded bg-gray-100 dark:bg-gray-800" />
							<div class="mt-2 h-5 w-56 animate-pulse rounded bg-gray-100 dark:bg-gray-800" />
						</template>
					</div>
					<button
						type="button"
						class="flex-shrink-0 rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:hover:bg-gray-800"
						aria-label="Đóng khung chi tiết"
						data-testid="expense-panel-close"
						@click="emit('close')"
					>
						<Icon name="heroicons:x-mark" class="h-5 w-5" />
					</button>
				</div>

				<!-- Đang tải -->
				<div v-if="loading" class="space-y-3 p-5" data-testid="expense-panel-loading">
					<div v-for="i in 4" :key="i" class="h-12 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />
				</div>

				<div v-else-if="detail" class="flex-1 space-y-5 overflow-y-auto p-5 pb-24 sm:pb-5">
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
					</dl>

					<!-- Các dòng chi -->
					<section>
						<h3 class="text-sm font-semibold text-gray-900 dark:text-white">Các dòng chi</h3>
						<p v-if="!detail.lines.length" class="mt-2 text-sm text-gray-500 dark:text-gray-400">
							Phiếu chưa có dòng chi nào.
						</p>
						<ul
							v-else
							class="mt-2 divide-y divide-gray-100 rounded-xl border border-gray-200 dark:divide-gray-800 dark:border-gray-700"
						>
							<li v-for="line in detail.lines" :key="line.id" class="flex items-start justify-between gap-3 px-4 py-3">
								<div class="min-w-0">
									<p class="text-sm text-gray-900 dark:text-white">{{ line.order }}. {{ line.content }}</p>
									<p v-if="line.invoiceNumber" class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
										Số hoá đơn {{ line.invoiceNumber }}
									</p>
									<p v-if="line.note" class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{{ line.note }}</p>
								</div>
								<span class="whitespace-nowrap text-sm font-medium text-gray-900 dark:text-white">
									{{ formatVnd(line.amount) }}
								</span>
							</li>
							<li class="flex items-center justify-between gap-3 bg-gray-50 px-4 py-3 dark:bg-gray-800/50">
								<span class="text-sm font-semibold text-gray-700 dark:text-gray-200">Cộng</span>
								<span class="whitespace-nowrap text-sm font-semibold text-gray-900 dark:text-white">
									{{ formatVnd(detail.amount) }}
								</span>
							</li>
						</ul>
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
</template>
