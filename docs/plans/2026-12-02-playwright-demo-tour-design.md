# Thiết kế Playwright Demo Tour — StockLab

**Ngày**: 2026-12-02  
**Trạng thái**: Đã duyệt (Approved)

---

## 1. Tóm tắt yêu cầu (Understanding Summary)
- **Sản phẩm cần xây dựng**: Bộ kịch bản **Playwright Demo Tour** tự động điều hướng và tương tác với toàn bộ các tính năng chính của hệ thống **StockLab** (`http://localhost:5173`).
- **Mục đích**: Tự động **quay video (`.webm`)** và **chụp ảnh màn hình (`.png`)** theo từng bước để phục vụ làm tài liệu, báo cáo dự án.
- **Đối tượng sử dụng**: Nhóm phát triển / người thuyết trình dùng để tạo tư liệu demo tự động.
- **Phạm vi luồng (Full Tour)**:
  - *Luồng Nhà đầu tư (User)*: Đăng nhập (hoặc đăng ký nếu chưa có), Bảng giá, Chi tiết cổ phiếu, Đặt lệnh & Sổ lệnh, Lệnh điều kiện, Paper Trading, Danh mục & Tối ưu hóa, Ví & Lịch sử giao dịch, Tín hiệu ML, AI Chat, Tin tức, Hồ sơ.
  - *Luồng Quản trị (Admin)*: Admin Dashboard, Quản lý Users, Stocks, Orders, News, Bot Activity, Platform Token.
- **Ràng buộc kỹ thuật**: Desktop viewport (`1280×720`), `slowMo: 500ms`, xuất video `.webm` và ảnh `.png` đánh số thứ tự vào thư mục `demo-output/`.
- **Ngoài phạm vi (Non-goals)**: Không thay thế unit/integration test backend; không thực hiện thanh toán thật qua cổng VNPay; không kiểm thử Mobile viewport ở đợt này.

---

## 2. Các giả định & Yêu cầu phi chức năng (Assumptions & NFRs)
- **Hiệu năng & Thời lượng**: Toàn bộ Full Tour chạy khoảng 2–4 phút với `slowMo: 500ms`.
- **Độ tin cậy (Graceful Fallback)**: Các tính năng phụ thuộc dịch vụ ngoài/cấu hình riêng (AI Chat cần Gemini/Ollama, VNPay Sandbox) có timeout ngắn và vẫn chụp ảnh trạng thái nếu chưa cấu hình, không làm fail cả tour.
- **Dữ liệu & Bảo mật**: Sử dụng tài khoản seed mặc định hoặc đăng ký mới trên môi trường local (`localhost`), không hardcode secret thật.
- **Bảo trì**: Cấu hình tách biệt trong `stocklab-frontend/playwright.demo.config.js` và thư mục `stocklab-frontend/e2e/`, không ảnh hưởng mã nguồn ứng dụng chính.

---

## 3. Nhật ký quyết định (Decision Log)

| Quyết định | Phương án thay thế đã xét | Lý do chọn |
|---|---|---|
| Dùng `@playwright/test` với 2 spec (`User` & `Admin`) | Script Node.js đơn lẻ; POM đầy đủ 28 trang | Tách 2 video gọn cho báo cáo, dễ chạy lại từng phần, tránh over-engineering (YAGNI) |
| Sinh TOTP bằng `node:crypto` thuần | Cài thêm thư viện `otplib` / `speakeasy` | Không thêm dependency thừa, ~25 dòng code chuẩn RFC 6238 |
| Timeout mềm cho AI Chat & không submit VNPay | Assert cứng tất cả API bên ngoài | Đảm bảo tour quay trọn vẹn ngay cả khi chưa cấu hình Gemini/Ollama/VNPay |

---

## 4. Thiết kế chi tiết (Final Design)

### 4.1. Cấu trúc thư mục
```text
stocklab-frontend/
├── playwright.demo.config.js       # Cấu hình riêng cho Demo Tour (1280x720, video, slowMo)
├── e2e/
│   ├── helpers/
│   │   ├── tour-helper.js          # snap(page, name), waitStable(), dismissTourOverlay()
│   │   └── totp.js                 # Sinh mã TOTP 6 số (RFC 6238) cho tài khoản Admin 2FA
│   ├── 01-user-tour.spec.js        # Video 1: Toàn bộ luồng Nhà đầu tư
│   └── 02-admin-tour.spec.js       # Video 2: Toàn bộ luồng Quản trị
└── demo-output/                    # Đầu ra (thêm vào .gitignore)
    ├── videos/                     # user-tour.webm, admin-tour.webm
    └── screenshots/                # Ảnh PNG đánh số thứ tự: 01-login.png, 02-...
```

### 4.2. Kịch bản luồng thao tác
1. **Video 1 (`01-user-tour.spec.js`)**:
   - `/login` (hoặc `/register` nếu chưa có user) → tự động đóng `TourOverlay`.
   - `/stocks` → `/stocks/:ticker` (xem biểu đồ nến).
   - `/trading` (đặt 1 lệnh Mua Limit lô chẵn 100 cp) → `/order-book` → `/orders` → `/conditional-order` → `/paper-trading`.
   - `/watchlist` → `/portfolio` → `/portfolio-optimize` → `/wallet` → `/transactions` → `/reports`.
   - `/signals` → `/news` → mở AI Chat Widget hỏi ngắn (timeout 8s) → `/profile`.
2. **Video 2 (`02-admin-tour.spec.js`)**:
   - `/login` tài khoản `admin` (tự động nhập TOTP nếu yêu cầu 2FA).
   - `/admin/dashboard` → `/admin/stocks` → `/admin/users` → `/admin/orders` → `/admin/news` → `/admin/bot-activity` → `/admin/platform-token`.

### 4.3. Xử lý lỗi & Kiểm chứng
- `dismissTourOverlay(page)`: đóng modal/overlay hướng dẫn nếu xuất hiện.
- `waitStable(page)`: chờ `networkidle` (timeout 3s) + ~800ms cho WebSocket/Chart render.
- **Kiểm chứng**: Chạy `npm run demo:tour`, xác nhận exit code `0`, có đủ 2 file video `.webm` và bộ ảnh `.png` trong `demo-output/`.
