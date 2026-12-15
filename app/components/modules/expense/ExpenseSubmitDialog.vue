<script setup lang="ts">
	// `app/services/` không được Nuxt auto-import, chỉ `composables/` và `utils/`.
	import { useExpenseService } from '~/services/expense.service';
	import type { ExpensePreviewStep, ExpenseRequestDetail } from '~/types/expense.types';

	/**
	 * Hộp gửi duyệt phiếu chi (lô B, V-13): hiện chuỗi người duyệt nếu gửi ngay (`GET …/approval-preview`) rồi mới gửi
	 * (`PATCH …/submit`). Dùng chung cho biểu mẫu lập, sửa phiếu và nút "Gửi duyệt" trong khung chi tiết.
	 *
	 * Chuỗi do máy chủ tính theo luồng duyệt của loại phiếu; bước bị bỏ qua vẫn hiện, mờ đi kèm câu `basis`. Gửi lỗi (phiếu
	 * chưa có dòng, tổng bằng 0, danh mục ngừng dùng…) thì hiện toast đúng câu máy chủ và đóng hộp, để người dùng sửa phiếu.
	 */
	const props = defineProps<{
		requestId: number;
		/** Phiếu bị trả lại: nút ghi "Nộp lại", câu giải thích nói duyệt lại từ bước đầu. */
		resubmit?: boolean;
	}>();

	const emit = defineEmits<{ submitted: [detail: ExpenseRequestDetail]; close: [] }>();

	const toast = useToast();
	const service = useExpenseService();

	const steps = ref<ExpensePreviewStep[]>([]);
	const loading = ref(true);
	const previewError = ref<string | null>(null);
	const sending = ref(false);

	async function loadPreview() {
		loading.value = true;
		previewError.value = null;
		try {
			steps.value = (await service.approvalPreview(props.requestId)).steps;
		} catch (e) {
			previewError.value = e instanceof Error ? e.message : 'Chưa xem trước được người duyệt.';
		} finally {
			loading.value = false;
		}
	}

	async function send() {
		sending.value = true;
		try {
			const detail = await service.submit(props.requestId);
			emit('submitted', detail);
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Chưa gửi được phiếu, bạn thử lại sau ít phút.');
			emit('close');
		} finally {
			sending.value = false;
		}
	}

	function slaText(hours: number | null): string | null {
		return hours ? `Hạn xử lý ${hours} giờ làm việc` : null;
	}

	useEscapeKey(() => {
		if (!sending.value) emit('close');
	});

	onMounted(loadPreview);
</script>

<template>
	<Teleport to="body">
		<div class="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-4" data-testid="expense-submit-dialog">
			<div
				role="dialog"
				aria-modal="true"
				:aria-label="resubmit ? 'Nộp lại phiếu' : 'Gửi duyệt phiếu'"
				class="flex max-h-[90vh] w-full flex-col rounded-t-2xl bg-white shadow-xl dark:bg-gray-900 sm:max-w-lg sm:rounded-2xl"
			>
				<div class="flex items-start justify-between border-b border-gray-200 px-5 py-4 dark:border-gray-700">
					<div>
						<h2 class="text-base font-semibold text-gray-900 dark:text-white">
							{{ resubmit ? 'Nộp lại phiếu' : 'Gửi duyệt phiếu' }}
						</h2>
						<p class="mt-0.5 text-sm text-gray-500 dark:text-gray-400">
							{{
								resubmit
									? 'Phiếu sẽ được duyệt lại từ bước đầu theo thứ tự dưới đây và giữ nguyên số hiệu.'
									: 'Phiếu sẽ đi qua những người duyệt dưới đây theo thứ tự.'
							}}
						</p>
					</div>
					<button
						type="button"
						class="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800"
						aria-label="Đóng"
						:disabled="sending"
						@click="emit('close')"
					>
						<Icon name="heroicons:x-mark" class="h-5 w-5" />
					</button>
				</div>

				<div class="flex-1 overflow-y-auto px-5 py-4">
					<div v-if="loading" class="space-y-2" data-testid="expense-preview-loading">
						<div v-for="i in 3" :key="i" class="h-14 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-800" />
					</div>
					<div
						v-else-if="previewError"
						class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-3 text-sm text-rose-800 dark:border-rose-900/40 dark:bg-rose-900/10 dark:text-rose-200"
					>
						<p>{{ previewError }}</p>
						<button type="button" class="mt-2 text-sm font-medium underline" @click="loadPreview">Thử lại</button>
					</div>
					<p v-else-if="!steps.length" class="text-sm text-gray-500 dark:text-gray-400">
						Loại phiếu này chưa có bước duyệt nào. Bạn báo người cài đặt phiếu chi để thêm luồng duyệt.
					</p>
					<ol v-else class="space-y-2" data-testid="expense-preview-steps">
						<li
							v-for="step in steps"
							:key="step.order"
							class="rounded-lg border px-4 py-3"
							:class="
								step.skipped
									? 'border-dashed border-gray-200 bg-gray-50 opacity-70 dark:border-gray-700 dark:bg-gray-800/40'
									: 'border-gray-200 dark:border-gray-700'
							"
						>
							<div class="flex flex-wrap items-center justify-between gap-2">
								<p class="text-sm font-semibold text-gray-900 dark:text-white">{{ step.order }}. {{ step.name }}</p>
								<span v-if="step.skipped" class="text-xs font-medium text-gray-500 dark:text-gray-400">Bỏ qua</span>
								<span v-else class="text-xs text-gray-500 dark:text-gray-400">{{ step.modeLabel }}</span>
							</div>
							<p v-if="step.approvers.length && !step.skipped" class="mt-1 text-sm text-gray-700 dark:text-gray-200">
								{{ step.approvers.map(p => p.fullName).join(', ') }}
							</p>
							<p class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
								{{ step.basis }}<template v-if="slaText(step.slaHours) && !step.skipped"> · {{ slaText(step.slaHours) }}</template>
							</p>
						</li>
					</ol>
				</div>

				<div class="flex justify-end gap-3 border-t border-gray-200 px-5 py-4 dark:border-gray-700">
					<CommonAppButton variant="secondary" :disabled="sending" @click="emit('close')">Để sau</CommonAppButton>
					<CommonAppButton :loading="sending" :disabled="loading" data-testid="expense-submit-confirm" @click="send">
						{{ resubmit ? 'Nộp lại' : 'Gửi duyệt' }}
					</CommonAppButton>
				</div>
			</div>
		</div>
	</Teleport>
</template>
