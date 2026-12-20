# Library Admin Service

Backend của **Admin Service** trong hệ thống thư viện microservices (một repo một service).
Node.js 20+ · Express 5 · TypeScript · MySQL 8.

Admin lấy dữ liệu người dùng/sách/mượn trả bằng cách **gọi REST nội bộ** sang 3 service kia
(không đọc DB của họ). Không kèm frontend, không kèm service khác.

## Cấu trúc
```
backend/      mã nguồn + test của Admin Service
  src/        code
  test/       kiểm thử; test/mock-upstreams = bản giả 3 service kia CHỈ dùng cho test
database/     SQL tạo AdminDB
docker-compose.yml   MySQL 8 cho AdminDB
```

## Cài & chạy
```bash
npm install
npm run setup        # tạo backend/.env
npm run dev          # chạy Admin Service (cổng 4000)
```
- `GET http://localhost:4000/health` → `{"status":"ok"}`.
- API cần dữ liệu từ User/Book/Borrow sẽ trả **503** nếu 3 service đó chưa chạy (đúng microservices).

## Database thật (MySQL)
```bash
docker compose up -d
npm run db:init
```

## Kiểm thử
```bash
npm run typecheck
npm test             # 69 test (unit + tích hợp qua bản giả trong backend/test/mock-upstreams)
```

## Tích hợp thật
Sửa `backend/.env`: `USER/BOOK/BORROW_SERVICE_URL`, các khóa `*_KEY`,
`JWT_PUBLIC_KEY_PATH=src/config/user-access-public.pem`.

## Xác thực
JWT RS256 (verify bằng Public Key, kid user-access-v1); role lấy từ introspection;
liên dịch vụ dùng X-Internal-Api-Key theo từng chiều; thao tác actor ADMIN kèm X-Admin-Access-Token.
