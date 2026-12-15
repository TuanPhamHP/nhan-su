<script setup lang="ts">
	// `app/services/` không được Nuxt auto-import, chỉ `composables/` và `utils/`.
	import { useExpenseService } from '~/services/expense.service';
	import type { ExpenseRequestDetail } from '~/types/expense.types';
	import {
		expenseBeneficiaryFormFromDetail,
		expenseBeneficiaryNeedsRestart,
		expenseBeneficiaryPayload,
		expenseErrorCode,
		expenseErrorIsStale,
		type ExpenseBeneficiaryForm,
	} from '~/utils/expense.utils';

	/**
	 * Kế toán sửa người nhận, tài khoản của phiếu tạm ứng (V-25), chỉ mở khi chi tiết có `canEditBeneficiary`.
	 *
	 * Bốn ô điền sẵn giá trị đang có, kèm lý do bắt buộc. Phiếu đang chờ duyệt hoặc đã duyệt thì sửa xong phải duyệt lại từ
	 * bước đầu, nên hộp hỏi lại một lần trước khi gửi. Mọi lỗi (bốn ô y như cũ, phiếu của chính mình, phiếu không sửa được)
	 * hiện đúng câu máy chủ.
	 */
	const props = defineProps<{ detail: ExpenseRequestDetail }>();

	const emit = defineEmits<{
		updated: [detail: ExpenseRequestDetail];
		stale: [];
		close: [];
	}>();

	const toast = useToast();
	const service = useExpenseService();

	const form = ref<ExpenseBeneficiaryForm>(expenseBeneficiaryFormFromDetail(props.detail));
	const confirming = ref(false);
	const submitting = ref(false);
	const error = ref<string | null>(null);

	const needsRestart = computed(() => expenseBeneficiaryNeedsRestart(props.detail.status));

	function next() {
		error.value = null;
		if (!form.value.note.trim()) {
			error.value = 'Bạn ghi lý do sửa tài khoản trước đã.';
			return;
		}
		if (needsRestart.value) confirming.value = true;
		else send();
	}

	async function send() {
		submitting.value = true;
		try {
			const detail = await service.updateBeneficiary(props.detail.id, expenseBeneficiaryPayload(form.value));
			emit('updated', detail);
		} catch (e) {
			const message = e instanceof Error ? e.message : 'Chưa sửa được tài khoản nhận tiền.';
			toast.error(message);
			confirming.value = false;
			if (expenseErrorIsStale(expenseErrorCode(e))) emit('stale');
			else error.value = message;
		} finally {
			submitting.value = false;
		}
	}

	useEscapeKey(() => {
		if (submitting.value) return;
		if (confirming.value) confirming.value = false;
		else emit('close');
	});

	const inputClass =
		'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
	const labelClass = 'block text-sm font-medium text-gray-700 dark:text-gray-300';
</script>

<template>
	<Teleport to="body">
		<div
			class="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
			data-testid="expense-beneficiary-dialog"
			@click.self="!submitting && emit('close')"
		>
			<div
				role="dialog"
				aria-modal="true"
				aria-label="Sửa tài khoản nhận tiền"
				class="flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-xl dark:bg-gray-900 sm:max-w-lg sm:rounded-2xl"
			>
				<div class="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4 dark:border-gray-700">
					<div class="min-w-0">
						<h2 class="text-base font-semibold text-gray-900 dark:text-white">
							{{ confirming ? 'Duyệt lại từ bước đầu?' : 'Sửa tài khoản nhận tiền' }}
						</h2>
						<p class="mt-0.5 truncate text-sm text-gray-500 dark:text-gray-400">{{ detail.code ?? 'Nháp' }} · {{ detail.title }}</p>
					</div>
					<button
						type="button"
						class="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800"
						aria-label="Đóng"
						:disabled="submitting"
						@click="emit('close')"
					>
						<Icon name="heroicons:x-mark" class="h-5 w-5" />
					</button>
				</div>

				<!-- Hỏi lại khi phiếu phải duyệt lại -->
				<div v-if="confirming" class="space-y-3 px-5 py-4" data-testid="expense-beneficiary-confirm">
					<p class="text-sm font-medium text-gray-900 dark:text-white">Phiếu sẽ quay lại duyệt từ bước đầu. Bạn sửa tài khoản?</p>
					<p class="text-sm text-gray-600 dark:text-gray-300">
						Người lập nhận thông báo kèm ngân hàng mới và bốn số cuối tài khoản. Những người đã đồng ý phải duyệt lại.
					</p>
				</div>

				<div v-else class="flex-1 space-y-4 overflow-y-auto px-5 py-4">
					<p class="text-sm text-gray-600 dark:text-gray-300">
						Bạn sửa ô cần đổi, ô để trống sẽ bị xoá. Người lập nhận thông báo về lần sửa này.
						<template v-if="needsRestart"> Phiếu đang duyệt hoặc đã duyệt sẽ quay lại duyệt từ bước đầu.</template>
					</p>
					<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
						<div class="space-y-1">
							<label :class="labelClass" for="expense-bnf-name">Người nhận</label>
							<input id="expense-bnf-name" v-model="form.beneficiaryName" type="text" maxlength="150" :class="inputClass" />
						</div>
						<div class="space-y-1">
							<label :class="labelClass" for="expense-bnf-account">Số tài khoản</label>
							<input
								id="expense-bnf-account"
								v-model="form.bankAccountNumber"
								type="text"
								inputmode="numeric"
								maxlength="30"
								:class="inputClass"
							/>
						</div>
						<div class="space-y-1">
							<label :class="labelClass" for="expense-bnf-bank">Ngân hàng</label>
							<input id="expense-bnf-bank" v-model="form.bankName" type="text" maxlength="150" :class="inputClass" />
						</div>
						<div class="space-y-1">
							<label :class="labelClass" for="expense-bnf-branch">Chi nhánh</label>
							<input id="expense-bnf-branch" v-model="form.bankBranch" type="text" maxlength="150" :class="inputClass" />
						</div>
					</div>
					<div class="space-y-1">
						<label :class="labelClass" for="expense-bnf-note">Lý do sửa <span class="text-rose-500">*</span></label>
						<textarea
							id="expense-bnf-note"
							v-model="form.note"
							rows="3"
							maxlength="500"
							placeholder="Ví dụ: người lập báo đổi sang tài khoản mới"
							:class="[inputClass, 'resize-y']"
						/>
						<p v-if="error" class="text-xs text-rose-600 dark:text-rose-400" data-testid="expense-beneficiary-error">{{ error }}</p>
					</div>
				</div>

				<div class="flex justify-end gap-2 border-t border-gray-200 px-5 py-4 dark:border-gray-700">
					<CommonAppButton variant="secondary" :disabled="submitting" @click="confirming ? (confirming = false) : emit('close')">
						{{ confirming ? 'Quay lại' : 'Để sau' }}
					</CommonAppButton>
					<CommonAppButton
						:loading="submitting"
						data-testid="expense-beneficiary-save"
						@click="confirming ? send() : next()"
					>
						{{ confirming ? 'Sửa và duyệt lại' : 'Lưu tài khoản' }}
					</CommonAppButton>
				</div>
			</div>
		</div>
	</Teleport>
</template>
