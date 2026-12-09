<script setup lang="ts">
	import TaskReportDonut from '~/components/modules/tasks/TaskReportDonut.vue';
	import type { TaskProgressCounts, TaskReportPerson } from '~/types/tasks.types';

	/**
	 * Biểu đồ tròn tổng điểm theo người ở Báo cáo công việc (sửa 01/12/2026): điểm các việc được giao trừ huỷ, mọi trạng
	 * thái (`assignedPoints`), cùng tập việc với biểu đồ trạng thái. Khác cột Khối lượng, vốn chỉ cộng điểm việc đã nghiệm
	 * thu.
	 *
	 * Mỗi người một màu của bảng màu định danh tám màu (đã qua bộ kiểm, sáng và tối), gán theo thứ tự dòng của bảng báo cáo
	 * (phòng rồi tên) chứ không theo số điểm, nên lọc lại thì màu của một người không đổi vì người khác lên xuống hạng.
	 * Quá tám người thì giữ bảy người nhiều điểm nhất, gộp phần còn lại vào "Người khác" màu xám.
	 */
	const props = defineProps<{
		rows: Array<{ person: TaskReportPerson; counts: TaskProgressCounts }>;
	}>();

	const { isDark } = useColorMode();

	const PALETTE_LIGHT = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'];
	const PALETTE_DARK = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767'];
	const OTHER_LIGHT = '#a8a29e';
	const OTHER_DARK = '#57534e';
	const MAX_SLOTS = PALETTE_LIGHT.length;

	const people = computed(() =>
		props.rows.map(r => ({ id: r.person.id, name: r.person.fullName, value: r.counts.assignedPoints ?? 0 })).filter(p => p.value > 0),
	);

	const items = computed(() => {
		const palette = isDark.value ? PALETTE_DARK : PALETTE_LIGHT;
		const list = people.value;
		let kept = list;
		let rest = 0;
		if (list.length > MAX_SLOTS) {
			const top = new Set([...list].sort((a, b) => b.value - a.value).slice(0, MAX_SLOTS - 1).map(p => p.id));
			kept = list.filter(p => top.has(p.id));
			rest = list.filter(p => !top.has(p.id)).reduce((s, p) => s + p.value, 0);
		}
		const out = kept.map((p, i) => ({ key: String(p.id), label: p.name, value: p.value, color: palette[i] as string }));
		if (rest > 0) {
			out.push({
				key: 'other',
				label: `Người khác (${list.length - kept.length})`,
				value: rest,
				color: isDark.value ? OTHER_DARK : OTHER_LIGHT,
			});
		}
		return out;
	});
</script>

<template>
	<TaskReportDonut v-if="items.length" title="Tổng điểm theo người" unit="điểm" :items="items" test-id="report-points-chart">
		<template #footer>
			<p class="mt-1.5 text-xs text-gray-500 dark:text-gray-400">Điểm việc được giao trừ việc đã huỷ, mọi trạng thái.</p>
		</template>
	</TaskReportDonut>
</template>
