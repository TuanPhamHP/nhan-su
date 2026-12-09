<script setup lang="ts">
	/**
	 * Đường dẫn cũ của màn Check-in / Check-out trên web (09/12/2026). Chấm công vào, ra nay chỉ làm trên app điện thoại:
	 * máy chủ trả 403 `ATTENDANCE_APP_ONLY` cho lệnh gọi từ trình duyệt (bridge attendance, mục "Chấm công vào, ra chỉ trên
	 * app điện thoại"). Giữ file này chỉ để bookmark, link cũ vẫn mở được: `redirect` trong `definePageMeta` thành bản ghi
	 * chuyển hướng của vue-router, thay thế đường dẫn (không để lại lịch sử) trước khi trang hay middleware nào chạy.
	 */
	definePageMeta({ redirect: '/attendance/my' });
</script>

<template>
	<div />
</template>
