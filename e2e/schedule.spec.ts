import { test, expect, U, T, S, mailText, subject, onlyOff, book, newSessions } from './fixtures';
import type { Page } from '@playwright/test';
import { DateTime } from 'luxon';

test.beforeEach(({ swapped }) => onlyOff(swapped));

const slotsFor = async (pageData: (p: string) => Promise<any>, type: string, path = '/schedule') =>
	((await pageData(path)).slotData[type] ?? []) as { slot: string; mentor: number }[];

async function pickType(page: Page, label: RegExp) {
	await page.getByRole('button').filter({ hasText: 'Select a session type' }).click();
	await page.getByRole('option', { name: label }).click();
}

test('student books a session through the UI', async ({ page, loginAs, db, mail }) => {
	await loginAs('student');
	await page.goto('/schedule');
	await expect(page.getByText('Schedule appointment at Test ARTCC')).toBeVisible();
	await expect(page.getByText('Logged in as Sam Student (Student)')).toBeVisible();

	await page.getByRole('button').filter({ hasText: 'Select a session type' }).click();
	await expect(page.getByRole('option', { name: 'Ground (60 minutes)' })).toBeVisible();
	await expect(page.getByRole('option', { name: 'Approach (90 minutes)' })).toHaveCount(0);
	await expect(page.getByRole('option', { name: /Center OTS/ })).toHaveCount(0);
	await page.getByRole('option', { name: 'Tower (60 minutes)' }).click();

	await expect(page.getByRole('button').filter({ hasText: 'America/New_York' })).toBeVisible();
	await page.getByRole('button').filter({ hasText: 'Select a time and date' }).click();
	const first = page.getByRole('option').filter({ hasNotText: 'minutes)' }).first();
	const label = (await first.textContent())!.trim();
	await first.click();
	await expect(page.getByRole('button').filter({ hasText: label })).toBeVisible();
	await page.getByRole('button', { name: 'Schedule →' }).click();
	await expect(page.getByText('Session booked 🥳')).toBeVisible();

	const rows = await newSessions(db);
	expect(rows).toHaveLength(1);
	expect(rows[0]).toMatchObject({
		mentor: U.mentor.id,
		student: U.student.id,
		type: T.twr.id,
		timezone: 'America/New_York',
		createdBy: U.student.id
	});

	const mails = await mail.wait(2);
	const toStudent = mails.find((m) => m.to.includes('student@example.com'))!;
	const toMentor = mails.find((m) => m.to.includes('mentor@example.com'))!;
	expect(mailText(toStudent)).toContain('Mike Mentor');
	expect(mailText(toStudent)).toContain(`schedule?sessionId=${rows[0].id}`);
	expect(mailText(toMentor)).toContain('A student has booked an appointment');
	expect(toStudent.raw).toContain('event.ics');
});

test('switching timezone relabels the slots', async ({ page, loginAs }) => {
	await loginAs('student');
	await page.goto('/schedule');
	await pickType(page, /Tower/);
	await page.getByRole('button').filter({ hasText: 'America/New_York' }).click();
	await page.getByRole('option', { name: 'Europe/London' }).click();
	await page.getByRole('button').filter({ hasText: 'Select a time and date' }).click();
	await expect(page.getByRole('option').first()).toContainText(/GMT|UTC|BST/);
});

test('OBS only sees types for their rating; empty slot list shows a placeholder', async ({
	page,
	loginAs,
	db
}) => {
	await loginAs('obs');
	await db.query('UPDATE user SET bookableSessionTypes=? WHERE id=?', [
		JSON.stringify([T.twr.id]),
		U.mentor.id
	]);
	await page.goto('/schedule');
	await page.getByRole('button').filter({ hasText: 'Select a session type' }).click();
	await expect(page.getByRole('option')).toHaveText(['Ground (60 minutes)']);
	await page.getByRole('option').first().click();
	await page.getByRole('button').filter({ hasText: 'Select a time and date' }).click();
	await expect(page.getByRole('option', { name: 'No slots available :(' })).toBeVisible();
});

test('no bookable types shows a placeholder', async ({ page, loginAs, db }) => {
	await db.query('UPDATE sessionType SET bookable=0');
	await loginAs('student');
	await page.goto('/schedule');
	await page.getByRole('button').filter({ hasText: 'Select a session type' }).click();
	await expect(
		page.getByRole('option', { name: 'No session types are available at the moment :(' })
	).toBeVisible();
});

test('blocked students cannot book', async ({ page, loginAs, action, pageData }) => {
	await loginAs('blocked');
	await page.goto('/schedule');
	await expect(page.getByText('You are not permitted to book new sessions')).toBeVisible();
	await loginAs('student');
	const [slot] = await slotsFor(pageData, T.twr.id);
	await loginAs('blocked');
	expect((await action('/schedule', book(T.twr.id, slot))).status).toBe(403);
});

test('students at the pending limit see the limit message and are refused', async ({
	page,
	loginAs,
	db,
	action,
	pageData
}) => {
	await loginAs('student');
	const [a, b] = await slotsFor(pageData, T.twr.id);
	await db.query('INSERT INTO session SET ?', {
		id: 'sess-extra',
		mentor: U.mentor2.id,
		student: U.student.id,
		type: T.gnd.id,
		start: DateTime.utc().plus({ days: 6 }).toISO(),
		timezone: 'UTC'
	});
	await page.goto('/schedule');
	await expect(page.getByText("You have reached your facility's limit")).toBeVisible();
	const r = await action('/schedule', book(T.twr.id, b ?? a));
	expect(r.type).toBe('failure');
	expect(r.text).toContain('You already have the maximum of 2 pending sessions');
});

test('server-side validation of tampered bookings', async ({ loginAs, db, action, pageData }) => {
	await loginAs('student');
	const slots = await slotsFor(pageData, T.twr.id);
	const s = slots[0];

	expect(
		(await action('/schedule', { sessionType: '', slot: s, timezone: 'America/New_York' })).status
	).toBe(400);
	expect((await action('/schedule', book('nope', s))).status).toBe(400);
	expect((await action('/schedule', book(T.twr.id, s, 'Not/AZone'))).status).toBe(400);

	await db.query('INSERT INTO sessionType SET ?', {
		id: 'type-ghost',
		name: 'Ghost',
		category: 'X',
		length: 30,
		order: 9,
		rating: 1,
		bookable: 1
	});
	await db.query('UPDATE user SET bookableSessionTypes=? WHERE id=?', [
		JSON.stringify([T.gnd.id, T.twr.id, T.app.id]),
		U.mentor.id
	]);
	let r = await action('/schedule', book('type-ghost', 'x@1'));
	expect(r.text).toContain('Someone else has already booked this slot');

	const app = await slotsFor(pageData, T.app.id);
	r = await action('/schedule', book(T.app.id, app[0]));
	expect(r.text).toContain('You do not hold the rating necessary');
	await db.query("UPDATE sessionType SET bookable=0 WHERE id='type-twr'");
	r = await action('/schedule', book(T.twr.id, s));
	expect(r.text).toContain('Facility policy does not currently allow this session type');
	expect(await newSessions(db)).toHaveLength(0);
});

test('a slot taken meanwhile uploads a debug report to the configured pastebin', async ({
	loginAs,
	db,
	action,
	pageData,
	pastes
}) => {
	await loginAs('student');
	const [slot] = await slotsFor(pageData, T.twr.id);
	await db.query('INSERT INTO session SET ?', {
		id: 'sess-race',
		mentor: U.mentor.id,
		student: U.visitor.id,
		type: T.twr.id,
		start: slot.slot.split('/')[0],
		timezone: 'UTC'
	});
	const r = await action('/schedule', book(T.twr.id, slot));
	expect(r.text).toContain('REPORT THIS ERROR');
	expect(r.text).toContain('https://paste.example/1');
	const [p] = await pastes();
	expect(p).toContain('-----BEGIN AGE ENCRYPTED FILE-----');
});

test('reschedule outside the window moves the session and notifies both', async ({
	page,
	loginAs,
	db,
	mail
}) => {
	await loginAs('student');
	await page.goto(`/schedule?sessionId=${S.upcoming.id}`);
	await expect(page.getByText('Reschedule appointment at Test ARTCC')).toBeVisible();
	await page.getByRole('button').filter({ hasText: 'Select a new time and date' }).click();
	await page.getByRole('option').first().click();
	await page.getByRole('button', { name: 'Reschedule →' }).click();
	await expect(page.getByText('Session booked 🥳')).toBeVisible();
	const [[row]] = (await db.query('SELECT * FROM session WHERE id=?', [S.upcoming.id])) as any;
	expect(row.start).not.toBe(S.upcoming.start);
	expect(row.mentor).toBe(U.mentor.id);
	const mails = await mail.wait(2);
	expect(subject(mails.find((m) => m.to.includes('student@example.com'))!)).toMatch(
		/^Appointment updated/
	);
	expect(subject(mails.find((m) => m.to.includes('mentor@example.com'))!)).toMatch(
		/^Session updated/
	);
});

test('reschedule to a different mentor sends the old mentor a cancellation', async ({
	loginAs,
	db,
	action,
	pageData,
	mail
}) => {
	await db.query(
		'UPDATE user SET mentorAvailability=(SELECT a FROM (SELECT mentorAvailability a FROM user WHERE id=?) t), bookableSessionTypes=? WHERE id=?',
		[U.mentor.id, JSON.stringify([T.twr.id]), U.mentor2.id]
	);
	await db.query('UPDATE user SET bookableSessionTypes=? WHERE id=?', [
		JSON.stringify([T.gnd.id]),
		U.mentor.id
	]);
	await loginAs('student');
	const slots = await slotsFor(pageData, T.twr.id, `/schedule?sessionId=${S.upcoming.id}`);
	expect(slots.every((s) => s.mentor === U.mentor2.id)).toBeTruthy();
	const r = await action(`/schedule?sessionId=${S.upcoming.id}`, book(T.twr.id, slots[0]));
	expect(r.type).toBe('success');
	const [[row]] = (await db.query('SELECT mentor FROM session WHERE id=?', [S.upcoming.id])) as any;
	expect(row.mentor).toBe(U.mentor2.id);
	const mails = await mail.wait(3);
	const old = mails.find((m) => m.to.includes('mentor@example.com'))!;
	expect(mailText(old)).toContain('Student Rescheduled');
});

test('reschedule inside the cancel window is refused with a message', async ({ page, loginAs }) => {
	await loginAs('obs');
	await page.goto(`/schedule?sessionId=${S.soon.id}`);
	await expect(
		page.getByText('As it is within 24 hours, please contact your mentor to reschedule.')
	).toBeVisible();
});

test('mentors and staff get footer links', async ({ page, loginAs }) => {
	await loginAs('staff');
	await page.goto('/schedule');
	await expect(page.getByRole('link', { name: 'My Schedule' })).toHaveAttribute(
		'href',
		`/dash/mentors/${U.staff.id}`
	);
	await expect(page.getByRole('link', { name: 'Administration' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'My Availability' })).toHaveCount(0);
});

test('log out from the booking page', async ({ page, loginAs }) => {
	await loginAs('student');
	await page.goto('/schedule');
	await page.getByRole('button', { name: 'Log out' }).click();
	await expect(page.getByRole('link', { name: 'Login with VATSIM' })).toBeVisible();
});

test.describe('student cancel', () => {
	test('cancel outside the window', async ({ page, loginAs, db, mail }) => {
		await loginAs('student');
		await page.goto(`/schedule?sessionId=${S.upcoming.id}`);
		await page.getByRole('link', { name: 'Cancel Session' }).click();
		await expect(page.getByText('Cancel appointment at Test ARTCC')).toBeVisible();
		await expect(page.getByRole('link', { name: 'Nevermind' })).toHaveAttribute(
			'href',
			'/my_sessions'
		);
		await page.getByRole('button', { name: "Yes, I'm sure" }).click();
		await expect(page).toHaveURL(/\/my_sessions/);
		await expect(page.getByText('Session cancelled successfully!')).toBeVisible();
		const [[row]] = (await db.query(
			'SELECT cancelled, cancellationUserLevel FROM session WHERE id=?',
			[S.upcoming.id]
		)) as any;
		expect(row).toMatchObject({ cancelled: 1, cancellationUserLevel: 10 });
		const mails = await mail.wait(2);
		expect(mails.map((m) => m.to[0]).sort()).toEqual(['mentor@example.com', 'student@example.com']);
	});

	test('inside the window: message, and a direct POST is refused', async ({
		page,
		loginAs,
		db,
		action
	}) => {
		await loginAs('obs');
		await page.goto(`/schedule/cancel/${S.soon.id}`);
		await expect(page.getByText('As it is within 24 hours of your session time')).toBeVisible();
		expect((await action(`/schedule/cancel/${S.soon.id}`)).status).toBe(403);
		const [[row]] = (await db.query('SELECT cancelled FROM session WHERE id=?', [
			S.soon.id
		])) as any;
		expect(row.cancelled).toBe(0);
	});

	test("someone else's session redirects", async ({ page, loginAs, action }) => {
		await loginAs('obs');
		await page.goto(`/schedule/cancel/${S.upcoming.id}`);
		await expect(page).toHaveURL(/\/schedule$/);
		const r = await action(`/schedule/cancel/${S.upcoming.id}`);
		expect(r.type).toBe('redirect');
	});

	test('log out from the cancel page', async ({ page, loginAs }) => {
		await loginAs('student');
		await page.goto(`/schedule/cancel/${S.upcoming.id}`);
		await page.getByRole('button', { name: 'Log out' }).click();
		await expect(page.getByRole('link', { name: 'Login with VATSIM' })).toBeVisible();
	});
});
