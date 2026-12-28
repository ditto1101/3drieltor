// npm run admin -- grant <email>      make an existing account an administrator
// npm run admin -- revoke <email>     back to an ordinary account
// npm run admin -- password <email>   set a new password (asks for it), signs out everywhere
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { sqliteStore } from './store.mjs';
import { hashPassword } from '../src/shared/service.js';

const [action, email] = process.argv.slice(2);
const store = sqliteStore(process.env.DATA_DIR ? resolve(process.env.DATA_DIR) : resolve(import.meta.dirname, 'data'));
const user = email && store.userByEmail(email.toLowerCase());
if (!['grant', 'revoke', 'password'].includes(action) || !email) { console.error('Use: npm run admin -- grant|revoke|password <email>'); process.exit(1); }
if (!user) { console.error(`No account with the email ${email}. Register on the site first.`); process.exit(1); }
if (action === 'password') {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const p = await rl.question('New password (8+ characters): '); rl.close();
  if (p.length < 8) { console.error('Too short.'); process.exit(1); }
  store.saveUser({ ...user, password: await hashPassword(p) }); store.dropUserSessions(user.id);
} else store.saveUser({ ...user, role: action === 'grant' ? 'admin' : 'user' });
console.log(`Done: ${action} ${user.email}`);
store.close();
