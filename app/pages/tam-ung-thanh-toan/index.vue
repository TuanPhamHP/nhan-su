<script setup lang="ts">
	import { storeToRefs } from 'pinia';
	import ExpenseDetailPanel from '~/components/modules/expense/ExpenseDetailPanel.vue';
	import ExpenseStatusBadge from '~/components/modules/expense/ExpenseStatusBadge.vue';
	// `app/services/` không được Nuxt auto-import, chỉ `composables/` và `utils/`.
	import { useExpenseService } from '~/services/expense.service';
	import type { PaginatedMeta } from '~/types/api.types';
	import type { ExpensePendingItem, ExpenseRequestListItem } from '~/types/expense.types';
	import { formatDate, formatDateTime } from '~/utils/date';
	import {
		EXPENSE_TABS,
		EXPENSE_TAB_LABELS,
		expenseCodeText,
		expenseTabFromQuery,
		formatVnd,
		nextExpenseQuery,
		parseExpenseId,
		type ExpenseTab,
	} from '~/utils/expense.utils';

	/**
	 * Tạm ứng và thanh toán (module `EXPENSE`, V-13 lô A).
	 *
	 * Nằm ngoài `/management` vì người duyệt (trưởng phòng, kế toán, giám đốc) có thể mang vai trò EMPLOYEE. Hai tab là
	 * hai câu hỏi, mỗi câu một endpoint: phiếu của tôi (`GET /v1/me/expense/requests`, có cả nháp) và phiếu chờ tôi duyệt
	 * (`GET /v1/me/expense/approvals`). Đường dẫn là nguồn duy nhất cho tab đang mở (`?tab=cho-duyet`) và phiếu đang mở
	 * (`?id=`), vì thông báo của máy chủ mở thẳng hai đường này.
	 */
	definePageMeta({ title: 'Tạm ứng và thanh toán' });

	const route = useRoute();
	const router = useRouter();
	const service = useExpenseService();
	const approvalStore = useApprovalStore();
	const { counts } = storeToRefs(approvalStore);

	// ─── Tab ──────────────────────────────────────────────────────────────────────
	const activeTab = computed<ExpenseTab>(() => expenseTabFromQuery(route.query.tab));

	function selectTab(tab: ExpenseTab) {
		if (tab === activeTab.value) return;
		router.replace({ query: nextExpenseQuery(route.query, { tab }) });
	}

	/** Số trên tab Chờ tôi duyệt: khoá `expenseRequests` của số đếm hộp duyệt chung. */
	const pendingCount = computed(() => counts.value.expenseRequests ?? 0);

	// ─── Tải dữ liệu ──────────────────────────────────────────────────────────────
	const PAGE_SIZE = 20;

	const mine = ref<ExpenseRequestListItem[]>([]);
	const mineMeta = ref<PaginatedMeta | null>(null);
	const minePage = ref(1);
	const mineLoading = ref(false);

	const pending = ref<ExpensePendingItem[]>([]);
	const pendingLoading = ref(false);

	/**
	 * Lỗi tải của tab đang mở. Tách khỏi trạng thái rỗng: mất mạng mà hiện "chưa có phiếu nào" là nói sai với người
	 * dùng, nên tab hỏng hiện khối lỗi với đúng câu máy chủ kèm nút thử lại.
	 */
	const tabError = ref<string | null>(null);

	function failed(e: unknown, fallback: string) {
		tabError.value = e instanceof Error ? e.message : fallback;
	}

	async function loadMine() {
		tabError.value = null;
		mineLoading.value = true;
		try {
			const res = await service.findMine({ page: minePage.value, limit: PAGE_SIZE });
			mine.value = res.data;
			mineMeta.value = res.meta;
		} catch (e) {
			failed(e, 'Chưa tải được phiếu của bạn, bạn thử lại sau ít phút.');
		} finally {
			mineLoading.value = false;
		}
	}

	async function loadPending() {
		tabError.value = null;
		pendingLoading.value = true;
		try {
			pending.value = await service.findMyApprovals();
		} catch (e) {
			failed(e, 'Chưa tải được phiếu chờ bạn duyệt, bạn thử lại sau ít phút.');
		} finally {
			pendingLoading.value = false;
		}
	}

	function loadCurrentTab() {
		return activeTab.value === 'pending' ? loadPending() : loadMine();
	}

	function changeMinePage(page: number) {
		minePage.value = page;
		loadMine();
	}

	watch(activeTab, () => loadCurrentTab());

	onMounted(() => {
		loadCurrentTab();
		approvalStore.fetchCounts();
	});

	// ─── Khung chi tiết ───────────────────────────────────────────────────────────
	const openId = computed(() => parseExpenseId(route.query.id));

	/** Mở khung là một bước lịch sử mới (Quay lại thì đóng); đang mở phiếu khác thì thay tại chỗ. */
	function openDetail(id: number) {
		const query = nextExpenseQuery(route.query, { id });
		if (openId.value) router.replace({ query });
		else router.push({ query });
	}

	/** Bước trước đúng là trang này khi chưa mở khung thì lùi lại; vào thẳng từ thông báo thì bỏ `id` tại chỗ. */
	function closeDetail() {
		if (!openId.value) return;
		const query = nextExpenseQuery(route.query, { id: null });
		const back = (window.history.state as { back?: string | null } | null)?.back;
		if (back && back === router.resolve({ path: route.path, query }).fullPath) router.back();
		else router.replace({ query });
	}

	function submittedText(item: ExpenseRequestListItem): string {
		return item.submittedAt ? formatDate(item.submittedAt) : 'Chưa gửi';
	}

	function dueText(item: ExpensePendingItem): string {
		if (!item.myStep.dueAt) return 'Không có hạn';
		return item.myStep.overdue ? `Quá hạn từ ${formatDateTime(item.myStep.dueAt)}` : `Hạn ${formatDateTime(item.myStep.dueAt)}`;
	}

	function onBehalfText(item: ExpensePendingItem): string | null {
		return item.myStep.onBehalfOf ? `Bạn duyệt thay ${item.myStep.onBehalfOf.fullName}` : null;
	}
</script>

<template>
	<!-- Chừa lề đáy trên điện thoại vì nút trợ lý nổi ở góc dưới phải che mất dòng cuối danh sách. -->
	<div class="space-y-5 pb-24 sm:pb-0">
		<UiPageHeader
			title="Tạm ứng và thanh toán"
			description="Tại đây bạn xem các phiếu tạm ứng, đề nghị thanh toán của mình và những phiếu đang chờ bạn duyệt."
		/>

		<!-- Tab -->
		<div class="flex w-full items-center gap-1 overflow-x-auto rounded-xl bg-gray-100 p-1 dark:bg-gray-800 sm:w-fit">
			<button
				v-for="tab in EXPENSE_TABS"
				:key="tab"
				type="button"
				:data-tab="tab"
				class="flex items-center gap-2 whitespace-nowrap rounded-lg px-4 py-1.5 text-sm font-medium transition-all"
				:class="
					activeTab === tab
						? 'bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-white'
						: 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
				"
				@click="selectTab(tab)"
			>
				{{ EXPENSE_TAB_LABELS[tab] }}
				<span
					v-if="tab === 'pending' && pendingCount > 0"
					class="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-brand-100 px-1.5 text-xs font-semibold text-brand-700 dark:bg-brand-900/40 dark:text-brand-300"
					data-testid="expense-pending-count"
				>
					{{ pendingCount }}
				</span>
			</button>
		</div>

		<!-- Tải hỏng: nói đúng là lỗi tải, kèm nút thử lại, thay vì hiện như tab không có phiếu -->
		<div
			v-if="tabError"
			class="rounded-xl border border-rose-200 bg-rose-50 px-6 py-12 text-center dark:border-rose-900/40 dark:bg-rose-900/10"
		>
			<p class="text-base font-medium text-rose-900 dark:text-rose-200">Chưa tải được danh sách</p>
			<p class="mx-auto mt-2 max-w-md text-sm text-rose-800 dark:text-rose-300">{{ tabError }}</p>
			<CommonAppButton class="mt-5" @click="loadCurrentTab">Thử lại</CommonAppButton>
		</div>

		<!-- ═════════════════════════════ Phiếu của tôi ═════════════════════════════ -->
		<template v-else-if="activeTab === 'mine'">
			<div v-if="mineLoading" class="space-y-2" data-testid="expense-loading">
				<div v-for="i in 3" :key="i" class="h-16 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />
			</div>

			<div
				v-else-if="!mine.length"
				class="rounded-xl border border-gray-200 bg-white py-16 text-center text-sm text-gray-500 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400"
			>
				Bạn chưa có phiếu tạm ứng hay đề nghị thanh toán nào.
			</div>

			<template v-else>
				<!-- Điện thoại -->
				<ul class="space-y-2 sm:hidden">
					<li
						v-for="item in mine"
						:key="item.id"
						class="cursor-pointer rounded-xl border bg-white p-4 dark:bg-gray-900"
						:class="openId === item.id ? 'border-brand-400 dark:border-brand-600' : 'border-gray-200 dark:border-gray-700'"
						@click="openDetail(item.id)"
					>
						<div class="flex items-start justify-between gap-2">
							<div class="min-w-0">
								<p class="text-xs font-medium text-gray-500 dark:text-gray-400">
									{{ expenseCodeText(item.code) }} · {{ item.kindLabel }}
								</p>
								<p class="mt-0.5 truncate text-sm font-medium text-gray-900 dark:text-white">{{ item.title }}</p>
							</div>
							<ExpenseStatusBadge :status="item.status" :status-label="item.statusLabel" />
						</div>
						<div class="mt-2 flex items-end justify-between gap-2">
							<p class="text-xs text-gray-400">{{ item.submittedAt ? `Gửi ngày ${formatDate(item.submittedAt)}` : `Lập ngày ${formatDate(item.createdAt)}` }}</p>
							<p class="whitespace-nowrap text-sm font-semibold text-gray-900 dark:text-white">{{ formatVnd(item.amount) }}</p>
						</div>
					</li>
				</ul>

				<!-- Máy tính -->
				<div class="hidden overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900 sm:block">
					<div class="overflow-x-auto">
						<table class="w-full text-sm">
							<thead>
								<tr class="border-b border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800/50">
									<th class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Số hiệu</th>
									<th class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Loại</th>
									<th class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Tiêu đề</th>
									<th class="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Số tiền</th>
									<th class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Trạng thái</th>
									<th class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Ngày gửi</th>
								</tr>
							</thead>
							<tbody class="divide-y divide-gray-100 dark:divide-gray-800">
								<tr
									v-for="item in mine"
									:key="item.id"
									class="cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/50"
									:class="openId === item.id ? 'bg-brand-50/60 dark:bg-brand-900/10' : ''"
									@click="openDetail(item.id)"
								>
									<td class="whitespace-nowrap px-4 py-3 font-medium text-gray-700 dark:text-gray-200">{{ expenseCodeText(item.code) }}</td>
									<td class="whitespace-nowrap px-4 py-3 text-gray-600 dark:text-gray-300">{{ item.kindLabel }}</td>
									<td class="px-4 py-3">
										<p class="font-medium text-gray-900 dark:text-white">{{ item.title }}</p>
										<p class="mt-0.5 text-xs text-gray-400">{{ item.category.name }}</p>
									</td>
									<td class="whitespace-nowrap px-4 py-3 text-right font-medium text-gray-900 dark:text-white">{{ formatVnd(item.amount) }}</td>
									<td class="px-4 py-3"><ExpenseStatusBadge :status="item.status" :status-label="item.statusLabel" /></td>
									<td class="whitespace-nowrap px-4 py-3 text-gray-500 dark:text-gray-400">
										{{ submittedText(item) }}
										<p v-if="!item.submittedAt" class="text-xs text-gray-400">Lập {{ formatDate(item.createdAt) }}</p>
									</td>
								</tr>
							</tbody>
						</table>
					</div>
				</div>

				<div v-if="mineMeta && mineMeta.totalPages > 1" class="flex flex-wrap items-center justify-between gap-3">
					<p class="text-sm text-gray-500 dark:text-gray-400">
						Tổng <strong class="text-gray-700 dark:text-gray-300">{{ mineMeta.total }}</strong> phiếu
					</p>
					<CommonAppPagination :current-page="minePage" :total-pages="mineMeta.totalPages" @update:current-page="changeMinePage" />
				</div>
			</template>
		</template>

		<!-- ═══════════════════════════ Chờ tôi duyệt ═════════════════════════ -->
		<template v-else>
			<div v-if="pendingLoading" class="space-y-2" data-testid="expense-loading">
				<div v-for="i in 3" :key="i" class="h-16 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />
			</div>

			<div
				v-else-if="!pending.length"
				class="rounded-xl border border-gray-200 bg-white py-16 text-center text-sm text-gray-500 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400"
			>
				Không có phiếu nào chờ bạn duyệt.
			</div>

			<template v-else>
				<!-- Điện thoại -->
				<ul class="space-y-2 sm:hidden">
					<li
						v-for="item in pending"
						:key="item.id"
						class="cursor-pointer rounded-xl border bg-white p-4 dark:bg-gray-900"
						:class="
							openId === item.id
								? 'border-brand-400 dark:border-brand-600'
								: item.myStep.overdue
									? 'border-rose-300 dark:border-rose-900/60'
									: 'border-gray-200 dark:border-gray-700'
						"
						@click="openDetail(item.id)"
					>
						<div class="flex items-start justify-between gap-2">
							<div class="min-w-0">
								<p class="text-xs font-medium text-gray-500 dark:text-gray-400">
									{{ expenseCodeText(item.code) }} · {{ item.kindLabel }}
								</p>
								<p class="mt-0.5 truncate text-sm font-medium text-gray-900 dark:text-white">{{ item.title }}</p>
								<p class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{{ item.employee?.fullName ?? '—' }} · {{ item.myStep.name }}</p>
							</div>
							<ExpenseStatusBadge :status="item.status" :status-label="item.statusLabel" />
						</div>
						<div class="mt-2 flex items-end justify-between gap-2">
							<p class="text-xs" :class="item.myStep.overdue ? 'text-rose-600 dark:text-rose-400' : 'text-gray-400'">{{ dueText(item) }}</p>
							<p class="whitespace-nowrap text-sm font-semibold text-gray-900 dark:text-white">{{ formatVnd(item.amount) }}</p>
						</div>
						<p v-if="onBehalfText(item)" class="mt-1 text-xs text-sky-700 dark:text-sky-300">{{ onBehalfText(item) }}</p>
					</li>
				</ul>

				<!-- Máy tính -->
				<div class="hidden overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900 sm:block">
					<div class="overflow-x-auto">
						<table class="w-full text-sm">
							<thead>
								<tr class="border-b border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800/50">
									<th class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Số hiệu</th>
									<th class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Loại</th>
									<th class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Tiêu đề</th>
									<th class="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Số tiền</th>
									<th class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Trạng thái</th>
									<th class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Bước của tôi</th>
									<th class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Ngày gửi</th>
								</tr>
							</thead>
							<tbody class="divide-y divide-gray-100 dark:divide-gray-800">
								<tr
									v-for="item in pending"
									:key="item.id"
									class="cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/50"
									:class="
										openId === item.id
											? 'bg-brand-50/60 dark:bg-brand-900/10'
											: item.myStep.overdue
												? 'bg-rose-50/60 dark:bg-rose-900/10'
												: ''
									"
									@click="openDetail(item.id)"
								>
									<td class="whitespace-nowrap px-4 py-3 font-medium text-gray-700 dark:text-gray-200">{{ expenseCodeText(item.code) }}</td>
									<td class="whitespace-nowrap px-4 py-3 text-gray-600 dark:text-gray-300">{{ item.kindLabel }}</td>
									<td class="px-4 py-3">
										<p class="font-medium text-gray-900 dark:text-white">{{ item.title }}</p>
										<p class="mt-0.5 text-xs text-gray-400">{{ item.employee?.fullName ?? '—' }}</p>
									</td>
									<td class="whitespace-nowrap px-4 py-3 text-right font-medium text-gray-900 dark:text-white">{{ formatVnd(item.amount) }}</td>
									<td class="px-4 py-3"><ExpenseStatusBadge :status="item.status" :status-label="item.statusLabel" /></td>
									<td class="px-4 py-3 text-gray-600 dark:text-gray-300">
										{{ item.myStep.name }}
										<p class="text-xs" :class="item.myStep.overdue ? 'font-medium text-rose-600 dark:text-rose-400' : 'text-gray-400'">{{ dueText(item) }}</p>
										<p v-if="onBehalfText(item)" class="text-xs text-sky-700 dark:text-sky-300">{{ onBehalfText(item) }}</p>
									</td>
									<td class="whitespace-nowrap px-4 py-3 text-gray-500 dark:text-gray-400">{{ submittedText(item) }}</td>
								</tr>
							</tbody>
						</table>
					</div>
				</div>
			</template>
		</template>

		<ExpenseDetailPanel :request-id="openId" @close="closeDetail" />
	</div>
</template>
