<script setup lang="ts">
	// `app/services/` không được Nuxt auto-import.
	import { useExpenseService } from '~/services/expense.service';
	import type { ExpensePendingItem } from '~/types/expense.types';
	import { formatDate, formatDateTime } from '~/utils/date';
	import {
		expenseCodeText,
		expenseOnBehalfText,
		expensePendingDueText,
		expensePendingUrl,
		formatVnd,
	} from '~/utils/expense.utils';

	/**
	 * Tab "Phiếu chi" của hộp thư phê duyệt (UI-04, V-13 lô D).
	 *
	 * Danh sách là `GET /v1/me/expense/approvals`: phiếu tạm ứng, đề nghị thanh toán đang chờ ĐÚNG người này ở bước
	 * hiện tại, kể cả lượt nhận theo uỷ quyền, hạn gần nhất trước, không phân trang. Cùng nghĩa với khoá
	 * `expenseRequests` của `/approval/counts`, nên số trên tab khớp số dòng. Quyết định thì mở phiếu ở trang Tạm ứng và
	 * thanh toán (`?tab=cho-duyet&id=`), nơi có đủ dòng, chứng từ, các bước và nút theo cờ máy chủ.
	 *
	 * Người duyệt mang vai trò EMPLOYEE (kế toán) không vào được `/management`: họ dùng tab "Chờ tôi duyệt" của trang
	 * Tạm ứng và thanh toán, cùng endpoint này.
	 */
	const emit = defineEmits<{
		/** Số phiếu chờ vừa đọc được, để trang cha tải lại số đếm. */
		loaded: [count: number];
	}>();

	const toast = useToast();
	const router = useRouter();
	const service = useExpenseService();

	const items = ref<ExpensePendingItem[]>([]);
	const loading = ref(true);
	/** Tải hỏng thì nói là lỗi, không hiện như "không có phiếu nào". */
	const error = ref<string | null>(null);

	async function load() {
		loading.value = true;
		error.value = null;
		try {
			items.value = await service.findMyApprovals();
			emit('loaded', items.value.length);
		} catch (e) {
			items.value = [];
			error.value = e instanceof Error ? e.message : 'Chưa tải được phiếu chi chờ bạn duyệt.';
			toast.error(error.value);
		} finally {
			loading.value = false;
		}
	}

	onMounted(load);
	defineExpose({ reload: load });

	function open(id: number) {
		router.push(expensePendingUrl(id));
	}

	function dueText(item: ExpensePendingItem): string {
		return expensePendingDueText(item.myStep, formatDateTime);
	}
</script>

<template>
	<div class="space-y-3" data-testid="expense-approval-tab">
		<div v-if="loading" class="space-y-2" data-testid="expense-approval-loading">
			<div v-for="i in 3" :key="i" class="h-16 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />
		</div>

		<div
			v-else-if="error"
			class="rounded-xl border border-rose-200 bg-rose-50 px-6 py-12 text-center dark:border-rose-900/40 dark:bg-rose-900/10"
			data-testid="expense-approval-error"
		>
			<p class="text-base font-medium text-rose-900 dark:text-rose-200">Chưa tải được danh sách</p>
			<p class="mx-auto mt-2 max-w-md text-sm text-rose-800 dark:text-rose-300">{{ error }}</p>
			<CommonAppButton class="mt-5" @click="load">Thử lại</CommonAppButton>
		</div>

		<div
			v-else-if="!items.length"
			class="rounded-xl border border-gray-200 bg-white py-16 text-center text-sm text-gray-500 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400"
			data-testid="expense-approval-empty"
		>
			Không có phiếu tạm ứng, đề nghị thanh toán nào chờ bạn duyệt.
		</div>

		<template v-else>
			<!-- Điện thoại -->
			<ul class="space-y-2 sm:hidden">
				<li
					v-for="item in items"
					:key="item.id"
					class="cursor-pointer rounded-xl border p-4"
					:class="
						item.myStep.overdue
							? 'border-rose-300 bg-rose-50 dark:border-rose-900/60 dark:bg-rose-900/20'
							: 'border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900'
					"
					:data-expense-id="item.id"
					@click="open(item.id)"
				>
					<div class="flex items-start justify-between gap-2">
						<div class="min-w-0">
							<p class="text-xs font-medium text-gray-500 dark:text-gray-400">
								{{ expenseCodeText(item.code) }} · {{ item.kindLabel }}
							</p>
							<p class="mt-0.5 break-words text-sm font-medium text-gray-900 dark:text-white">{{ item.title }}</p>
							<p class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
								{{ item.employee?.fullName ?? '—' }} · {{ item.myStep.name }}
							</p>
						</div>
						<p class="whitespace-nowrap text-sm font-semibold text-gray-900 dark:text-white">{{ formatVnd(item.amount) }}</p>
					</div>
					<p
						class="mt-1.5 text-xs"
						:class="item.myStep.overdue ? 'font-semibold text-rose-700 dark:text-rose-300' : 'text-gray-500 dark:text-gray-400'"
					>
						{{ dueText(item) }}
					</p>
					<p v-if="expenseOnBehalfText(item.myStep)" class="mt-0.5 text-xs text-sky-700 dark:text-sky-300">
						{{ expenseOnBehalfText(item.myStep) }}
					</p>
				</li>
			</ul>

			<!-- Máy tính -->
			<div class="hidden overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900 sm:block">
				<div class="overflow-x-auto">
					<table class="w-full text-sm">
						<thead>
							<tr class="border-b border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800/50">
								<th class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Số hiệu</th>
								<th class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Phiếu</th>
								<th class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Người lập</th>
								<th class="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Số tiền</th>
								<th class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Bước của tôi</th>
								<th class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Hạn xử lý</th>
								<th class="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Thao tác</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-gray-100 dark:divide-gray-800">
							<tr
								v-for="item in items"
								:key="item.id"
								class="cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/50"
								:class="item.myStep.overdue ? 'bg-rose-50/70 dark:bg-rose-900/10' : ''"
								:data-expense-id="item.id"
								@click="open(item.id)"
							>
								<td class="whitespace-nowrap px-4 py-3 font-medium text-gray-700 dark:text-gray-200">
									{{ expenseCodeText(item.code) }}
									<p v-if="item.submittedAt" class="text-xs font-normal text-gray-400">Gửi ngày {{ formatDate(item.submittedAt) }}</p>
								</td>
								<td class="px-4 py-3">
									<p class="font-medium text-gray-900 dark:text-white">{{ item.title }}</p>
									<p class="mt-0.5 text-xs text-gray-400">{{ item.kindLabel }} · {{ item.category.name }}</p>
								</td>
								<td class="px-4 py-3 text-gray-600 dark:text-gray-300">
									{{ item.employee?.fullName ?? '—' }}
									<p v-if="item.department" class="text-xs text-gray-400">{{ item.department.name }}</p>
								</td>
								<td class="whitespace-nowrap px-4 py-3 text-right font-medium text-gray-900 dark:text-white">{{ formatVnd(item.amount) }}</td>
								<td class="px-4 py-3 text-gray-600 dark:text-gray-300">
									{{ item.myStep.name }}
									<p v-if="expenseOnBehalfText(item.myStep)" class="text-xs text-sky-700 dark:text-sky-300">
										{{ expenseOnBehalfText(item.myStep) }}
									</p>
								</td>
								<!-- Cột đã mang tên "Hạn xử lý" nên ô chỉ cần mốc thời gian, không nhắc lại tên cột. -->
								<td class="whitespace-nowrap px-4 py-3">
									<template v-if="item.myStep.dueAt">
										<span
											class="text-xs"
											:class="item.myStep.overdue ? 'font-semibold text-rose-700 dark:text-rose-300' : 'text-gray-500 dark:text-gray-400'"
										>
											{{ formatDateTime(item.myStep.dueAt) }}
										</span>
										<p v-if="item.myStep.overdue" class="text-xs font-semibold text-rose-700 dark:text-rose-300">Đã quá hạn</p>
									</template>
									<span v-else class="text-xs text-gray-400">Không có hạn</span>
								</td>
								<td class="px-4 py-3 text-right" @click.stop>
									<CommonAppButton size="sm" class="whitespace-nowrap" @click="open(item.id)">Mở phiếu để duyệt</CommonAppButton>
								</td>
							</tr>
						</tbody>
					</table>
				</div>
			</div>
		</template>
	</div>
</template>
