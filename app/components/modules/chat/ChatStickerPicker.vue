<script setup lang="ts">
	import type { ChatSticker, ChatStickerPack } from '~/types/chat.types';

	/**
	 * Bảng chọn sticker của ô soạn (25/12/2026, bridge mục 2.14, `_fe-prompt-chat.md` mục 10), dùng chung màn Nhắn tin và cửa
	 * sổ chat nổi: lưới 5 cột (ô khoảng 64–70 px, vừa ngón tay ở điện thoại), dưới cùng là thanh chọn bộ gồm "Gần đây" (khi có)
	 * và ảnh bìa từng bộ. Ảnh là link công khai của máy chủ, hiện thẳng; ảnh động (GIF, WebP) tự chạy. Bấm một sticker là báo
	 * `pick`, nơi dùng gửi ngay; bảng chọn vẫn mở để gửi tiếp như Zalo.
	 */
	const props = defineProps<{
		packs: ChatStickerPack[];
		/** "Gần đây" còn trong bảng chọn, mới nhất trước. Rỗng thì không có thẻ "Gần đây". */
		recents: ChatSticker[];
		loading: boolean;
		error: string | null;
	}>();

	const emit = defineEmits<{ pick: [sticker: ChatSticker]; retry: [] }>();

	type Tab = 'recent' | number;
	const active = ref<Tab | null>(null);

	/** Thẻ mặc định: "Gần đây" khi có, không thì bộ đầu tiên. Thẻ đang chọn không còn (bộ bị gỡ, "Gần đây" rỗng) thì về mặc định. */
	watchEffect(() => {
		const tab = active.value;
		const valid = tab === 'recent' ? props.recents.length > 0 : props.packs.some(p => p.id === tab);
		if (tab !== null && valid) return;
		active.value = props.recents.length ? 'recent' : (props.packs[0]?.id ?? null);
	});

	const activePack = computed(() => (active.value === 'recent' ? null : (props.packs.find(p => p.id === active.value) ?? null)));
	const shown = computed<ChatSticker[]>(() => (active.value === 'recent' ? props.recents : (activePack.value?.stickers ?? [])));
	const title = computed(() => (active.value === 'recent' ? 'Gần đây' : (activePack.value?.name ?? '')));

	const TAB =
		'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition hover:bg-gray-100 dark:hover:bg-gray-700';
</script>

<template>
	<div
		class="flex w-full max-w-[22rem] flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl dark:border-gray-700 dark:bg-gray-900"
		role="dialog"
		aria-label="Chọn sticker"
		data-chat-sticker-picker
	>
		<div class="h-56 overflow-y-auto overscroll-contain p-2" data-chat-sticker-grid>
			<div v-if="loading && !packs.length" class="flex h-full items-center justify-center gap-2 text-sm text-gray-400">
				<Icon name="heroicons:arrow-path" class="h-4 w-4 animate-spin" />
				Đang tải…
			</div>
			<div v-else-if="error && !packs.length" class="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
				<p class="text-sm text-gray-600 dark:text-gray-300">{{ error }}</p>
				<CommonAppButton size="sm" variant="outline" @click="emit('retry')">Thử lại</CommonAppButton>
			</div>
			<p v-else-if="!packs.length" class="flex h-full items-center justify-center text-sm text-gray-500 dark:text-gray-400">
				Chưa có sticker
			</p>
			<template v-else>
				<p class="truncate px-1 pb-1 text-xs font-semibold text-gray-500 dark:text-gray-400" data-chat-sticker-title>{{ title }}</p>
				<div class="grid grid-cols-5 gap-1">
					<button
						v-for="(s, i) in shown"
						:key="`${active}-${s.id}`"
						type="button"
						class="flex aspect-square items-center justify-center rounded-lg p-1 transition hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] focus-visible:outline-none dark:hover:bg-gray-700"
						:aria-label="`Gửi sticker ${i + 1} ${active === 'recent' ? 'trong Gần đây' : `của bộ ${title}`}`"
						:data-chat-sticker="s.id"
						:data-animated="s.animated ? 'true' : undefined"
						@click="emit('pick', s)"
					>
						<img :src="s.url" alt="" class="h-full w-full object-contain" loading="lazy" draggable="false" />
					</button>
				</div>
			</template>
		</div>

		<div
			v-if="packs.length"
			class="flex gap-1 overflow-x-auto border-t border-gray-200 px-2 py-1 [scrollbar-width:none] dark:border-gray-700 [&::-webkit-scrollbar]:hidden"
			role="tablist"
			aria-label="Bộ sticker"
		>
			<button
				v-if="recents.length"
				type="button"
				role="tab"
				:aria-selected="active === 'recent'"
				:class="[TAB, active === 'recent' ? 'bg-[var(--color-nav-active-bg)] dark:bg-gray-700' : '']"
				title="Gần đây"
				aria-label="Gần đây"
				data-chat-sticker-tab="recent"
				@click="active = 'recent'"
			>
				<Icon name="heroicons:clock" class="h-5 w-5 text-gray-600 dark:text-gray-300" />
			</button>
			<button
				v-for="p in packs"
				:key="p.id"
				type="button"
				role="tab"
				:aria-selected="active === p.id"
				:class="[TAB, active === p.id ? 'bg-[var(--color-nav-active-bg)] dark:bg-gray-700' : '']"
				:title="p.name"
				:aria-label="p.name"
				:data-chat-sticker-tab="p.id"
				@click="active = p.id"
			>
				<img :src="p.cover.url" alt="" class="h-7 w-7 object-contain" draggable="false" />
			</button>
		</div>
	</div>
</template>
