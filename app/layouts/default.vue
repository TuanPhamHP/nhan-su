<script setup lang="ts">
import ChatDock from '~/components/modules/chat/ChatDock.vue';

const { load: loadDirectory } = useDirectoryStore();
const { isOpen, close, open, followPage } = useSidebar();
const uiStore = useUiStore();
const route = useRoute();
/** Trang khai `definePageMeta({ fullBleed: true })` (màn Nhắn tin) chiếm trọn vùng chính: không lề, trang tự lo cuộn. */
const fullBleed = computed(() => !!route.meta.fullBleed);
/** Trang khai `definePageMeta({ collapseSidebar: true })` (màn Nhắn tin): máy tính thu thanh bên khi vào, trả lại khi rời. */
const collapseSidebar = computed(() => !!route.meta.collapseSidebar);

onMounted(() => {
	loadDirectory();
	if (window.innerWidth >= 1024) open();
	followPage(collapseSidebar.value);
});
watch(collapseSidebar, followPage);
</script>

<template>
	<div class="flex h-[100dvh] bg-gray-50 dark:bg-gray-950 overflow-hidden">
		<!-- Mobile sidebar backdrop -->
		<Transition
			enter-active-class="transition-opacity duration-300"
			enter-from-class="opacity-0"
			enter-to-class="opacity-100"
			leave-active-class="transition-opacity duration-300"
			leave-from-class="opacity-100"
			leave-to-class="opacity-0"
		>
			<div v-if="isOpen" class="fixed inset-0 z-20 bg-black/50 lg:hidden" @click="close" />
		</Transition>

		<LayoutAppSidebar />

		<div class="flex flex-col flex-1 min-w-0 overflow-hidden">
			<LayoutAppHeader />

			<!-- Điện thoại chừa lề dưới bằng chỗ của nút Hướng dẫn và nút trợ lý, cuộn hết là không còn chữ bị che. -->
			<main :class="fullBleed ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'flex-1 overflow-y-auto p-4 pb-52 sm:pb-4 lg:p-6'">
				<CommonAppModuleExpiryBanner />
				<slot />
			</main>
		</div>

		<!-- Cửa sổ chat nổi đứng trước nút Trợ lý và tab Hướng dẫn: cùng lớp `z-30`, menu của hai nút đó nằm trên cửa sổ. -->
		<ClientOnly><ChatDock /></ClientOnly>
		<LayoutAppAgentFab />
		<ClientOnly><LayoutAppGuideFab /></ClientOnly>

		<ClientOnly>
			<LayoutAppLauncher v-if="uiStore.launcherOpen" @close="uiStore.closeLauncher()" />
		</ClientOnly>

		<ClientOnly><CommonAppToastContainer /></ClientOnly>
		<ClientOnly><CommonAppImageViewer /></ClientOnly>
		<ClientOnly><UiTourOverlay /></ClientOnly>
	</div>
</template>
