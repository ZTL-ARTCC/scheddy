import type { PageServerLoad, Actions } from './$types';
import { error } from '@sveltejs/kit';
import { loadUserData } from '$lib/userInfo';
import { serverConfig } from '$lib/config/server';
import {
	load as availabilityLoad,
	actions as availabilityActions
} from '../dash/mentors/[userId]/availability/+page.server';
import type { PageData as MentorAvailabilityData } from '../dash/mentors/[userId]/availability/$types';

export const load: PageServerLoad = async (event) => {
	if (!serverConfig.bookings.students_set_availability) error(404, 'Not Found');
	const { user } = (await loadUserData(event.cookies))!;
	return (await availabilityLoad({
		...event,
		params: { userId: String(user.id) }
	} as never)) as MentorAvailabilityData;
};

export const actions: Actions = {
	default: async (event) => {
		if (!serverConfig.bookings.students_set_availability) error(404, 'Not Found');
		const { user } = (await loadUserData(event.cookies))!;
		return availabilityActions.default({ ...event, params: { userId: String(user.id) } } as never);
	}
};
