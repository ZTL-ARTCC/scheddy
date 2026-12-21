import type { PageServerLoad } from './$types';
import { loadUserData } from '$lib/userInfo';
import { redirect } from '@sveltejs/kit';
import { serverConfig } from '$lib/config/server';

export const load: PageServerLoad = async ({ cookies }) => {
	const maybeUser = await loadUserData(cookies, true);
	if (maybeUser) {
		redirect(307, serverConfig.bookings.students_set_availability ? '/availability' : '/schedule');
	}
};
