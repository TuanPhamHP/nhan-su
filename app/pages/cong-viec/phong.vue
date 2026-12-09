<script setup lang="ts">
	/**
	 * Việc của phòng nay là phạm vi Phòng của trang Công việc (`/cong-viec?scope=dept`). Trang này chỉ còn
	 * để đường dẫn cũ không chết: thông báo gom việc quá hạn (`?departmentId=&due=overdue`, bridge mục 27),
	 * trợ lý AI và dấu trang của người dùng. Bộ lọc người, hạn đi kèm được giữ nguyên.
	 */
	definePageMeta({
		middleware: to => {
			const { departmentId, dept, ...rest } = to.query;
			return navigateTo(
				{ path: '/cong-viec', query: { ...rest, scope: 'dept', dept: dept ?? departmentId } },
				{ replace: true },
			);
		},
	});
</script>

<template>
	<div />
</template>
