import { test, expect, U, T, S, onlyOff, mailText } from './fixtures';
import { DateTime } from 'luxon';

test.beforeEach(({ swapped }) => onlyOff(swapped));

const json = { 'Content-Type': 'application/json' };
const ids = (rows: any[]) => rows.map((r) => r.session.id).sort();

test('every guarded route rejects bad tokens', async ({ api }) => {
	const routes: [string, RequestInit][] = [
		['/api/allSessions', {}],
		[`/api/userSessions/${U.student.id}`, {}],
		[`/api/userSessions/trainers/${U.mentor.id}`, {}],
		[
			`/api/setUserBookingStatus/${U.student.id}`,
			{ method: 'POST', body: '{"enabled":false}', headers: json }
		]
	];
	const cases: [Record<string, string>, string][] = [
		[{}, '#3fa1'],
		[{ Authorization: 'Token x' }, '#6ab3'],
		[{ Authorization: 'Bearer a b' }, '#5a17'],
		[{ Authorization: 'Bearer wrong' }, '#17ab']
	];
	for (const [path, init] of routes)
		for (const [headers, code] of cases) {
			const r = await api(path, { ...init, headers: { ...init.headers, ...headers }, key: null });
			expect(r.status, `${path} ${code}`).toBe(403);
			expect(await r.text()).toContain(code);
		}
});

test('allSessions: uncancelled, from 24h ago on', async ({ api, db }) => {
	await db.query('INSERT INTO session SET ?', {
		id: 'sess-recent',
		mentor: U.mentor.id,
		student: U.obs.id,
		type: T.gnd.id,
		start: DateTime.utc().minus({ hours: 2 }).toISO(),
		timezone: 'UTC'
	});
	const r = await api('/api/allSessions');
	expect(r.status).toBe(200);
	const rows = await r.json();
	expect(ids(rows)).toEqual(['sess-recent', S.soon.id, S.transfer.id, S.upcoming.id].sort());
	expect(rows.find((x: any) => x.session.id === S.upcoming.id)).toMatchObject({
		mentor: { id: U.mentor.id },
		sessionType: { id: T.twr.id }
	});
});

test('userSessions: a student’s sessions', async ({ api }) => {
	expect(ids(await (await api(`/api/userSessions/${U.student.id}`)).json())).toEqual([
		S.upcoming.id
	]);
	expect(await (await api('/api/userSessions/1')).json()).toEqual([]);
});

test('trainer sessions: from 24h ago to 30 minutes ahead, newest first', async ({ api, db }) => {
	const at = (min: number) => DateTime.utc().plus({ minutes: min }).toISO();
	await db.query('INSERT INTO session SET ?', {
		id: 'sess-t1',
		mentor: U.mentor.id,
		student: U.obs.id,
		type: T.gnd.id,
		start: at(-120),
		timezone: 'UTC'
	});
	await db.query('INSERT INTO session SET ?', {
		id: 'sess-t2',
		mentor: U.mentor.id,
		student: U.obs.id,
		type: T.gnd.id,
		start: at(15),
		timezone: 'UTC'
	});
	await db.query('INSERT INTO session SET ?', {
		id: 'sess-t3',
		mentor: U.mentor.id,
		student: U.obs.id,
		type: T.gnd.id,
		start: at(-60 * 30),
		timezone: 'UTC'
	});
	const rows = await (await api(`/api/userSessions/trainers/${U.mentor.id}`)).json();
	expect(rows.map((r: any) => r.session.id)).toEqual(['sess-t2', 'sess-t1']);
});

test('setUserBookingStatus toggles bookings', async ({ api, db }) => {
	const set = (enabled: boolean) =>
		api(`/api/setUserBookingStatus/${U.student.id}`, {
			method: 'POST',
			body: JSON.stringify({ enabled }),
			headers: json
		});
	expect((await set(false)).status).toBe(200);
	let [[row]] = (await db.query('SELECT allowBookings FROM user WHERE id=?', [
		U.student.id
	])) as any;
	expect(row.allowBookings).toBe(0);
	await set(true);
	[[row]] = (await db.query('SELECT allowBookings FROM user WHERE id=?', [U.student.id])) as any;
	expect(row.allowBookings).toBe(1);
});

test('sendReminderEmails reminds sessions within 24h once', async ({ api, db, mail }) => {
	await db.query('UPDATE session SET reminded=1 WHERE id=?', [S.past.id]);
	// deliberately unauthenticated
	const r = await api('/api/sendReminderEmails', { key: null });
	expect(await r.json()).toEqual({ ok: true });
	const m = await mail.wait(1);
	expect(m[0].to).toEqual(['obs@example.com']);
	expect(mailText(m[0])).toContain('Session reminder - ');
	const [rows] = (await db.query('SELECT id FROM session WHERE reminded=1 ORDER BY id')) as any;
	expect(rows.map((x: any) => x.id).sort()).toEqual([S.past.id, S.soon.id].sort());
	await api('/api/sendReminderEmails');
	expect(await mail.list()).toHaveLength(1);
});

// Bug: sessions that already started are still reminded.
test('sendReminderEmails skips past sessions', async ({ api, db, mail }) => {
	test.fail();
	await api('/api/sendReminderEmails');
	expect((await mail.wait(1)).map((m) => m.to)).toEqual([['obs@example.com']]);
	const [[row]] = (await db.query('SELECT reminded FROM session WHERE id=?', [S.past.id])) as any;
	expect(row.reminded).toBe(0);
});
