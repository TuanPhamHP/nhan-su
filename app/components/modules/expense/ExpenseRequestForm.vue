<script setup lang="ts">
	import ExpenseAttachmentItem from '~/components/modules/expense/ExpenseAttachmentItem.vue';
	import ExpenseStatusBadge from '~/components/modules/expense/ExpenseStatusBadge.vue';
	import ExpenseSubmitDialog from '~/components/modules/expense/ExpenseSubmitDialog.vue';
	import RecruitConfirmModal from '~/components/modules/recruitment/RecruitConfirmModal.vue';
	// `app/services/` không được Nuxt auto-import, chỉ `composables/` và `utils/`.
	import { useExpenseService } from '~/services/expense.service';
	import type {
		ExpenseAttachment,
		ExpenseCategory,
		ExpenseProfileBeneficiary,
		ExpenseRequestDetail,
	} from '~/types/expense.types';
	import {
		EXPENSE_CREATABLE_KINDS,
		EXPENSE_LINES_REPLACE_UNCONFIRMED,
		emptyExpenseForm,
		expenseAttachmentPlace,
		expenseCreatePayload,
		expenseErrorCode,
		expenseFormFromDetail,
		expenseLinesTotal,
		expenseUpdatePayload,
		formatVnd,
		moveExpenseLine,
		newExpenseLine,
		validateExpenseForm,
		vndInWords,
		type ExpenseFormState,
		type ExpenseLineDraft,
	} from '~/utils/expense.utils';

	/**
	 * Lập và sửa phiếu tạm ứng, đề nghị thanh toán (UI-02, V-13 lô B).
	 *
	 * Một trang riêng thay cho khung nổi: phiếu có nhiều dòng, mỗi dòng có chứng từ, nên trên điện thoại cần cả màn hình
	 * và thanh nút dính đáy. Phiếu chưa lưu lần nào thì chưa đính chứng từ được (máy chủ nhận chứng từ theo id phiếu và id
	 * dòng), nên khối chứng từ hiện sau lần "Lưu nháp" đầu tiên; lưu xong trang đổi đường dẫn sang phiếu vừa tạo mà không
	 * dựng lại biểu mẫu.
	 *
	 * Luật ở máy chủ, web không tự suy: sửa được hay không theo `canEdit`, tạm ứng không có ô tài khoản (V-25), tổng và số
	 * tiền bằng chữ sau khi lưu lấy của máy chủ. 422 `EXPENSE_LINES_REPLACE_UNCONFIRMED` thì hỏi bằng đúng câu máy chủ, chỉ
	 * khi người dùng đồng ý mới gửi lại cùng body kèm `replaceAll: true`.
	 */
	const props = defineProps<{ requestId: number | null }>();

	const router = useRouter();
	const toast = useToast();
	const service = useExpenseService();

	const LIST_PATH = '/tam-ung-thanh-toan';
	const MAX_ATTACHMENTS = 10;
	/** Bộ lọc trong hộp chọn file của hệ điều hành. Máy chủ kiểm theo nội dung file và trả câu lỗi của nó. */
	const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp';

	// ─── Dữ liệu ──────────────────────────────────────────────────────────────────
	const detail = ref<ExpenseRequestDetail | null>(null);
	const form = ref<ExpenseFormState>(emptyExpenseForm());
	const attachments = ref<ExpenseAttachment[]>([]);
	const categories = ref<ExpenseCategory[]>([]);
	const pageLoading = ref(false);
	/** Bản đã lưu của biểu mẫu, để biết người dùng còn thay đổi chưa lưu. */
	const savedSnapshot = ref('');

	const isNew = computed(() => !detail.value);
	const isReturned = computed(() => detail.value?.status === 'RETURNED');
	const editable = computed(() => !detail.value || detail.value.canEdit);
	const dirty = computed(() => JSON.stringify(snapshotOf(form.value)) !== savedSnapshot.value);

	function snapshotOf(state: ExpenseFormState) {
		return { ...state, lines: state.lines.map(({ key: _key, ...rest }) => rest) };
	}

	function applyDetail(next: ExpenseRequestDetail) {
		detail.value = next;
		form.value = expenseFormFromDetail(next);
		attachments.value = [...next.attachments];
		savedSnapshot.value = JSON.stringify(snapshotOf(form.value));
	}

	async function loadCategories() {
		try {
			categories.value = await service.findCategories();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Chưa tải được danh mục khoản chi.');
		}
	}

	async function loadRequest(id: number) {
		pageLoading.value = true;
		try {
			applyDetail(await service.findOne(id));
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Chưa mở được phiếu này, bạn thử lại sau ít phút.');
			router.replace(LIST_PATH);
		} finally {
			pageLoading.value = false;
		}
	}

	watch(
		() => props.requestId,
		id => {
			// Vừa lưu nháp lần đầu: trang chỉ đổi đường dẫn sang phiếu vừa tạo, dữ liệu đã có sẵn.
			if (id && detail.value?.id === id) return;
			if (id) loadRequest(id);
			else {
				detail.value = null;
				form.value = emptyExpenseForm();
				attachments.value = [];
				savedSnapshot.value = JSON.stringify(snapshotOf(form.value));
			}
		},
		{ immediate: true },
	);

	/**
	 * Tài khoản trong hồ sơ của chính mình, số đã che (`GET /v1/me/expense/beneficiary`, V-13): form tạm ứng hiện ngay lúc
	 * mở, không chờ lưu nháp. Số đầy đủ chỉ xem ở hồ sơ cá nhân.
	 */
	const profileAccount = ref<ExpenseProfileBeneficiary | null>(null);
	const profileAccountLoading = ref(false);

	async function loadProfileAccount() {
		profileAccountLoading.value = true;
		try {
			profileAccount.value = await service.myBeneficiary();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Chưa xem được tài khoản trong hồ sơ của bạn.');
		} finally {
			profileAccountLoading.value = false;
		}
	}

	onMounted(() => {
		loadCategories();
		loadProfileAccount();
	});

	// ─── Ô chọn ───────────────────────────────────────────────────────────────────
	/** Danh mục đang dùng; phiếu cũ mang danh mục đã ngừng thì vẫn hiện tên đó để người dùng thấy cần đổi. */
	const categoryOptions = computed(() => {
		const options = categories.value.map(c => ({ value: c.id, label: c.name }));
		const own = detail.value?.category;
		if (own && !options.some(o => o.value === own.id)) {
			options.push({ value: own.id, label: `${own.name} (đã ngừng dùng)` });
		}
		return options;
	});

	const kindLabel = computed(() => EXPENSE_CREATABLE_KINDS.find(k => k.value === form.value.kind)?.label ?? '');

	/** Lần trả lại gần nhất: người duyệt ghi cần bổ sung gì. */
	const returnNote = computed(() => {
		const timeline = detail.value?.timeline ?? [];
		const entry = [...timeline].reverse().find(t => t.action === 'RETURN');
		return entry?.note ?? null;
	});

	// ─── Dòng chi ─────────────────────────────────────────────────────────────────
	function addLine() {
		form.value.lines.push(newExpenseLine());
	}

	function removeLine(index: number) {
		form.value.lines.splice(index, 1);
	}

	function moveLine(index: number, delta: -1 | 1) {
		form.value.lines = moveExpenseLine(form.value.lines, index, delta);
	}

	const total = computed(() => expenseLinesTotal(form.value.lines));
	/** Chưa đổi gì so với bản đã lưu thì hiện chữ của máy chủ; đang gõ thì đọc tạm cùng luật. */
	const totalWords = computed(() => {
		if (detail.value && !dirty.value) return detail.value.amountInWords;
		return vndInWords(total.value) ?? '';
	});

	// ─── Chứng từ ─────────────────────────────────────────────────────────────────
	const attachmentBusy = ref<number | null>(null);
	const uploadingLine = ref<number | 'general' | null>(null);
	const generalPicked = ref<File | File[] | null>(null);
	const lineInputs = ref<Record<number, HTMLInputElement | null>>({});

	/** Dòng đã lưu trên máy chủ (có id) theo thứ tự đang hiện; chỉ những dòng này gắn được chứng từ. */
	const savedLines = computed(() => form.value.lines.filter((l): l is ExpenseLineDraft & { id: number } => l.id !== undefined));

	const placeOptions = computed(() => [
		{ value: 0, label: 'Chứng từ chung' },
		...savedLines.value.map(line => ({
			value: line.id,
			label: expenseAttachmentPlace(line.id, form.value.lines),
		})),
	]);

	function lineAttachments(lineId: number | undefined): ExpenseAttachment[] {
		if (lineId === undefined) return [];
		return attachments.value.filter(a => a.lineId === lineId);
	}

	/** Chứng từ chung, cùng chứng từ của dòng vừa bị bỏ trên biểu mẫu (lưu phiếu thì máy chủ gỡ chúng). */
	const generalAttachments = computed(() => {
		const ids = new Set(savedLines.value.map(l => l.id));
		return attachments.value.filter(a => a.lineId == null || !ids.has(a.lineId));
	});

	function orphanWarning(attachment: ExpenseAttachment): string | null {
		if (attachment.lineId == null) return null;
		return savedLines.value.some(l => l.id === attachment.lineId)
			? null
			: 'Gắn với dòng bạn vừa bỏ. Lưu phiếu là chứng từ này bị gỡ, muốn giữ thì chuyển nó sang dòng khác trước.';
	}

	const attachmentsFull = computed(() => attachments.value.length >= MAX_ATTACHMENTS);

	async function upload(files: File[], lineId: number | null) {
		if (!detail.value || !files.length) return;
		uploadingLine.value = lineId ?? 'general';
		try {
			for (const file of files) {
				const created = await service.uploadAttachment(detail.value.id, file, lineId);
				attachments.value.push(created);
			}
			toast.success(files.length > 1 ? `Đã đính ${files.length} chứng từ.` : 'Đã đính chứng từ.');
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Chưa đính được chứng từ.');
		} finally {
			uploadingLine.value = null;
		}
	}

	function onGeneralPicked(value: File | File[] | null) {
		const files = value ? (Array.isArray(value) ? value : [value]) : [];
		generalPicked.value = null;
		upload(files, null);
	}

	function pickForLine(lineId: number) {
		lineInputs.value[lineId]?.click();
	}

	function onLineFile(event: Event, lineId: number) {
		const input = event.target as HTMLInputElement;
		const files = Array.from(input.files ?? []);
		input.value = '';
		upload(files, lineId);
	}

	async function openAttachment(attachment: ExpenseAttachment) {
		if (!detail.value) return;
		attachmentBusy.value = attachment.id;
		try {
			const { url } = await service.attachmentUrl(detail.value.id, attachment.id);
			window.open(url, '_blank', 'noopener');
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Chưa mở được chứng từ.');
		} finally {
			attachmentBusy.value = null;
		}
	}

	async function moveAttachment(attachment: ExpenseAttachment, lineId: number | null) {
		if (!detail.value) return;
		attachmentBusy.value = attachment.id;
		try {
			const moved = await service.moveAttachment(detail.value.id, attachment.id, { lineId });
			attachments.value = attachments.value.map(a => (a.id === moved.id ? moved : a));
			toast.success(lineId == null ? 'Đã chuyển thành chứng từ chung.' : 'Đã chuyển chứng từ sang dòng khác.');
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Chưa chuyển được chứng từ.');
		} finally {
			attachmentBusy.value = null;
		}
	}

	async function removeAttachment(attachment: ExpenseAttachment) {
		if (!detail.value) return;
		attachmentBusy.value = attachment.id;
		try {
			await service.removeAttachment(detail.value.id, attachment.id);
			attachments.value = attachments.value.filter(a => a.id !== attachment.id);
			toast.success('Đã gỡ chứng từ.');
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Chưa gỡ được chứng từ.');
		} finally {
			attachmentBusy.value = null;
		}
	}

	// ─── Lưu ──────────────────────────────────────────────────────────────────────
	const saving = ref(false);
	const formErrors = ref<string[]>([]);
	/** Câu của 422 thay dòng đang chờ người dùng trả lời. */
	const replaceAsk = ref<string | null>(null);
	let replaceAnswer: ((ok: boolean) => void) | null = null;

	function askReplace(message: string): Promise<boolean> {
		replaceAsk.value = message;
		return new Promise(resolve => {
			replaceAnswer = resolve;
		});
	}

	function answerReplace(ok: boolean) {
		replaceAsk.value = null;
		replaceAnswer?.(ok);
		replaceAnswer = null;
	}

	/** Lưu biểu mẫu; trả chi tiết mới, hoặc `null` khi chưa lưu (lỗi, hoặc người dùng không đồng ý thay dòng). */
	async function save(replaceAll = false): Promise<ExpenseRequestDetail | null> {
		formErrors.value = validateExpenseForm(form.value);
		if (formErrors.value.length) {
			toast.error(formErrors.value[0]!);
			return null;
		}
		saving.value = true;
		try {
			const next = detail.value
				? await service.update(detail.value.id, expenseUpdatePayload(form.value, replaceAll))
				: await service.create(expenseCreatePayload(form.value));
			const created = !detail.value;
			applyDetail(next);
			if (created) router.replace(`${LIST_PATH}/phieu/${next.id}`);
			return next;
		} catch (e) {
			if (!replaceAll && expenseErrorCode(e) === EXPENSE_LINES_REPLACE_UNCONFIRMED) {
				saving.value = false;
				const ok = await askReplace(e instanceof Error ? e.message : '');
				return ok ? save(true) : null;
			}
			toast.error(e instanceof Error ? e.message : 'Chưa lưu được phiếu, bạn thử lại sau ít phút.');
			return null;
		} finally {
			saving.value = false;
		}
	}

	async function saveDraft() {
		const wasNew = isNew.value;
		const next = await save();
		if (!next) return;
		toast.success(
			wasNew ? 'Đã lưu nháp. Giờ bạn đính được chứng từ cho từng dòng và chứng từ chung.' : 'Đã lưu thay đổi.',
		);
	}

	// ─── Gửi duyệt ────────────────────────────────────────────────────────────────
	const submitOpen = ref(false);

	/** Lưu trước rồi mới mở hộp gửi: chuỗi người duyệt tính theo phiếu đã lưu (số tiền, danh mục). */
	async function startSubmit() {
		const next = dirty.value || !detail.value ? await save() : detail.value;
		if (next) submitOpen.value = true;
	}

	function onSubmitted(next: ExpenseRequestDetail) {
		submitOpen.value = false;
		toast.success(next.code ? `Đã gửi phiếu ${next.code}.` : 'Đã gửi phiếu.');
		router.push({ path: LIST_PATH, query: { phieu: 'dang-duyet', id: String(next.id) } });
	}

	function backToList() {
		router.push(detail.value ? { path: LIST_PATH, query: { id: String(detail.value.id) } } : LIST_PATH);
	}

	const inputClass =
		'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
	const labelClass = 'block text-sm font-medium text-gray-700 dark:text-gray-300';
</script>

<template>
	<div class="mx-auto max-w-4xl space-y-5 pb-6">
		<!-- Đầu trang -->
		<div class="flex items-start gap-3">
			<button
				type="button"
				class="mt-0.5 rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800"
				aria-label="Quay lại danh sách phiếu"
				@click="backToList"
			>
				<Icon name="heroicons:arrow-left" class="h-5 w-5" />
			</button>
			<div class="min-w-0">
				<h1 class="text-xl font-bold text-gray-900 dark:text-white">
					{{ isNew ? 'Lập phiếu' : isReturned ? 'Sửa và nộp lại phiếu' : 'Sửa phiếu' }}
				</h1>
				<div v-if="detail" class="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
					<span>{{ detail.code ?? 'Nháp' }} · {{ detail.kindLabel }}</span>
					<ExpenseStatusBadge :status="detail.status" :status-label="detail.statusLabel" />
				</div>
			</div>
		</div>

		<div v-if="pageLoading" class="space-y-3" data-testid="expense-form-loading">
			<div class="h-40 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />
			<div class="h-56 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />
		</div>

		<div
			v-else-if="!editable"
			class="rounded-xl border border-gray-200 bg-white px-6 py-12 text-center dark:border-gray-700 dark:bg-gray-900"
		>
			<p class="text-base font-medium text-gray-900 dark:text-white">Phiếu này không sửa được nữa</p>
			<p class="mx-auto mt-2 max-w-md text-sm text-gray-500 dark:text-gray-400">
				Chỉ sửa được phiếu nháp hoặc phiếu bị trả lại để bổ sung. Phiếu đang ở trạng thái "{{ detail?.statusLabel }}".
			</p>
			<CommonAppButton class="mt-5" variant="secondary" @click="backToList">Về danh sách phiếu</CommonAppButton>
		</div>

		<template v-else>
			<div
				v-if="isReturned"
				class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/40 dark:bg-amber-900/10 dark:text-amber-200"
				data-testid="expense-returned-note"
			>
				<p>Phiếu bị trả lại để bổ sung. Bạn sửa rồi bấm "Nộp lại", phiếu duyệt lại từ bước đầu và giữ số hiệu.</p>
				<p v-if="returnNote" class="mt-1">Người duyệt ghi: {{ returnNote }}</p>
			</div>

			<ul
				v-if="formErrors.length"
				class="space-y-1 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/40 dark:bg-rose-900/10 dark:text-rose-200"
				data-testid="expense-form-errors"
			>
				<li v-for="message in formErrors" :key="message">{{ message }}</li>
			</ul>

			<!-- ═══════════ Thông tin phiếu ═══════════ -->
			<section class="space-y-4 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900 sm:p-5">
				<h2 class="text-sm font-semibold text-gray-900 dark:text-white">Thông tin phiếu</h2>

				<div class="space-y-1">
					<span :class="labelClass">Loại phiếu</span>
					<div v-if="isNew" class="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Loại phiếu">
						<button
							v-for="option in EXPENSE_CREATABLE_KINDS"
							:key="option.value"
							type="button"
							role="radio"
							:aria-checked="form.kind === option.value"
							:data-kind="option.value"
							class="rounded-lg border px-3 py-2.5 text-left transition-colors"
							:class="
								form.kind === option.value
									? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500 dark:border-brand-400 dark:bg-brand-900/20'
									: 'border-gray-200 hover:border-gray-300 dark:border-gray-700 dark:hover:border-gray-600'
							"
							@click="form.kind = option.value"
						>
							<p class="text-sm font-semibold text-gray-900 dark:text-white">{{ option.label }}</p>
							<p class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{{ option.hint }}</p>
						</button>
					</div>
					<p v-else class="text-sm text-gray-900 dark:text-white">{{ kindLabel }}</p>
				</div>

				<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
					<div class="space-y-1">
						<label :class="labelClass">Danh mục khoản chi <span class="text-rose-500">*</span></label>
						<UiSelect
							:model-value="form.categoryId"
							:options="categoryOptions"
							placeholder="Chọn danh mục"
							data-testid="expense-category"
							@update:model-value="v => (form.categoryId = v === undefined || v === '' ? undefined : Number(v))"
						/>
					</div>
					<div class="space-y-1">
						<label :class="labelClass">Hạn thanh toán</label>
						<UiDatePicker
							:model-value="form.paymentDeadline || undefined"
							placeholder="Không bắt buộc"
							@update:model-value="v => (form.paymentDeadline = v ?? '')"
						/>
					</div>
				</div>

				<div class="space-y-1">
					<label :class="labelClass" for="expense-title">Tiêu đề <span class="text-rose-500">*</span></label>
					<input
						id="expense-title"
						v-model="form.title"
						type="text"
						maxlength="200"
						placeholder="VD: Tạm ứng công tác Đà Nẵng tháng 12"
						:class="inputClass"
					/>
				</div>

				<div class="space-y-1">
					<label :class="labelClass" for="expense-description">Mô tả</label>
					<textarea
						id="expense-description"
						v-model="form.description"
						rows="3"
						maxlength="5000"
						placeholder="Ghi thêm cho người duyệt nếu cần"
						:class="[inputClass, 'resize-y']"
					/>
				</div>
			</section>

			<!-- ═══════════ Người nhận tiền ═══════════ -->
			<section
				class="space-y-3 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900 sm:p-5"
				data-testid="expense-beneficiary"
			>
				<h2 class="text-sm font-semibold text-gray-900 dark:text-white">Người nhận tiền</h2>

				<!-- Tạm ứng: luôn trả vào tài khoản trong hồ sơ (V-25), chỉ xem -->
				<template v-if="form.kind === 'ADVANCE'">
					<p class="text-sm text-gray-600 dark:text-gray-300">Tiền tạm ứng chuyển vào tài khoản trong hồ sơ của bạn.</p>
					<div
						v-if="profileAccountLoading"
						class="h-20 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-800"
						data-testid="expense-profile-account-loading"
					/>
					<div
						v-else-if="profileAccount?.hasAccount"
						class="rounded-lg bg-gray-50 px-4 py-3 text-sm dark:bg-gray-800/60"
						data-testid="expense-profile-account"
					>
						<dl class="grid grid-cols-1 gap-3 sm:grid-cols-3">
							<div>
								<dt class="text-xs text-gray-500 dark:text-gray-400">Ngân hàng</dt>
								<dd class="mt-0.5 font-medium text-gray-900 dark:text-white">{{ profileAccount.bankName || '—' }}</dd>
							</div>
							<div>
								<dt class="text-xs text-gray-500 dark:text-gray-400">Chủ tài khoản</dt>
								<dd class="mt-0.5 font-medium text-gray-900 dark:text-white">{{ profileAccount.bankAccountHolder || '—' }}</dd>
							</div>
							<div>
								<dt class="text-xs text-gray-500 dark:text-gray-400">Số tài khoản</dt>
								<dd class="mt-0.5 font-medium tracking-wide text-gray-900 dark:text-white">
									{{ profileAccount.bankAccountNumberMasked || '—' }}
								</dd>
							</div>
						</dl>
						<NuxtLink
							to="/profile"
							class="mt-3 inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:underline dark:text-brand-400"
							data-testid="expense-profile-link"
						>
							Sửa trong hồ sơ
							<Icon name="heroicons:arrow-top-right-on-square" class="h-4 w-4" />
						</NuxtLink>
					</div>
					<div
						v-else-if="profileAccount"
						class="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/40 dark:bg-amber-900/10 dark:text-amber-200"
						data-testid="expense-profile-account-missing"
					>
						<p>Hồ sơ của bạn chưa có số tài khoản ngân hàng. Bạn bổ sung tài khoản trong hồ sơ trước khi gửi phiếu tạm ứng.</p>
						<NuxtLink
							to="/profile"
							class="mt-2 inline-flex items-center gap-1 font-medium text-brand-700 hover:underline dark:text-brand-300"
							data-testid="expense-profile-link"
						>
							Bổ sung trong hồ sơ
							<Icon name="heroicons:arrow-top-right-on-square" class="h-4 w-4" />
						</NuxtLink>
					</div>
					<p v-else class="rounded-lg bg-gray-50 px-4 py-3 text-sm text-gray-500 dark:bg-gray-800/60 dark:text-gray-400">
						Chưa xem được tài khoản trong hồ sơ.
						<button type="button" class="ml-1 font-medium text-brand-600 underline dark:text-brand-400" @click="loadProfileAccount">
							Thử lại
						</button>
					</p>
				</template>

				<!-- Đề nghị thanh toán: nhập tự do -->
				<template v-else>
					<p class="text-sm text-gray-600 dark:text-gray-300">
						Bạn nhập tài khoản nhận tiền. Ô nào để trống thì hệ thống lấy theo tài khoản trong hồ sơ của bạn.
					</p>
					<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
						<div class="space-y-1">
							<label :class="labelClass" for="expense-beneficiary-name">Người nhận</label>
							<input id="expense-beneficiary-name" v-model="form.beneficiaryName" type="text" maxlength="150" :class="inputClass" />
						</div>
						<div class="space-y-1">
							<label :class="labelClass" for="expense-account">Số tài khoản</label>
							<input
								id="expense-account"
								v-model="form.bankAccountNumber"
								type="text"
								inputmode="numeric"
								maxlength="30"
								:class="inputClass"
							/>
						</div>
						<div class="space-y-1">
							<label :class="labelClass" for="expense-bank">Ngân hàng</label>
							<input id="expense-bank" v-model="form.bankName" type="text" maxlength="150" :class="inputClass" />
						</div>
						<div class="space-y-1">
							<label :class="labelClass" for="expense-branch">Chi nhánh</label>
							<input id="expense-branch" v-model="form.bankBranch" type="text" maxlength="150" :class="inputClass" />
						</div>
					</div>
				</template>
			</section>

			<!-- ═══════════ Các dòng chi ═══════════ -->
			<section class="space-y-3 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900 sm:p-5">
				<div class="flex items-center justify-between gap-2">
					<h2 class="text-sm font-semibold text-gray-900 dark:text-white">Các dòng chi</h2>
					<span class="text-xs text-gray-500 dark:text-gray-400">{{ form.lines.length }} dòng</span>
				</div>

				<p v-if="!form.lines.length" class="rounded-lg bg-gray-50 px-4 py-3 text-sm text-gray-500 dark:bg-gray-800/60 dark:text-gray-400">
					Phiếu chưa có dòng chi nào. Lưu nháp được, nhưng muốn gửi duyệt thì cần ít nhất một dòng.
				</p>

				<ol class="space-y-3">
					<li
						v-for="(line, index) in form.lines"
						:key="line.key"
						class="rounded-lg border border-gray-200 p-3 dark:border-gray-700"
						data-testid="expense-line"
					>
						<div class="mb-2 flex items-center justify-between gap-2">
							<span class="text-sm font-semibold text-gray-700 dark:text-gray-200">Dòng {{ index + 1 }}</span>
							<div class="flex items-center gap-0.5">
								<button
									type="button"
									class="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30 dark:hover:bg-gray-800"
									:aria-label="`Đưa dòng ${index + 1} lên`"
									:disabled="index === 0"
									@click="moveLine(index, -1)"
								>
									<Icon name="heroicons:arrow-up" class="h-4 w-4" />
								</button>
								<button
									type="button"
									class="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30 dark:hover:bg-gray-800"
									:aria-label="`Đưa dòng ${index + 1} xuống`"
									:disabled="index === form.lines.length - 1"
									@click="moveLine(index, 1)"
								>
									<Icon name="heroicons:arrow-down" class="h-4 w-4" />
								</button>
								<button
									type="button"
									class="rounded-md p-1.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-900/20"
									:aria-label="`Bỏ dòng ${index + 1}`"
									data-testid="expense-line-remove"
									@click="removeLine(index)"
								>
									<Icon name="heroicons:trash" class="h-4 w-4" />
								</button>
							</div>
						</div>

						<div class="grid grid-cols-1 gap-3 sm:grid-cols-12">
							<div class="space-y-1 sm:col-span-7">
								<label :class="labelClass" :for="`line-content-${line.key}`">Nội dung chi <span class="text-rose-500">*</span></label>
								<input
									:id="`line-content-${line.key}`"
									v-model="line.content"
									type="text"
									maxlength="500"
									placeholder="VD: Vé máy bay khứ hồi"
									:class="inputClass"
									data-testid="expense-line-content"
								/>
							</div>
							<div class="space-y-1 sm:col-span-5">
								<label :class="labelClass" :for="`line-amount-${line.key}`">Số tiền (đồng) <span class="text-rose-500">*</span></label>
								<UiNumberInput
									:id="`line-amount-${line.key}`"
									v-model="line.amount"
									:min="0"
									:max="999999999999999"
									placeholder="0"
									data-testid="expense-line-amount"
								/>
							</div>
							<div class="space-y-1 sm:col-span-5">
								<label :class="labelClass" :for="`line-invoice-${line.key}`">Số hoá đơn</label>
								<input :id="`line-invoice-${line.key}`" v-model="line.invoiceNumber" type="text" maxlength="50" :class="inputClass" />
							</div>
							<div class="space-y-1 sm:col-span-7">
								<label :class="labelClass" :for="`line-note-${line.key}`">Ghi chú</label>
								<input :id="`line-note-${line.key}`" v-model="line.note" type="text" maxlength="500" :class="inputClass" />
							</div>
						</div>

						<!-- Chứng từ của dòng -->
						<div class="mt-3 border-t border-dashed border-gray-200 pt-3 dark:border-gray-700">
							<template v-if="line.id !== undefined">
								<ul v-if="lineAttachments(line.id).length" class="mb-2 space-y-2">
									<ExpenseAttachmentItem
										v-for="attachment in lineAttachments(line.id)"
										:key="attachment.id"
										:attachment="attachment"
										:place-options="placeOptions"
										:busy="attachmentBusy === attachment.id"
										@open="openAttachment(attachment)"
										@move="lineId => moveAttachment(attachment, lineId)"
										@remove="removeAttachment(attachment)"
									/>
								</ul>
								<input
									:ref="el => (lineInputs[line.id!] = el as HTMLInputElement | null)"
									type="file"
									class="hidden"
									:accept="ACCEPT"
									multiple
									:data-testid="`expense-line-file-${index + 1}`"
									@change="onLineFile($event, line.id!)"
								/>
								<CommonAppButton
									variant="soft"
									size="xs"
									:loading="uploadingLine === line.id"
									:disabled="attachmentsFull"
									@click="pickForLine(line.id!)"
								>
									<Icon name="heroicons:paper-clip" class="mr-1 h-3.5 w-3.5" />
									Đính chứng từ cho dòng này
								</CommonAppButton>
							</template>
							<p v-else class="text-xs text-gray-500 dark:text-gray-400">Lưu nháp để đính chứng từ cho dòng này.</p>
						</div>
					</li>
				</ol>

				<CommonAppButton variant="soft" size="sm" data-testid="expense-line-add" @click="addLine">
					<Icon name="heroicons:plus" class="mr-1 h-4 w-4" />
					Thêm dòng
				</CommonAppButton>

				<div class="rounded-lg bg-gray-50 px-4 py-3 dark:bg-gray-800/60" data-testid="expense-total">
					<div class="flex items-baseline justify-between gap-3">
						<span class="text-sm font-semibold text-gray-700 dark:text-gray-200">Tổng tiền</span>
						<span class="text-lg font-bold text-gray-900 dark:text-white">{{ formatVnd(total) }}</span>
					</div>
					<p v-if="totalWords" class="mt-0.5 text-right text-sm text-gray-500 dark:text-gray-400" data-testid="expense-total-words">
						{{ totalWords }}
					</p>
				</div>
			</section>

			<!-- ═══════════ Chứng từ chung ═══════════ -->
			<section
				v-if="detail"
				class="space-y-3 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900 sm:p-5"
				data-testid="expense-general-attachments"
			>
				<div class="flex items-center justify-between gap-2">
					<h2 class="text-sm font-semibold text-gray-900 dark:text-white">Chứng từ chung</h2>
					<span class="text-xs text-gray-500 dark:text-gray-400">Cả phiếu {{ attachments.length }} / {{ MAX_ATTACHMENTS }} chứng từ</span>
				</div>
				<ul v-if="generalAttachments.length" class="space-y-2">
					<ExpenseAttachmentItem
						v-for="attachment in generalAttachments"
						:key="attachment.id"
						:attachment="attachment"
						:place-options="placeOptions"
						:warning="orphanWarning(attachment)"
						:busy="attachmentBusy === attachment.id"
						@open="openAttachment(attachment)"
						@move="lineId => moveAttachment(attachment, lineId)"
						@remove="removeAttachment(attachment)"
					/>
				</ul>
				<UiFileDropzone
					v-model="generalPicked"
					:accept="ACCEPT"
					multiple
					:validate="false"
					:disabled="uploadingLine !== null || attachmentsFull"
					:hint="
						attachmentsFull
							? 'Phiếu đã đủ mười chứng từ. Bạn gỡ bớt rồi đính chứng từ khác.'
							: 'Nhận PDF, ảnh JPG, PNG, WebP, mỗi file không quá 10 MB, cả phiếu tối đa 10 chứng từ.'
					"
					data-testid="expense-general-dropzone"
					@update:model-value="onGeneralPicked"
				/>
				<p v-if="uploadingLine === 'general'" class="text-xs text-gray-500 dark:text-gray-400">Đang tải chứng từ lên…</p>
			</section>
			<section
				v-else
				class="rounded-xl border border-dashed border-gray-300 bg-white p-4 text-sm text-gray-500 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-400 sm:p-5"
			>
				Chứng từ gắn vào phiếu đã lưu, nên bạn bấm "Lưu nháp" trước rồi đính chứng từ cho từng dòng hoặc chứng từ chung.
			</section>

			<!--
				Thanh nút dính đáy trên điện thoại vì biểu mẫu dài hơn một màn hình. `main` của hai layout chừa `pb-52` cho nút
				trợ lý nổi, mà vùng dính tính cả lề đó, nên `bottom-0` làm thanh lơ lửng giữa màn; bù đúng `-bottom-52`.
			-->
			<div
				class="sticky -bottom-52 z-10 -mx-4 flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-gray-700 dark:bg-gray-950/95 sm:static sm:bottom-0 sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:py-0 sm:backdrop-blur-none dark:sm:bg-transparent"
			>
				<span class="text-xs text-gray-500 dark:text-gray-400" data-testid="expense-save-state">
					{{ saving ? 'Đang lưu…' : dirty ? 'Có thay đổi chưa lưu' : detail ? 'Đã lưu' : '' }}
				</span>
				<div class="ml-auto flex gap-2">
					<CommonAppButton variant="secondary" :loading="saving && !submitOpen" data-testid="expense-save" @click="saveDraft">
						{{ isReturned ? 'Lưu' : 'Lưu nháp' }}
					</CommonAppButton>
					<CommonAppButton :disabled="saving" data-testid="expense-submit" @click="startSubmit">
						{{ isReturned ? 'Nộp lại' : 'Gửi duyệt' }}
					</CommonAppButton>
				</div>
			</div>
		</template>

		<ExpenseSubmitDialog
			v-if="submitOpen && detail"
			:request-id="detail.id"
			:resubmit="isReturned"
			@submitted="onSubmitted"
			@close="submitOpen = false"
		/>

		<RecruitConfirmModal
			v-if="replaceAsk !== null"
			title="Thay toàn bộ dòng chi?"
			:description="replaceAsk"
			tone="danger"
			confirm-label="Đồng ý, lưu"
			@confirm="answerReplace(true)"
			@close="answerReplace(false)"
		/>
	</div>
</template>
