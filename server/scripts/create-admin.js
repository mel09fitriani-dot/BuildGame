// Usage: node scripts/create-admin.js <username> <password>
import { openDb } from '../src/db.js';
import { hashPassword, validatePasswordStrength } from '../src/auth.js';

const [username, password] = process.argv.slice(2);
if (!username || !password) {
  console.error('Usage: node scripts/create-admin.js <username> <password>');
  process.exit(1);
}
validatePasswordStrength(password);
const db = openDb(process.env.SMARTQUEST_DB || './smartquest.db');
db.prepare(`INSERT INTO users(id,role,username,password_hash,display_name,grade,guardian_consent,active,created_at) VALUES (?,?,?,?,?,NULL,0,1,?)`).run(
  crypto.randomUUID(), 'admin', username, hashPassword(password), 'Administrator', Date.now(),
);
console.log(`Admin "${username}" created.`);
