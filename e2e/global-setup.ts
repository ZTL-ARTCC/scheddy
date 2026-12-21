import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import mysql from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import MCR from 'monocart-coverage-reports';
import mcrOptions from '../mcr.config';
import { NAMES, PROJECTS, ROOT_URL, assertLocal, baseUrl, dbUrl, serverEnv } from './env';
import { startMocks } from './mocks';

const V8_DIR = 'coverage-v8';

export default async function globalSetup() {
	assertLocal();
	rmSync('coverage', { recursive: true, force: true });
	rmSync(V8_DIR, { recursive: true, force: true });
	MCR(mcrOptions).cleanCache();

	const root = await mysql.createConnection(ROOT_URL);
	for (const name of NAMES) {
		await root.query(`DROP DATABASE IF EXISTS \`${PROJECTS[name].db}\``);
		await root.query(`CREATE DATABASE \`${PROJECTS[name].db}\``);
		const conn = await mysql.createConnection(dbUrl(name));
		await migrate(drizzle(conn), { migrationsFolder: 'drizzle' });
		await conn.end();
	}
	await root.end();

	const stopMocks = startMocks();

	const servers: ChildProcess[] = [];
	for (const name of NAMES) {
		const dir = `${V8_DIR}/${name}`;
		mkdirSync(dir, { recursive: true });
		const proc = spawn(
			'node',
			['--enable-source-maps', '--import', './e2e/server-preload.mjs', 'build'],
			{
				env: serverEnv(name, dir),
				stdio: ['ignore', 'inherit', 'inherit']
			}
		);
		servers.push(proc);
	}
	for (const name of NAMES) {
		for (let i = 0; ; i++) {
			try {
				await fetch(baseUrl(name) + '/status');
				break;
			} catch {
				if (i > 100) throw new Error(`${name} server did not start`);
				await new Promise((r) => setTimeout(r, 200));
			}
		}
	}

	return async () => {
		await Promise.all(
			servers.map(
				(p) =>
					new Promise((r) => {
						p.on('exit', r);
						p.kill('SIGTERM');
					})
			)
		);
		await stopMocks();
		const mcr = MCR(mcrOptions);
		for (const name of NAMES) await mcr.addFromDir(`${V8_DIR}/${name}`);
		await mcr.generate();
	};
}
