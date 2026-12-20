// Tạo file .env từ .env.example nếu chưa có (chạy: npm run setup)
import { copyFileSync, existsSync } from 'node:fs';

for (const dir of ['backend', 'mock-services']) {
  const target = `${dir}/.env`;
  if (existsSync(target)) console.log(`• ${target} đã tồn tại, giữ nguyên`);
  else {
    copyFileSync(`${dir}/.env.example`, target);
    console.log(`✔ Đã tạo ${target}`);
  }
}
