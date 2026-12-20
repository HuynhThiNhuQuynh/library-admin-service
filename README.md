# Library Admin Service — Backend

Backend của **Admin Service** trong hệ thống thư viện microservices (Database-per-Service).
Công nghệ: **Node.js 20+ · Express 5 · TypeScript · MySQL 8** (mysql2, Zod, Pino).

> Phần giao diện (frontend) sẽ làm sau. Theo kiến trúc nhóm: mỗi service có backend riêng,
> các backend gọi nhau qua REST nội bộ, rồi về sau mới ghép với một frontend chung.

## 1. Thành phần trong repo

| Thư mục | Vai trò |
|---|---|
| `backend/` | Admin Service (cổng 4000) — 14 API UC-14/15/16, xác thực, AuditLogs, Dashboard |
| `mock-services/` | Giả lập User/Book/Borrow (cổng 4100) để test khi 3 service kia chưa sẵn sàng |
| `database/` | Script tạo AdminDB (`01_schema.sql`, `02_seed.sql`, `03_sample_audit_logs.sql`) |
| `docker-compose.yml` | MySQL 8.4 cho AdminDB (tùy chọn) |

## 2. Chạy nhanh (không cần MySQL)

Dữ liệu nằm trong bộ nhớ, mất khi tắt — dùng để thử nhanh.

```bash
npm install
npm run dev:nodb      # bật mock (4100) + Admin API ở chế độ không cần DB
```

## 3. Chạy đầy đủ (có MySQL)

```bash
npm install
npm run setup                 # tạo backend/.env, mock-services/.env từ .env.example
docker compose up -d          # hoặc tự cài MySQL 8, tạo DB AdminDB
npm run db:init               # nạp schema + seed vào AdminDB
# hai cửa sổ:
npm run dev:mock              # cổng 4100
npm run dev:api               # cổng 4000
```

## 4. Kiểm thử

```bash
npm run typecheck     # kiểm tra kiểu (backend + mock)
npm test              # 69 test (unit + tích hợp qua mock)
```

## 5. Thử API

```bash
# đăng nhập qua mock (User service) lấy token
curl -s http://localhost:4100/api/v1/auth/login -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"Admin@123"}'
# gọi Admin API kèm token
curl -s http://localhost:4000/api/v1/admin/users?limit=5 -H "Authorization: Bearer <token>"
curl -s http://localhost:4000/api/v1/admin/dashboard     -H "Authorization: Bearer <token>"
```

Tài khoản thử: **admin / Admin@123** (ADMIN).

## 6. Cơ chế xác thực (đồng bộ hợp đồng chung)

- JWT người dùng **RS256**; Admin verify bằng Public Key của User Service
  (`backend/src/config/user-access-public.pem`, kid `user-access-v1`). Role **không** nằm trong JWT —
  lấy từ **introspection**.
- Liên dịch vụ dùng `X-Internal-Api-Key`, **mỗi chiều một khóa riêng**
  (`ADMIN_TO_USER_KEY`, `ADMIN_TO_BOOK_KEY`, `ADMIN_TO_BORROW_KEY`, và `*_TO_ADMIN_KEY`).
- Thao tác có actor ADMIN gắn thêm `X-Admin-Access-Token`.
- Cấu hình trong `backend/.env` (xem `backend/.env.example`).

## 7. Khi tích hợp thật

- Đổi `JWT_PUBLIC_KEY_PATH` sang `src/config/user-access-public.pem` (khóa thật của User Service).
- Điền các khóa `*_KEY` thật và trỏ `USER/BOOK/BORROW_SERVICE_URL` sang địa chỉ 3 service thật
  (bỏ mock-services).
- Tạo AdminDB thật bằng `database/01_schema.sql`.

## 8. API tóm tắt

UC-14 (8): danh sách/chi tiết user, danh sách vai trò, đổi vai trò, khóa, mở khóa, đổi hạng FREE/VIP, xóa mềm.
UC-15 (3): xem danh sách gói, xem 1 gói, cập nhật gói (khóa lạc quan Version).
UC-16 (1): Dashboard theo Ngày/Tuần/Tháng/Năm.
Nhật ký (2): audit-logs, lịch sử đổi cấu hình.
