import http from 'node:http';
import net from 'node:net';
import { MOCK_PORT, SMTP_PORT } from './env';

export interface MockState {
	tokenStatus: number;
	userStatus: number;
	vatusaStatus: number;
	cid: number;
	vatusa: Record<string, unknown>;
}

export const defaultVatusa = (cid: number) => ({
	cid,
	fname: 'New',
	lname: 'Person',
	email: `${cid}@example.com`,
	facility: 'ZTL',
	rating: 2,
	visiting_facilities: [] as { facility: string }[],
	roles: [] as { facility: string; role: string }[]
});
const fresh = (): MockState => ({
	tokenStatus: 200,
	userStatus: 200,
	vatusaStatus: 200,
	cid: 1999999,
	vatusa: {}
});

export interface Mail {
	to: string[];
	raw: string;
}

export function startMocks() {
	let state = fresh();
	let mail: Mail[] = [];
	let pastes: string[] = [];

	const body = (req: http.IncomingMessage) =>
		new Promise<string>((r) => {
			let b = '';
			req.on('data', (c) => (b += c));
			req.on('end', () => r(b));
		});

	const httpServer = http.createServer(async (req, res) => {
		const url = new URL(req.url!, 'http://x');
		const json = (status: number, data: unknown) => {
			res.writeHead(status, { 'content-type': 'application/json' });
			res.end(JSON.stringify(data));
		};
		const p = url.pathname;
		if (p === '/__mock' && req.method === 'POST') {
			state = { ...fresh(), ...JSON.parse(await body(req)) };
			mail = [];
			pastes = [];
			return json(200, { ok: true });
		}
		if (p === '/__mail') return json(200, mail);
		if (p === '/__pastes') return json(200, pastes);
		if (p === '/vatsim/oauth/authorize') {
			const back = new URL(url.searchParams.get('redirect_uri')!);
			back.searchParams.set('code', 'e2e-code');
			res.writeHead(302, { location: back.toString() });
			return res.end();
		}
		if (p === '/vatsim/oauth/token') {
			await body(req);
			return state.tokenStatus === 200
				? json(200, { access_token: 'e2e-access' })
				: json(state.tokenStatus, {
						error: 'invalid_grant',
						error_description: 'bad code',
						hint: 'The code was rejected'
					});
		}
		if (p === '/vatsim/api/user')
			return state.userStatus === 200
				? json(200, { data: { cid: state.cid } })
				: json(state.userStatus, {});
		const vatusaUser = p.match(/^\/vatusa\/user\/(\d+)$/);
		if (vatusaUser) {
			const cid = Number(vatusaUser[1]);
			return state.vatusaStatus === 200
				? json(200, { data: { ...defaultVatusa(cid), ...state.vatusa } })
				: json(state.vatusaStatus, {});
		}
		if (p === '/paste' && req.method === 'POST') {
			pastes.push(await body(req));
			res.writeHead(200, { 'content-type': 'text/plain' });
			return res.end(`https://paste.example/${pastes.length}`);
		}
		json(404, { error: `no mock for ${req.method} ${p}` });
	});

	const smtp = net.createServer((sock) => {
		let buf = '';
		let inData = false;
		let rcpt: string[] = [];
		let authStep = 0;
		const say = (s: string) => sock.write(s + '\r\n');
		say('220 e2e ESMTP');
		sock.on('data', (chunk) => {
			buf += chunk.toString('utf8');
			for (;;) {
				if (inData) {
					const end = buf.indexOf('\r\n.\r\n');
					if (end < 0) return;
					mail.push({ to: rcpt, raw: buf.slice(0, end) });
					buf = buf.slice(end + 5);
					inData = false;
					rcpt = [];
					say('250 OK');
					continue;
				}
				const nl = buf.indexOf('\r\n');
				if (nl < 0) return;
				const line = buf.slice(0, nl);
				buf = buf.slice(nl + 2);
				const cmd = line.toUpperCase();
				if (authStep) {
					say(authStep++ === 1 ? '334 UGFzc3dvcmQ6' : '235 OK');
					if (authStep > 2) authStep = 0;
				} else if (cmd.startsWith('EHLO')) say('250-e2e\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME');
				else if (cmd.startsWith('AUTH LOGIN')) {
					authStep = line.split(' ').length > 2 ? 2 : 1;
					say(authStep === 1 ? '334 VXNlcm5hbWU6' : '334 UGFzc3dvcmQ6');
				} else if (cmd.startsWith('AUTH')) say('235 OK');
				else if (cmd.startsWith('RCPT TO')) {
					rcpt.push(line.slice(8).trim().replace(/[<>]/g, ''));
					say('250 OK');
				} else if (cmd === 'DATA') {
					inData = true;
					say('354 go');
				} else if (cmd === 'QUIT') {
					say('221 bye');
					sock.end();
					return;
				} else say('250 OK');
			}
		});
		sock.on('error', () => {});
	});

	httpServer.listen(MOCK_PORT, '127.0.0.1');
	smtp.listen(SMTP_PORT, '127.0.0.1');
	return () => Promise.all([httpServer, smtp].map((s) => new Promise((r) => s.close(r))));
}
