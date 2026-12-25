<script setup lang="ts">
	import NotificationPanel from '~/components/notifications/NotificationPanel.vue';
	import ChatQuickPanel from '~/components/modules/chat/ChatQuickPanel.vue';
	import { isChatPath } from '~/composables/useChatDockPlace';
	import { useChatStore } from '~/stores/chat';
	import { CHAT_ICON_PATH } from '~/utils/chat.utils';
	import { isManagementRole } from '~/utils/role';
	import type { CompanyOption } from '~/types/auth.types';

	const { toggle } = useSidebar();
	const { user, logout, company, companies, switchCompany } = useAuth();
	const toast = useToast();
	const router = useRouter();
	const route = useRoute();
	const { unreadCount, fetchUnreadCount } = useNotifications();
	const uiStore = useUiStore();
	const { previewRole } = storeToRefs(uiStore);

	/**
	 * Biểu tượng Nhắn tin cạnh chuông (UI-02): tin nhắn không vào chuông, nhân viên biết có tin qua số ở đây. Số lấy từ
	 * `GET /v1/chat/unread-count`, rồi kênh `/chat` giữ cho đúng (tin mới cộng, đọc ở máy nào cũng đặt lại). Header có ở
	 * mọi trang nên kênh mở ở đây.
	 *
	 * Từ 25/12/2026 (mục 22, chỗ chốt 34) bấm biểu tượng mở khung nhắn nhanh thay vì chuyển trang. Khung này và chuông,
	 * menu người dùng, menu công ty loại trừ nhau: mở cái này thì cái kia đóng.
	 */
	const chatStore = useChatStore();
	const { unreadTotal: chatUnread } = storeToRefs(chatStore);
	const { start: startChatRealtime } = useChatRealtime();
	const chatActive = computed(() => isChatPath(route.path));
	const chatBadge = computed(() => (chatUnread.value > 99 ? '99+' : String(chatUnread.value)));
	const showChatPanel = ref(false);

	function startChat(): void {
		startChatRealtime();
		chatStore.fetchUnreadCount().catch(() => {});
	}

	const { visibleApps, currentApp } = useAppModules();

	/**
	 * Nút lưới phân hệ chỉ hiện với người dùng có từ hai phân hệ trở lên. Nhân viên thường
	 * không có phân hệ quản trị nào, bày nút mở ra một lưới rỗng là vô nghĩa.
	 */
	const showLauncherButton = computed(() => visibleApps.value.length > 1);

	const showUserMenu = ref(false);
	const showNotifPanel = ref(false);
	const showCompanyMenu = ref(false);

	// Chỉ cho đổi công ty khi tài khoản thuộc từ hai công ty trở lên.
	const canSwitchCompany = computed(() => companies.value.length > 1);
	const switchingTo = ref<CompanyOption | null>(null);

	function toggleCompanyMenu() {
		showCompanyMenu.value = !showCompanyMenu.value;
		if (showCompanyMenu.value) {
			showUserMenu.value = false;
			showNotifPanel.value = false;
			showChatPanel.value = false;
		}
	}

	async function handleSwitchCompany(option: CompanyOption) {
		showCompanyMenu.value = false;
		if (option.code === company.value?.code || switchingTo.value) return;
		switchingTo.value = option;
		try {
			// Thành công thì store tải lại toàn trang về `/`, lớp phủ bên dưới che lúc chờ.
			await switchCompany(option.code);
		} catch (err) {
			switchingTo.value = null;
			toast.error(err instanceof Error ? err.message : 'Không chuyển được công ty. Vui lòng thử lại.');
		}
	}

	const isManagementUser = computed(() => !!user.value && isManagementRole(user.value.role));
	const isPreviewingAsEmployee = computed(() => previewRole.value === 'EMPLOYEE');

	function toggleViewAs() {
		showUserMenu.value = false;
		if (isPreviewingAsEmployee.value) {
			uiStore.previewAs(null);
			setPageLayout('default');
			if (!route.path.startsWith('/management')) {
				router.push('/management');
			}
		} else {
			uiStore.previewAs('EMPLOYEE');
			setPageLayout('employee');
			if (route.path !== '/') {
				router.push('/');
			}
		}
	}

	function toggleNotificationPanel() {
		showNotifPanel.value = !showNotifPanel.value;
		if (showUserMenu.value) showUserMenu.value = false;
		showCompanyMenu.value = false;
		showChatPanel.value = false;
	}

	function toggleChatPanel() {
		showChatPanel.value = !showChatPanel.value;
		showNotifPanel.value = false;
		showUserMenu.value = false;
		showCompanyMenu.value = false;
	}

	function toggleUserMenu() {
		showUserMenu.value = !showUserMenu.value;
		showCompanyMenu.value = false;
		showChatPanel.value = false;
	}

	async function handleLogout() {
		showUserMenu.value = false;
		await logout();
		toast.success('Đăng xuất thành công');
		setTimeout(() => {
			router.push('/login');
		}, 100);
	}

	function closeAll(e: MouseEvent) {
		const target = e.target as HTMLElement;
		if (!target.closest('[data-user-menu]')) showUserMenu.value = false;
		if (!target.closest('[data-notif-panel]')) showNotifPanel.value = false;
		if (!target.closest('[data-company-menu]')) showCompanyMenu.value = false;
		// Khung nhắn nhanh đổi nội dung ngay khi bấm (nút "Thử lại" thành vòng xoay, biểu tượng dòng thành vòng xoay), nên lúc
		// sự kiện tới `document` thì phần tử được bấm có thể đã rời DOM và `closest` không thấy khung. Đường đi của sự kiện
		// chốt từ lúc bấm, không đổi theo DOM.
		const insideChat = e.composedPath().some(el => el instanceof HTMLElement && el.hasAttribute('data-chat-quick'));
		if (!insideChat) showChatPanel.value = false;
	}

	onMounted(() => {
		document.addEventListener('click', closeAll);
		fetchUnreadCount().catch(() => {});
		startChat();
	});

	// Đăng nhập lại người khác trong cùng tab: Manager socket mới, store đã xoá, nên mở kênh và lấy số lại.
	const { token } = useAuth();
	watch(token, value => {
		if (value) void nextTick(startChat);
	});
	onUnmounted(() => document.removeEventListener('click', closeAll));
</script>

<template>
	<header
		class="h-16 flex items-center justify-between px-4 border-b flex-shrink-0"
		:style="{
			backgroundColor: 'var(--color-header-bg)',
			color: 'var(--color-header-text)',
			borderColor: 'var(--color-border-theme)',
		}"
	>
		<!-- Left: hamburger + công ty đang làm việc -->
		<div class="flex items-center gap-1 sm:gap-2 min-w-0">
			<button
				class="p-2 rounded-lg opacity-80 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex-shrink-0"
				aria-label="Ẩn hiện thanh bên"
				@click="toggle"
			>
				<svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
					<path stroke-linecap="round" stroke-linejoin="round" d="M4 6h16M4 12h16M4 18h16" />
				</svg>
			</button>

			<!-- Lưới chọn phân hệ — chỉ có nghĩa ở khu quản trị, nhân viên không có phân hệ nào -->
			<button
				v-if="showLauncherButton"
				data-testid="app-launcher-button"
				class="p-2 rounded-lg opacity-80 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex-shrink-0"
				title="Chuyển phân hệ"
				aria-label="Chuyển phân hệ"
				@click="uiStore.toggleLauncher()"
			>
				<svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						d="M3.75 6.75h3v-3h-3v3zm6.75 0h3v-3h-3v3zm6.75 0h3v-3h-3v3zM3.75 13.5h3v-3h-3v3zm6.75 0h3v-3h-3v3zm6.75 0h3v-3h-3v3zM3.75 20.25h3v-3h-3v3zm6.75 0h3v-3h-3v3zm6.75 0h3v-3h-3v3z"
					/>
				</svg>
			</button>

			<!--
				Tên phân hệ đang mở: biết mình đang ở đâu mà không cần nhìn sidebar. Chưa tải được danh
				mục thì không có tên, mà một dấu gạch chéo đứng trơ trọi thì khó hiểu hơn là không có gì.
			-->
			<span
				v-if="currentApp?.label"
				class="hidden md:flex items-center gap-1.5 text-sm font-semibold whitespace-nowrap flex-shrink-0"
			>
				<span class="opacity-40">/</span>
				{{ currentApp.label }}
			</span>

			<div v-if="company" class="relative min-w-0" data-company-menu>
				<button
					v-if="canSwitchCompany"
					data-testid="company-switcher"
					class="flex items-center gap-2 max-w-[11rem] sm:max-w-[16rem] px-2.5 py-1.5 rounded-lg border hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
					:style="{ borderColor: 'var(--color-border-theme)' }"
					:title="`Đang làm việc ở ${company.name}. Bấm để chuyển công ty.`"
					@click.stop="toggleCompanyMenu"
				>
					<CommonAppCompanyLogo :name="company.name" :logo-url="company.logoUrl">
						<svg class="w-4 h-4 flex-shrink-0 opacity-70" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
							/>
						</svg>
					</CommonAppCompanyLogo>
					<span class="text-sm font-medium truncate">{{ company.name }}</span>
					<svg class="w-4 h-4 flex-shrink-0 opacity-60" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
						<path stroke-linecap="round" stroke-linejoin="round" d="M8 9l4-4 4 4m0 6l-4 4-4-4" />
					</svg>
				</button>
				<div
					v-else
					data-testid="company-name"
					class="flex items-center gap-2 max-w-[11rem] sm:max-w-[16rem] px-2.5 py-1.5"
					:title="`Đang làm việc ở ${company.name}`"
				>
					<CommonAppCompanyLogo :name="company.name" :logo-url="company.logoUrl">
						<svg class="w-4 h-4 flex-shrink-0 opacity-70" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
							/>
						</svg>
					</CommonAppCompanyLogo>
					<span class="text-sm font-medium truncate">{{ company.name }}</span>
				</div>

				<Transition
					enter-active-class="transition-all duration-150 ease-out"
					enter-from-class="opacity-0 scale-95 -translate-y-1"
					enter-to-class="opacity-100 scale-100 translate-y-0"
					leave-active-class="transition-all duration-100 ease-in"
					leave-from-class="opacity-100 scale-100 translate-y-0"
					leave-to-class="opacity-0 scale-95 -translate-y-1"
				>
					<div
						v-if="showCompanyMenu && canSwitchCompany"
						data-testid="company-menu"
						class="absolute left-0 top-full mt-1 w-64 bg-white dark:bg-gray-800 rounded-lg shadow-lg border border-gray-200 dark:border-gray-700 py-1 z-50"
					>
						<p class="px-3 py-2 text-xs font-medium text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-700">
							Chuyển sang công ty khác
						</p>
						<button
							v-for="option in companies"
							:key="option.code"
							:data-company-code="option.code"
							class="flex items-center gap-2 w-full px-3 py-2 text-left text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
							@click="handleSwitchCompany(option)"
						>
							<CommonAppCompanyLogo :name="option.name" :logo-url="option.logoUrl" />
							<span class="flex-1 min-w-0">
								<span class="block truncate" :class="option.code === company.code ? 'font-semibold' : ''">
									{{ option.name }}
								</span>
								<span v-if="option.code === company.code" class="block text-xs text-gray-500 dark:text-gray-400">
									Đang làm việc
								</span>
							</span>
							<svg
								v-if="option.code === company.code"
								class="w-4 h-4 flex-shrink-0 text-brand-600 dark:text-brand-400"
								fill="none"
								viewBox="0 0 24 24"
								stroke="currentColor"
								stroke-width="2"
							>
								<path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
							</svg>
						</button>
					</div>
				</Transition>
			</div>
		</div>

		<!-- Lớp phủ trong lúc đổi công ty: trang sẽ tải lại, che dữ liệu của công ty cũ -->
		<Teleport to="body">
			<div
				v-if="switchingTo"
				data-testid="company-switching"
				class="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-white/85 dark:bg-gray-950/85"
			>
				<svg class="w-8 h-8 animate-spin text-brand-600 dark:text-brand-400" fill="none" viewBox="0 0 24 24">
					<circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" />
					<path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
				</svg>
				<p class="text-sm font-medium text-gray-700 dark:text-gray-200">Đang chuyển sang {{ switchingTo.name }}…</p>
			</div>
		</Teleport>

		<!-- Right: actions -->
		<div class="flex items-center gap-2">
			<!-- Nhắn tin: số chưa đọc của tin nhắn, tách khỏi chuông thông báo; bấm mở khung nhắn nhanh -->
			<div class="relative" data-chat-quick>
				<button
					type="button"
					data-testid="chat-button"
					:class="[
						'relative p-2 rounded-lg transition-colors hover:bg-black/5 dark:hover:bg-white/10',
						chatActive || showChatPanel ? 'opacity-100 bg-black/5 dark:bg-white/10' : 'opacity-80 hover:opacity-100',
					]"
					:title="chatUnread > 0 ? `Nhắn tin, ${chatUnread} tin chưa đọc` : 'Nhắn tin'"
					:aria-label="chatUnread > 0 ? `Nhắn tin, ${chatUnread} tin chưa đọc` : 'Nhắn tin'"
					aria-haspopup="dialog"
					:aria-expanded="showChatPanel"
					@click.stop="toggleChatPanel"
				>
					<svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
						<path stroke-linecap="round" stroke-linejoin="round" :d="CHAT_ICON_PATH" />
					</svg>
					<span
						v-if="chatUnread > 0"
						class="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] font-bold rounded-full min-w-4 h-4 px-1 flex items-center justify-center leading-none"
						data-testid="chat-badge"
					>
						{{ chatBadge }}
					</span>
				</button>

				<ChatQuickPanel :open="showChatPanel" @close="showChatPanel = false" />
			</div>

			<!-- Notification bell -->
			<div class="relative" data-notif-panel>
				<button
					class="relative p-2 rounded-lg opacity-80 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
					title="Thông báo"
					@click.stop="toggleNotificationPanel"
				>
					<svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
						/>
					</svg>
					<span
						v-if="unreadCount.total > 0"
						class="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center leading-none"
					>
						{{ unreadCount.total > 99 ? '99+' : unreadCount.total }}
					</span>
				</button>

				<NotificationPanel :open="showNotifPanel" @close="showNotifPanel = false" />
			</div>

			<!-- User menu -->
			<div class="relative" data-user-menu>
				<button
					class="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
					@click.stop="toggleUserMenu"
				>
					<CommonAppAvatar :src="user?.avatarUrl" :name="user?.fullName" size="sm" />
					<div class="hidden sm:block text-left">
						<p class="text-sm font-medium leading-tight">{{ user?.fullName }}</p>
						<p class="text-xs opacity-70 leading-tight">{{ user?.employeeCode }}</p>
					</div>
					<svg class="w-4 h-4 opacity-60" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
						<path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
					</svg>
				</button>

				<Transition
					enter-active-class="transition-all duration-150 ease-out"
					enter-from-class="opacity-0 scale-95 -translate-y-1"
					enter-to-class="opacity-100 scale-100 translate-y-0"
					leave-active-class="transition-all duration-100 ease-in"
					leave-from-class="opacity-100 scale-100 translate-y-0"
					leave-to-class="opacity-0 scale-95 -translate-y-1"
				>
					<div
						v-if="showUserMenu"
						class="absolute right-0 top-full mt-1 w-60 bg-white dark:bg-gray-800 rounded-lg shadow-lg border border-gray-200 dark:border-gray-700 py-1 z-50"
					>
						<div class="px-3 py-2 border-b border-gray-100 dark:border-gray-700">
							<p class="text-xs font-medium text-gray-800 dark:text-gray-200 truncate">{{ user?.fullName }}</p>
							<p class="text-xs text-gray-500 dark:text-gray-400 truncate">{{ user?.email }}</p>
						</div>
						<NuxtLink
							to="/profile"
							class="flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
							@click="showUserMenu = false"
						>
							<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
								/>
							</svg>
							Hồ sơ cá nhân
						</NuxtLink>
						<button
							v-if="isManagementUser"
							class="flex items-center gap-2 w-full px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors border-t border-gray-100 dark:border-gray-700"
							@click="toggleViewAs"
						>
							<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									d="M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 3M21 7.5H7.5"
								/>
							</svg>
							{{ isPreviewingAsEmployee ? 'Về quản trị' : 'Xem giao diện nhân viên' }}
						</button>
						<button
							class="flex items-center gap-2 w-full px-3 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
							@click="handleLogout"
						>
							<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
								/>
							</svg>
							Đăng xuất
						</button>
					</div>
				</Transition>
			</div>
		</div>
	</header>
</template>
