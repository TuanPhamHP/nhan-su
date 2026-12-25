<script setup lang="ts">
	import ChatMemberPickerRow from '~/components/modules/chat/ChatMemberPickerRow.vue';
	import { useChatStore } from '~/stores/chat';
	import { useDirectoryStore } from '~/stores/directory';
	import {
		chatLetterGroups,
		chatPickerDepartments,
		chatPickerPeople,
		chatRecentPeople,
		filterChatPickerPeople,
		type ChatPickerDepartmentFilter,
		type ChatPickerPerson,
	} from '~/utils/chat-people.utils';

	/**
	 * Bộ chọn người kiểu Zalo (thiết kế `20-chat.md` mục 23.3, chỗ chốt 51), dùng trong hộp thoại tạo nhóm
	 * (`ChatNewConversationDialog`, cả "Tạo nhóm với…") và thêm thành viên (`ChatAddMembersDialog`). Thay cho `EmployeePicker`
	 * dạng ô thả xuống, vốn phải cuộn trong một khung thấp.
	 *
	 * Từ trên xuống: ô tìm theo tên hoặc mã (không phân biệt dấu), hàng chip người đã chọn kèm "Đã chọn n", hàng thẻ lọc
	 * "Tất cả" và từng phòng ban (cuộn ngang), rồi danh sách: mục "Trò chuyện gần đây" (tối đa 5 người, ẩn khi đang tìm hay
	 * lọc phòng) và mọi người theo chữ cái đầu của tên gọi. Bấm cả dòng là chọn hoặc bỏ.
	 *
	 * Danh bạ lấy từ `useDirectoryStore` (bỏ chính mình và người đã nghỉ), người gần đây lấy từ danh sách cuộc của store Nhắn
	 * tin. `lockedIds` là người đã ở nhóm: hiện mờ, tích sẵn, không bỏ được, ghi "Đã ở nhóm", và không nằm trong `v-model`.
	 */
	const props = withDefaults(
		defineProps<{
			/** Id người đã chọn (không gồm người đã ở nhóm). */
			modelValue: number[];
			/** Người đã ở nhóm (thêm thành viên). */
			lockedIds?: number[];
			/** Tối đa chọn thêm được bao nhiêu người (nhóm tối đa 500 người, tính cả mình). */
			max?: number;
			/** Lỗi của máy chủ về người được chọn, hiện dưới danh sách chip. */
			error?: string | null;
		}>(),
		{ lockedIds: () => [], max: 499, error: null },
	);

	const emit = defineEmits<{ 'update:modelValue': [value: number[]] }>();

	const { user } = useAuth();
	const chat = useChatStore();
	const { conversations } = storeToRefs(chat);
	const directory = useDirectoryStore();
	const { employees, loaded, loading } = storeToRefs(directory);

	const search = ref('');
	const department = ref<ChatPickerDepartmentFilter>('all');
	const limitNotice = ref<string | null>(null);
	const listRef = ref<HTMLElement | null>(null);

	// ─── Danh bạ ────────────────────────────────────────────────────────────
	/** Store danh bạ không giữ lỗi: "đã thử, chưa có, không còn đang tải" là lần tải gần nhất lỗi (như màn Nhắn tin). */
	const tried = ref(false);
	const loadError = computed(() => tried.value && !loaded.value && !loading.value);

	async function loadPeople(): Promise<void> {
		tried.value = true;
		try {
			await directory.load();
		} catch {
			// Bộ chọn tự hiện dòng báo kèm nút Thử lại.
		}
	}

	onMounted(() => void loadPeople());

	const people = computed(() => chatPickerPeople(employees.value, { myId: user.value?.id ?? null }));
	const byId = computed(() => new Map(people.value.map(p => [p.id, p])));
	const departments = computed(() => chatPickerDepartments(people.value));
	/** Hàng thẻ lọc: "Tất cả" rồi từng phòng ban. */
	const filterChips = computed<{ id: ChatPickerDepartmentFilter; label: string }[]>(() => [
		{ id: 'all', label: 'Tất cả' },
		...departments.value.map(d => ({ id: d.id, label: d.label })),
	]);
	const filtering = computed(() => !!search.value.trim() || department.value !== 'all');
	const filtered = computed(() => filterChatPickerPeople(people.value, { search: search.value, department: department.value }));
	const letterGroups = computed(() => chatLetterGroups(filtered.value));
	const recent = computed(() => (filtering.value ? [] : chatRecentPeople(conversations.value, people.value)));

	// Thẻ lọc đang chọn mà phòng đó không còn ai (danh bạ tải lại) thì về "Tất cả".
	watch(departments, list => {
		if (department.value !== 'all' && !list.some(d => d.id === department.value)) department.value = 'all';
	});

	// Đổi chữ tìm hay thẻ lọc thì danh sách về đầu.
	watch([search, department], () => {
		if (listRef.value) listRef.value.scrollTop = 0;
	});

	// ─── Chọn, bỏ ───────────────────────────────────────────────────────────
	const locked = computed(() => new Set(props.lockedIds));
	const selectedSet = computed(() => new Set(props.modelValue));
	/** Chip theo thứ tự chọn; người chưa có trong danh bạ (đang tải) thì chưa hiện. */
	const chips = computed(() =>
		props.modelValue.map(id => byId.value.get(id)).filter((p): p is ChatPickerPerson => !!p),
	);

	function isChecked(id: number): boolean {
		return locked.value.has(id) || selectedSet.value.has(id);
	}

	function toggle(person: ChatPickerPerson): void {
		if (locked.value.has(person.id)) return;
		limitNotice.value = null;
		if (selectedSet.value.has(person.id)) {
			remove(person.id);
			return;
		}
		if (props.modelValue.length >= props.max) {
			limitNotice.value = 'Nhóm tối đa 500 người, tính cả bạn.';
			return;
		}
		emit('update:modelValue', [...props.modelValue, person.id]);
	}

	function remove(id: number): void {
		limitNotice.value = null;
		emit(
			'update:modelValue',
			props.modelValue.filter(x => x !== id),
		);
	}

	/** Enter ở ô tìm: còn đúng một người khớp thì chọn (hay bỏ) người đó, không gửi hộp thoại. */
	function onSearchEnter(): void {
		const only = filtered.value.length === 1 ? filtered.value[0] : undefined;
		if (only) toggle(only);
	}
</script>

<template>
	<div class="flex min-h-0 flex-1 flex-col" data-chat-picker>
		<div class="space-y-2 px-4 pt-1 pb-2 sm:px-5">
			<label class="relative block">
				<span class="sr-only">Tìm theo tên hoặc mã nhân viên</span>
				<Icon
					name="heroicons:magnifying-glass"
					class="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-gray-400"
				/>
				<input
					v-model="search"
					type="search"
					placeholder="Tìm theo tên hoặc mã nhân viên"
					autocomplete="off"
					class="w-full rounded-full border border-gray-200 bg-gray-50 py-2 pr-3 pl-9 text-base text-gray-900 placeholder-gray-400 focus:border-transparent focus:bg-white focus:ring-2 focus:ring-brand-500 focus:outline-none sm:text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
					data-chat-picker-search
					@keydown.enter.prevent="onSearchEnter"
				/>
			</label>

			<!-- Người đã chọn: chip có nút x, cuộn ngang khi nhiều. -->
			<div class="flex min-h-8 items-center gap-2" data-chat-picker-selected>
				<span class="shrink-0 text-xs font-medium text-gray-500 dark:text-gray-400" data-chat-picker-count>
					Đã chọn {{ modelValue.length }}
				</span>
				<ul v-if="chips.length" class="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:thin]">
					<li
						v-for="p in chips"
						:key="p.id"
						class="flex shrink-0 items-center gap-1 rounded-full bg-[var(--color-nav-hover-bg)] py-0.5 pr-1 pl-0.5 text-xs font-medium text-gray-800 dark:bg-gray-700 dark:text-gray-100"
						:data-chat-picker-chip="p.id"
					>
						<CommonAppAvatar :src="p.avatarUrl" :name="p.fullName" size="xs" class="!h-5 !w-5 !text-[9px]" />
						<span class="max-w-[9rem] truncate">{{ p.fullName }}</span>
						<button
							type="button"
							class="rounded-full p-0.5 text-gray-500 transition hover:bg-black/10 hover:text-gray-800 dark:text-gray-300 dark:hover:bg-white/10"
							:aria-label="`Bỏ chọn ${p.fullName}`"
							:title="`Bỏ chọn ${p.fullName}`"
							data-chat-picker-chip-remove
							@click="remove(p.id)"
						>
							<Icon name="heroicons:x-mark" class="h-3.5 w-3.5" />
						</button>
					</li>
				</ul>
				<span v-else class="truncate text-xs text-gray-400 dark:text-gray-500">Bấm vào tên để chọn</span>
			</div>
			<p v-if="error || limitNotice" class="text-xs text-rose-600 dark:text-rose-400" data-chat-picker-error>
				{{ error || limitNotice }}
			</p>

			<!-- Thẻ lọc phòng ban, cuộn ngang. -->
			<div
				v-if="departments.length > 1"
				class="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] sm:-mx-5 sm:px-5 [&::-webkit-scrollbar]:hidden"
				role="group"
				aria-label="Lọc theo phòng ban"
				data-chat-picker-filters
			>
				<button
					v-for="d in filterChips"
					:key="String(d.id)"
					type="button"
					:class="[
						'shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium transition',
						department === d.id
							? 'border-[var(--color-accent)] bg-[var(--color-accent)] text-white'
							: 'border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:text-white',
					]"
					:aria-pressed="department === d.id"
					:data-chat-picker-filter="d.id === null ? 'none' : d.id"
					@click="department = d.id"
				>
					{{ d.label }}
				</button>
			</div>
		</div>

		<div ref="listRef" class="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-gray-100 pb-2 dark:border-gray-800" data-chat-picker-list>
			<p v-if="loading && !people.length" class="flex items-center gap-2 px-5 py-6 text-sm text-gray-400">
				<Icon name="heroicons:arrow-path" class="h-4 w-4 animate-spin" />
				Đang tải danh bạ…
			</p>
			<div v-else-if="loadError" class="flex flex-col items-center gap-2 px-5 py-6 text-center" data-chat-picker-load-error>
				<p class="text-sm text-gray-600 dark:text-gray-300">Chưa tải được danh bạ.</p>
				<CommonAppButton size="sm" variant="outline" @click="loadPeople">Thử lại</CommonAppButton>
			</div>
			<p v-else-if="!filtered.length" class="px-5 py-6 text-center text-sm text-gray-500 dark:text-gray-400" data-chat-picker-empty>
				{{ filtering ? 'Không tìm thấy ai khớp.' : 'Chưa có đồng nghiệp nào để chọn.' }}
			</p>

			<template v-else>
				<section v-if="recent.length" data-chat-picker-recent>
					<h3 class="sticky top-0 z-10 bg-white px-4 pt-2 pb-1 text-xs font-semibold text-gray-500 sm:px-5 dark:bg-gray-900 dark:text-gray-400">
						Trò chuyện gần đây
					</h3>
					<ul>
						<li v-for="p in recent" :key="`r-${p.id}`">
							<ChatMemberPickerRow :person="p" :checked="isChecked(p.id)" :locked="locked.has(p.id)" @toggle="toggle(p)" />
						</li>
					</ul>
				</section>

				<section v-for="g in letterGroups" :key="g.letter" :data-chat-picker-letter="g.letter">
					<h3 class="sticky top-0 z-10 bg-white px-4 pt-2 pb-1 text-xs font-semibold text-gray-500 sm:px-5 dark:bg-gray-900 dark:text-gray-400">
						{{ g.letter }}
					</h3>
					<ul>
						<li v-for="p in g.people" :key="`a-${p.id}`">
							<ChatMemberPickerRow :person="p" :checked="isChecked(p.id)" :locked="locked.has(p.id)" @toggle="toggle(p)" />
						</li>
					</ul>
				</section>
			</template>
		</div>
	</div>
</template>
