import { DateTime } from 'luxon';
import { type EmailContent, templateOut } from '$lib/email';
import plaintextTemplate from './AppointmentBooked.txt?raw';
import AppointmentBooked from './AppointmentBooked.svelte';
import { render } from 'svelte/server';
import { serverConfig } from '$lib/config/server';

export interface AppointmentBookedProps {
	startTime: DateTime;
	type: string;
	duration: number;
	mentorName: string;
	sessionId: string;
	timezone: string;
	link_params: string;
	reschedule?: boolean;
	facilityName: string;
	emailDomain: string;
}

export function appointment_booked(props: AppointmentBookedProps): EmailContent {
	const swapped = serverConfig.bookings.students_set_availability;
	return {
		raw: templateOut(plaintextTemplate, {
			bookedText: swapped
				? `${props.mentorName} has booked a session with you. Here are the details:`
				: 'This is your confirmation email for your upcoming session.',
			linkLabel: swapped ? 'Cancel' : 'Cancel/Reschedule',
			bookedReason: swapped
				? 'a mentor has booked a session with you'
				: 'you have booked a session',
			startTime: props.startTime.setZone(props.timezone).toLocaleString(DateTime.DATETIME_HUGE),
			type: props.type,
			duration: props.duration.toString(),
			mentorName: props.mentorName,
			sessionId: props.sessionId,
			timezone: props.timezone,
			link_params: props.link_params,
			reschedule: props.reschedule ? 'rescheduled' : '',
			reschedule_link: `${serverConfig.site.base_public}schedule${props.link_params}`,
			facilityName: props.facilityName,
			emailDomain: props.emailDomain
		}),
		html: render(AppointmentBooked, {
			props: props
		}).body
	};
}
