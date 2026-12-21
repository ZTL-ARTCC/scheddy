<script lang="ts">
	import type { PageData } from './$types';
	import AvailabilityForm from './AvailabilityForm.svelte';

	interface Props {
		data: PageData;
	}
	let { data }: Props = $props();
</script>

<AvailabilityForm {data} returnTo="/dash/mentors/{data.mentor.id}" />
