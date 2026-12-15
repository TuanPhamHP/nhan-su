<script setup lang="ts">
	import { storeToRefs } from 'pinia';
	import ExpenseDetailPanel from '~/components/modules/expense/ExpenseDetailPanel.vue';
	import ExpenseStatusBadge from '~/components/modules/expense/ExpenseStatusBadge.vue';
	// `app/services/` không được Nuxt auto-import, chỉ `composables/` và `utils/`.
	import { useExpenseService } from '~/services/expense.service';
	import type { PaginatedMeta } from '~/types/api.types';
	import type { ExpensePendingItem, ExpenseRequestDetail, ExpenseRequestListItem } from '~/types/expense.types';
	import { formatDate, formatDateTime } from '~/utils/date';
	import {
		EXPENSE_MINE_TABS,
		EXPENSE_MINE_TAB_LABELS,
		EXPENSE_TABS,
		EXPENSE_TAB_LABELS,
		expenseCodeSearchParam,
		expenseCodeText,
		expenseMineStatusParam,
		expenseMineTabFromQuery,
		expenseMineTabOfStatus,
		expenseTabFromQuery,
		formatVnd,
		nextExpenseQuery,
		parseExpenseId,
		type ExpenseMineTab,
		type ExpenseTab,
	} from '~/utils/expense.utils';

	/**
	 * Tạm ứng và thanh toán (module `EXPENSE`, V-13 lô A).
	 *
	 * Nằm ngoài `/management` vì người duyệt (trưởng phòng, kế toán, giám đốc) có thể mang vai trò EMPLOYEE. Hai tab là
	 * hai câu hỏi, mỗi câu một endpoint: phiếu của tôi (`GET /v1/me/expense/requests`, có cả nháp) và phiếu chờ tôi duyệt
	 * (`GET /v1/me/expense/approvals`). Đường dẫn là nguồn duy nhất cho tab đang mở (`?tab=cho-duyet`) và phiếu đang mở
	 * (`?id=`), vì thông báo của máy chủ mở thẳng hai đường này.
	 *
	 * Lô B: "Phiếu của tôi" chia bốn tab con theo trạng thái (`?phieu=`, tab Nháp mặc định không ghi lên đường dẫn), mỗi
	 * tab con một lần gọi; "Đã xong" gọi một lần bằng `status` nhiều giá trị. Ô tìm số hiệu tìm trong MỌI phiếu của mình,
	 * không theo tab con: số hiệu là duy nhất, người gõ số hiệu muốn thấy đúng phiếu đó dù nó đang ở trạng thái nào.
	 */
	definePageMeta({ title: 'Tạm ứng và thanh toán' });

	const route = useRoute();
	const router = useRouter();
	const service = useExpenseService();
	const approvalStore = useApprovalStore();
	const authStore = useAuthStore();
	const { counts } = storeToRefs(approvalStore);

	// ─── Tab ──────────────────────────────────────────────────────────────────────
	const activeTab = computed<ExpenseTab>(() => expenseTabFromQuery(route.query.tab));

	function selectTab(tab: ExpenseTab) {
		if (tab === activeTab.value) return;
		router.replace({ query: nextExpenseQuery(route.query, { tab }) });
	}

	const activeMineTab = computed<ExpenseMineTab>(() => expenseMineTabFromQuery(route.query.phieu));

	/** Bấm tab con khi đang tìm số hiệu thì bỏ ô tìm và về đúng tab con đó. */
	function selectMineTab(tab: ExpenseMineTab) {
		const searching = !!searchCode.value;
		if (searching) clearSearch(false);
		if (tab !== activeMineTab.value) router.replace({ query: nextExpenseQuery(route.query, { mineTab: tab }) });
		else if (searching) loadMine();
	}

	// ─── Tìm số hiệu ──────────────────────────────────────────────────────────────
	/** Chữ đang gõ trong ô; `searchCode` là số hiệu đang lọc (đã bấm tìm). */
	const searchInput = ref('');
	const searchCode = ref<string | undefined>(undefined);

	function runSearch() {
		const code = expenseCodeSearchParam(searchInput.value);
		if (code === searchCode.value) return;
		searchCode.value = code;
		minePage.value = 1;
		loadMine();
	}

	function clearSearch(reload = true) {
		searchInput.value = '';
		if (searchCode.value === undefined) return;
		searchCode.value = undefined;
		minePage.value = 1;
		if (reload) loadMine();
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
			const res = await service.findMine({
				page: minePage.value,
				limit: PAGE_SIZE,
				...(searchCode.value
					? { code: searchCode.value }
					: { status: expenseMineStatusParam(activeMineTab.value) }),
			});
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
	watch(activeMineTab, () => {
		minePage.value = 1;
		if (activeTab.value === 'mine') loadMine();
	});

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

	/**
	 * Người lập vừa thao tác trong khung chi tiết (gửi, thu hồi). Danh sách tải lại; phiếu đổi trạng thái thì mở tab con
	 * chứa nó để người dùng thấy phiếu vừa đi đâu.
	 */
	function onDetailChanged(detail: ExpenseRequestDetail) {
		// Duyệt, chuyển lượt, sửa tài khoản làm đổi số phiếu chờ duyệt.
		approvalStore.fetchCounts();
		// Phiếu của người khác (người duyệt mở từ thông báo khi đang ở tab Phiếu của tôi) thì chỉ tải lại, không đổi tab con.
		const own = detail.employee?.id != null && detail.employee.id === authStore.user?.id;
		if (activeTab.value !== 'mine' || !own) return loadCurrentTab();
		const tab = expenseMineTabOfStatus(detail.status);
		if (!searchCode.value && tab !== activeMineTab.value) {
			router.replace({ query: nextExpenseQuery(route.query, { mineTab: tab }) });
		} else loadMine();
	}

	/** Phiếu nháp vừa xoá: đóng khung, tải lại danh sách. */
	function onDetailDeleted() {
		closeDetail();
		loadCurrentTab();
	}

	function submittedText(item: ExpenseRequestListItem): string {
		return item.submittedAt ? formatDate(item.submittedAt) : 'Chưa gửi';
	}

	function dueText(item: ExpensePendingItem): string {
		if (!item.myStep.dueAt) return 'Không có hạn';
		return item.myStep.overdue ? `Quá hạn từ ${formatDateTime(item.myStep.dueAt)}` : `Hạn ${formatDateTime(item.myStep.dueAt)}`;
	}

	const MINE_EMPTY_TEXT: Record<ExpenseMineTab, string> = {
		draft: 'Bạn không có phiếu nháp nào. Bấm "Lập phiếu" để bắt đầu.',
		pending: 'Không có phiếu nào của bạn đang chờ duyệt.',
		returned: 'Không có phiếu nào cần bạn bổ sung.',
		done: 'Chưa có phiếu nào đã duyệt xong, bị từ chối hay đã thu hồi.',
	};

	function onBehalfText(item: ExpensePendingItem): string | null {
		return item.myStep.onBehalfOf ? `Bạn duyệt thay ${item.myStep.onBehalfOf.fullName}` : null;
	}
</script>

<template>
	<!-- Chừa lề đáy trên điện thoại vì nút trợ lý nổi ở góc dưới phải che mất dòng cuối danh sách. -->
	<div class="space-y-5 pb-24 sm:pb-0">
		<UiPageHeader
			title="Tạm ứng và thanh toán"
			description="Tại đây bạn lập phiếu tạm ứng, đề nghị thanh toán, theo dõi phiếu của mình và duyệt những phiếu đang chờ bạn."
		>
			<CommonAppButton data-testid="expense-create" @click="navigateTo('/tam-ung-thanh-toan/phieu')">
				<Icon name="heroicons:plus" class="mr-1.5 h-4 w-4" />
				Lập phiếu
			</CommonAppButton>
		</UiPageHeader>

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

		<!-- Tab con của Phiếu của tôi và ô tìm số hiệu -->
		<div v-if="activeTab === 'mine'" class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
			<div class="-mb-px flex gap-0 overflow-x-auto border-b sm:gap-1 border-gray-200 dark:border-gray-700 lg:border-0" role="tablist">
				<button
					v-for="tab in EXPENSE_MINE_TABS"
					:key="tab"
					type="button"
					role="tab"
					:aria-selected="!searchCode && activeMineTab === tab"
					:data-mine-tab="tab"
					class="whitespace-nowrap border-b-2 px-2 py-2 text-sm sm:px-3 font-medium transition-colors lg:rounded-lg lg:border-b-0 lg:py-1.5"
					:class="
						!searchCode && activeMineTab === tab
							? 'border-brand-600 text-brand-700 dark:border-brand-400 dark:text-brand-300 lg:bg-brand-50 dark:lg:bg-brand-900/30'
							: 'border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200'
					"
					@click="selectMineTab(tab)"
				>
					{{ EXPENSE_MINE_TAB_LABELS[tab] }}
				</button>
			</div>
			<form class="flex w-full gap-2 lg:w-80" role="search" @submit.prevent="runSearch">
				<div class="relative min-w-0 flex-1">
					<input
						v-model="searchInput"
						type="search"
						inputmode="search"
						placeholder="Tìm số hiệu phiếu"
						aria-label="Tìm theo số hiệu phiếu"
						data-testid="expense-search"
						class="w-full rounded-lg border border-gray-300 bg-white py-2 pl-3 pr-8 text-sm text-gray-900 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
					/>
					<button
						v-if="searchInput || searchCode"
						type="button"
						class="absolute inset-y-0 right-0 flex items-center px-2 text-gray-400 hover:text-gray-600"
						aria-label="Xoá ô tìm"
						@click="clearSearch()"
					>
						<Icon name="heroicons:x-mark" class="h-4 w-4" />
					</button>
				</div>
				<CommonAppButton type="submit" variant="secondary">Tìm</CommonAppButton>
			</form>
		</div>
		<p v-if="activeTab === 'mine' && searchCode" class="text-sm text-gray-500 dark:text-gray-400" data-testid="expense-search-note">
			Kết quả tìm số hiệu <strong class="text-gray-800 dark:text-gray-200">{{ searchCode }}</strong> trong mọi phiếu của bạn.
		</p>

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
				<template v-if="searchCode">Không có phiếu nào của bạn mang số hiệu {{ searchCode }}.</template>
				<template v-else>{{ MINE_EMPTY_TEXT[activeMineTab] }}</template>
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

		<ExpenseDetailPanel :request-id="openId" @close="closeDetail" @changed="onDetailChanged" @deleted="onDetailDeleted" />
	</div>
</template>
