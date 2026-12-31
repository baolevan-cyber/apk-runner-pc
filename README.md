# APK Runner PC (Windows 10 / 11)

Phần mềm PC chạy file `.apk` thông minh trên Windows 10/11 với giao diện hiện đại (Electron + React + TypeScript).

## Tính năng chính

1. **Kéo-thả & Phân tích APK Offline**
   - Giải mã trực tiếp Binary `AndroidManifest.xml` bên trong file `.apk` (không cần Java/JDK).
   - Hiển thị Package Name, Version, Min/Target SDK, danh sách quyền (`uses-permission`), icon ứng dụng và kiến trúc CPU (`arm64-v8a`, `x86_64`...) kèm cảnh báo tương thích PC.
2. **Chạy mọi file APK thật 1-click**
   - Hỗ trợ **Android Emulator (AVD)**, **Windows Subsystem for Android (WSA)**, các giả lập có bật ADB (**BlueStacks / LDPlayer / Nox / MuMu** qua `127.0.0.1:5555`) và điện thoại Android kết nối USB/Wi-Fi.
   - Tùy chọn cài đè (`-r`), tự cấp quyền runtime (`-g`), tự khởi chạy ứng dụng và tự động mở cửa sổ điều khiển **`scrcpy`** bằng chuột & bàn phím PC.
3. **Tải công cụ 1-click ngay trong phần mềm**
   - Tự động tải và giải nén **ADB (`platform-tools`)** chính chủ Google và **`scrcpy`** mới nhất từ GitHub Releases ngay trong tab **Môi trường & Cài đặt**.
4. **Quản lý ứng dụng & Thiết bị**
   - Xem danh sách app đã cài trên máy ảo/thiết bị, mở nhanh, gỡ cài đặt, chụp ảnh màn hình và xem Console Log lệnh ADB theo thời gian thực.

---

## Hướng dẫn chạy & đóng gói ra file `.exe` trên Windows

### Yêu cầu
- Windows 10 hoặc Windows 11 (64-bit)
- [Node.js 20+ (LTS)](https://nodejs.org)

### Cách 1: Đóng gói tự động ra file `.exe` (Khuyên dùng)
Chỉ cần nhấp đúp chuột vào file **`build-windows.bat`** trong thư mục dự án.
Sau khi chạy xong, thư mục `release/` sẽ có sẵn 2 file:
- `APK Runner PC-1.0.0-x64-nsis.exe` — Bộ cài đặt chuẩn Windows (tạo shortcut Desktop & Start Menu)
- `APK Runner PC-1.0.0-x64-portable.exe` — Bản chạy ngay không cần cài đặt

### Cách 2: Chạy từ dòng lệnh
```powershell
npm install
npm run start        # Chạy thử ngay ứng dụng PC
npm run package:win  # Đóng gói ra file .exe trong thư mục release/
```

---

## Hướng dẫn nhanh khi dùng lần đầu trên Windows

1. Mở **APK Runner PC** → vào tab **Môi trường & Cài đặt**.
2. Bấm **Tải & Cài ADB (1-click)** (và **Tải & Cài scrcpy** nếu muốn chiếu/điều khiển màn hình).
3. Khởi động 1 môi trường Android (Android Emulator AVD, WSA cổng `127.0.0.1:58526`, hoặc BlueStacks/LDPlayer bật ADB).
4. Quay lại tab **Chạy file APK**, kéo thả bất kỳ file `.apk` nào vào và bấm **Cài đặt & Chạy APK ngay**.
