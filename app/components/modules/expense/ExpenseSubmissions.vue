<script setup lang="ts">
	// `app/services/` không được Nuxt auto-import, chỉ `composables/` và `utils/`.
	import { useExpenseService } from '~/services/expense.service';
	import type { ExpenseSnapshotLine, ExpenseSubmission, ExpenseSubmissionSummary } from '~/types/expense.types';
	import { formatDateTime } from '~/utils/date';
	import { expenseDiffValue, expenseDiffView, expenseSubmissionActorText, expenseSubmissionByOther } from '~/utils/expense.utils';

	/**
	 * Các lần gửi của phiếu và phần đổi so với lần trước (lô C, V-13). Mỗi lần gửi là một ảnh chụp không sửa được ở máy
	 * chủ; chọn một lần thì tải ảnh chụp đó (`GET …/submissions/:round`) và đọc `diff`. Mặc định mở lần gửi mới nhất vì
	 * người duyệt hay hỏi "lần này sửa gì".
	 *
	 * `reloadKey` đổi (phiếu vừa nộp lại, vừa sửa tài khoản) thì tải lại danh sách.
	 */
	const props = defineProps<{ requestId: number; reloadKey: string }>();

	const service = useExpenseService();

	const list = ref<ExpenseSubmissionSummary[]>([]);
	const listLoading = ref(false);
	const listError = ref<string | null>(null);
	const selected = ref<number | null>(null);
	const current = ref<ExpenseSubmission | null>(null);
	const previousLines = ref<ExpenseSnapshotLine[]>([]);
	const roundLoading = ref(false);
	const roundError = ref<string | null>(null);
	let seq = 0;

	async function loadList() {
		listLoading.value = true;
		listError.value = null;
		try {
			list.value = [...(await service.findSubmissions(props.requestId))].sort((a, b) => b.round - a.round);
			const latest = list.value[0]?.round ?? null;
			if (latest != null) selectRound(latest);
			else {
				selected.value = null;
				current.value = null;
			}
		} catch (e) {
			listError.value = e instanceof Error ? e.message : 'Chưa tải được các lần gửi.';
		} finally {
			listLoading.value = false;
		}
	}

	async function selectRound(round: number) {
		const mine = ++seq;
		selected.value = round;
		roundLoading.value = true;
		roundError.value = null;
		try {
			const data = await service.findSubmission(props.requestId, round);
			let prev: ExpenseSnapshotLine[] = [];
			// Chứng từ chuyển khỏi một dòng đã bỏ: cần dòng của lần trước mới gọi được tên dòng đó.
			if (round > 1 && data.diff?.attachments.moved.length) {
				prev = (await service.findSubmission(props.requestId, round - 1)).snapshot.lines;
			}
			if (mine !== seq) return;
			current.value = data;
			previousLines.value = prev;
		} catch (e) {
			if (mine !== seq) return;
			current.value = null;
			roundError.value = e instanceof Error ? e.message : 'Chưa tải được lần gửi này.';
		} finally {
			if (mine === seq) roundLoading.value = false;
		}
	}

	watch(() => [props.requestId, props.reloadKey], loadList, { immediate: true });

	const view = computed(() => (current.value ? expenseDiffView(current.value, previousLines.value) : null));

	const KIND_CLASS: Record<string, string> = {
		added: 'bg-green-50 text-green-800 dark:bg-green-900/20 dark:text-green-200',
		removed: 'bg-rose-50 text-rose-800 dark:bg-rose-900/20 dark:text-rose-200',
		changed: 'bg-amber-50 text-amber-900 dark:bg-amber-900/20 dark:text-amber-200',
		moved: 'bg-sky-50 text-sky-800 dark:bg-sky-900/20 dark:text-sky-200',
	};
</script>

<template>
	<div data-testid="expense-submissions">
		<div v-if="listLoading" class="h-10 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-800" />
		<p v-else-if="listError" class="text-sm text-rose-700 dark:text-rose-300">
			{{ listError }}
			<button type="button" class="ml-1 font-medium underline" @click="loadList">Thử lại</button>
		</p>
		<p v-else-if="!list.length" class="text-sm text-gray-500 dark:text-gray-400">Phiếu chưa gửi lần nào.</p>
		<template v-else>
			<div class="flex flex-wrap gap-2" role="tablist" aria-label="Các lần gửi">
				<button
					v-for="item in list"
					:key="item.round"
					type="button"
					role="tab"
					:aria-selected="selected === item.round"
					:data-round="item.round"
					class="rounded-lg border px-3 py-1.5 text-left text-xs"
					:class="
						selected === item.round
							? 'border-brand-400 bg-brand-50 text-brand-800 dark:border-brand-600 dark:bg-brand-900/20 dark:text-brand-200'
							: 'border-gray-200 text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800'
					"
					@click="selectRound(item.round)"
				>
					<span class="block font-semibold">Lần {{ item.round }}</span>
					<span class="block">{{ formatDateTime(item.submittedAt) }}</span>
					<span v-if="expenseSubmissionByOther(item)" class="block text-amber-700 dark:text-amber-300">Sửa tài khoản, duyệt lại</span>
				</button>
			</div>

			<div class="mt-3">
				<div v-if="roundLoading" class="h-20 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-800" />
				<p v-else-if="roundError" class="text-sm text-rose-700 dark:text-rose-300">{{ roundError }}</p>
				<div v-else-if="current" class="space-y-3 text-sm" data-testid="expense-submission-view">
					<p class="text-xs text-gray-500 dark:text-gray-400">
						<span data-testid="expense-submission-actor">{{ expenseSubmissionActorText(current, formatDateTime(current.submittedAt)) }}</span>
						Tổng {{ expenseDiffValue('amount', current.snapshot.request.amount) }}, {{ current.snapshot.lines.length }} dòng,
						{{ current.snapshot.attachments.length }} chứng từ.
					</p>

					<p v-if="!view" class="text-gray-600 dark:text-gray-300">Đây là lần gửi đầu tiên nên chưa có gì để so.</p>
					<p v-else-if="view.empty" class="text-gray-600 dark:text-gray-300">Lần này nộp lại mà không đổi gì so với lần trước.</p>
					<template v-else>
						<p class="font-medium text-gray-900 dark:text-white">Đổi so với lần {{ current.round - 1 }}</p>

						<ul v-if="view.request.length" class="space-y-1.5" data-testid="expense-diff-request">
							<li v-for="(row, i) in view.request" :key="`r${i}`" class="rounded-md px-2.5 py-1.5" :class="KIND_CLASS.changed">
								<span class="mr-1 font-medium">{{ row.label }}:</span>
								<span class="mr-1 line-through opacity-70">{{ row.before }}</span>
								<span>thành {{ row.after }}</span>
							</li>
						</ul>

						<ul v-if="view.lines.length" class="space-y-1.5" data-testid="expense-diff-lines">
							<li
								v-for="(row, i) in view.lines"
								:key="`l${i}`"
								class="rounded-md px-2.5 py-1.5"
								:class="KIND_CLASS[row.kind]"
								:data-diff="row.kind"
							>
								<span class="mr-1 font-medium">{{ row.label }}:</span>{{ row.text }}
								<span v-for="(change, j) in row.changes" :key="j" class="block text-xs">
									<span class="mr-1">{{ change.label }}:</span><span class="mr-1 line-through opacity-70">{{ change.before }}</span>thành {{ change.after }}
								</span>
							</li>
						</ul>

						<ul v-if="view.attachments.length" class="space-y-1.5" data-testid="expense-diff-attachments">
							<li
								v-for="(row, i) in view.attachments"
								:key="`a${i}`"
								class="rounded-md px-2.5 py-1.5"
								:class="KIND_CLASS[row.kind]"
							>
								{{ row.text }}
							</li>
						</ul>
					</template>
				</div>
			</div>
		</template>
	</div>
</template>
