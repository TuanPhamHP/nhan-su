<script setup lang="ts">
	import { Doughnut } from 'vue-chartjs';
	import { ArcElement, Chart as ChartJS, Tooltip } from 'chart.js';

	ChartJS.register(ArcElement, Tooltip);

	/**
	 * Khung biểu đồ tròn của Báo cáo công việc: vòng tròn có tổng ở giữa, bên cạnh là bảng nhãn, số và phần trăm của từng
	 * phần, nên màu không phải cách duy nhất để đọc (vài màu sáng dưới 3:1 trên nền trắng, bảng số là cách đọc thay).
	 * Màu do nơi dùng truyền vào, đã qua bộ kiểm bảng màu; khe 2px màu nền giữa các lát.
	 */
	interface DonutItem {
		key: string;
		label: string;
		value: number;
		color: string;
	}

	const props = defineProps<{
		title: string;
		items: DonutItem[];
		/** Đơn vị dưới số tổng và trong chú thích khi rê chuột: "việc", "điểm". */
		unit: string;
		testId?: string;
	}>();

	const { isDark } = useColorMode();

	const total = computed(() => props.items.reduce((s, i) => s + i.value, 0));
	const pctText = (n: number) => {
		const v = total.value ? Math.round((n / total.value) * 1000) / 10 : 0;
		return `${String(v).replace('.', ',')}%`;
	};

	const chartData = computed(() => ({
		labels: props.items.map(i => i.label),
		datasets: [
			{
				data: props.items.map(i => i.value),
				backgroundColor: props.items.map(i => i.color),
				borderWidth: 2,
				borderColor: isDark.value ? '#111827' : '#ffffff',
				hoverOffset: 4,
			},
		],
	}));

	const chartOptions = computed(() => ({
		responsive: true,
		maintainAspectRatio: false,
		cutout: '64%',
		plugins: {
			legend: { display: false },
			tooltip: {
				callbacks: {
					label: (ctx: { label: string; parsed: number }) => ` ${ctx.label}: ${ctx.parsed} ${props.unit} (${pctText(ctx.parsed)})`,
				},
			},
		},
	}));

	const ariaLabel = computed(() => `${props.title}: ${props.items.map(i => `${i.label} ${i.value} ${props.unit}`).join(', ')}`);
</script>

<template>
	<section
		class="flex flex-col rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900"
		:aria-label="title"
		:data-testid="testId"
	>
		<h2 class="text-sm font-semibold text-gray-900 dark:text-gray-100">{{ title }}</h2>
		<div class="mt-3 flex flex-1 items-center gap-5">
			<div class="relative h-36 w-36 shrink-0" role="img" :aria-label="ariaLabel">
				<Doughnut v-if="total > 0" :data="chartData" :options="chartOptions" />
				<div v-else class="h-full w-full rounded-full border-[14px] border-gray-100 dark:border-gray-800" />
				<div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
					<span class="text-2xl font-bold tabular-nums text-gray-900 dark:text-gray-100">{{ total }}</span>
					<span class="text-xs text-gray-500 dark:text-gray-400">{{ unit }}</span>
				</div>
			</div>
			<div class="min-w-0 flex-1">
				<table class="w-full text-sm">
					<tbody>
						<tr v-for="i in items" :key="i.key">
							<td class="max-w-0 py-1 pr-2">
								<span class="flex min-w-0 items-center gap-2 text-gray-700 dark:text-gray-200">
									<span class="h-2.5 w-2.5 shrink-0 rounded-sm" :style="{ backgroundColor: i.color }" aria-hidden="true" />
									<span class="truncate" :title="i.label">{{ i.label }}</span>
								</span>
							</td>
							<td class="w-10 py-1 pr-2 text-right font-semibold tabular-nums text-gray-900 dark:text-gray-100">{{ i.value }}</td>
							<td class="w-14 py-1 text-right tabular-nums text-gray-500 dark:text-gray-400">{{ pctText(i.value) }}</td>
						</tr>
					</tbody>
				</table>
				<slot name="footer" />
			</div>
		</div>
	</section>
</template>
