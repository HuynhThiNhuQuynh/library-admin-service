// Chạy Admin Service KHÔNG cần MySQL, chỉ để xem thử giao diện (dữ liệu nằm trong bộ nhớ, mất khi tắt).
//   npm run dev:preview -w backend
import { register } from 'node:module';
register('./hooks.mjs', import.meta.url);
