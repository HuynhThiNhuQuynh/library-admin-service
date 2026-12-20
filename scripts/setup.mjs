// Tạo backend/.env từ backend/.env.example nếu chưa có (chạy: npm run setup)
import { copyFileSync, existsSync } from 'node:fs';
const t = 'backend/.env';
if (existsSync(t)) console.log('• backend/.env đã tồn tại, giữ nguyên');
else { copyFileSync('backend/.env.example', t); console.log('✔ Đã tạo backend/.env'); }
