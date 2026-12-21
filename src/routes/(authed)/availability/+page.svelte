<script lang="ts">
	import type { PageData } from './$types';
	import * as Card from '$lib/components/ui/card';
	import { clientConfig } from '$lib/config/client';
	import AvailabilityForm from '../dash/mentors/[userId]/availability/AvailabilityForm.svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { roleOf } from '$lib';
	import { ROLE_MENTOR, ROLE_STAFF, roleString } from '$lib/utils';

	interface Props {
		data: PageData;
	}
	let { data }: Props = $props();

	const isMentor = roleOf(data.user) >= ROLE_MENTOR;

	function logout() {
		document.cookie = 'scheddy_token=; expires=Thu, 01-Jan-1970 00:00:01 GMT; path=/;';
		invalidateAll();
		goto('/');
	}
</script>

<div class="min-h-screen flex flex-col justify-center items-center p-2 sm:p-4">
	<Card.Root class="w-full max-w-4xl sm:px-4 py-2">
		<Card.Header class="px-3 sm:p-6">
			<p class="text-sm text-right text-slate-500 mb-1">
				Logged in as {data.user.firstName}
				{data.user.lastName} ({roleString(roleOf(data.user))}) -
				<button onclick={logout} class="hover:underline">Log out</button>
			</p>
			<Card.Title>Your availability at {clientConfig.facility.name_public}</Card.Title>
		</Card.Header>
		<Card.Content class="px-3 sm:p-6">
			<AvailabilityForm {data} returnTo={isMentor ? '/schedule' : '/availability'} vertical />
		</Card.Content>
		<Card.Footer
			class="text-sm justify-center flex flex-row flex-wrap gap-x-4 gap-y-1 whitespace-nowrap text-primary font-semibold"
		>
			<a class="hover:underline underline-offset-4" href="/my_sessions">My Bookings</a>
			{#if isMentor}
				<a class="hover:underline underline-offset-4" href="/schedule">Scheduling</a>
				<a class="hover:underline underline-offset-4" href="/dash/mentors/{data.user.id}"
					>My Schedule</a
				>
			{/if}
			{#if roleOf(data.user) >= ROLE_STAFF}
				<a class="hover:underline underline-offset-4" href="/dash">Administration</a>
			{/if}
		</Card.Footer>
	</Card.Root>
</div>
