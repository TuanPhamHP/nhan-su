<script setup lang="ts">
	import EmployeePicker, { type PickablePerson } from '~/components/modules/general-request/EmployeePicker.vue';
	// `app/services/` không được Nuxt auto-import, chỉ `composables/` và `utils/`.
	import { useExpenseService } from '~/services/expense.service';
	import type { ExpenseOverrideDecision, ExpenseRequestDetail } from '~/types/expense.types';
	import {
		expenseAdminLimitText,
		expenseErrorCode,
		expenseErrorIsStale,
		expenseOverrideDecisionOptions,
		expenseReceiverChoices,
	} from '~/utils/expense.utils';

	/**
	 * Một hộp cho mọi quyết định của người duyệt trên phiếu chi (lô C, V-13): Đồng ý, Từ chối, Trả lại, Chuyển lượt, Đổi
	 * người duyệt, Duyệt thay. Cùng cách với hộp của phiếu đề xuất (`RequestActionModal`), gọi API phiếu chi.
	 *
	 * Mọi thao tác của bước gửi `stepOrder` là `currentStep.order` đang hiện trên màn: người khác vừa xử lý thì máy chủ trả
	 * 409 và cú bấm không rơi sang bước mới. Lỗi kiểu đó (màn đã cũ, cờ đã đổi ở máy chủ) thì báo đúng câu máy chủ, đóng
	 * hộp và để khung chi tiết tải lại. Lỗi khác (người nhận thiếu quyền của bước, thiếu lý do) thì giữ hộp để chọn lại.
	 */
	export type ExpenseActionKind = 'approve' | 'reject' | 'return' | 'transfer' | 'reassign' | 'override';

	const props = defineProps<{
		kind: ExpenseActionKind;
		detail: ExpenseRequestDetail;
		/** Danh bạ nhân viên đang làm việc, để chọn người nhận lượt. */
		people: PickablePerson[];
		/** Người đang thao tác, bỏ khỏi ô chọn người nhận. */
		selfId: number | null;
	}>();

	const emit = defineEmits<{
		updated: [detail: ExpenseRequestDetail, message: string];
		/** Màn đã cũ: khung chi tiết tải lại. */
		stale: [];
		close: [];
	}>();

	const toast = useToast();
	const service = useExpenseService();

	const NOTE_MAX = 2000;

	const TITLES: Record<ExpenseActionKind, string> = {
		approve: 'Đồng ý phiếu',
		reject: 'Từ chối phiếu',
		return: 'Trả lại để bổ sung',
		transfer: 'Chuyển lượt duyệt',
		reassign: 'Đổi người duyệt',
		override: 'Duyệt thay',
	};

	const INTROS: Record<ExpenseActionKind, string> = {
		approve: 'Phiếu sẽ sang bước sau, hoặc xong nếu đây là bước cuối.',
		reject: 'Phiếu dừng ở đây và người lập nhận thông báo kèm lý do, nên bạn phải ghi lý do.',
		return: 'Phiếu về tay người lập để sửa rồi nộp lại, nên bạn ghi rõ cần bổ sung gì.',
		transfer: 'Lượt duyệt của bạn chuyển sang người khác. Không chuyển được cho người lập phiếu.',
		reassign: 'Bạn đổi một người đang giữ lượt sang người khác, dùng khi người đó không xử lý được phiếu.',
		override: 'Bạn quyết định thay người đang giữ lượt bằng quyền quản trị. Việc này được ghi lại nên phải có lý do.',
	};

	const NOTE_LABELS: Record<ExpenseActionKind, string> = {
		approve: 'Ghi chú',
		reject: 'Lý do từ chối',
		return: 'Cần bổ sung gì',
		transfer: 'Ghi chú cho người nhận',
		reassign: 'Lý do đổi người duyệt',
		override: 'Lý do duyệt thay',
	};

	const NOTE_REQUIRED: Record<ExpenseActionKind, string | null> = {
		approve: null,
		reject: 'Bạn ghi lý do từ chối trước đã.',
		return: 'Bạn ghi rõ cần bổ sung gì trước khi trả lại.',
		transfer: null,
		reassign: 'Bạn ghi lý do đổi người duyệt trước đã.',
		override: 'Bạn ghi lý do duyệt thay trước đã.',
	};

	const CONFIRM_LABELS: Record<ExpenseActionKind, string> = {
		approve: 'Đồng ý',
		reject: 'Từ chối',
		return: 'Trả lại',
		transfer: 'Chuyển lượt',
		reassign: 'Đổi người duyệt',
		override: 'Xác nhận duyệt thay',
	};

	const DONE: Record<Exclude<ExpenseActionKind, 'override'>, string> = {
		approve: 'Đã đồng ý phiếu.',
		reject: 'Đã từ chối phiếu.',
		return: 'Đã trả lại phiếu cho người lập.',
		transfer: 'Đã chuyển lượt duyệt.',
		reassign: 'Đã đổi người duyệt.',
	};

	const OVERRIDE_DONE: Record<ExpenseOverrideDecision, string> = {
		APPROVE: 'Đã đồng ý thay người đang giữ lượt.',
		REJECT: 'Đã từ chối thay người đang giữ lượt.',
		RETURN: 'Đã trả lại phiếu cho người lập thay người đang giữ lượt.',
	};

	const note = ref('');
	const target = ref<number[]>([]);
	const fromEmployeeId = ref<number | undefined>(undefined);
	const decisionOptions = computed(() => expenseOverrideDecisionOptions(props.detail.canOverrideApprove));
	/** Còn "Đồng ý" thì chọn sẵn như hộp của phiếu đề xuất; không còn thì để người dùng tự chọn, không chọn sẵn "Từ chối". */
	const decision = ref<ExpenseOverrideDecision | null>(props.detail.canOverrideApprove ? 'APPROVE' : null);
	const submitting = ref(false);
	const error = ref<string | null>(null);

	const step = computed(() => props.detail.currentStep);
	const limitText = computed(() => (props.kind === 'override' ? expenseAdminLimitText(props.detail.adminApprovedStep) : null));
	const needsTarget = computed(() => props.kind === 'transfer' || props.kind === 'reassign');
	const noteRequired = computed(() => NOTE_REQUIRED[props.kind] !== null);

	/** Người đang giữ lượt ở bước hiện tại, để chọn đổi ai. */
	const holders = computed(() => (step.value?.approvers ?? []).map(p => ({ value: p.id, label: p.fullName })));

	onMounted(() => {
		if (props.kind === 'reassign' && holders.value.length === 1) fromEmployeeId.value = holders.value[0]!.value;
	});

	const choices = computed(() =>
		expenseReceiverChoices(props.people, {
			selfId: props.selfId,
			submitterId: props.detail.employee?.id ?? null,
			holderIds: (step.value?.approvers ?? []).map(p => p.id),
		}),
	);

	function validate(): boolean {
		error.value = null;
		const text = note.value.trim();
		const required = NOTE_REQUIRED[props.kind];
		if (required && !text) {
			error.value = required;
			return false;
		}
		if (props.kind === 'override' && !decision.value) {
			error.value = 'Bạn chọn quyết định trước đã.';
			return false;
		}
		if (props.kind === 'override' && text.length < 5) {
			error.value = 'Lý do duyệt thay cần ít nhất năm ký tự.';
			return false;
		}
		if (props.kind === 'reassign' && !fromEmployeeId.value) {
			error.value = 'Bạn chọn người đang giữ lượt cần đổi.';
			return false;
		}
		if (needsTarget.value && !target.value.length) {
			error.value = props.kind === 'transfer' ? 'Bạn chọn người nhận lượt duyệt.' : 'Bạn chọn người duyệt mới.';
			return false;
		}
		return true;
	}

	async function submit() {
		if (submitting.value || !validate()) return;
		const id = props.detail.id;
		const stepOrder = step.value?.order;
		const text = note.value.trim();
		submitting.value = true;
		try {
			let next: ExpenseRequestDetail;
			switch (props.kind) {
				case 'approve':
					next = await service.approve(id, { stepOrder, ...(text ? { note: text } : {}) });
					break;
				case 'reject':
					next = await service.reject(id, { stepOrder, note: text });
					break;
				case 'return':
					next = await service.returnForEdit(id, { stepOrder, note: text });
					break;
				case 'transfer':
					next = await service.transfer(id, { toEmployeeId: target.value[0]!, ...(text ? { note: text } : {}) });
					break;
				case 'reassign':
					next = await service.reassign(id, {
						fromEmployeeId: fromEmployeeId.value!,
						toEmployeeId: target.value[0]!,
						note: text,
					});
					break;
				case 'override':
					next = await service.override(id, { stepOrder, decision: decision.value!, note: text });
					break;
			}
			emit('updated', next, props.kind === 'override' ? OVERRIDE_DONE[decision.value!] : DONE[props.kind]);
		} catch (e) {
			const message = e instanceof Error ? e.message : 'Chưa thực hiện được, bạn thử lại sau ít phút.';
			toast.error(message);
			if (expenseErrorIsStale(expenseErrorCode(e))) emit('stale');
			else error.value = message;
		} finally {
			submitting.value = false;
		}
	}

	useEscapeKey(() => {
		if (!submitting.value) emit('close');
	});
</script>

<template>
	<Teleport to="body">
		<div
			class="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
			data-testid="expense-action-dialog"
			:data-kind="kind"
			@click.self="!submitting && emit('close')"
		>
			<div
				role="dialog"
				aria-modal="true"
				:aria-label="TITLES[kind]"
				class="flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-xl dark:bg-gray-900 sm:max-w-md sm:rounded-2xl"
			>
				<div class="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4 dark:border-gray-700">
					<div class="min-w-0">
						<h2 class="text-base font-semibold text-gray-900 dark:text-white">{{ TITLES[kind] }}</h2>
						<p class="mt-0.5 truncate text-sm text-gray-500 dark:text-gray-400">
							{{ detail.code ?? 'Nháp' }} · {{ detail.title }}
						</p>
						<p v-if="step" class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">Bước {{ step.order }}: {{ step.name }}</p>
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

				<div class="flex-1 space-y-4 overflow-y-auto px-5 py-4">
					<p class="text-sm text-gray-600 dark:text-gray-300">{{ INTROS[kind] }}</p>

					<p
						v-if="limitText"
						class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/40 dark:bg-amber-900/10 dark:text-amber-200"
						data-testid="expense-admin-limit"
					>
						{{ limitText }}
					</p>

					<div v-if="kind === 'override'" class="space-y-2" role="radiogroup" aria-label="Quyết định">
						<p class="text-sm font-medium text-gray-700 dark:text-gray-300">Quyết định</p>
						<label
							v-for="option in decisionOptions"
							:key="option.value"
							class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm"
							:class="
								decision === option.value
									? 'border-brand-400 bg-brand-50 text-brand-800 dark:border-brand-600 dark:bg-brand-900/20 dark:text-brand-200'
									: 'border-gray-200 text-gray-700 dark:border-gray-700 dark:text-gray-200'
							"
							:data-decision="option.value"
						>
							<input v-model="decision" type="radio" name="expense-override-decision" :value="option.value" class="text-brand-600" />
							{{ option.label }}
						</label>
					</div>

					<UiSelect
						v-if="kind === 'reassign'"
						v-model="fromEmployeeId"
						:options="holders"
						label="Người đang giữ lượt"
						placeholder="Chọn người cần đổi"
						:hint="holders.length ? undefined : 'Phiếu không còn ai giữ lượt nên không đổi được người duyệt.'"
					/>

					<div v-if="needsTarget" data-testid="expense-receiver">
						<EmployeePicker
							v-model="target"
							:people="choices"
							single
							:label="kind === 'transfer' ? 'Người nhận lượt duyệt' : 'Người duyệt mới'"
							hint="Không có bạn, người lập phiếu và người đang giữ lượt."
						/>
					</div>

					<div class="space-y-1">
						<label class="block text-sm font-medium text-gray-700 dark:text-gray-300" for="expense-action-note">
							{{ NOTE_LABELS[kind] }}
							<span v-if="noteRequired" class="text-rose-500">*</span>
							<span v-else class="font-normal text-gray-400">(không bắt buộc)</span>
						</label>
						<textarea
							id="expense-action-note"
							v-model="note"
							rows="3"
							:maxlength="NOTE_MAX"
							data-testid="expense-action-note"
							class="w-full resize-y rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
						/>
						<p v-if="error" class="text-xs text-rose-600 dark:text-rose-400" data-testid="expense-action-error">{{ error }}</p>
					</div>
				</div>

				<div class="flex justify-end gap-2 border-t border-gray-200 px-5 py-4 dark:border-gray-700">
					<CommonAppButton variant="secondary" :disabled="submitting" @click="emit('close')">Để sau</CommonAppButton>
					<CommonAppButton
						:variant="kind === 'reject' || (kind === 'override' && decision === 'REJECT') ? 'danger' : 'primary'"
						:loading="submitting"
						data-testid="expense-action-confirm"
						@click="submit"
					>
						{{ CONFIRM_LABELS[kind] }}
					</CommonAppButton>
				</div>
			</div>
		</div>
	</Teleport>
</template>
