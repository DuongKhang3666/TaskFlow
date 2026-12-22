# TaskFlow — Project Specification

> Phiên bản: 1.3 (thêm Giai đoạn 4 / v1.1 — xem mục 2.5)
> Ngày: 2026-12-22
> Vai trò người viết: Product Owner kiêm Software Architect
> Đối tượng đọc: chủ dự án, các agent/dev sẽ code theo tài liệu này, nhà tuyển dụng muốn hiểu thiết kế.

Tài liệu này là **nguồn sự thật duy nhất** về phạm vi, hợp đồng (contract) API/socket và mô hình dữ liệu. Khi code khác tài liệu, sửa tài liệu trước (qua PR) rồi mới sửa code.

**Lịch sử thay đổi**

- **1.3 (2026-12-22)** — Giai đoạn 4 (v1.1), chủ dự án duyệt làm trọn: giao diện mới (mẫu "M2", mục 6.5), màu cho từng list, animation, dark mode, "ai đang xem", checklist trong card, `@mention`, đổi tên hiển thị + tuỳ chọn email, MailModule, Redis (adapter + cache), Playwright, quét bảo mật trong CI. Checklist và mention rời mục 2.4. Thêm ADR-25…ADR-32.
- **1.2 (2026-12-12)** — Chốt Q3b (nhóm = workspace, không có team con), Q13 (không demo công khai sau v1.0), Q14 (chưa có tài khoản Google Cloud/Cloudinary → thêm WP 1.10, 2.9 cho chủ dự án). Không còn câu hỏi mở.
- **1.1 (2026-12-12)** — Chốt 12 câu hỏi mở: liên kết Google vào tài khoản có email chưa xác minh sẽ **vô hiệu mật khẩu cũ**; giao diện **song ngữ vi/en** đổi qua lại; **activity log** thành Điểm cộng; chưa có VPS/domain nên **deploy ảo bằng Docker** (container fake VPS nhận deploy qua SSH); dùng thư viện `fractional-indexing`; thêm `GET /config` (cờ tính năng runtime) và `POST /auth/demo-login`; không làm email ở V1; bỏ ước lượng thời gian.
- **1.0 (2026-12-12)** — Bản nháp đầu.

## Mục lục

0. [Quy ước chung](#0-quy-ước-chung)
1. [Tổng quan](#1-tổng-quan)
2. [Phạm vi](#2-phạm-vi)
3. [Vai trò & ma trận phân quyền](#3-vai-trò--ma-trận-phân-quyền)
4. [User stories & tiêu chí chấp nhận](#4-user-stories--tiêu-chí-chấp-nhận)
5. [Các luồng chính](#5-các-luồng-chính)
6. [Kiến trúc](#6-kiến-trúc)
7. [Mô hình dữ liệu](#7-mô-hình-dữ-liệu)
8. [REST API](#8-rest-api)
9. [Socket events](#9-socket-events)
10. [Yêu cầu phi chức năng](#10-yêu-cầu-phi-chức-năng)
11. [Chiến lược test](#11-chiến-lược-test)
12. [Hạ tầng](#12-hạ-tầng)
13. [Lộ trình](#13-lộ-trình)
14. [Quyết định kỹ thuật (ADR)](#14-quyết-định-kỹ-thuật-adr)
15. [Giả định & câu hỏi mở](#15-giả-định--câu-hỏi-mở)

---

## 0. Quy ước chung

Các quy ước này áp dụng cho mọi mục bên dưới; agent code không cần hỏi lại.

| Chủ đề | Quy ước |
|---|---|
| ID | UUID v4 dạng chuỗi (`@db.Uuid`). Client **được phép** tự sinh `id` khi tạo list/card/comment (xem ADR-08). |
| Thời gian | Lưu `timestamptz` (UTC). API trả chuỗi ISO 8601 có `Z`, ví dụ `2026-12-12T08:30:00.000Z`. Client hiển thị theo múi giờ trình duyệt. |
| JSON | Key `camelCase`. Giá trị rỗng dùng `null`, không bỏ key. |
| Database | Tên bảng `snake_case` số nhiều, tên cột `snake_case`. Model Prisma `PascalCase` số ít, field `camelCase`, ánh xạ bằng `@@map` / `@map`. Ví dụ model `WorkspaceMember` ↔ bảng `workspace_members`, field `createdAt` ↔ cột `created_at`. |
| REST | Tiền tố `/api/v1`. Danh từ số nhiều, path param dạng `:workspaceId`, `:boardId`, `:listId`, `:cardId`, … |
| Socket event | Dạng `entity:action` (dấu hai chấm), ví dụ `card:moved`. |
| Domain event nội bộ | Dạng `entity.action` (dấu chấm), ví dụ `card.moved`. |
| Room | `board:{boardId}` và `user:{userId}`. Không có room khác. |
| Role | Enum `OWNER`, `ADMIN`, `MEMBER` (viết hoa trong DB và API). |
| Mã lỗi | `UPPER_SNAKE_CASE`, danh sách ở mục 10.3. |
| Header tuỳ biến | `X-Client-Mutation-Id` (UUID, client gửi ở mọi request thay đổi dữ liệu), `X-Request-Id` (server trả về, client có thể gửi). |
| Thứ tự | Trường `position` là chuỗi fractional index (base62), so sánh theo byte; DB dùng `COLLATE "C"`; client so sánh bằng `<`/`>` thuần, **không** dùng `localeCompare`. |
| Ngôn ngữ code | Tiếng Anh cho mọi định danh, commit message, tên file. |

---

## 1. Tổng quan

### 1.1. TaskFlow là gì

TaskFlow là web app quản lý công việc nhóm theo mô hình Kanban (mini-Trello). Người dùng tạo **Workspace** cho nhóm, trong đó có các **Board**; mỗi board gồm các **List** (cột) chứa các **Card** (công việc). Thành viên kéo thả card giữa các cột, gán người, đặt hạn chót, gắn nhãn, bình luận, đính kèm file, và **mọi thay đổi hiện ngay lập tức** trên màn hình của những người khác đang mở cùng board.

### 1.2. Giải quyết vấn đề gì

| Vấn đề của nhóm nhỏ (3–15 người) | TaskFlow giải quyết bằng |
|---|---|
| Không biết ai đang làm gì, việc nào đang kẹt | Board Kanban trực quan, gán người, nhãn, lọc theo người/nhãn/hạn |
| Thông tin cũ do phải tải lại trang | Đồng bộ real-time qua Socket.IO |
| Bỏ lỡ việc được giao, bình luận mới, việc sắp đến hạn | Thông báo in-app real-time |
| Ai cũng sửa/xoá được mọi thứ | Phân quyền owner/admin/member theo workspace |
| Tài liệu đính kèm rải rác | Đính kèm file trực tiếp vào card |

### 1.3. Nhà tuyển dụng thấy được kỹ năng gì

Bảng này cũng là checklist cho README: mỗi dòng phải trỏ được tới code/test cụ thể.

| Kỹ năng | Thể hiện ở đâu trong TaskFlow |
|---|---|
| Authentication | JWT access token ngắn hạn + refresh token httpOnly cookie có **rotation và phát hiện tái sử dụng**; Google OAuth 2.0 với liên kết tài khoản theo email |
| Authorization | Phân quyền theo role trong workspace + quyền theo chủ sở hữu tài nguyên (người tạo card, tác giả comment); trả 404 cho người ngoài để không lộ sự tồn tại tài nguyên |
| CRUD & quan hệ dữ liệu | 15 bảng Prisma/PostgreSQL (+ bảng `activities` ở Điểm cộng) với 1-n, n-n, cascade, index có chủ đích |
| Thiết kế API | REST có version, format lỗi thống nhất, validation bằng zod dùng chung FE/BE, Swagger |
| Real-time | Socket.IO với xác thực ở handshake, room theo board/user, phát event sau commit, chống echo bằng `clientMutationId`, refetch khi reconnect |
| Kiến trúc hướng sự kiện | Domain event nội bộ (`@nestjs/event-emitter`) tách Core khỏi Realtime/Notifications/Activities |
| Frontend hiện đại | React + TanStack Query (optimistic update + rollback), dnd-kit, react-hook-form + zod, i18n vi/en tự viết và type-safe |
| Thuật toán thực tế | Fractional indexing để sắp xếp kéo thả mà không phải cập nhật hàng loạt |
| Upload file | Multipart → Cloudinary, giới hạn kích thước/loại file |
| Testing | Unit test (Jest) + integration test (Supertest, Postgres thật) + test socket |
| DevOps | Monorepo pnpm, Docker multi-stage, docker compose, GitHub Actions CI + CD qua SSH (diễn tập end-to-end trên container "fake VPS" Docker-in-Docker), Caddy HTTPS, một image dùng cho mọi môi trường, chạy thử toàn bộ sản phẩm bằng một lệnh |

---

## 2. Phạm vi

### 2.1. MVP (bắt buộc — Giai đoạn 1)

| ID | Tính năng |
|---|---|
| F-AUTH-1 | Đăng ký, đăng nhập bằng email/mật khẩu; access token JWT 15 phút; refresh token 7 ngày trong httpOnly cookie, **rotation** mỗi lần refresh, phát hiện reuse → thu hồi cả family |
| F-AUTH-2 | Đăng xuất (thu hồi cả family của refresh token hiện tại) |
| F-AUTH-3 | Đăng nhập Google OAuth 2.0; tạo user mới hoặc **liên kết** vào user có sẵn nếu trùng email (email Google đã xác minh) |
| F-WS-1 | CRUD Workspace; người tạo là `OWNER` |
| F-WS-2 | Mời thành viên bằng email (role `ADMIN`/`MEMBER`), chấp nhận/từ chối lời mời in-app hoặc qua link mời; thu hồi lời mời |
| F-WS-3 | Quản lý thành viên: đổi role, xoá thành viên, rời workspace |
| F-BOARD-1 | CRUD Board trong workspace |
| F-BOARD-2 | CRUD List; kéo thả sắp xếp list |
| F-BOARD-3 | CRUD Card (tiêu đề); kéo thả card trong list và giữa các list; thứ tự lưu bằng fractional position |
| F-PERM-1 | Phân quyền owner/admin/member theo ma trận mục 3; người ngoài workspace nhận 404 |
| F-I18N-1 | Giao diện song ngữ tiếng Việt / tiếng Anh, đổi qua lại tức thì không tải lại trang, lưu lựa chọn theo tài khoản |
| F-RT-1 | Real-time trên board: list/card tạo/sửa/di chuyển/xoá hiện ngay cho người khác; optimistic update + rollback |
| F-RT-2 | Real-time comment mới (comment là V1, nhưng hạ tầng event phải sẵn sàng từ MVP) |
| F-OPS-1 | Seed dữ liệu + tài khoản demo; chạy được bằng docker compose; CD deploy ảo lên container fake VPS qua SSH |

### 2.2. V1 (Giai đoạn 2)

| ID | Tính năng |
|---|---|
| F-CARD-1 | Mô tả card (plain text nhiều dòng, tối đa 10 000 ký tự) |
| F-CARD-2 | Hạn chót (`dueAt`, ngày + giờ) và đánh dấu hoàn thành (`completedAt`) |
| F-CARD-3 | Gán nhiều người (chỉ thành viên workspace) |
| F-CARD-4 | Nhãn theo board (tên + màu từ bảng màu cố định), gắn nhiều nhãn vào card |
| F-CARD-5 | Comment: tạo, sửa (tác giả), xoá (tác giả/owner/admin), phân trang cursor |
| F-SEARCH-1 | Lọc trên board (client-side): từ khoá, nhãn, người được gán, hạn chót |
| F-SEARCH-2 | Tìm kiếm card trong workspace (server-side), phân trang cursor |
| F-NOTI-1 | Thông báo in-app real-time: được gán, comment mới, được mời, sắp đến hạn (24h) |
| F-NOTI-2 | Đánh dấu đã đọc từng cái / tất cả; badge số chưa đọc |
| F-FILE-1 | Đính kèm file vào card qua Cloudinary (≤ 10 MB, whitelist MIME), xoá đính kèm |
| F-WS-4 | Chuyển quyền owner cho thành viên khác |

### 2.3. Điểm cộng (Giai đoạn 3, theo thứ tự ưu tiên)

1. Integration test phủ các luồng chính + unit test cho logic thuần (bắt buộc ở mức tối thiểu từ Giai đoạn 1, mở rộng ở Giai đoạn 3).
2. Swagger đầy đủ tại `/api/docs`.
3. ERD (Mermaid) trong README.
4. Seed + tài khoản demo + nút "Dùng thử với tài khoản demo" khi API chạy với `DEMO_MODE=true` (`POST /auth/demo-login`).
5. Chạy thử bằng một lệnh: `docker compose -f docker-compose.prod.yml --env-file .env.demo up -d` kéo image public từ GHCR; GIF/video trong README (kéo thả real-time 2 cửa sổ).
6. Activity log: lịch sử hoạt động của board và card (bảng `activities` — mục 7.2, 8.9, 9.4, US-ACT-01).
7. Phân trang cursor (comments, notifications, search — đã có từ V1) và rà soát index DB bằng `EXPLAIN ANALYZE`.
8. *(Chỉ khi còn thời gian)* Redis: cache `GET /boards/:boardId` + `@socket.io/redis-adapter`.
9. *(Chỉ khi còn thời gian)* Email: Nodemailer gửi lời mời/thông báo; dev và demo bắt thư bằng Mailpit (không gửi thư thật vì chưa có domain).

### 2.4. Ngoài phạm vi (không làm, kể cả khi còn thời gian, trừ khi đổi spec)

- Board riêng tư / phân quyền theo board (mọi thành viên workspace thấy mọi board).
- Nhóm con (team) bên trong workspace — "nhóm" chính là workspace (Q3b).
- Di chuyển card sang board khác; sao chép board/card; template.
- Archive (lưu trữ) — mọi thao tác xoá là xoá cứng có hộp thoại xác nhận.
- Undo; activity log cấp workspace/toàn hệ thống (activity log chỉ có ở cấp board/card — Điểm cộng).
- Nhiều checklist trong một card, giao việc/hạn chót cho từng mục checklist, custom field, cover ảnh, sao (star) board.
- Render Markdown / rich text trong mô tả và comment (hiển thị plain text, giữ xuống dòng).
- Mention trong mô tả card, `@all`, reaction, chỉnh sửa đồng thời từng ký tự (collaborative text editing).
- Xác minh email khi đăng ký bằng mật khẩu, quên mật khẩu, đặt/đổi mật khẩu sau khi đăng ký, đổi email, 2FA, xoá tài khoản.
- Upload avatar (avatar lấy từ Google hoặc chữ cái đầu).
- App mobile, PWA offline, ngôn ngữ ngoài vi/en, dịch nội dung do người dùng nhập.
- Video đính kèm.
- Thuê VPS/domain thật và demo công khai trên Internet (pipeline đã sẵn sàng — chỉ cần cấu hình, mục 12.9).
- Chạy nhiều instance API trên production (code đã sẵn sàng qua Redis adapter, compose vẫn chạy một instance).
- File riêng tư (signed URL) — file trên Cloudinary là public URL khó đoán.

### 2.5. v1.1 (Giai đoạn 4)

| ID | Tính năng | Chi tiết |
|---|---|---|
| F-UI-1 | Giao diện mới: nền trắng, mỗi list một màu, font Be Vietnam Pro tự host | 6.5 |
| F-UI-2 | Màu list: tự gán lần lượt khi tạo, thành viên đổi được | US-LIST-02 |
| F-UI-3 | Animation theo thao tác và theo thay đổi của người khác | US-UI-01 |
| F-UI-4 | Dark mode: sáng / tối / theo hệ thống | US-UI-02 |
| F-UI-5 | Tiêu đề tab theo trang, đổi tên hiển thị, bảng phím tắt | US-UI-03 |
| F-RT-5 | Ai đang xem board | US-RT-05 |
| F-CARD-6 | Checklist trong card | US-CARD-06 |
| F-CARD-7 | `@mention` trong comment | US-CARD-07 |
| F-MAIL-1 | Email lời mời và thông báo (tuỳ chọn, Mailpit) | US-MAIL-01 |
| F-OPS-1 | Redis: Socket.IO adapter + cache board detail (tuỳ chọn) | ADR-30, ADR-31 |
| F-QA-1 | Playwright E2E gồm kịch bản hai người dùng; quét bảo mật trong CI; đo p95; script sao lưu DB | 11.5, 12.7, 12.9 |

---

## 3. Vai trò & ma trận phân quyền

### 3.1. Vai trò

| Vai trò | Phạm vi | Mô tả |
|---|---|---|
| Guest | Toàn hệ thống | Chưa đăng nhập. Chỉ truy cập trang login/register, `GET /health`, luồng OAuth. |
| User | Toàn hệ thống | Đã đăng nhập. Tạo workspace, xem/nhận lời mời của chính mình, xem thông báo của chính mình. |
| `OWNER` | Một workspace | Người tạo workspace (hoặc được chuyển quyền). **Mỗi workspace có đúng 1 owner.** Toàn quyền. |
| `ADMIN` | Một workspace | Quản lý nội dung và thành viên role `MEMBER`. |
| `MEMBER` | Một workspace | Làm việc trên board: tạo/sửa/di chuyển list, card, comment, upload. |
| Non-member | Một workspace | User đã đăng nhập nhưng không thuộc workspace → **mọi request vào tài nguyên của workspace trả 404 `NOT_FOUND`**. |

Quy tắc đánh giá quyền (thứ tự kiểm tra trong service):

1. Chưa đăng nhập → `401 UNAUTHORIZED`.
2. Tài nguyên không tồn tại **hoặc** user không phải thành viên workspace chứa nó → `404 NOT_FOUND`.
3. Thành viên nhưng role/chủ sở hữu không đủ → `403 FORBIDDEN`.
4. Dữ liệu không hợp lệ → `400 VALIDATION_ERROR` / `422 ...` (xem mục 10.3).

Frontend ẩn/disable nút theo quyền **chỉ để tiện dùng**; backend luôn kiểm tra lại.

Nguyên tắc cộng tác (đã chốt, Q3): chỉ thành viên **cùng một workspace** mới sửa được nội dung của nhau. Trong workspace, `MEMBER` sửa được mọi card (cộng tác) nhưng **chỉ xoá card do mình tạo** và **chỉ sửa board do mình tạo**; xoá/sửa nội dung của người khác ngoài phạm vi đó cần `ADMIN`/`OWNER`.

### 3.2. Ma trận phân quyền

Ký hiệu: ✅ được phép · ❌ `403 FORBIDDEN` · 🟡 chỉ khi là chủ sở hữu tài nguyên (người tạo / tác giả / người upload) · 🔒 `404 NOT_FOUND` · — không áp dụng.

Cột **Action key** là khoá dùng trong `packages/shared/src/permissions.ts` (hàm `can(role, action)`); các ô 🟡 được service kiểm tra thêm theo chủ sở hữu.

| # | Hành động | Action key | OWNER | ADMIN | MEMBER | Non-member |
|---|---|---|---|---|---|---|
| **Workspace** |||||||
| 1 | Xem workspace, danh sách board, danh sách thành viên | `workspace:read` | ✅ | ✅ | ✅ | 🔒 |
| 2 | Sửa tên/mô tả workspace | `workspace:update` | ✅ | ✅ | ❌ | 🔒 |
| 3 | Xoá workspace | `workspace:delete` | ✅ | ❌ | ❌ | 🔒 |
| 4 | Chuyển quyền owner (V1) | `workspace:transfer` | ✅ | ❌ | ❌ | 🔒 |
| **Thành viên & lời mời** |||||||
| 5 | Mời với role `MEMBER` | `invitation:create_member` | ✅ | ✅ | ❌ | 🔒 |
| 6 | Mời với role `ADMIN` | `invitation:create_admin` | ✅ | ❌ | ❌ | 🔒 |
| 7 | Xem / thu hồi lời mời đang chờ | `invitation:manage` | ✅ | ✅ | ❌ | 🔒 |
| 8 | Đổi role `MEMBER` ↔ `ADMIN` | `member:change_role` | ✅ | ❌ | ❌ | 🔒 |
| 9 | Xoá thành viên role `MEMBER` | `member:remove_member` | ✅ | ✅ | ❌ | 🔒 |
| 10 | Xoá thành viên role `ADMIN` | `member:remove_admin` | ✅ | ❌ | ❌ | 🔒 |
| 11 | Đổi role / xoá `OWNER` | — | ❌ (dùng chuyển quyền) | ❌ | ❌ | 🔒 |
| 12 | Tự rời workspace | `member:leave` | ❌ `409 OWNER_CANNOT_LEAVE` | ✅ | ✅ | 🔒 |
| **Board** |||||||
| 13 | Xem board (lists, cards, labels) | `board:read` | ✅ | ✅ | ✅ | 🔒 |
| 14 | Tạo board | `board:create` | ✅ | ✅ | ✅ | 🔒 |
| 15 | Sửa tên/màu board | `board:update` | ✅ | ✅ | 🟡 | 🔒 |
| 16 | Xoá board | `board:delete` | ✅ | ✅ | ❌ | 🔒 |
| **List** |||||||
| 17 | Tạo / đổi tên / kéo thả list | `list:write` | ✅ | ✅ | ✅ | 🔒 |
| 18 | Xoá list (kéo theo toàn bộ card) | `list:delete` | ✅ | ✅ | ❌ | 🔒 |
| **Card** |||||||
| 19 | Tạo card, sửa tiêu đề/mô tả/hạn/hoàn thành, kéo thả | `card:write` | ✅ | ✅ | ✅ | 🔒 |
| 20 | Gán / bỏ gán người, gắn / gỡ nhãn, sửa checklist | `card:write` | ✅ | ✅ | ✅ | 🔒 |
| 21 | Xoá card | `card:delete` | ✅ | ✅ | 🟡 | 🔒 |
| **Label** |||||||
| 22 | Tạo / sửa label của board | `label:write` | ✅ | ✅ | ✅ | 🔒 |
| 23 | Xoá label | `label:delete` | ✅ | ✅ | ❌ | 🔒 |
| **Comment** |||||||
| 24 | Tạo comment (xem comment dùng `board:read`) | `comment:write` | ✅ | ✅ | ✅ | 🔒 |
| 25 | Sửa comment | — | 🟡 | 🟡 | 🟡 | 🔒 |
| 26 | Xoá comment | `comment:delete` | ✅ | ✅ | 🟡 | 🔒 |
| **Attachment** |||||||
| 27 | Upload / xem đính kèm | `attachment:write` | ✅ | ✅ | ✅ | 🔒 |
| 28 | Xoá đính kèm | `attachment:delete` | ✅ | ✅ | 🟡 | 🔒 |
| **Khác** |||||||
| 29 | Tìm kiếm card trong workspace | `workspace:read` | ✅ | ✅ | ✅ | 🔒 |
| 30 | Join socket room `board:{id}` | `board:read` | ✅ | ✅ | ✅ | ack lỗi `NOT_FOUND` |
| 31 | Xem lịch sử hoạt động board/card (Điểm cộng) | `board:read` | ✅ | ✅ | ✅ | 🔒 |

Quyền không phụ thuộc workspace:

| Hành động | Ai được phép |
|---|---|
| Tạo workspace | Mọi User |
| Xem / chấp nhận / từ chối lời mời | Chỉ User có email (không phân biệt hoa thường) trùng `workspace_invitations.email`; người khác nhận `403 INVITATION_EMAIL_MISMATCH` |
| Xem / đánh dấu đã đọc thông báo | Chỉ người nhận (`notifications.user_id`); người khác nhận 404 |
| Sửa hồ sơ (`PATCH /users/me`) | Chính mình |

Hàm trong `packages/shared/src/permissions.ts` (contract, không phải code cuối):

```ts
export type Role = 'OWNER' | 'ADMIN' | 'MEMBER';
export type Action =
  | 'workspace:read' | 'workspace:update' | 'workspace:delete' | 'workspace:transfer'
  | 'invitation:create_member' | 'invitation:create_admin' | 'invitation:manage'
  | 'member:change_role' | 'member:remove_member' | 'member:remove_admin' | 'member:leave'
  | 'board:read' | 'board:create' | 'board:update' | 'board:delete'
  | 'list:write' | 'list:delete'
  | 'card:write' | 'card:delete'
  | 'label:write' | 'label:delete'
  | 'comment:write' | 'comment:delete'
  | 'attachment:write' | 'attachment:delete';
// can(role, action) trả true nếu role được phép KHÔNG cần điều kiện sở hữu.
// canWithOwnership(role, action, isOwner) xử lý các ô 🟡 (board:update, card:delete, comment:delete, attachment:delete).
export function can(role: Role, action: Action): boolean;
export function canWithOwnership(role: Role, action: Action, isOwner: boolean): boolean;
```

---

## 4. User stories & tiêu chí chấp nhận

Định dạng: **US-xxx** — *Là \<vai trò\>, tôi muốn \<mục tiêu\> để \<lợi ích\>.* Tiêu chí chấp nhận (AC) dạng Given/When/Then. Cột "GĐ" là giai đoạn (mục 13).

### 4.1. Xác thực

**US-AUTH-01 — Đăng ký bằng email (GĐ1).** *Là Guest, tôi muốn tạo tài khoản bằng email và mật khẩu để bắt đầu dùng TaskFlow.*
- AC1: Given email chưa tồn tại, When tôi gửi tên (1–50 ký tự), email hợp lệ, mật khẩu 8–128 ký tự có ít nhất 1 chữ và 1 số, Then hệ thống tạo user (email lưu lowercase), trả `201` kèm `accessToken` + `user`, set cookie `tf_refresh`, và tôi được chuyển tới `/w`.
- AC2: Given email đã tồn tại (kể cả khác hoa thường), When tôi đăng ký, Then nhận `409 EMAIL_TAKEN` và form hiển thị lỗi ở trường email.
- AC3: Given dữ liệu sai định dạng, When tôi submit, Then form chặn ở client bằng cùng zod schema; nếu gửi thẳng API thì nhận `400 VALIDATION_ERROR` với `details[].path`.
- AC4: Given có lời mời đang chờ gửi tới email này, When tôi đăng ký thành công, Then tôi nhận notification `WORKSPACE_INVITED` cho từng lời mời đó.

**US-AUTH-02 — Đăng nhập (GĐ1).** *Là Guest, tôi muốn đăng nhập để truy cập workspace của mình.*
- AC1: Given đúng email/mật khẩu, When đăng nhập, Then nhận `200` + `accessToken` + cookie `tf_refresh` mới (family mới).
- AC2: Given sai mật khẩu, email không tồn tại, hoặc tài khoản chỉ có Google (không có mật khẩu), When đăng nhập, Then nhận cùng một lỗi `401 INVALID_CREDENTIALS` (không tiết lộ email có tồn tại hay không).
- AC3: Given tôi gửi quá 10 request đăng nhập trong 1 phút từ cùng IP, When gửi request thứ 11, Then nhận `429 RATE_LIMITED` có header `Retry-After`.

**US-AUTH-03 — Duy trì phiên (GĐ1).** *Là User, tôi muốn không bị đăng xuất khi access token hết hạn để làm việc liên tục.*
- AC1: Given access token hết hạn và refresh token còn hạn, When một API trả `401 UNAUTHORIZED`, Then client gọi `POST /auth/refresh` **đúng 1 lần** (dù nhiều request đồng thời cùng lỗi), nhận token mới và tự gửi lại các request đã lỗi.
- AC2: Given tôi tải lại trang, When app khởi động, Then app gọi `POST /auth/refresh` để lấy access token (token không lưu trong localStorage) và hiển thị đúng trang đang mở.
- AC3: Given refresh token cũ (đã bị rotate) bị gửi lại, When server nhận, Then server thu hồi **toàn bộ family** của token đó, trả `401 REFRESH_TOKEN_REUSED`, và mọi phiên trong family phải đăng nhập lại.
- AC4: Given refresh token hết hạn hoặc không tồn tại, When refresh, Then nhận `401 REFRESH_TOKEN_INVALID`, cookie bị xoá, client chuyển tới `/login?next=<đường dẫn hiện tại>`. (Riêng `401 REFRESH_TOKEN_ROTATED` — tab khác vừa refresh — client thử lại 1 lần sau 500 ms, không logout.)

**US-AUTH-04 — Đăng xuất (GĐ1).** *Là User, tôi muốn đăng xuất để bảo vệ tài khoản trên máy dùng chung.*
- AC1: Given tôi đang đăng nhập, When bấm Đăng xuất, Then `POST /auth/logout` thu hồi refresh token hiện tại **và cả family của nó** (token vừa được rotate song song cũng chết), xoá cookie, client ngắt socket, xoá cache TanStack Query và chuyển tới `/login`.
- AC2: Given tôi đã đăng xuất, When dùng lại refresh token cũ, Then nhận `401 REFRESH_TOKEN_INVALID`.

**US-AUTH-05 — Đăng nhập Google (GĐ1).** *Là Guest, tôi muốn đăng nhập bằng Google để không phải nhớ thêm mật khẩu.*
- AC1: Given chưa có user với email Google, When tôi hoàn tất Google consent, Then hệ thống tạo user (`passwordHash = null`, `emailVerifiedAt = now`, avatar từ Google), tạo `oauth_accounts`, set cookie và chuyển tới `/auth/callback` → `/w`.
- AC2: Given đã có user đăng ký bằng mật khẩu với cùng email và Google báo `email_verified = true`, When đăng nhập Google, Then hệ thống **liên kết** Google vào user đó (không tạo user mới). Nếu `emailVerifiedAt` của user đang `null` (email chưa từng được chứng minh sở hữu), trong cùng transaction: set `emailVerifiedAt = now`, **set `passwordHash = null`** (vô hiệu mật khẩu cũ — chặn hoàn toàn "pre-account takeover" khi kẻ xấu đăng ký trước bằng email của nạn nhân) và **thu hồi mọi refresh token** của user. Web nhận `/auth/callback?notice=PASSWORD_DISABLED` và hiện thông báo một lần: "Tài khoản đã liên kết Google. Mật khẩu cũ đã bị vô hiệu vì email chưa được xác minh — hãy đăng nhập bằng Google." Từ đó đăng nhập bằng mật khẩu trả `401 INVALID_CREDENTIALS`.
- AC3: Given Google trả `email_verified = false`, When callback, Then không tạo/liên kết, chuyển tới `/login?error=OAUTH_EMAIL_UNVERIFIED`.
- AC4: Given tham số `state` không khớp cookie `tf_oauth_state` hoặc người dùng huỷ consent, When callback, Then chuyển tới `/login?error=OAUTH_FAILED`.
- AC5: Không có token nào xuất hiện trên URL ở bất kỳ bước nào.
- AC6: Given API chưa cấu hình `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`/`GOOGLE_CALLBACK_URL`, Then `GET /config` trả `googleOAuthEnabled: false`, nút Google bị ẩn; gọi thẳng `GET /auth/google` → `302 /login?error=OAUTH_DISABLED`.

### 4.2. Workspace & thành viên

**US-WS-01 — Tạo workspace (GĐ1).** *Là User, tôi muốn tạo workspace để gom board của nhóm.*
- AC1: Given tôi đã đăng nhập, When tạo workspace với tên 1–60 ký tự (mô tả tuỳ chọn ≤ 500), Then workspace được tạo, tôi là `OWNER`, workspace hiện trong danh sách của tôi.

**US-WS-02 — Xem danh sách workspace (GĐ1).**
- AC1: Given tôi thuộc 3 workspace, When mở `/w`, Then thấy đúng 3 workspace kèm role của tôi và số thành viên, sắp xếp theo `createdAt` giảm dần.
- AC2: Given tôi chưa thuộc workspace nào, When mở `/w`, Then thấy empty state có nút "Tạo workspace" và danh sách lời mời đang chờ (nếu có).

**US-WS-03 — Sửa / xoá workspace (GĐ1).**
- AC1: Given tôi là `OWNER` hoặc `ADMIN`, When đổi tên, Then thành công `200`.
- AC2: Given tôi là `MEMBER`, When gọi `PATCH /workspaces/:workspaceId`, Then nhận `403 FORBIDDEN`; UI không hiện nút sửa.
- AC3: Given tôi là `OWNER`, When xoá workspace và xác nhận bằng cách gõ đúng tên workspace, Then workspace và toàn bộ board/list/card/comment/attachment/invitation bị xoá; file Cloudinary bị xoá nền (best effort); các thành viên đang online nhận `workspace:access_revoked` và bị chuyển về `/w`.

**US-WS-04 — Mời thành viên (GĐ1).** *Là OWNER/ADMIN, tôi muốn mời đồng đội bằng email.*
- AC1: Given tôi là `OWNER`, When mời `b@x.com` với role `ADMIN` hoặc `MEMBER`, Then tạo invitation `PENDING` hạn 7 ngày, trả `inviteUrl` dạng `${WEB_URL}/invite/<token>` để tôi copy.
- AC2: Given tôi là `ADMIN`, When mời với role `ADMIN`, Then nhận `403 FORBIDDEN`; mời role `MEMBER` thì thành công.
- AC3: Given email đó đã là thành viên, When mời, Then nhận `409 ALREADY_MEMBER`.
- AC4: Given đã có invitation `PENDING` chưa hết hạn cho cùng email trong workspace, When mời lại, Then nhận `409 INVITATION_PENDING_EXISTS`.
- AC5: Given email thuộc một user đã có tài khoản, When mời thành công, Then user đó nhận notification `WORKSPACE_INVITED` real-time.
- AC6: Given `MAIL_ENABLED=true` (tuỳ chọn), When mời, Then hệ thống gửi email chứa `inviteUrl`; lỗi gửi mail không làm hỏng request (chỉ log).

**US-WS-05 — Chấp nhận / từ chối lời mời (GĐ1).** *Là User được mời, tôi muốn tham gia workspace.*
- AC1: Given tôi mở `/invite/<token>` khi chưa đăng nhập, When trang tải, Then tôi được chuyển tới `/login?next=/invite/<token>` và sau khi đăng nhập quay lại trang mời.
- AC2: Given email tài khoản tôi trùng email lời mời và lời mời `PENDING` chưa hết hạn, When bấm "Tham gia", Then tôi trở thành thành viên với role của lời mời, invitation chuyển `ACCEPTED`, tôi được chuyển tới `/w/:workspaceId`.
- AC3: Given email không trùng, When chấp nhận, Then nhận `403 INVITATION_EMAIL_MISMATCH`; trang hiển thị "Lời mời này dành cho <email đã che một phần>".
- AC4: Given lời mời đã `ACCEPTED`/`DECLINED`/`REVOKED` hoặc quá `expiresAt`, When chấp nhận, Then nhận `409 INVITATION_INVALID_STATE`.
- AC5: Given tôi bấm "Từ chối", Then invitation chuyển `DECLINED` và biến mất khỏi danh sách của tôi.

**US-WS-06 — Quản lý thành viên (GĐ1).**
- AC1: Given tôi là `OWNER`, When đổi role một `MEMBER` thành `ADMIN`, Then thành công; người đó nhận `workspace:membership_changed` và UI cập nhật quyền ngay.
- AC2: Given tôi là `ADMIN`, When xoá một `ADMIN` khác, Then nhận `403 FORBIDDEN`; xoá `MEMBER` thì thành công.
- AC3: Given bất kỳ ai, When đổi role hoặc xoá `OWNER`, Then nhận `403 CANNOT_MODIFY_OWNER`.
- AC4: Given tôi là `MEMBER`/`ADMIN`, When rời workspace (xoá chính mình), Then thành công; Given tôi là `OWNER`, Then nhận `409 OWNER_CANNOT_LEAVE`.
- AC5: Given một thành viên bị xoá, Then mọi card assignment của họ trong workspace bị gỡ (cùng transaction), socket của họ bị rời khỏi mọi room `board:*` thuộc workspace, và họ nhận `workspace:access_revoked`.

**US-WS-07 — Chuyển quyền owner (GĐ2).**
- AC1: Given tôi là `OWNER` và B là thành viên, When chuyển quyền cho B, Then trong một transaction B thành `OWNER`, tôi thành `ADMIN`; cả hai nhận `workspace:membership_changed`.
- AC2: Given B không phải thành viên, Then nhận `422 TARGET_NOT_MEMBER`.

**US-WS-08 — Chặn người ngoài (GĐ1).**
- AC1: Given tôi không thuộc workspace W, When gọi bất kỳ API nào với id thuộc W (workspace, board, list, card, comment, attachment, label, invitation), Then nhận `404 NOT_FOUND` giống hệt như id không tồn tại.
- AC2: Given tôi không thuộc W, When emit `board:join` với board của W, Then ack `{ ok: false, error: { code: 'NOT_FOUND' } }` và không vào room.

### 4.3. Board, List, Card (MVP)

**US-BOARD-01 — Quản lý board (GĐ1).**
- AC1: Given tôi là thành viên, When tạo board với tiêu đề 1–80 ký tự và màu (tuỳ chọn, từ bảng màu), Then board hiện trong workspace; board mới **không** tự có list.
- AC2: Given tôi là `MEMBER` và là người tạo board, When đổi tên board, Then thành công; Given tôi là `MEMBER` nhưng không phải người tạo, Then nhận `403 FORBIDDEN`.
- AC3: Given tôi là `OWNER`/`ADMIN`, When xoá board, Then mọi list/card/label/comment/attachment của board bị xoá; người đang mở board nhận `board:deleted` và được chuyển về `/w/:workspaceId` kèm toast.

**US-BOARD-02 — Quản lý list (GĐ1).**
- AC1: Given tôi là thành viên, When thêm list với tiêu đề 1–60 ký tự, Then list được thêm vào **cuối** board.
- AC2: Given tôi kéo list sang vị trí mới, When thả, Then UI đổi thứ tự ngay (optimistic), gọi `POST /lists/:listId/move` với `afterListId`, và thứ tự giữ nguyên sau khi tải lại trang.
- AC3: Given API move lỗi, When nhận lỗi, Then list quay về vị trí cũ và hiện toast lỗi.
- AC4: Given tôi là `MEMBER`, When xoá list, Then nhận `403`; `OWNER`/`ADMIN` xoá được sau hộp thoại xác nhận hiển thị số card sẽ bị xoá.

**US-BOARD-03 — Tạo card (GĐ1).**
- AC1: Given tôi là thành viên, When nhập tiêu đề (1–200 ký tự) ở cuối một list và nhấn Enter, Then card xuất hiện ngay ở cuối list (optimistic, dùng `id` do client sinh), ô nhập giữ focus để thêm tiếp.
- AC2: Given API tạo lỗi, Then card optimistic bị gỡ, nội dung tiêu đề được trả lại ô nhập, hiện toast lỗi.

**US-BOARD-04 — Kéo thả card (GĐ1).** *Là thành viên, tôi muốn kéo card giữa các cột để cập nhật tiến độ.*
- AC1: Given card C ở list A, When tôi kéo C sang list B giữa card X (trên) và Y (dưới), Then UI hiển thị C giữa X và Y ngay lập tức, client gọi `POST /cards/:cardId/move` với `{ listId: B, afterCardId: X }`.
- AC2: Given thả C lên đầu list, Then `afterCardId = null`.
- AC3: Given server nhận move, When xử lý, Then server tự tính `position` mới nằm giữa `X.position` và card đứng ngay sau X trong B (bỏ qua chính C); **chỉ** bản ghi C được cập nhật.
- AC4: Given X đã bị xoá hoặc không còn ở list B, When move, Then nhận `409 POSITION_CONFLICT`; client rollback và refetch board.
- AC5: Given `listId` thuộc board khác, Then nhận `422 LIST_BOARD_MISMATCH`.
- AC6: Hỗ trợ bàn phím (dnd-kit `KeyboardSensor`) và cảm ứng (`TouchSensor` với delay 200ms).

**US-BOARD-05 — Xoá card (GĐ1).**
- AC1: Given tôi là `OWNER`/`ADMIN`, hoặc `MEMBER` và là người tạo card, When xoá, Then card biến mất (optimistic), các bản ghi liên quan bị xoá cascade, file Cloudinary bị xoá nền.
- AC2: Given tôi là `MEMBER` không phải người tạo, Then nút xoá ẩn; gọi API nhận `403`.

### 4.4. Real-time

**US-RT-01 — Thấy thay đổi ngay (GĐ1).** *Là thành viên, tôi muốn thấy thay đổi của đồng đội mà không cần tải lại trang.*
- AC1: Given A và B cùng mở board, When A tạo/sửa/di chuyển/xoá list hoặc card, Then B thấy thay đổi trong ≤ 1 giây (mục tiêu p95 < 500 ms trên cùng region).
- AC2: Given B đang mở modal card mà A vừa xoá, Then modal của B đóng và hiện toast "Card đã bị xoá bởi \<tên A\>".
- AC3: Given A thêm comment, Then B (đang mở modal card đó) thấy comment mới; bộ đếm comment trên card ở board của B tăng.

**US-RT-02 — Không bị "giật" do event của chính mình (GĐ1).**
- AC1: Given A kéo card (optimistic), When server phát `card:moved` có `clientMutationId` trùng mutation của A, Then client của A bỏ qua event đó (không render lại vị trí cũ/mới lần hai).
- AC2: Given A mở board ở 2 tab, When A kéo card ở tab 1, Then tab 2 vẫn nhận và áp dụng event (vì `clientMutationId` chỉ được ghi nhớ trong tab đã gửi).

**US-RT-03 — Mất kết nối và kết nối lại (GĐ1).**
- AC1: Given mạng của B mất 30 giây trong lúc A sửa board, When B kết nối lại, Then client B tự `board:join` lại và refetch `GET /boards/:boardId` + card đang mở; dữ liệu khớp server.
- AC2: Given đang mất kết nối, Then UI hiện chỉ báo "Đang kết nối lại…" (không chặn thao tác).
- AC3: Given access token hết hạn khi reconnect, When handshake bị từ chối với `AUTH_TOKEN_EXPIRED`, Then client refresh token rồi kết nối lại.

**US-RT-04 — Mất quyền ngay lập tức (GĐ1).**
- AC1: Given B đang mở board của W, When OWNER xoá B khỏi W, Then B nhận `workspace:access_revoked`, socket B bị rời room, UI B chuyển về `/w` kèm toast; B không nhận thêm event nào của board đó.

### 4.5. Chi tiết card (V1)

**US-CARD-01 — Mô tả (GĐ2).**
- AC1: Given tôi mở modal card, When sửa mô tả (≤ 10 000 ký tự) và bấm Lưu (hoặc Ctrl+Enter), Then mô tả được lưu và người khác đang mở modal thấy nội dung mới.
- AC2: Mô tả hiển thị dạng plain text giữ xuống dòng; nội dung HTML được hiển thị nguyên văn (không thực thi).

**US-CARD-02 — Hạn chót & hoàn thành (GĐ2).**
- AC1: Given tôi đặt hạn chót (ngày + giờ, theo giờ địa phương), Then lưu `dueAt` UTC; card trên board hiển thị hạn: chữ phụ (còn > 24h), chữ đậm "Hôm nay"/"Ngày mai" (≤ 24h), đỏ "Trễ, …" (quá hạn). Card đã hoàn thành thu gọn còn dấu tích + tiêu đề (theo 6.5 và mẫu v1.1).
- AC2: Given tôi tích "Hoàn thành", Then `completedAt = now`; bỏ tích thì `completedAt = null`.
- AC3: Given tôi xoá hạn chót hoặc đổi `dueAt`, Then `dueReminderSentAt` reset về `null` (để nhắc lại theo hạn mới).

**US-CARD-03 — Gán người (GĐ2).**
- AC1: Given C là thành viên workspace, When gán C vào card, Then avatar C hiện trên card; C nhận notification `CARD_ASSIGNED` (trừ khi C tự gán mình).
- AC2: Given người được gán không phải thành viên, Then `422 ASSIGNEE_NOT_MEMBER`.
- AC3: Given gán một người đã được gán, Then `204` (idempotent), không tạo notification trùng.

**US-CARD-04 — Nhãn (GĐ2).**
- AC1: Given tôi là thành viên, When tạo label (tên 0–30 ký tự, màu thuộc enum `LabelColor`), Then label dùng được cho mọi card trong board.
- AC2: When gắn label của board khác vào card, Then `422 LABEL_BOARD_MISMATCH`.
- AC3: Given `OWNER`/`ADMIN` xoá label, Then label bị gỡ khỏi mọi card (cascade) và client khác cập nhật qua `label:deleted`.

**US-CARD-05 — Comment (GĐ2).**
- AC1: Given tôi gửi comment 1–5 000 ký tự, Then comment hiện ở đầu danh sách (mới nhất trước), người được gán + người tạo card (trừ tôi) nhận `COMMENT_ADDED`.
- AC2: Given card có 45 comment, When mở modal, Then tải 20 comment mới nhất; cuộn xuống/bấm "Xem thêm" tải tiếp theo `nextCursor`.
- AC3: Given tôi không phải tác giả, When sửa comment, Then `403`; Given tôi là `OWNER`/`ADMIN`, When xoá comment người khác, Then thành công.
- AC4: Comment đã sửa hiển thị nhãn "(đã sửa)" khi `updatedAt > createdAt`.

### 4.6. Tìm kiếm & lọc (V1)

**US-SEARCH-01 — Lọc trên board (GĐ2).**
- AC1: Given board đang mở, When chọn bộ lọc nhãn (nhiều), người được gán (nhiều, gồm "Tôi" và "Chưa gán"), hạn chót (`overdue` | `next24h` | `next7d` | `none`) và gõ từ khoá, Then chỉ card khớp **tất cả** nhóm điều kiện (AND giữa các nhóm, OR trong cùng nhóm) được hiển thị; từ khoá khớp tiêu đề không phân biệt hoa thường.
- AC2: Bộ lọc lưu trên URL query (`?q=&labels=&assignees=&due=`) để chia sẻ được; nút "Xoá bộ lọc" reset.
- AC3: Khi đang lọc, kéo thả card **bị tắt** (để tránh tính vị trí sai trên danh sách bị ẩn bớt) và hiện gợi ý "Xoá bộ lọc để sắp xếp".

**US-SEARCH-02 — Tìm trong workspace (GĐ2).**
- AC1: Given tôi gõ ≥ 2 ký tự ở ô tìm kiếm workspace, Then sau debounce 300 ms gọi `GET /workspaces/:workspaceId/search/cards?q=` và hiển thị kết quả kèm tên board/list; khớp tiêu đề hoặc mô tả (ILIKE).
- AC2: Kết quả sắp xếp theo `updatedAt` giảm dần, 20 kết quả/trang, có "Xem thêm".
- AC3: Bấm kết quả mở `/b/:boardId/c/:cardId`.

### 4.7. Thông báo (V1)

**US-NOTI-01 — Nhận thông báo real-time (GĐ2).**
- AC1: Given tôi được gán vào card / có comment mới trên card tôi được gán hoặc tạo / được mời vào workspace / card tôi được gán sắp đến hạn trong 24h, Then tôi nhận notification qua `notification:created`, badge chuông tăng 1, không cần tải lại trang.
- AC2: Hành động do chính tôi gây ra không tạo notification cho tôi.
- AC3: Bấm notification → đánh dấu đã đọc và điều hướng: card → `/b/:boardId/c/:cardId`; lời mời → `/invitations`.
- AC4: Notification trỏ tới card đã bị xoá vẫn hiển thị (dùng snapshot trong `data`) và khi bấm hiện "Card không còn tồn tại".

**US-NOTI-02 — Đánh dấu đã đọc (GĐ2).**
- AC1: Bấm "Đánh dấu tất cả đã đọc" → badge về 0, mọi tab của tôi cập nhật khi refetch/focus.
- AC2: Danh sách phân trang cursor 20/trang, có tab "Chưa đọc".

**US-NOTI-03 — Nhắc sắp đến hạn (GĐ2).**
- AC1: Given card có `dueAt` trong 24h tới, chưa hoàn thành, `dueReminderSentAt = null`, When job chạy (mỗi 5 phút), Then mỗi assignee nhận đúng **1** `CARD_DUE_SOON` (nếu không có assignee thì gửi cho người tạo card nếu còn là thành viên), và `dueReminderSentAt` được set.
- AC2: Chạy job 2 lần liên tiếp không tạo trùng notification.

### 4.8. Đính kèm (V1)

**US-FILE-01 — Upload (GĐ2).**
- AC1: Given file ≤ 10 MB thuộc whitelist (ảnh `image/png|jpeg|gif|webp`, `application/pdf`, `text/plain`, `application/zip`, Office `docx/xlsx/pptx`), When tôi chọn hoặc kéo file vào modal card, Then hiển thị tiến trình, upload xong hiện trong danh sách đính kèm (ảnh có thumbnail), bộ đếm đính kèm trên card tăng ở mọi client.
- AC2: File > 10 MB → `413 FILE_TOO_LARGE`; loại không hỗ trợ → `415 UNSUPPORTED_FILE_TYPE`; client kiểm tra trước cả hai.
- AC3: Cloudinary lỗi → `502 UPLOAD_FAILED`, không có bản ghi DB nào được tạo.

**US-FILE-02 — Xoá đính kèm (GĐ2).**
- AC1: Given tôi là người upload hoặc `OWNER`/`ADMIN`, When xoá, Then bản ghi DB bị xoá và file Cloudinary bị xoá (best effort, lỗi chỉ log); người khác: `403`.

### 4.9. Demo (Điểm cộng)

**US-DEMO-01 — Tài khoản demo (GĐ3).**
- AC1: Given API chạy với `DEMO_MODE=true` (mặc định trong `.env.demo`), When nhà tuyển dụng bấm "Dùng thử với tài khoản demo", Then web gọi `POST /auth/demo-login` và đăng nhập ngay (không cần nhập mật khẩu) vào user `DEMO_USER_EMAIL`, có sẵn workspace "TaskFlow Demo" với 2 board, ~30 card có nhãn/hạn/người được gán/comment.
- AC2: Seed chạy lại được (idempotent): `pnpm --filter @taskflow/api db:seed` (dev) hoặc `docker compose ... run --rm api node dist/prisma/seed.js` (image) xoá dữ liệu demo cũ (theo email `*@taskflow.test`) và tạo lại.
- AC3: Dữ liệu demo **không** tự reset theo lịch (Q9); muốn làm mới thì chạy lại seed. Vì demo chạy trên máy của từng người (Docker), mỗi người có dữ liệu riêng.
- AC4: Given `DEMO_MODE=false`, Then nút demo bị ẩn và `POST /auth/demo-login` trả `404 NOT_FOUND`.

### 4.10. Ngôn ngữ (MVP)

**US-I18N-01 — Đổi ngôn ngữ giao diện (GĐ1).** *Là người dùng, tôi muốn dùng TaskFlow bằng tiếng Việt hoặc tiếng Anh và đổi qua lại bất cứ lúc nào.*
- AC1: Given tôi là Guest mở app lần đầu, When trang tải, Then ngôn ngữ là `vi` nếu `navigator.language` bắt đầu bằng `vi`, ngược lại là `en`; lựa chọn của Guest lưu ở `localStorage` key `tf_locale`.
- AC2: Given tôi bấm nút đổi ngôn ngữ (header và trang đăng nhập), Then **toàn bộ** chuỗi giao diện, thông báo lỗi, toast, nội dung notification, định dạng ngày giờ/số/kích thước file đổi ngay, không tải lại trang, không mất trạng thái (modal đang mở, form đang nhập).
- AC3: Given tôi đã đăng nhập, When đổi ngôn ngữ, Then web gọi `PATCH /users/me { locale }`; đăng nhập ở thiết bị khác dùng đúng ngôn ngữ đã lưu. Khi đăng ký, `locale` hiện tại của Guest được gửi kèm trong `registerSchema`.
- AC4: Dữ liệu do người dùng nhập (tên board, card, comment, nhãn) và dữ liệu seed **không** được dịch.
- AC5: Bộ khoá dịch `en` phải khớp tuyệt đối với `vi` — thiếu hoặc thừa khoá là lỗi TypeScript, CI đỏ.
- AC6: Thuộc tính `<html lang>` cập nhật theo ngôn ngữ hiện tại.

### 4.11. Activity log (Điểm cộng)

**US-ACT-01 — Xem lịch sử hoạt động (GĐ3).** *Là thành viên, tôi muốn biết ai đã làm gì trên board/card để nắm tiến độ mà không phải hỏi.*
- AC1: Given A di chuyển card "Login page" từ "Todo" sang "Done", Then lịch sử board và lịch sử card có dòng "A đã chuyển *Login page* từ *Todo* sang *Done*" kèm thời gian tương đối ("2 phút trước" / "2 minutes ago").
- AC2: Các loại hoạt động được ghi: tạo/đổi tên/xoá/di chuyển card, đổi hạn chót, đánh dấu hoàn thành/mở lại, gán/bỏ gán người, gắn/gỡ nhãn, comment mới, đính kèm mới, tạo/đổi tên/xoá list, đổi tên board (enum `ActivityType`, mục 7.1). Kéo thả trong cùng list **không** ghi (tránh nhiễu).
- AC3: Given B đang mở sidebar "Hoạt động" của board, When A làm một thao tác ở AC2, Then dòng mới xuất hiện ở đầu danh sách qua `activity:created`.
- AC4: Danh sách phân trang cursor 20/trang, mới nhất trước. Card bị xoá thì lịch sử board vẫn giữ dòng (snapshot tên trong `data`), `cardId = null`.
- AC5: Câu chữ được dựng ở client từ `type` + `data` theo ngôn ngữ hiện tại.

### 4.12. v1.1 (Giai đoạn 4)

**US-LIST-02 — Màu của list.**
- AC1: Given tôi tạo list không chọn màu, Then list nhận màu kế tiếp màu của list cuối theo vòng `BLUE → PURPLE → ORANGE → PINK → GREEN` (`nextListColor` trong shared, client dùng cùng hàm để hiển thị ngay).
- AC2: Given tôi có `list:write`, When chọn màu trong menu của list, Then đổi ngay (optimistic) và mọi người đang mở board thấy qua `list:updated`. Đổi màu **không** ghi activity.
- AC3: Mọi card trong list, avatar và viền kéo thả theo màu của list đó; kéo card sang list khác thì card đổi màu theo.

**US-CARD-06 — Checklist.**
- AC1: Thành viên thêm, đổi tên, đánh dấu xong, sắp xếp, xoá mục; tối đa 100 mục/card (`409 CHECKLIST_FULL`), tiêu đề 1–200 ký tự.
- AC2: Modal hiện tiến độ ("3/5") và thanh tiến độ; mặt card hiện `3/5` khi có ít nhất 1 mục, màu thành công khi đủ (card đã hoàn thành thu gọn một dòng nên không hiện).
- AC3: Người khác thấy thay đổi qua `checklist:changed`. Checklist **không** ghi activity, **không** tạo thông báo, **không** đổi `cards.updated_at`.
- AC4: Optimistic + rollback như mọi mutation; nhập nhiều mục liên tiếp bằng Enter.

**US-CARD-07 — Mention trong comment.**
- AC1: Gõ `@` trong ô bình luận mở danh sách thành viên board, lọc theo tên (không phân biệt dấu/hoa thường), chọn bằng phím hoặc chuột; chèn `@<tên>` dạng chữ thường.
- AC2: Comment gửi kèm `mentionedUserIds` (≤ 20, chỉ những tên còn trong nội dung); người mới được nhắc mà không thuộc workspace → `422 TARGET_NOT_MEMBER` (người đã được nhắc từ trước rồi rời nhóm thì vẫn sửa comment được).
- AC3: Người được nhắc (≠ tác giả) nhận `MENTIONED`, **không** nhận thêm `COMMENT_ADDED` cho cùng comment. Sửa comment chỉ báo người mới được nhắc.
- AC4: `@<tên>` của người trong `mentions` được tô nổi trong nội dung; vẫn là plain text, không dùng HTML.

**US-RT-05 — Ai đang xem.** Given nhiều người mở cùng board, Then header hiện avatar những người đang mở (mình đứng cuối, tối đa 5 + số dư), cập nhật khi có người vào, rời, mất kết nối hoặc bị xoá khỏi workspace. Một người mở nhiều tab chỉ tính một.

**US-UI-01 — Chuyển động.** Card người khác chuyển trượt tới chỗ mới kèm nhãn "‹tên› vừa chuyển tới" vài giây; card/list hiện ra và thu lại khi thêm/xoá; dialog, menu, toast mở và đóng mượt; card đang kéo nghiêng nhẹ; chuông rung khi có thông báo mới; dấu tích chạy khi hoàn thành. Tự viết bằng CSS/Web Animations API, không thêm thư viện, chỉ dùng `transform`/`opacity`, 120–280 ms, tắt khi `prefers-reduced-motion: reduce`.

**US-UI-02 — Dark mode.** Sáng / Tối / Theo hệ thống trong menu người dùng và trang đăng nhập; lưu `localStorage['tf_theme']`; đổi ngay, không nháy khi tải trang (script tĩnh `/theme.js` vì CSP cấm inline script).

**US-UI-03 — Tiện ích.** `document.title` theo trang ("Sprint 12 · TaskFlow", có số thông báo chưa đọc ở đầu); trang `/account` đổi tên hiển thị, giao diện, ngôn ngữ, tuỳ chọn email (chỉ hiện khi `mailEnabled`); phím tắt `/` tìm, `n` thêm card, `?` mở bảng phím tắt.

**US-MAIL-01 — Email (tuỳ chọn, `MAIL_ENABLED=true`).** Lời mời luôn gửi email chứa `inviteUrl`; `CARD_ASSIGNED`, `MENTIONED`, `CARD_DUE_SOON` gửi khi người nhận bật `emailNotifications` (mặc định bật), theo `users.locale`. Người bị xoá khỏi workspace không nhận. Lỗi SMTP chỉ log (không log địa chỉ, token), không ảnh hưởng request.

---

## 5. Các luồng chính

Ghi chú chung: mọi request thay đổi dữ liệu từ web gửi `Authorization: Bearer <accessToken>` và `X-Client-Mutation-Id: <uuid>`; mọi request dùng `credentials: 'include'` để cookie refresh đi kèm khi gọi `/auth/*`.

### 5.1. Đăng ký / đăng nhập

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant W as Web (React)
    participant A as API (NestJS)
    participant DB as PostgreSQL
    U->>W: Nhập email, mật khẩu
    W->>W: Validate bằng loginSchema (packages/shared)
    W->>A: POST /api/v1/auth/login {email, password}
    A->>A: Rate limit 10/phút/IP
    A->>DB: SELECT user WHERE email = lower(email)
    A->>A: scrypt verify(password, passwordHash)
    alt sai thông tin
        A-->>W: 401 INVALID_CREDENTIALS
    else đúng
        A->>DB: INSERT refresh_tokens (familyId mới, tokenHash = sha256(token))
        A-->>W: 200 {accessToken, user} + Set-Cookie tf_refresh
        W->>W: Lưu accessToken trong bộ nhớ (AuthContext)
        W->>A: Kết nối Socket.IO với auth.token
        W-->>U: Chuyển tới /w (hoặc ?next=)
    end
```

Đăng ký giống luồng trên, thay bước verify bằng: kiểm tra email trùng → hash mật khẩu → `INSERT users` → tạo notification `WORKSPACE_INVITED` cho các invitation `PENDING` cùng email (qua domain event `user.registered`) → cấp token.

Cookie refresh: `tf_refresh`, `HttpOnly`, `Secure` (khi `COOKIE_SECURE=true`), `SameSite=Lax`, `Path=/api/v1/auth`, `Max-Age = REFRESH_TOKEN_TTL_DAYS * 86400`.

### 5.2. Google OAuth 2.0

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant W as Web
    participant A as API
    participant G as Google
    participant DB as PostgreSQL
    U->>W: Bấm "Đăng nhập với Google"
    W->>A: Điều hướng trình duyệt tới GET /api/v1/auth/google
    A->>A: Sinh state ngẫu nhiên, Set-Cookie tf_oauth_state (HttpOnly, 10 phút)
    A-->>U: 302 tới Google consent (scope: openid email profile, state)
    U->>G: Đồng ý
    G-->>A: 302 GET /api/v1/auth/google/callback?code&state
    A->>A: So khớp state với cookie, xoá cookie
    A->>G: Đổi code lấy profile (Passport GoogleStrategy)
    alt email_verified = false hoặc lỗi
        A-->>U: 302 ${WEB_URL}/login?error=OAUTH_FAILED|OAUTH_EMAIL_UNVERIFIED
    else hợp lệ
        A->>DB: Tìm oauth_accounts(provider=GOOGLE, providerAccountId=sub)
        alt đã liên kết
            A->>DB: Lấy user
        else chưa liên kết, có user cùng email
            A->>DB: INSERT oauth_accounts; set emailVerifiedAt nếu null
            A->>DB: Nếu emailVerifiedAt trước đó null: passwordHash=null, revoke mọi refresh_tokens của user
        else user mới
            A->>DB: INSERT users (passwordHash=null) + oauth_accounts
        end
        A->>DB: INSERT refresh_tokens (family mới)
        A-->>U: Set-Cookie tf_refresh + 302 ${WEB_URL}/auth/callback (kèm ?notice=PASSWORD_DISABLED nếu vừa vô hiệu mật khẩu)
        U->>W: Mở /auth/callback
        W->>A: POST /api/v1/auth/refresh (cookie)
        A-->>W: 200 {accessToken, user} + cookie mới
        W-->>U: Chuyển tới /w
    end
```

Lưu ý: `passport-google-oauth20` mặc định cần session cho `state`; dự án không dùng session nên **tự quản lý state bằng cookie** `tf_oauth_state` (Path `/api/v1/auth/google`), truyền `state` vào `authenticate()` và tự kiểm tra trong callback guard.

### 5.3. Refresh token (rotation + reuse detection)

```mermaid
sequenceDiagram
    autonumber
    participant W as Web (apiClient)
    participant A as API
    participant DB as PostgreSQL
    W->>A: GET /api/v1/boards/:boardId (Bearer token hết hạn)
    A-->>W: 401 UNAUTHORIZED
    W->>W: Nếu chưa có refreshPromise thì tạo (single-flight); các request khác chờ cùng promise
    W->>A: POST /api/v1/auth/refresh (cookie tf_refresh)
    A->>DB: SELECT refresh_tokens WHERE tokenHash = sha256(cookie)
    alt không tồn tại hoặc hết hạn
        A-->>W: 401 REFRESH_TOKEN_INVALID + xoá cookie
        W->>W: Logout cục bộ, chuyển /login?next=
    else revokedAt != null (token đã dùng rồi)
        A->>DB: UPDATE refresh_tokens SET revokedAt=now WHERE familyId = X AND revokedAt IS NULL
        A-->>W: 401 REFRESH_TOKEN_REUSED + xoá cookie
    else hợp lệ
        A->>DB: TRANSACTION: tạo token mới (cùng familyId), set token cũ revokedAt=now, replacedById=new.id
        A-->>W: 200 {accessToken, user} + Set-Cookie tf_refresh (mới)
        W->>A: Gửi lại GET /boards/:boardId với token mới
    end
```

Chi tiết:
- Refresh token là chuỗi ngẫu nhiên 32 byte (base64url) — **opaque**, không phải JWT. DB chỉ lưu `sha256` của nó.
- Thời hạn tuyệt đối của family không quá `REFRESH_TOKEN_TTL_DAYS` kể từ lần refresh gần nhất (sliding). Dọn rác: xoá bản ghi `expiresAt < now - 7 ngày` khi app khởi động và mỗi 24h (cùng scheduler ở 5.7).
- Race condition 2 tab cùng refresh: tab thua sẽ gửi token vừa bị rotate → bị coi là reuse. Giảm thiểu: **grace period 10 giây** — nếu token đã bị revoke nhưng `revokedAt > now - 10s` và có `replacedById`, server trả `401 REFRESH_TOKEN_ROTATED` (không revoke family, không xoá cookie); client nhận lỗi này sẽ thử lại `/auth/refresh` một lần sau 500 ms (cookie lúc đó đã là token mới do tab kia nhận). Ngoài ra web dùng `BroadcastChannel('tf-auth')` để tab đã refresh thông báo cho các tab khác.
- Token bị revoke **không có** `replacedById` (logout, thu hồi phiên khi liên kết Google) → `401 REFRESH_TOKEN_INVALID` (không phải REUSED); chỉ token đã bị rotate (có `replacedById`) quá grace period mới bị coi là reuse. (Q18)

### 5.4. Mời thành viên

```mermaid
sequenceDiagram
    autonumber
    actor O as Owner/Admin
    actor B as Người được mời
    participant W as Web
    participant A as API
    participant DB as PostgreSQL
    participant EV as EventEmitter
    participant N as NotificationsModule
    participant RT as RealtimeGateway
    O->>W: Nhập email + role
    W->>A: POST /workspaces/:workspaceId/invitations
    A->>A: Kiểm tra quyền (invitation:create_member/admin)
    A->>DB: Kiểm tra ALREADY_MEMBER, INVITATION_PENDING_EXISTS
    A->>DB: INSERT workspace_invitations (tokenHash, expiresAt = now+7d)
    A->>EV: emit invitation.created (sau commit)
    A-->>W: 201 {invitation, inviteUrl}
    EV->>N: Nếu có user với email đó: tạo notification WORKSPACE_INVITED
    N->>RT: emit notification:created → room user:{B.id}
    O-->>B: Gửi inviteUrl (copy) hoặc email (tuỳ chọn)
    B->>W: Mở /invite/:token
    W->>A: GET /invitations/by-token/:token
    A-->>W: {invitation preview}
    B->>W: Bấm "Tham gia"
    W->>A: POST /invitations/:invitationId/accept
    A->>DB: TRANSACTION: kiểm tra email khớp + PENDING + chưa hết hạn; INSERT workspace_members; UPDATE invitation ACCEPTED
    A->>EV: emit workspace.member_added
    A-->>W: 200 {workspace}
    W-->>B: Chuyển /w/:workspaceId
```

Token mời: chuỗi ngẫu nhiên 32 byte base64url, DB lưu `sha256`. Vì token chỉ là **bộ định vị** (người chấp nhận vẫn phải có email trùng), rò rỉ link không cho người lạ vào workspace.

### 5.5. Kéo thả card (optimistic + rollback)

```mermaid
sequenceDiagram
    autonumber
    actor U as User A
    participant W as Web A
    participant Q as TanStack Query cache
    participant A as API
    participant DB as PostgreSQL
    participant EV as EventEmitter
    participant RT as RealtimeGateway
    U->>W: Thả card C vào list B, dưới card X
    W->>W: mutationId = uuid(); pendingMutations.add(mutationId)
    W->>Q: onMutate: cancelQueries(['board', boardId]); snapshot = getQueryData
    W->>Q: setQueryData: C.listId=B, C.position=generateKeyBetween(X.pos, next.pos)
    W->>A: POST /cards/C/move {listId:B, afterCardId:X} + X-Client-Mutation-Id
    A->>DB: TRANSACTION: kiểm tra quyền; đọc X và card ngay sau X trong B (trừ C); tính position; UPDATE cards SET listId, position
    alt lỗi (409/403/404/5xx)
        A-->>W: lỗi
        W->>Q: onError: setQueryData(snapshot); toast
        W->>Q: nếu 409 POSITION_CONFLICT: invalidateQueries(['board', boardId])
    else thành công
        A->>EV: emit card.moved {clientMutationId, card, fromListId}
        A-->>W: 200 {card}
        W->>Q: onSuccess: ghi đè C bằng card từ server (position chuẩn)
        EV->>RT: emit card:moved → room board:{boardId}
        RT-->>W: card:moved (clientMutationId trùng) → bỏ qua
    end
    W->>W: sau 30s xoá mutationId khỏi pendingMutations
```

Thuật toán tính vị trí ở server (`CardsService.move`):

```text
target = cards trong list đích, bỏ qua chính card đang di chuyển, sắp theo (position, id)
nếu afterCardId = null:   prev = null,  next = target[0]
ngược lại:                prev = card afterCardId (phải thuộc list đích, nếu không → 409 POSITION_CONFLICT)
                          next = phần tử ngay sau prev trong target
position = generateKeyBetween(prev?.position ?? null, next?.position ?? null)
```

Kéo list dùng đúng thuật toán này với `afterListId` trên các list của board. Tạo card/list mới luôn đặt cuối: `generateKeyBetween(last?.position ?? null, null)`.

### 5.6. Đồng bộ real-time

```mermaid
sequenceDiagram
    autonumber
    participant WB as Web B
    participant S as Socket.IO server
    participant AS as AccessService
    participant WA as Web A
    participant A as API (REST)
    participant EV as EventEmitter
    WB->>S: connect (auth.token = accessToken)
    S->>S: io.use: verify JWT; fail → connect_error {code: AUTH_TOKEN_EXPIRED|UNAUTHORIZED}
    S->>S: socket.join('user:' + userId)
    WB->>S: emit board:join {boardId} (ack)
    S->>AS: forBoard(userId, boardId)
    alt không phải thành viên / không tồn tại
        S-->>WB: ack {ok:false, error:{code:'NOT_FOUND'}}
    else hợp lệ
        S->>S: socket.join('board:' + boardId)
        S-->>WB: ack {ok:true}
    end
    WA->>A: PATCH /cards/:cardId {title} (X-Client-Mutation-Id: m1)
    A->>A: transaction commit
    A->>EV: emit card.updated {clientMutationId:m1, ...}
    EV->>S: RealtimeListener → server.to('board:' + boardId).emit('card:updated', envelope)
    S-->>WB: card:updated → setQueryData(['board', boardId]) và ['card', cardId]
    S-->>WA: card:updated (m1 ∈ pendingMutations) → bỏ qua
    Note over WB,S: Mất kết nối…
    WB->>S: reconnect (auth là hàm trả token hiện tại)
    WB->>S: board:join lại mọi board đang mở
    WB->>A: invalidateQueries(['board', boardId]) và ['card', openCardId] → refetch
```

Quy tắc áp dụng event ở client (`useBoardRealtime`):
1. Bỏ qua nếu `envelope.clientMutationId` thuộc `pendingMutations` của tab hiện tại. Ngoại lệ: `activity:created` và `notification:created` không có bản optimistic nên **không** áp dụng quy tắc này (chỉ chống trùng theo quy tắc 2 và theo `id`); server vẫn gửi kèm `clientMutationId` của event gốc.
2. Bỏ qua nếu `envelope.eventId` đã xử lý (giữ LRU 200 id).
3. Với entity có `updatedAt`: chỉ ghi đè cache khi `event.updatedAt >= cached.updatedAt`.
4. Nếu không tìm thấy entity cần cập nhật trong cache (ví dụ `card:moved` cho card không có), gọi `invalidateQueries(['board', boardId])`.

### 5.7. Thông báo

```mermaid
sequenceDiagram
    autonumber
    participant A as Core service (Cards/Comments/Workspaces)
    participant EV as EventEmitter
    participant NL as NotificationsListener
    participant DB as PostgreSQL
    participant RT as RealtimeGateway
    participant WC as Web người nhận
    A->>A: transaction commit
    A->>EV: emit card.assignee_added | comment.created | invitation.created
    EV->>NL: handler async (lỗi chỉ log, không ảnh hưởng request)
    NL->>NL: Tính danh sách người nhận, loại actor, chỉ giữ người còn là thành viên
    NL->>DB: INSERT notifications (createMany)
    NL->>EV: emit notification.created (từng bản ghi)
    EV->>RT: server.to('user:' + recipientId).emit('notification:created', {notification})
    RT-->>WC: cập nhật ['notifications'] và tăng ['notifications','unread-count']
    Note over NL,DB: DueSoonScheduler (setInterval DUE_SOON_CHECK_INTERVAL_MS)
    NL->>DB: UPDATE cards SET due_reminder_sent_at=now WHERE due_at BETWEEN now AND now+24h AND completed_at IS NULL AND due_reminder_sent_at IS NULL RETURNING id
    NL->>DB: INSERT notifications CARD_DUE_SOON cho assignees (hoặc người tạo)
```

Bảng quy tắc người nhận:

| Type | Domain event nguồn | Người nhận | Trường `data` (snapshot) |
|---|---|---|---|
| `CARD_ASSIGNED` | `card.assignee_added` | Người được gán (nếu ≠ actor) | `cardTitle`, `boardTitle` |
| `MENTIONED` | `comment.created`, `comment.updated` (`addedMentionIds`) | Người được nhắc − {actor}, còn là thành viên | `cardTitle`, `boardTitle`, `commentId`, `commentExcerpt` (≤ 140 ký tự) |
| `COMMENT_ADDED` | `comment.created` | Assignees ∪ {người tạo card} − {actor} − {người được nhắc}, còn là thành viên | `cardTitle`, `boardTitle`, `commentId`, `commentExcerpt` (≤ 140 ký tự) |
| `WORKSPACE_INVITED` | `invitation.created`, `user.registered` | User có email trùng invitation | `workspaceName`, `invitationId`, `role`, `inviterName` |
| `CARD_DUE_SOON` | scheduler `card.due_soon` | Assignees (nếu rỗng: người tạo card nếu còn là thành viên) | `cardTitle`, `boardTitle`, `dueAt` |

Server **không** lưu câu chữ thông báo: client dựng nội dung từ `type` + `data` theo ngôn ngữ hiện tại (US-I18N-01).

### 5.8. Upload đính kèm

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant W as Web
    participant A as API (AttachmentsController)
    participant C as Cloudinary
    participant DB as PostgreSQL
    participant EV as EventEmitter
    U->>W: Chọn / kéo file vào modal card
    W->>W: Kiểm tra size ≤ UPLOAD_MAX_BYTES, MIME trong whitelist
    W->>A: POST /cards/:cardId/attachments (multipart, field "file") — XHR để có progress
    A->>A: FileInterceptor (multer memoryStorage, limits.fileSize); kiểm tra quyền attachment:write
    A->>A: Kiểm tra MIME + phần mở rộng khớp whitelist
    A->>C: upload_stream {folder: CLOUDINARY_FOLDER/<workspaceId>/<cardId>, resource_type: image (image/*) | raw (others)}
    alt Cloudinary lỗi
        A-->>W: 502 UPLOAD_FAILED
    else thành công
        C-->>A: {public_id, secure_url, resource_type, bytes}
        A->>DB: INSERT attachments
        alt INSERT lỗi
            A->>C: destroy(public_id) (bù trừ)
            A-->>W: 500 INTERNAL_ERROR
        else
            A->>EV: emit attachment.created
            A-->>W: 201 {attachment}
            EV-->>W: (người khác) attachment:created qua room board
        end
    end
```

Xoá card/list/board/workspace: service thu thập `publicId` + `resourceType` của các attachment bị ảnh hưởng **trước** khi xoá, đưa vào payload domain event (`card.deleted`, `list.deleted`, `board.deleted`, `workspace.deleted`); `AttachmentsCleanupListener` gọi Cloudinary `destroy` sau commit (best effort, log lỗi).

---

## 6. Kiến trúc

### 6.1. Sơ đồ tổng thể

```mermaid
flowchart LR
    subgraph Browser["Trình duyệt"]
        SPA["apps/web<br/>React + Vite SPA"]
    end
    subgraph VPS["Máy chủ (fake VPS hoặc VPS thật) — docker compose"]
        CADDY["web container<br/>Caddy: HTTPS, static, reverse proxy"]
        subgraph API["api container — NestJS"]
            HTTP["REST controllers<br/>/api/v1/*"]
            GW["RealtimeGateway<br/>Socket.IO /socket.io"]
            CORE["Core modules<br/>Auth, Workspaces, Boards, Lists,<br/>Cards, Labels, Comments, Attachments"]
            BUS["EventEmitter2<br/>domain events"]
            RTL["RealtimeListener"]
            NOTI["NotificationsModule<br/>listener + DueSoonScheduler"]
            CLEAN["AttachmentsCleanupListener"]
            ACT["ActivitiesListener<br/>(Điểm cộng)"]
        end
        PG[("PostgreSQL 16")]
    end
    CLD[("Cloudinary")]
    GOO[("Google OAuth 2.0")]

    SPA -- "HTTPS /api/v1/*" --> CADDY
    SPA -- "WSS /socket.io/*" --> CADDY
    CADDY --> HTTP
    CADDY --> GW
    HTTP --> CORE
    CORE --> PG
    CORE -- "emit sau commit" --> BUS
    BUS --> RTL
    BUS --> NOTI
    BUS --> CLEAN
    BUS --> ACT
    ACT --> PG
    NOTI --> PG
    NOTI -- "notification.created" --> BUS
    RTL --> GW
    CORE -- "upload" --> CLD
    CLEAN -- "destroy" --> CLD
    HTTP -- "OAuth code exchange" --> GOO
```

Nguyên tắc phụ thuộc:
- **Core modules không import** `RealtimeModule` hay `NotificationsModule`. Core chỉ phát domain event.
- `RealtimeModule` và `NotificationsModule` chỉ **lắng nghe** event; được phép đọc DB qua `PrismaService` và kiểm tra quyền qua `AccessService`.
- Production chạy **1 instance API** (Socket.IO không cần adapter). Redis adapter là điểm cộng.
- Web và API **cùng origin** sau Caddy (`https://<DOMAIN>/` và `https://<DOMAIN>/api/v1`), nên cookie là first-party và CORS chỉ cần cho dev/khác origin.

### 6.2. Cấu trúc thư mục monorepo

```text
taskflow/
├── apps/
│   ├── api/                          # NestJS
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   ├── migrations/           # có SQL sửa tay (mục 7.4)
│   │   │   └── seed.ts
│   │   ├── src/
│   │   │   ├── main.ts               # bootstrap: helmet, cookie-parser, CORS, prefix, Swagger, logger
│   │   │   ├── app.module.ts
│   │   │   ├── config/               # env.schema.ts (zod), config.module.ts
│   │   │   ├── prisma/               # prisma.module.ts, prisma.service.ts
│   │   │   ├── common/
│   │   │   │   ├── errors/           # app-error.ts (AppError + factory theo ErrorCode)
│   │   │   │   ├── filters/          # all-exceptions.filter.ts
│   │   │   │   ├── pipes/            # zod-validation.pipe.ts
│   │   │   │   ├── decorators/       # current-user.ts, mutation-context.ts, zod-body.ts, public.ts
│   │   │   │   ├── guards/           # jwt-auth.guard.ts (global, bỏ qua @Public())
│   │   │   │   ├── interceptors/     # request-id.interceptor.ts, logging.interceptor.ts
│   │   │   │   └── pagination/       # cursor.ts (encode/decode)
│   │   │   ├── access/               # access.module.ts, access.service.ts
│   │   │   ├── auth/                 # controller, service, refresh-token.service.ts,
│   │   │   │                         # password.service.ts, strategies/{jwt,google}.strategy.ts,
│   │   │   │                         # guards/google-oauth.guard.ts, oauth-state.ts
│   │   │   ├── users/
│   │   │   ├── workspaces/           # workspaces.*, members.*, invitations.* (controller/service)
│   │   │   ├── boards/
│   │   │   ├── lists/
│   │   │   ├── cards/                # cards.*, card-assignees.*, card-labels.*, card-search.*
│   │   │   ├── labels/
│   │   │   ├── comments/
│   │   │   ├── attachments/          # attachments.*, cloudinary.service.ts, attachments-cleanup.listener.ts
│   │   │   ├── notifications/        # controller, service, notifications.listener.ts, due-soon.scheduler.ts
│   │   │   ├── realtime/             # realtime.gateway.ts, socket-auth.middleware.ts, realtime.listener.ts
│   │   │   ├── events/               # domain-events.ts (tên + payload type), events.module.ts
│   │   │   ├── activities/           # (Điểm cộng) activities.listener.ts, activities.service.ts, activities.controller.ts
│   │   │   ├── app-config/           # GET /config (cờ tính năng runtime)
│   │   │   ├── health/
│   │   │   └── mail/                 # (tuỳ chọn) mail.service.ts
│   │   ├── test/
│   │   │   ├── helpers/              # app.factory.ts, db.ts (truncate), auth.ts (tạo user + token), socket.ts
│   │   │   └── *.e2e-spec.ts
│   │   ├── Dockerfile
│   │   └── jest.config.ts, jest-e2e.config.ts
│   └── web/                          # React + Vite (mục 6.4)
│       ├── src/
│       ├── Dockerfile
│       ├── Caddyfile
│       └── vite.config.ts            # proxy /api và /socket.io (ws: true) → localhost:3000
├── packages/
│   └── shared/
│       ├── src/
│       │   ├── schemas/              # zod: auth, user, workspace, member, invitation, board, list,
│       │   │                         # card, label, comment, attachment, notification, search, common
│       │   ├── dto/                  # type response (z.infer từ response schema)
│       │   ├── socket/               # tên event + payload type (mục 9)
│       │   ├── constants.ts          # enum Role, BoardColor, LabelColor, NotificationType, giới hạn độ dài, MIME whitelist
│       │   ├── errors.ts             # ErrorCode + HTTP status mặc định
│       │   ├── permissions.ts        # can(), canWithOwnership()
│       │   ├── position.ts           # generateKeyBetween()
│       │   └── index.ts
│       ├── package.json              # exports: ESM (dist/esm) + CJS (dist/cjs) + types
│       └── tsconfig.{esm,cjs}.json
├── infra/
│   └── fake-vps/                     # Dockerfile (docker:dind + openssh), docker-compose.yml, entrypoint.sh, .env.fake-vps.example, .env.ci
├── scripts/
│   ├── deploy.sh                     # deploy qua SSH (fake VPS hoặc VPS thật), tự rollback khi health fail
│   └── smoke.sh                      # smoke test REST sau deploy
├── docker/
│   └── postgres/init.sql             # tạo DB taskflow_test cho dev
├── docs/
│   ├── PROJECT_SPEC.md
│   └── assets/                       # GIF demo, ảnh chụp
├── .github/workflows/{ci.yml,cd.yml}
├── docker-compose.yml                # dev
├── docker-compose.prod.yml           # production-like: local-prod, fake VPS, VPS thật (khác nhau ở file .env)
├── .env.demo                         # cấu hình demo local, không chứa bí mật thật, DEMO_MODE=true
├── .env.example
├── package.json                      # scripts gốc: dev, build, lint, typecheck, test
├── pnpm-workspace.yaml               # apps/*, packages/*
├── tsconfig.base.json
└── README.md
```

Tên package: `@taskflow/web`, `@taskflow/api`, `@taskflow/shared`. Filter pnpm dùng `--filter @taskflow/api` (alias ngắn trong script gốc: `pnpm api <cmd>`, `pnpm web <cmd>`).

### 6.3. Các module backend

| Module | Trách nhiệm | Phát domain event | Lắng nghe |
|---|---|---|---|
| `ConfigModule` | Đọc + validate env bằng zod khi boot; thiếu biến bắt buộc → crash sớm | — | — |
| `PrismaModule` | `PrismaService` (global), `enableShutdownHooks` | — | — |
| `AccessModule` | `AccessService`: giải quyết workspace + role từ id tài nguyên, ném 404/403 | — | — |
| `AuthModule` | register, login, refresh, logout, Google OAuth, JWT strategy, `PasswordService` (scrypt), dọn refresh token hết hạn | `user.registered` (khi đăng ký bằng mật khẩu **và** khi tạo user mới qua Google) | — |
| `UsersModule` | `GET/PATCH /users/me` | — | — |
| `WorkspacesModule` | Workspace CRUD, members, invitations, transfer ownership | `workspace.updated`, `workspace.deleted`, `workspace.member_added`, `workspace.member_role_changed`, `workspace.member_removed`, `workspace.ownership_transferred`, `invitation.created` | — |
| `BoardsModule` | Board CRUD, `GET /boards/:boardId` (board detail đầy đủ) | `board.created`, `board.updated`, `board.deleted` | — |
| `ListsModule` | List CRUD + move | `list.created`, `list.updated`, `list.moved`, `list.deleted` | — |
| `CardsModule` | Card CRUD + move, assignees, card-labels, search | `card.created`, `card.updated`, `card.moved`, `card.deleted`, `card.assignee_added`, `card.assignee_removed`, `card.label_added`, `card.label_removed` | — |
| `ChecklistModule` *(v1.1)* | Checklist của card | `checklist.changed` | — |
| `LabelsModule` | Label CRUD | `label.created`, `label.updated`, `label.deleted` | — |
| `CommentsModule` | Comment CRUD, phân trang | `comment.created`, `comment.updated`, `comment.deleted` | — |
| `AttachmentsModule` | Upload/xoá qua `CloudinaryService`; dọn file khi xoá cha | `attachment.created`, `attachment.deleted` | `card.deleted`, `list.deleted`, `board.deleted`, `workspace.deleted` |
| `NotificationsModule` | Tạo notification từ event, API đọc/đánh dấu, `DueSoonScheduler` | `notification.created`, `card.due_soon` | `card.assignee_added`, `comment.created`, `invitation.created`, `user.registered`, `card.due_soon` |
| `RealtimeModule` | Gateway, xác thực handshake, join/leave room, broadcast, presence, Redis adapter khi có `REDIS_URL` | — | mọi event ở mục 9.4 |
| `HealthModule` | `GET /health` (ping DB `SELECT 1`) | — | — |
| `AppConfigModule` | `GET /config`: cờ tính năng runtime để **một image web dùng cho mọi môi trường** | — | — |
| `ActivitiesModule` *(Điểm cộng)* | Ghi lịch sử hoạt động từ domain event; API đọc lịch sử | `activity.created` | `card.created`, `card.updated`, `card.moved`, `card.deleted`, `card.assignee_added`, `card.assignee_removed`, `card.label_added`, `card.label_removed`, `list.created`, `list.updated`, `list.deleted`, `board.updated`, `comment.created`, `attachment.created` |
| `MailModule` *(tuỳ chọn, v1.1)* | Gửi email lời mời/thông báo khi `MAIL_ENABLED=true` | — | `invitation.created`, `notification.created` |
| `CacheModule` *(tuỳ chọn, v1.1)* | Cache board detail khi có `REDIS_URL` (ADR-31) | — | mọi event có `boardId`, `workspace.member_*` |

**Contract `AccessService`** (mọi service Core gọi đầu tiên):

```ts
interface AccessContext {
  userId: string;
  workspaceId: string;
  role: Role;
  boardId: string | null;   // null với tài nguyên cấp workspace
}
forWorkspace(userId, workspaceId): Promise<AccessContext>;       // 404 nếu không phải thành viên
forBoard(userId, boardId): Promise<AccessContext>;
forList(userId, listId): Promise<AccessContext & { listId }>;
forCard(userId, cardId): Promise<AccessContext & { cardId; listId; createdById }>;
forLabel(userId, labelId): Promise<AccessContext & { labelId }>;
forComment(userId, commentId): Promise<AccessContext & { commentId; cardId; authorId }>;
forChecklistItem(userId, itemId): Promise<AccessContext & { itemId; cardId }>;
forAttachment(userId, attachmentId): Promise<AccessContext & { attachmentId; cardId; uploadedById }>;
assert(ctx, action): void;                                   // 403 FORBIDDEN
assertWithOwnership(ctx, action, isOwner: boolean): void;    // cho các ô 🟡
```

Mỗi hàm `forX` là **một query** join từ tài nguyên lên `workspace_members` theo `userId`; không tìm thấy → `NOT_FOUND`.

**Contract `MutationContext`** (decorator `@Mutation()` lấy từ request):

```ts
interface MutationContext {
  actorId: string;                    // từ JWT
  clientMutationId: string | null;    // header X-Client-Mutation-Id (UUID hợp lệ, nếu không thì null)
  requestId: string;
}
```

**Mẫu bắt buộc cho service ghi dữ liệu:**

```ts
async move(ctx: MutationContext, cardId: string, input: MoveCardInput): Promise<CardSummaryDto> {
  const access = await this.access.forCard(ctx.actorId, cardId);
  this.access.assert(access, 'card:write');
  const { card, fromListId } = await this.prisma.$transaction(async (tx) => { /* ... */ });
  // CHỈ emit sau khi $transaction resolve (đã commit). Không emit bên trong callback.
  this.events.emit('card.moved', { ...baseEvent(ctx, access), card, fromListId });
  return card;
}
```

Listener khai báo `@OnEvent('card.moved', { async: true, promisify: true })`, bọc try/catch và log lỗi — lỗi listener không bao giờ làm hỏng response.

**Domain event payload** (định nghĩa trong `apps/api/src/events/domain-events.ts`):

```ts
interface BaseDomainEvent {
  eventId: string;                 // uuid, tái sử dụng làm envelope.eventId khi broadcast
  actorId: string | null;          // null với event từ scheduler
  clientMutationId: string | null;
  workspaceId: string;
  boardId: string | null;
  occurredAt: string;              // ISO
}
```

Mỗi event mở rộng `BaseDomainEvent` với payload riêng (thường là DTO đã map sẵn để Realtime không cần query lại). Event xoá mang thêm snapshot cần cho listener: `card.deleted` mang `attachments: { publicId, resourceType }[]`; `workspace.deleted` mang `memberUserIds: string[]` và `attachments`. Event cập nhật (`card.updated`, `list.updated`, `board.updated`) mang thêm `changes: { field: string; from: unknown; to: unknown }[]` (chỉ các trường đã đổi); `card.moved` mang `fromList: { id, title }` và `toList: { id, title }` — để ActivitiesModule ghi lịch sử mà không phải query lại.

### 6.4. Cấu trúc frontend

```text
apps/web/src/
├── main.tsx
├── app/
│   ├── router.tsx               # createBrowserRouter, route guards
│   ├── providers.tsx            # QueryClientProvider, I18nProvider, Toaster (AuthProvider + SocketProvider nằm trong route gốc AppRoot vì cần useNavigate)
│   └── query-client.ts          # retry: 1 (không retry 4xx), staleTime: 30s
├── lib/
│   ├── api-client.ts            # fetch wrapper: base URL, Bearer, X-Client-Mutation-Id, refresh single-flight, parse ApiError
│   ├── socket.ts                # io('/', { path: '/socket.io', auth: (cb) => cb({ token }) , autoConnect: false })
│   ├── mutation-registry.ts     # pendingMutations: Set<string>, TTL 30s
│   ├── query-keys.ts            # factory query key (bảng dưới)
│   └── format.ts                # ngày giờ, kích thước file
├── features/
│   ├── auth/                    # LoginPage, RegisterPage, OAuthCallbackPage, AuthProvider, useAuth, RequireAuth
│   ├── workspaces/              # WorkspaceListPage, WorkspaceBoardsPage, WorkspaceSettingsPage, MembersPanel, InvitationsPanel
│   ├── invitations/             # InviteAcceptPage (/invite/:token), MyInvitationsPage (/invitations)
│   ├── boards/                  # BoardPage, BoardHeader, BoardFilters, ListColumn, AddListForm, dnd/ (DndBoard, sensors, computeAfterId)
│   ├── cards/                   # CardItem, AddCardForm, CardModal, CardDescription, DueDatePicker, AssigneePicker, LabelPicker
│   ├── comments/                # CommentList, CommentForm
│   ├── attachments/             # AttachmentList, AttachmentDropzone
│   ├── notifications/           # NotificationBell, NotificationList, useNotificationsRealtime
│   ├── search/                  # WorkspaceSearchPage, useBoardFilter (lọc client-side)
│   ├── activities/              # (Điểm cộng) BoardActivityPanel, CardActivityTab
│   └── realtime/                # useBoardRealtime, ConnectionIndicator, apply-board-event.ts (hàm thuần, dễ test)
├── i18n/
│   ├── I18nProvider.tsx         # context locale, useT(), useFormat() (Intl.DateTimeFormat / RelativeTimeFormat / NumberFormat)
│   ├── locales/vi.ts            # nguồn khoá: `export const vi = { ... } as const`
│   ├── locales/en.ts            # `export const en: Messages = { ... }` — thiếu/thừa khoá là lỗi TypeScript
│   └── error-messages.ts        # map ErrorCode / zod issue code → khoá dịch
├── components/ui/               # Button, Input, Modal, Dropdown, Avatar, Badge, Spinner, ConfirmDialog, EmptyState
└── styles/index.css             # Tailwind
```

**Routes:**

| Path | Trang | Bảo vệ |
|---|---|---|
| `/login`, `/register` | LoginPage, RegisterPage | Chỉ Guest (đã đăng nhập → `/w`) |
| `/auth/callback` | OAuthCallbackPage (gọi refresh, đọc `?error=`) | — |
| `/` | Redirect `/w` | — |
| `/w` | WorkspaceListPage (+ lời mời đang chờ) | RequireAuth |
| `/w/:workspaceId` | WorkspaceBoardsPage | RequireAuth |
| `/w/:workspaceId/settings` | WorkspaceSettingsPage (thông tin, thành viên, lời mời) | RequireAuth |
| `/w/:workspaceId/search` | WorkspaceSearchPage | RequireAuth |
| `/b/:boardId` | BoardPage | RequireAuth |
| `/b/:boardId/c/:cardId` | BoardPage + CardModal (nested route) | RequireAuth |
| `/invite/:token` | InviteAcceptPage | RequireAuth (redirect login với `next`) |
| `/invitations` | MyInvitationsPage | RequireAuth |
| `*` | NotFoundPage (cũng dùng khi API trả 404) | — |

**Query keys** (`lib/query-keys.ts`):

| Key | Dữ liệu | Cập nhật real-time |
|---|---|---|
| `['me']` | `UserDto` | — |
| `['workspaces']` | `WorkspaceDto[]` | invalidate khi `workspace:membership_changed`/`workspace:access_revoked` |
| `['workspace', workspaceId]` | `WorkspaceDto` | như trên |
| `['workspace', workspaceId, 'members']` | `MemberDto[]` | invalidate khi `workspace:membership_changed` |
| `['workspace', workspaceId, 'invitations']` | `InvitationDto[]` | — |
| `['workspace', workspaceId, 'boards']` | `BoardDto[]` | — (refetch on focus) |
| `['board', boardId]` | `BoardDetailDto` | mọi event room `board:{id}` |
| `['card', cardId]` | `CardDetailDto` | `card:*`, `attachment:*` |
| `['card', cardId, 'comments']` | `InfiniteData<Paginated<CommentDto>>` | `comment:*` |
| `['invitations', 'mine']` | `MyInvitationDto[]` | invalidate khi `notification:created` type `WORKSPACE_INVITED` |
| `['notifications', { unreadOnly }]` | `InfiniteData<Paginated<NotificationDto>>` | `notification:created` (prepend) |
| `['notifications', 'unread-count']` | `{ count }` | `notification:created` (+1) |
| `['app-config']` | `AppConfigDto` | — (staleTime: Infinity) |
| `['board', boardId, 'activities']` | `InfiniteData<Paginated<ActivityDto>>` | `activity:created` (prepend) |
| `['card', cardId, 'activities']` | `InfiniteData<Paginated<ActivityDto>>` | `activity:created` có `cardId` khớp (prepend) |
| `['search', workspaceId, params]` | `InfiniteData<Paginated<SearchCardResultDto>>` | — |

**Quy tắc state:**
- Server state chỉ nằm trong TanStack Query. Không dùng thư viện state global khác; state UI cục bộ dùng `useState`/context.
- Access token nằm trong `AuthProvider` (biến trong bộ nhớ + ref cho `api-client`), không lưu `localStorage`/`sessionStorage`.
- Mọi mutation dùng mẫu `onMutate` (snapshot + optimistic) → `onError` (rollback + toast) → `onSuccess` (ghi giá trị server) → **không** `invalidateQueries` board sau mỗi mutation thành công (tránh nháy); chỉ invalidate khi lỗi 409 hoặc reconnect.
- Mọi form dùng `react-hook-form` + `zodFormResolver(<schema từ @taskflow/shared>)` từ `lib/form.ts` (không thêm `@hookform/resolvers`; resolver lưu khoá dịch để đổi ngôn ngữ không mất lỗi).
- Mọi chuỗi hiển thị đi qua `t('key')`; ESLint `react/jsx-no-literals` chặn chuỗi cứng trong JSX. Khoá dịch đặt theo feature: `board.addList`, `card.dueSoon`, `errors.FORBIDDEN`, …
- Cờ tính năng (Google, đính kèm, demo) đọc từ `GET /config` khi app khởi động, **không** dùng biến `VITE_*` (để image web build một lần, chạy mọi môi trường).
- Sắp xếp list/card ở client: `(a, b) => a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : 1`.

---

### 6.5. Hệ thống giao diện (v1.1)

- **Token màu** ở `apps/web/src/styles/index.css`: `surface`, `raised`, `sunken`, `ink`, `muted`, `line`, `line-strong`, `brand|danger|success|warning` (+ `-ink`, `-soft`, `-strong`). Component **không** dùng màu thô của Tailwind (`slate-*`, `blue-*`, …) để sáng/tối luôn khớp.
- **Tone**: phần tử có `data-tone="<ListColor|BoardColor|LabelColor>"` đặt màu cho mọi con: `bg-tone` (thanh đầu list, chữ trắng ≥ 19px đậm), `bg-tone-soft` (thẻ), `bg-tone-hover`, `bg-tone-deep` (avatar, chữ trắng nhỏ), `border-tone`.
- **Bố cục**: nền trang trắng, không khung quanh list; đầu list là thanh màu bo 10px, thẻ bo 10px cùng tone nhạt, không viền xám. Nhãn = chấm màu + tên. Màu đỏ chỉ dành cho gấp/trễ hạn/xoá/lỗi. Mỗi vùng tối đa một nút chính.
- **Chữ**: Be Vietnam Pro 400/500/600/700; không viết hoa toàn bộ, không chữ xám nhạt dưới chuẩn AA.
- Tương phản AA ở cả hai chế độ sáng/tối; tiêu điểm bàn phím luôn thấy.

## 7. Mô hình dữ liệu

PostgreSQL 16, Prisma. Kiểu ghi theo PostgreSQL; `timestamptz` = `DateTime @db.Timestamptz(3)`; `uuid` = `String @db.Uuid`. Mọi bảng có `created_at` mặc định `now()`; bảng có `updated_at` dùng `@updatedAt`.

### 7.1. Enums

| Enum | Giá trị |
|---|---|
| `WorkspaceRole` | `OWNER`, `ADMIN`, `MEMBER` |
| `InvitationStatus` | `PENDING`, `ACCEPTED`, `DECLINED`, `REVOKED`, `EXPIRED` |
| `OAuthProvider` | `GOOGLE` |
| `BoardColor` | `BLUE`, `GREEN`, `ORANGE`, `RED`, `PURPLE`, `PINK`, `TEAL`, `GRAY` |
| `ListColor` *(v1.1)* | `BLUE`, `PURPLE`, `ORANGE`, `PINK`, `GREEN`, `TEAL`, `GRAY` (không có đỏ: đỏ nghĩa là gấp/trễ) |
| `LabelColor` | `GREEN`, `YELLOW`, `ORANGE`, `RED`, `PURPLE`, `BLUE`, `SKY`, `GRAY` |
| `NotificationType` | `CARD_ASSIGNED`, `COMMENT_ADDED`, `WORKSPACE_INVITED`, `CARD_DUE_SOON`, `MENTIONED` |
| `ActivityType` *(Điểm cộng)* | `CARD_CREATED`, `CARD_RENAMED`, `CARD_MOVED`, `CARD_DELETED`, `CARD_DUE_CHANGED`, `CARD_COMPLETED`, `CARD_REOPENED`, `CARD_ASSIGNEE_ADDED`, `CARD_ASSIGNEE_REMOVED`, `CARD_LABEL_ADDED`, `CARD_LABEL_REMOVED`, `COMMENT_ADDED`, `ATTACHMENT_ADDED`, `LIST_CREATED`, `LIST_RENAMED`, `LIST_DELETED`, `BOARD_RENAMED` |

### 7.2. Bảng

#### `users`

| Cột | Kiểu | Null | Mặc định | Ghi chú |
|---|---|---|---|---|
| `id` | uuid | — | `uuid()` | PK |
| `email` | varchar(254) | — | | Lưu lowercase, trim |
| `password_hash` | text | ✔ | | `scrypt$<N>$<r>$<p>$<saltB64>$<hashB64>`; `null` = chỉ đăng nhập Google |
| `name` | varchar(50) | — | | |
| `avatar_url` | text | ✔ | | Từ Google |
| `locale` | varchar(5) | — | `'vi'` | `'vi'` \| `'en'` (zod enum `LOCALES` trong `constants.ts`) |
| `email_notifications` | boolean | — | | *(v1.1)* Mặc định `true`; tắt email thông báo (lời mời vẫn gửi) |
| `email_verified_at` | timestamptz | ✔ | | Set khi đăng nhập Google với email đã xác minh |
| `created_at`, `updated_at` | timestamptz | — | `now()` | |

Index: `UNIQUE(email)`.

#### `oauth_accounts`

| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `id` | uuid | — | PK |
| `user_id` | uuid | — | FK → `users.id`, **onDelete: Cascade** |
| `provider` | `OAuthProvider` | — | |
| `provider_account_id` | varchar(255) | — | Google `sub` |
| `created_at` | timestamptz | — | |

Index: `UNIQUE(provider, provider_account_id)`, `UNIQUE(user_id, provider)`.

#### `refresh_tokens`

| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `id` | uuid | — | PK |
| `user_id` | uuid | — | FK → `users.id`, **Cascade** |
| `family_id` | uuid | — | Một lần đăng nhập = một family |
| `token_hash` | char(64) | — | sha256 hex của token |
| `expires_at` | timestamptz | — | |
| `revoked_at` | timestamptz | ✔ | |
| `replaced_by_id` | uuid | ✔ | FK → `refresh_tokens.id`, **SetNull** |
| `user_agent` | varchar(255) | ✔ | |
| `ip` | varchar(45) | ✔ | |
| `created_at` | timestamptz | — | |

Index: `UNIQUE(token_hash)`, `INDEX(user_id)`, `INDEX(family_id)`, `INDEX(expires_at)`.

#### `workspaces`

| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `id` | uuid | — | PK |
| `name` | varchar(60) | — | |
| `description` | varchar(500) | ✔ | |
| `created_at`, `updated_at` | timestamptz | — | |

#### `workspace_members`

| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `id` | uuid | — | PK |
| `workspace_id` | uuid | — | FK → `workspaces.id`, **Cascade** |
| `user_id` | uuid | — | FK → `users.id`, **Cascade** |
| `role` | `WorkspaceRole` | — | |
| `joined_at` | timestamptz | — | `now()` |

Index: `UNIQUE(workspace_id, user_id)`, `INDEX(user_id)`, **partial unique** `UNIQUE(workspace_id) WHERE role = 'OWNER'` (SQL sửa tay — đảm bảo đúng 1 owner). Khi chuyển quyền: hạ owner cũ xuống `ADMIN` **trước**, rồi nâng người mới lên `OWNER`, trong cùng transaction.

#### `workspace_invitations`

| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `id` | uuid | — | PK |
| `workspace_id` | uuid | — | FK → `workspaces.id`, **Cascade** |
| `email` | varchar(254) | — | lowercase |
| `role` | `WorkspaceRole` | — | Chỉ `ADMIN`/`MEMBER` (zod chặn `OWNER`) |
| `token_hash` | char(64) | — | sha256 hex |
| `status` | `InvitationStatus` | — | `PENDING` |
| `invited_by_id` | uuid | ✔ | FK → `users.id`, **SetNull** |
| `expires_at` | timestamptz | — | `created_at + 7 ngày` |
| `responded_at` | timestamptz | ✔ | Thời điểm accept/decline/revoke |
| `created_at` | timestamptz | — | |

Index: `UNIQUE(token_hash)`, `INDEX(workspace_id, status)`, `INDEX(email, status)`, **partial unique** `UNIQUE(workspace_id, email) WHERE status = 'PENDING'` (SQL sửa tay). Hết hạn xử lý lười: khi đọc/tạo, bản ghi `PENDING` có `expires_at < now()` được cập nhật thành `EXPIRED` trước.

#### `boards`

| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `id` | uuid | — | PK |
| `workspace_id` | uuid | — | FK → `workspaces.id`, **Cascade** |
| `title` | varchar(80) | — | |
| `color` | `BoardColor` | — | `BLUE` |
| `created_by_id` | uuid | ✔ | FK → `users.id`, **SetNull** |
| `created_at`, `updated_at` | timestamptz | — | |

Index: `INDEX(workspace_id, created_at)`.

#### `lists`

| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `id` | uuid | — | PK (client có thể cung cấp) |
| `board_id` | uuid | — | FK → `boards.id`, **Cascade** |
| `title` | varchar(60) | — | |
| `color` | `ListColor` | — | Mặc định theo vòng màu (US-LIST-02); list cũ được migration gán lần lượt |
| `position` | text `COLLATE "C"` | — | Fractional key |
| `created_at`, `updated_at` | timestamptz | — | |

Index: `INDEX(board_id, position)`.

#### `cards`

| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `id` | uuid | — | PK (client có thể cung cấp) |
| `board_id` | uuid | — | FK → `boards.id`, **Cascade**. Denormalized (ADR-13); luôn bằng `lists.board_id` của `list_id` |
| `list_id` | uuid | — | FK → `lists.id`, **Cascade** |
| `title` | varchar(200) | — | |
| `description` | text | ✔ | ≤ 10 000 ký tự (zod) |
| `position` | text `COLLATE "C"` | — | Fractional key trong list |
| `due_at` | timestamptz | ✔ | |
| `completed_at` | timestamptz | ✔ | |
| `due_reminder_sent_at` | timestamptz | ✔ | Reset `null` khi `due_at` đổi |
| `created_by_id` | uuid | ✔ | FK → `users.id`, **SetNull** |
| `created_at`, `updated_at` | timestamptz | — | |

Index: `INDEX(list_id, position)`, `INDEX(board_id, updated_at)` (board load + search), `INDEX(due_at)` (scheduler). Điểm cộng: GIN `pg_trgm` trên `title`, `description`.

#### `card_assignees`

| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `card_id` | uuid | — | FK → `cards.id`, **Cascade** |
| `user_id` | uuid | — | FK → `users.id`, **Cascade** |
| `assigned_by_id` | uuid | ✔ | FK → `users.id`, **SetNull** |
| `assigned_at` | timestamptz | — | `now()` |

Khoá: `PK(card_id, user_id)`. Index: `INDEX(user_id)`. Khi xoá thành viên khỏi workspace: service xoá các dòng của user đó thuộc card trong workspace (cùng transaction).

#### `labels`

| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `id` | uuid | — | PK |
| `board_id` | uuid | — | FK → `boards.id`, **Cascade** |
| `name` | varchar(30) | — | `''` (cho phép label chỉ có màu) |
| `color` | `LabelColor` | — | |
| `created_at`, `updated_at` | timestamptz | — | |

Index: `INDEX(board_id)`.

#### `card_labels`

| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `card_id` | uuid | — | FK → `cards.id`, **Cascade** |
| `label_id` | uuid | — | FK → `labels.id`, **Cascade** |

Khoá: `PK(card_id, label_id)`. Index: `INDEX(label_id)`.

#### `comments`

| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `id` | uuid | — | PK (client có thể cung cấp) |
| `card_id` | uuid | — | FK → `cards.id`, **Cascade** |
| `author_id` | uuid | — | FK → `users.id`, **Cascade** |
| `body` | text | — | 1–5 000 ký tự (zod) |
| `created_at`, `updated_at` | timestamptz | — | |

Index: `INDEX(card_id, created_at DESC, id DESC)`.

#### `attachments`

| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `id` | uuid | — | PK |
| `card_id` | uuid | — | FK → `cards.id`, **Cascade** |
| `uploaded_by_id` | uuid | ✔ | FK → `users.id`, **SetNull** |
| `public_id` | varchar(255) | — | Cloudinary public_id |
| `resource_type` | varchar(10) | — | `image` \| `video` \| `raw` |
| `url` | text | — | `secure_url` |
| `file_name` | varchar(255) | — | Tên gốc (đã làm sạch) |
| `mime_type` | varchar(100) | — | |
| `size_bytes` | integer | — | |
| `created_at` | timestamptz | — | |

Index: `UNIQUE(public_id)`, `INDEX(card_id, created_at)`.

#### `notifications`

| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `id` | uuid | — | PK |
| `user_id` | uuid | — | Người nhận. FK → `users.id`, **Cascade** |
| `type` | `NotificationType` | — | |
| `actor_id` | uuid | ✔ | FK → `users.id`, **SetNull** |
| `workspace_id` | uuid | ✔ | FK → `workspaces.id`, **Cascade** |
| `board_id` | uuid | ✔ | FK → `boards.id`, **SetNull** |
| `card_id` | uuid | ✔ | FK → `cards.id`, **SetNull** |
| `data` | jsonb | — | Snapshot hiển thị (mục 5.7) |
| `read_at` | timestamptz | ✔ | |
| `created_at` | timestamptz | — | |

Index: `INDEX(user_id, created_at DESC, id DESC)`, `INDEX(user_id, read_at)`.

#### `activities` *(Điểm cộng — tạo bằng migration riêng ở Giai đoạn 3)*

| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `id` | uuid | — | PK |
| `workspace_id` | uuid | — | FK → `workspaces.id`, **Cascade** |
| `board_id` | uuid | — | FK → `boards.id`, **Cascade** |
| `card_id` | uuid | ✔ | FK → `cards.id`, **SetNull** (giữ lịch sử board khi card bị xoá) |
| `actor_id` | uuid | ✔ | FK → `users.id`, **SetNull** |
| `type` | `ActivityType` | — | |
| `data` | jsonb | — | Snapshot: `cardTitle`, `fromListTitle`, `toListTitle`, `from`, `to`, `assigneeName`, `labelName`, `labelColor`, `fileName`, `listTitle`… tuỳ `type` |
| `created_at` | timestamptz | — | |

Index: `INDEX(board_id, created_at DESC, id DESC)`, `INDEX(card_id, created_at DESC, id DESC)`.

#### `checklist_items` *(v1.1)*

| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `id` | uuid | — | PK (client có thể cung cấp) |
| `card_id` | uuid | — | FK → `cards.id`, **Cascade** |
| `title` | varchar(200) | — | |
| `done` | boolean | — | Mặc định `false` |
| `position` | text `COLLATE "C"` | — | Fractional key |
| `created_at`, `updated_at` | timestamptz | — | |

Index: `INDEX(card_id, position)`.

#### `comment_mentions` *(v1.1)*

`comment_id` uuid FK → `comments.id` **Cascade**, `user_id` uuid FK → `users.id` **Cascade**; PK `(comment_id, user_id)`, `INDEX(user_id)`.

### 7.3. ERD

```mermaid
erDiagram
    users ||--o{ oauth_accounts : "has"
    users ||--o{ refresh_tokens : "has"
    users ||--o{ workspace_members : "joins"
    workspaces ||--o{ workspace_members : "has"
    workspaces ||--o{ workspace_invitations : "has"
    users |o--o{ workspace_invitations : "invites"
    workspaces ||--o{ boards : "contains"
    users |o--o{ boards : "creates"
    boards ||--o{ lists : "contains"
    boards ||--o{ labels : "defines"
    boards ||--o{ cards : "owns (denormalized)"
    lists ||--o{ cards : "contains"
    users |o--o{ cards : "creates"
    cards ||--o{ card_assignees : "has"
    users ||--o{ card_assignees : "assigned"
    cards ||--o{ card_labels : "has"
    labels ||--o{ card_labels : "tags"
    cards ||--o{ comments : "has"
    users ||--o{ comments : "writes"
    cards ||--o{ attachments : "has"
    users |o--o{ attachments : "uploads"
    users ||--o{ notifications : "receives"
    boards ||--o{ activities : "logs (Điểm cộng)"
    cards |o--o{ activities : "about"
    users |o--o{ activities : "acts"
    workspaces |o--o{ notifications : "scopes"

    users {
        uuid id PK
        string email UK
        string password_hash "nullable"
        string name
        string avatar_url "nullable"
        datetime email_verified_at "nullable"
        string locale
    }
    oauth_accounts {
        uuid id PK
        uuid user_id FK
        enum provider
        string provider_account_id
    }
    refresh_tokens {
        uuid id PK
        uuid user_id FK
        uuid family_id
        string token_hash UK
        datetime expires_at
        datetime revoked_at "nullable"
        uuid replaced_by_id FK "nullable"
    }
    workspaces {
        uuid id PK
        string name
        string description "nullable"
    }
    workspace_members {
        uuid id PK
        uuid workspace_id FK
        uuid user_id FK
        enum role
    }
    workspace_invitations {
        uuid id PK
        uuid workspace_id FK
        string email
        enum role
        string token_hash UK
        enum status
        uuid invited_by_id FK "nullable"
        datetime expires_at
    }
    boards {
        uuid id PK
        uuid workspace_id FK
        string title
        enum color
        uuid created_by_id FK "nullable"
    }
    lists {
        uuid id PK
        uuid board_id FK
        string title
        string position "COLLATE C"
    }
    cards {
        uuid id PK
        uuid board_id FK
        uuid list_id FK
        string title
        text description "nullable"
        string position "COLLATE C"
        datetime due_at "nullable"
        datetime completed_at "nullable"
        datetime due_reminder_sent_at "nullable"
        uuid created_by_id FK "nullable"
    }
    card_assignees {
        uuid card_id PK
        uuid user_id PK
        uuid assigned_by_id FK "nullable"
    }
    labels {
        uuid id PK
        uuid board_id FK
        string name
        enum color
    }
    card_labels {
        uuid card_id PK
        uuid label_id PK
    }
    comments {
        uuid id PK
        uuid card_id FK
        uuid author_id FK
        text body
    }
    attachments {
        uuid id PK
        uuid card_id FK
        uuid uploaded_by_id FK "nullable"
        string public_id UK
        string url
        int size_bytes
    }
    notifications {
        uuid id PK
        uuid user_id FK
        enum type
        uuid actor_id FK "nullable"
        uuid workspace_id FK "nullable"
        uuid board_id FK "nullable"
        uuid card_id FK "nullable"
        json data
        datetime read_at "nullable"
    }
    activities {
        uuid id PK
        uuid workspace_id FK
        uuid board_id FK
        uuid card_id FK "nullable"
        uuid actor_id FK "nullable"
        enum type
        json data
    }
```

### 7.4. SQL sửa tay trong migration

Prisma không biểu diễn được các ràng buộc sau trong `schema.prisma`; chúng được thêm bằng SQL trong migration đầu tiên (`prisma migrate dev --create-only` rồi sửa file). Giai đoạn 0 phải xác minh `prisma migrate dev` lần sau **không** sinh migration xoá chúng; nếu có, giữ lại bằng tay và ghi chú trong README.

```sql
ALTER TABLE "lists" ALTER COLUMN "position" TYPE TEXT COLLATE "C";
ALTER TABLE "cards" ALTER COLUMN "position" TYPE TEXT COLLATE "C";
-- v1.1: "checklist_items"."position" tạo sẵn với COLLATE "C" trong migration 20261222000000_v1_1
CREATE UNIQUE INDEX "workspace_members_one_owner" ON "workspace_members" ("workspace_id") WHERE "role" = 'OWNER';
CREATE UNIQUE INDEX "workspace_invitations_one_pending" ON "workspace_invitations" ("workspace_id", "email") WHERE "status" = 'PENDING';
-- Điểm cộng (Giai đoạn 3):
-- CREATE EXTENSION IF NOT EXISTS pg_trgm;
-- CREATE INDEX "cards_title_trgm" ON "cards" USING GIN ("title" gin_trgm_ops);
```

### 7.5. Tóm tắt hành vi xoá

| Xoá | Kéo theo (DB cascade) | Việc làm sau commit |
|---|---|---|
| Workspace | members, invitations, boards → lists → cards → assignees/labels/comments/attachments, notifications có `workspace_id` | Xoá file Cloudinary; `workspace:access_revoked` tới mọi thành viên cũ |
| Board | lists, labels, cards và con của card, activities | Xoá file; `board:deleted` tới room |
| List | cards và con của card | Xoá file; `list:deleted` |
| Card | assignees, card_labels, comments, attachments; `notifications.card_id` và `activities.card_id` → NULL | Xoá file; `card:deleted`; activity `CARD_DELETED` |
| Label | card_labels | `label:deleted` |
| Thành viên khỏi workspace | (service) card_assignees của user trong workspace | `workspace:access_revoked`, socket leave room |

---

## 8. REST API

### 8.1. Quy ước

- Base URL: `/api/v1`. Swagger UI: `/api/docs` (bật khi `SWAGGER_ENABLED=true`), JSON: `/api/docs-json`.
- Xác thực: `Authorization: Bearer <accessToken>` cho mọi endpoint trừ endpoint đánh dấu **Public**.
- Request body/query validate bằng zod schema trong `@taskflow/shared` (cột **Schema**); lỗi → `400 VALIDATION_ERROR`.
- Response thành công trả **trực tiếp** DTO (không bọc `{ data }`). `POST` tạo mới → `201`; `PATCH` → `200` + entity; `DELETE` và các thao tác liên kết (`PUT/DELETE` assignee/label) → `204`.
- Phân trang cursor: query `cursor` (chuỗi opaque) + `limit` (mặc định 20, tối đa 50); response `Paginated<T> = { items: T[]; nextCursor: string | null }`. Cursor = base64url của `"<createdAt ISO>|<id>"` (hoặc `updatedAt` với search).
- Lỗi chung áp dụng cho mọi endpoint cần đăng nhập (không lặp lại trong bảng): `401 UNAUTHORIZED`, `400 VALIDATION_ERROR`, `404 NOT_FOUND` (không tồn tại hoặc không phải thành viên), `429 RATE_LIMITED`, `500 INTERNAL_ERROR`.
- Cột **Quyền** dùng action key ở mục 3.2; "User" = chỉ cần đăng nhập.

### 8.2. DTO dùng chung (`packages/shared/src/dto`)

```ts
type Role = 'OWNER' | 'ADMIN' | 'MEMBER';
type ISODate = string;

type Locale = 'vi' | 'en';
interface UserDto { id: string; email: string; name: string; avatarUrl: string | null; locale: Locale; hasPassword: boolean; googleLinked: boolean; emailNotifications: boolean; createdAt: ISODate }
interface UserSummary { id: string; name: string; avatarUrl: string | null }
interface AuthResponse { accessToken: string; user: UserDto }

interface WorkspaceDto { id: string; name: string; description: string | null; myRole: Role; memberCount: number; createdAt: ISODate; updatedAt: ISODate }
interface MemberDto { user: UserSummary & { email: string }; role: Role; joinedAt: ISODate }
interface InvitationDto { id: string; workspaceId: string; email: string; role: 'ADMIN' | 'MEMBER'; status: InvitationStatus; expiresAt: ISODate; createdAt: ISODate; invitedBy: UserSummary | null }
interface MyInvitationDto extends InvitationDto { workspace: { id: string; name: string } }
interface InvitationPreviewDto { id: string; workspace: { id: string; name: string }; invitedBy: UserSummary | null; emailMasked: string; emailMatches: boolean; role: 'ADMIN' | 'MEMBER'; status: InvitationStatus; expiresAt: ISODate }

interface BoardDto { id: string; workspaceId: string; title: string; color: BoardColor; createdById: string | null; createdAt: ISODate; updatedAt: ISODate }
interface BoardMemberDto { userId: string; name: string; avatarUrl: string | null; role: Role }
interface BoardDetailDto { board: BoardDto; myRole: Role; lists: ListDto[]; cards: CardSummaryDto[]; labels: LabelDto[]; members: BoardMemberDto[] }
interface ListDto { id: string; boardId: string; title: string; color: ListColor; position: string; createdAt: ISODate; updatedAt: ISODate }

interface CardSummaryDto {
  id: string; boardId: string; listId: string; title: string; position: string;
  dueAt: ISODate | null; completedAt: ISODate | null;
  assigneeIds: string[]; labelIds: string[];
  commentCount: number; attachmentCount: number; checklistTotal: number; checklistDone: number; hasDescription: boolean;
  createdById: string | null; createdAt: ISODate; updatedAt: ISODate;
}
interface CardDetailDto extends CardSummaryDto { description: string | null; attachments: AttachmentDto[]; checklist: ChecklistItemDto[] }
interface ChecklistItemDto { id: string; cardId: string; title: string; done: boolean; position: string; createdAt: ISODate; updatedAt: ISODate }
interface LabelDto { id: string; boardId: string; name: string; color: LabelColor }
interface CommentDto { id: string; cardId: string; author: UserSummary; body: string; mentions: UserSummary[]; createdAt: ISODate; updatedAt: ISODate }
interface AttachmentDto { id: string; cardId: string; fileName: string; mimeType: string; sizeBytes: number; url: string; thumbnailUrl: string | null; resourceType: 'image' | 'video' | 'raw'; uploadedBy: UserSummary | null; createdAt: ISODate }
interface NotificationDto { id: string; type: NotificationType; actor: UserSummary | null; workspaceId: string | null; boardId: string | null; cardId: string | null; data: Record<string, unknown>; readAt: ISODate | null; createdAt: ISODate }
interface SearchCardResultDto { card: CardSummaryDto; board: { id: string; title: string }; list: { id: string; title: string } }
interface ActivityDto { id: string; type: ActivityType; actor: UserSummary | null; boardId: string; cardId: string | null; data: Record<string, unknown>; createdAt: ISODate }
interface AppConfigDto { googleOAuthEnabled: boolean; attachmentsEnabled: boolean; demoMode: boolean; mailEnabled: boolean; uploadMaxBytes: number; allowedMimeTypes: string[]; locales: Locale[] }
interface Paginated<T> { items: T[]; nextCursor: string | null }
```

`thumbnailUrl`: với ảnh, URL Cloudinary có transformation `c_fill,w_320,h_180`; khác ảnh là `null`.

### 8.3. Auth & Users

| Method | Path | Quyền | Schema / Request | Response | Lỗi riêng |
|---|---|---|---|---|---|
| POST | `/auth/register` | Public, rate limit 5/phút/IP | `registerSchema` `{ name, email, password, locale? }` | `201 AuthResponse` + cookie | `409 EMAIL_TAKEN`, `403 FORBIDDEN` (Origin) |
| POST | `/auth/demo-login` | Public, chỉ khi `DEMO_MODE=true`, 20/phút/IP | — | `200 AuthResponse` + cookie (user `DEMO_USER_EMAIL`) | `404 NOT_FOUND` (khi tắt demo hoặc chưa seed), `403 FORBIDDEN` (Origin) |
| POST | `/auth/login` | Public, 10/phút/IP | `loginSchema` `{ email, password }` | `200 AuthResponse` + cookie | `401 INVALID_CREDENTIALS`, `403 FORBIDDEN` (Origin) |
| POST | `/auth/refresh` | Public (cookie `tf_refresh`), 30/phút/IP | — | `200 AuthResponse` + cookie mới | `401 REFRESH_TOKEN_INVALID`, `401 REFRESH_TOKEN_ROTATED`, `401 REFRESH_TOKEN_REUSED`, `403 FORBIDDEN` (Origin thiếu/không thuộc `CORS_ORIGINS`) |
| POST | `/auth/logout` | Public (cookie) | — | `204` + xoá cookie | `403 FORBIDDEN` (Origin thiếu/không thuộc `CORS_ORIGINS`); còn lại idempotent |
| GET | `/auth/google` | Public | — | `302` → Google; `302` → `${WEB_URL}/login?error=OAUTH_DISABLED` khi chưa cấu hình Google | — |
| GET | `/auth/google/callback` | Public | `code`, `state` (query) | `302` → `${WEB_URL}/auth/callback` hoặc `${WEB_URL}/login?error=OAUTH_FAILED\|OAUTH_EMAIL_UNVERIFIED\|OAUTH_DISABLED` | (qua redirect) |
| GET | `/users/me` | User | — | `200 UserDto` | — |
| PATCH | `/users/me` | User | `updateMeSchema` `{ name?, locale?, emailNotifications? }` | `200 UserDto` | — |

### 8.4. Workspaces, Members, Invitations

| Method | Path | Quyền | Schema / Request | Response | Lỗi riêng |
|---|---|---|---|---|---|
| GET | `/workspaces` | User | — | `200 WorkspaceDto[]` | — |
| POST | `/workspaces` | User | `createWorkspaceSchema` `{ name, description? }` | `201 WorkspaceDto` | — |
| GET | `/workspaces/:workspaceId` | `workspace:read` | — | `200 WorkspaceDto` | — |
| PATCH | `/workspaces/:workspaceId` | `workspace:update` | `updateWorkspaceSchema` `{ name?, description? }` | `200 WorkspaceDto` | `403 FORBIDDEN` |
| DELETE | `/workspaces/:workspaceId` | `workspace:delete` | — | `204` | `403 FORBIDDEN` |
| POST | `/workspaces/:workspaceId/transfer-ownership` | `workspace:transfer` (V1) | `transferOwnershipSchema` `{ userId }` | `200 MemberDto[]` | `403`, `422 TARGET_NOT_MEMBER` |
| GET | `/workspaces/:workspaceId/members` | `workspace:read` | — | `200 MemberDto[]` (OWNER → ADMIN → MEMBER, rồi theo tên) | — |
| PATCH | `/workspaces/:workspaceId/members/:userId` | `member:change_role` | `updateMemberRoleSchema` `{ role: 'ADMIN' \| 'MEMBER' }` | `200 MemberDto` | `403 FORBIDDEN`, `403 CANNOT_MODIFY_OWNER`, `404` nếu user không phải thành viên |
| DELETE | `/workspaces/:workspaceId/members/:userId` | `member:remove_member` / `member:remove_admin` / `member:leave` (nếu `userId` là chính mình) | — | `204` | `403 FORBIDDEN`, `403 CANNOT_MODIFY_OWNER`, `409 OWNER_CANNOT_LEAVE` |
| POST | `/workspaces/:workspaceId/invitations` | `invitation:create_member` / `invitation:create_admin` | `createInvitationSchema` `{ email, role: 'ADMIN' \| 'MEMBER' }` | `201 { invitation: InvitationDto, inviteUrl: string }` | `403`, `409 ALREADY_MEMBER`, `409 INVITATION_PENDING_EXISTS` |
| GET | `/workspaces/:workspaceId/invitations` | `invitation:manage` | — | `200 InvitationDto[]` (chỉ `PENDING`) | `403` |
| DELETE | `/workspaces/:workspaceId/invitations/:invitationId` | `invitation:manage` | — | `204` (status → `REVOKED`) | `403`, `409 INVITATION_INVALID_STATE` |
| GET | `/invitations` | User | — | `200 MyInvitationDto[]` (`PENDING`, email = email của tôi) | — |
| GET | `/invitations/by-token/:token` | User | — | `200 InvitationPreviewDto` | `404 NOT_FOUND` (token sai) |
| POST | `/invitations/:invitationId/accept` | User có email trùng | — | `200 WorkspaceDto` | `403 INVITATION_EMAIL_MISMATCH`, `409 INVITATION_INVALID_STATE`, `409 ALREADY_MEMBER` |
| POST | `/invitations/:invitationId/decline` | User có email trùng | — | `204` | `403 INVITATION_EMAIL_MISMATCH`, `409 INVITATION_INVALID_STATE` |

### 8.5. Boards, Lists

| Method | Path | Quyền | Schema / Request | Response | Lỗi riêng |
|---|---|---|---|---|---|
| GET | `/workspaces/:workspaceId/boards` | `workspace:read` | — | `200 BoardDto[]` (mới nhất trước) | — |
| POST | `/workspaces/:workspaceId/boards` | `board:create` | `createBoardSchema` `{ title, color? }` | `201 BoardDto` | — |
| GET | `/boards/:boardId` | `board:read` | — | `200 BoardDetailDto` (lists, cards đã sắp xếp) | — |
| PATCH | `/boards/:boardId` | `board:update` (🟡 creator với MEMBER) | `updateBoardSchema` `{ title?, color? }` | `200 BoardDto` | `403` |
| DELETE | `/boards/:boardId` | `board:delete` | — | `204` | `403` |
| POST | `/boards/:boardId/lists` | `list:write` | `createListSchema` `{ id?: uuid, title, color? }` (luôn thêm cuối) | `201 ListDto` | `409 ID_ALREADY_EXISTS` |
| PATCH | `/lists/:listId` | `list:write` | `updateListSchema` `{ title?, color? }` | `200 ListDto` | — |
| POST | `/lists/:listId/move` | `list:write` | `moveListSchema` `{ afterListId: uuid \| null }` | `200 ListDto` | `409 POSITION_CONFLICT` (afterList không thuộc board / không tồn tại) |
| DELETE | `/lists/:listId` | `list:delete` | — | `204` | `403` |

### 8.6. Cards, Assignees, Card labels, Labels

| Method | Path | Quyền | Schema / Request | Response | Lỗi riêng |
|---|---|---|---|---|---|
| POST | `/lists/:listId/cards` | `card:write` | `createCardSchema` `{ id?: uuid, title }` (luôn thêm cuối) | `201 CardSummaryDto` | `409 ID_ALREADY_EXISTS` |
| GET | `/cards/:cardId` | `board:read` | — | `200 CardDetailDto` | — |
| PATCH | `/cards/:cardId` | `card:write` | `updateCardSchema` `{ title?, description?: string \| null, dueAt?: ISO \| null, completed?: boolean }` | `200 CardDetailDto` | — |
| POST | `/cards/:cardId/move` | `card:write` | `moveCardSchema` `{ listId: uuid, afterCardId: uuid \| null }` | `200 CardSummaryDto` | `409 POSITION_CONFLICT`, `422 LIST_BOARD_MISMATCH` |
| DELETE | `/cards/:cardId` | `card:delete` (🟡 creator với MEMBER) | — | `204` | `403` |
| PUT | `/cards/:cardId/assignees/:userId` | `card:write` | — | `204` (idempotent) | `422 ASSIGNEE_NOT_MEMBER` |
| DELETE | `/cards/:cardId/assignees/:userId` | `card:write` | — | `204` (idempotent) | — |
| PUT | `/cards/:cardId/labels/:labelId` | `card:write` | — | `204` (idempotent) | `422 LABEL_BOARD_MISMATCH` |
| DELETE | `/cards/:cardId/labels/:labelId` | `card:write` | — | `204` (idempotent) | — |
| POST | `/cards/:cardId/checklist` | `card:write` | `createChecklistItemSchema` `{ id?: uuid, title }` (luôn thêm cuối) | `201 ChecklistItemDto` | `409 CHECKLIST_FULL`, `409 ID_ALREADY_EXISTS` |
| PATCH | `/checklist-items/:itemId` | `card:write` | `updateChecklistItemSchema` `{ title?, done? }` | `200 ChecklistItemDto` | — |
| POST | `/checklist-items/:itemId/move` | `card:write` | `moveChecklistItemSchema` `{ afterItemId: uuid \| null }` | `200 ChecklistItemDto` | `409 POSITION_CONFLICT` |
| DELETE | `/checklist-items/:itemId` | `card:write` | — | `204` | — |
| POST | `/boards/:boardId/labels` | `label:write` | `createLabelSchema` `{ name, color }` | `201 LabelDto` | — |
| PATCH | `/labels/:labelId` | `label:write` | `updateLabelSchema` `{ name?, color? }` | `200 LabelDto` | — |
| DELETE | `/labels/:labelId` | `label:delete` | — | `204` | `403` |

Ghi chú `PATCH /cards/:cardId`: `completed: true` set `completedAt = now()` (nếu đang `null`), `false` set `null`. Đổi `dueAt` reset `dueReminderSentAt = null`.

### 8.7. Comments, Attachments

| Method | Path | Quyền | Schema / Request | Response | Lỗi riêng |
|---|---|---|---|---|---|
| GET | `/cards/:cardId/comments` | `board:read` | `paginationQuerySchema` `?cursor&limit` | `200 Paginated<CommentDto>` (mới nhất trước) | — |
| POST | `/cards/:cardId/comments` | `comment:write` | `createCommentSchema` `{ id?: uuid, body, mentionedUserIds? }` | `201 CommentDto` | `409 ID_ALREADY_EXISTS`, `422 TARGET_NOT_MEMBER` |
| PATCH | `/comments/:commentId` | Tác giả | `updateCommentSchema` `{ body, mentionedUserIds? }` (thiếu = giữ nguyên) | `200 CommentDto` | `403`, `422 TARGET_NOT_MEMBER` |
| DELETE | `/comments/:commentId` | `comment:delete` (🟡 tác giả với MEMBER) | — | `204` | `403` |
| POST | `/cards/:cardId/attachments` | `attachment:write` | `multipart/form-data`, field `file` | `201 AttachmentDto` | `503 FEATURE_DISABLED` (chưa cấu hình Cloudinary), `413 FILE_TOO_LARGE`, `415 UNSUPPORTED_FILE_TYPE`, `502 UPLOAD_FAILED` |
| DELETE | `/attachments/:attachmentId` | `attachment:delete` (🟡 người upload với MEMBER) | — | `204` | `403` |

### 8.8. Notifications, Search, Health

| Method | Path | Quyền | Schema / Request | Response | Lỗi riêng |
|---|---|---|---|---|---|
| GET | `/notifications` | User | `notificationsQuerySchema` `?cursor&limit&unreadOnly=true\|false` | `200 Paginated<NotificationDto>` | — |
| GET | `/notifications/unread-count` | User | — | `200 { count: number }` | — |
| PATCH | `/notifications/:notificationId/read` | Người nhận | — | `200 NotificationDto` | `404` |
| POST | `/notifications/read-all` | User | — | `200 { updated: number }` | — |
| GET | `/workspaces/:workspaceId/search/cards` | `workspace:read` | `searchCardsQuerySchema` `?q (2–100)&boardId&assigneeId (uuid \| 'me')&labelId&due=overdue\|next24h\|next7d\|none&completed=true\|false&cursor&limit` | `200 Paginated<SearchCardResultDto>` (theo `updatedAt` giảm dần) | — |
| GET | `/config` | Public | — | `200 AppConfigDto` | — |
| GET | `/health` | Public | — | `200 { status: 'ok', db: 'ok', version: string }` / `503 { status: 'error', db: 'down' }` | — |

Định nghĩa `due` (dùng chung cho search API và lọc client): `overdue` = `dueAt < now` và chưa hoàn thành; `next24h` = `now ≤ dueAt < now + 24h`; `next7d` = `now ≤ dueAt < now + 7d`; `none` = `dueAt IS NULL`.

### 8.9. Activities *(Điểm cộng — Giai đoạn 3)*

| Method | Path | Quyền | Schema / Request | Response | Lỗi riêng |
|---|---|---|---|---|---|
| GET | `/boards/:boardId/activities` | `board:read` | `paginationQuerySchema` `?cursor&limit` | `200 Paginated<ActivityDto>` (mới nhất trước) | — |
| GET | `/cards/:cardId/activities` | `board:read` | `paginationQuerySchema` | `200 Paginated<ActivityDto>` | — |

Không có API ghi: activity chỉ được tạo bởi `ActivitiesModule` từ domain event (sau commit), nên không bao giờ "ghi lịch sử" cho thao tác thất bại.

---

## 9. Socket events

Tên event và payload type nằm trong `packages/shared/src/socket/` (hằng `SOCKET_EVENTS` + type `ServerToClientEvents`, `ClientToServerEvents` dùng làm generic cho `Server`/`Socket` của socket.io ở cả hai phía).

### 9.1. Kết nối

| Mục | Giá trị |
|---|---|
| URL | Cùng origin, `path: '/socket.io'`, namespace mặc định `/` |
| Transport | `websocket` ưu tiên, fallback `polling` (mặc định socket.io) |
| Xác thực | `auth: { token: <accessToken> }` trong handshake; middleware `io.use` verify JWT (`JWT_ACCESS_SECRET`) |
| Lỗi handshake | `connect_error` với `err.message = 'UNAUTHORIZED'`, `err.data = { code: 'AUTH_TOKEN_EXPIRED' \| 'UNAUTHORIZED' }` |
| Sau khi kết nối | Server tự `socket.join('user:' + userId)`; `socket.data.userId = userId` |
| Token hết hạn khi đang kết nối | Không ngắt kết nối (chấp nhận rủi ro, mục 15); quyền vẫn kiểm tra ở `board:join` và khi thành viên bị xoá thì server chủ động `socketsLeave` |
| Đăng xuất | Client gọi `socket.disconnect()` |
| Reconnect | Client: `auth` là hàm đọc token mới nhất; on `connect` (lần 2 trở đi) → join lại các board đang mở + `invalidateQueries` (mục 5.6) |

### 9.2. Client → Server

| Event | Payload | Ack | Xử lý |
|---|---|---|---|
| `board:join` | `{ boardId: string }` | `{ ok: true } \| { ok: false, error: { code: 'NOT_FOUND' \| 'VALIDATION_ERROR' \| 'RATE_LIMITED' \| 'INTERNAL_ERROR' } }` (NOT_FOUND cho mọi lỗi quyền/không tồn tại; RATE_LIMITED/INTERNAL_ERROR là lỗi tạm, client thử lại, không rời board) | `AccessService.forBoard`; hợp lệ → `socket.join('board:' + boardId)` |
| `board:leave` | `{ boardId: string }` | `{ ok: true }` | `socket.leave('board:' + boardId)` |

Client **không** gửi thay đổi dữ liệu qua socket; mọi thay đổi đi qua REST (ADR-10).

### 9.3. Envelope Server → Client

Mọi event server → client có cùng vỏ:

```ts
interface SocketEnvelope<T> {
  eventId: string;                 // = domain event eventId, dùng để chống xử lý trùng
  actorId: string | null;          // ai gây ra (null nếu hệ thống)
  clientMutationId: string | null; // để client gây ra bỏ qua
  boardId: string | null;
  occurredAt: string;              // ISO
  data: T;
}
```

### 9.4. Server → Client

| Event | Room | Ai nhận | `data` | Domain event nguồn |
|---|---|---|---|---|
| `board:updated` | `board:{boardId}` | Mọi socket đang mở board | `{ board: BoardDto }` | `board.updated` |
| `board:deleted` | `board:{boardId}` | như trên | `{ boardId }` | `board.deleted` |
| `list:created` | `board:{boardId}` | như trên | `{ list: ListDto }` | `list.created` |
| `list:updated` | `board:{boardId}` | như trên | `{ list: ListDto }` | `list.updated` |
| `list:moved` | `board:{boardId}` | như trên | `{ list: ListDto }` | `list.moved` |
| `list:deleted` | `board:{boardId}` | như trên | `{ listId }` | `list.deleted` |
| `card:created` | `board:{boardId}` | như trên | `{ card: CardSummaryDto }` | `card.created` |
| `card:updated` | `board:{boardId}` | như trên | `{ card: CardSummaryDto; description?: string \| null }` (có `description` khi mô tả thay đổi) | `card.updated`, `card.assignee_added`, `card.assignee_removed`, `card.label_added`, `card.label_removed` |
| `card:moved` | `board:{boardId}` | như trên | `{ card: CardSummaryDto; fromListId: string }` | `card.moved` |
| `card:deleted` | `board:{boardId}` | như trên | `{ cardId; listId }` | `card.deleted` |
| `checklist:changed` *(v1.1)* | `board:{boardId}` | như trên | `{ cardId; items: ChecklistItemDto[] }` (cả checklist sau thay đổi) | `checklist.changed` |
| `label:created` | `board:{boardId}` | như trên | `{ label: LabelDto }` | `label.created` |
| `label:updated` | `board:{boardId}` | như trên | `{ label: LabelDto }` | `label.updated` |
| `label:deleted` | `board:{boardId}` | như trên | `{ labelId }` (client gỡ khỏi `labelIds` mọi card) | `label.deleted` |
| `comment:created` | `board:{boardId}` | như trên | `{ comment: CommentDto }` (client tăng `commentCount`) | `comment.created` |
| `comment:updated` | `board:{boardId}` | như trên | `{ comment: CommentDto }` | `comment.updated` |
| `comment:deleted` | `board:{boardId}` | như trên | `{ commentId; cardId }` (client giảm `commentCount`) | `comment.deleted` |
| `attachment:created` | `board:{boardId}` | như trên | `{ attachment: AttachmentDto }` | `attachment.created` |
| `attachment:deleted` | `board:{boardId}` | như trên | `{ attachmentId; cardId }` | `attachment.deleted` |
| `activity:created` *(Điểm cộng)* | `board:{boardId}` | như trên | `{ activity: ActivityDto }` | `activity.created` |
| `presence:updated` *(v1.1)* | `board:{boardId}` | như trên | `{ boardId; userIds: string[] }`, `actorId`/`clientMutationId` = `null` | (không phải domain event: join, leave, ngắt kết nối, bị xoá khỏi workspace) |
| `notification:created` | `user:{recipientId}` | Mọi tab của người nhận | `{ notification: NotificationDto }` | `notification.created` |
| `workspace:membership_changed` | `user:{userId}` | Người bị đổi role / được thêm / được chuyển quyền | `{ workspaceId; role: Role }` | `workspace.member_added`, `workspace.member_role_changed`, `workspace.ownership_transferred` (gửi cho cả 2 người) |
| `workspace:access_revoked` | `user:{userId}` | Người bị xoá / rời / mọi thành viên khi workspace bị xoá | `{ workspaceId; reason: 'REMOVED' \| 'LEFT' \| 'WORKSPACE_DELETED' }` | `workspace.member_removed`, `workspace.deleted` |

Hành động phụ của `RealtimeListener`:
- `workspace.member_removed`: `server.in('user:' + userId).socketsLeave(boardRoomsOfWorkspace)` (danh sách board id lấy trong payload event) **trước** khi emit `workspace:access_revoked`.
- `board.deleted` / `workspace.deleted`: sau khi emit, `server.in('board:' + boardId).socketsLeave('board:' + boardId)`.

Domain event không broadcast: `board.created`, `workspace.updated`, `invitation.created`, `user.registered`, `card.due_soon` (chỉ dùng nội bộ / qua notification).

---

## 10. Yêu cầu phi chức năng

### 10.1. Bảo mật

| # | Yêu cầu | Cách làm |
|---|---|---|
| S1 | Mật khẩu | `crypto.scrypt` (Node built-in), salt 16 byte ngẫu nhiên, `N=16384, r=8, p=1`, keylen 64; so sánh bằng `crypto.timingSafeEqual`. Login với email không tồn tại vẫn chạy một lần scrypt giả để cân thời gian. |
| S2 | Access token | JWT HS256, `JWT_ACCESS_TTL=15m`, payload `{ sub, email }`, secret ≥ 32 ký tự. Chỉ giữ trong bộ nhớ ở client. |
| S3 | Refresh token | Opaque 32 byte, lưu sha256, rotation mỗi lần dùng, reuse → revoke family, grace 10s (mục 5.3). Cookie `HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth`. |
| S4 | CSRF | Refresh/logout chỉ nhận `POST` và cookie `SameSite=Lax` (không gửi trong POST cross-site). Mọi API khác dùng Bearer header → không bị CSRF. Thêm kiểm tra header `Origin` thuộc `CORS_ORIGINS` cho `/auth/refresh` và `/auth/logout`. |
| S5 | OAuth | State ngẫu nhiên qua cookie `tf_oauth_state`; chỉ liên kết khi `email_verified=true`; không đặt token lên URL. |
| S6 | Headers | `helmet()` cho API; Caddy thêm `Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy: strict-origin-when-cross-origin`, CSP cho SPA: `default-src 'self'; img-src 'self' https://res.cloudinary.com https://lh3.googleusercontent.com data:; connect-src 'self'; style-src 'self' 'unsafe-inline'`. |
| S7 | CORS | Whitelist `CORS_ORIGINS` (dấu phẩy), `credentials: true`, `allowedHeaders: ['Authorization','Content-Type','X-Client-Mutation-Id','X-Request-Id']`, `exposedHeaders: ['X-Request-Id','Retry-After']`. Áp dụng cho cả Socket.IO. |
| S8 | Rate limit | `@nestjs/throttler`: register 5/phút/IP, login 10/phút/IP, refresh 30/phút/IP, demo-login 20/phút/IP, upload 30/phút/user, tạo lời mời 20/phút/user. Mọi ngưỡng ghi đè được bằng env `THROTTLE_*` (mục 12.1). `app.set('trust proxy', TRUST_PROXY)` để lấy IP thật sau Caddy. |
| S9 | IDOR | Mọi truy cập tài nguyên đi qua `AccessService` (một query join tới `workspace_members`). Không bao giờ tin `workspaceId`/`boardId` trong body; suy ra từ tài nguyên. |
| S10 | Input | Zod ở mọi body/query/param (param id dùng `z.uuid()`); `express.json({ limit: '100kb' })`; giới hạn độ dài mọi chuỗi. Prisma tham số hoá; cấm `$queryRawUnsafe`. |
| S11 | XSS | React escape mặc định; cấm `dangerouslySetInnerHTML`. Mô tả/comment hiển thị plain text (`whitespace-pre-wrap`). |
| S12 | Upload | Giới hạn `UPLOAD_MAX_BYTES` ở multer; whitelist MIME + phần mở rộng; tên file làm sạch (bỏ ký tự điều khiển, cắt 255); Cloudinary lưu dưới `public_id` ngẫu nhiên (không dùng tên gốc); link tải dùng `fl_attachment` để buộc tải xuống với file không phải ảnh. |
| S13 | Bí mật | Không commit `.env`; `.env.example` chỉ có giá trị giả. Log không bao giờ chứa password, token, cookie, header `Authorization`. |
| S14 | Swagger | Production tắt mặc định (`SWAGGER_ENABLED=false`); demo có thể bật vì không có dữ liệu nhạy cảm. |

### 10.2. Hiệu năng

| Chỉ số | Mục tiêu (máy chạy Docker 2 vCPU / 2 GB — fake VPS hoặc VPS thật, 1 instance) |
|---|---|
| `GET /boards/:boardId` với 20 list / 300 card | p95 < 200 ms |
| API ghi đơn (create/move/update) | p95 < 150 ms |
| Độ trễ real-time A → B (cùng region) | p95 < 500 ms |
| Kích thước JS ban đầu (gzip) | < 300 KB; `CardModal` và trang settings lazy-load |
| Kéo thả | 60 fps với 300 card (dùng `React.memo` cho `CardItem`, không re-render toàn board khi một card đổi) |
| Giới hạn dữ liệu giả định | ≤ 50 board/workspace, ≤ 50 list/board, ≤ 500 card/board, ≤ 50 thành viên/workspace |

Kỹ thuật: board detail lấy bằng tối đa 4 query (board+membership, lists, cards kèm assignee/label id + `_count`, labels+members) — không N+1; index ở mục 7; Prisma `select` đúng trường cần.

### 10.3. Format lỗi thống nhất

Mọi lỗi HTTP (kể cả lỗi từ Nest, Passport, multer, throttler) được `AllExceptionsFilter` chuẩn hoá:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{ "path": "email", "message": "Invalid email address" }],
    "requestId": "5f0c0a3e-4a5b-4a49-9a7e-2f9a8c1d2e3f"
  }
}
```

- `details` chỉ có với `VALIDATION_ERROR` (mảng; `path` nối bằng dấu chấm, ví dụ `labels.0`), các lỗi khác là `null`.
- `message` tiếng Anh, dành cho dev; frontend hiển thị thông điệp theo `code` bằng ngôn ngữ người dùng chọn (map trong `apps/web/src/i18n/error-messages.ts`).
- Lỗi 5xx không lộ stack/thông tin nội bộ; `message = "Internal server error"`.
- Lỗi socket ack dùng cùng hình dạng `{ ok: false, error: { code, message } }`.

Danh sách `ErrorCode` (`packages/shared/src/errors.ts`):

| Code | HTTP | Khi nào |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Zod fail ở body/query/param |
| `BAD_REQUEST` | 400 | JSON hỏng, multipart thiếu field `file` |
| `UNAUTHORIZED` | 401 | Thiếu/sai/hết hạn access token |
| `INVALID_CREDENTIALS` | 401 | Sai email/mật khẩu hoặc tài khoản không có mật khẩu |
| `REFRESH_TOKEN_INVALID` | 401 | Refresh token không có/hết hạn/đã thu hồi do logout |
| `REFRESH_TOKEN_ROTATED` | 401 | Token vừa bị rotate trong grace 10s (tab khác đã refresh) → client thử lại 1 lần, không logout |
| `REFRESH_TOKEN_REUSED` | 401 | Phát hiện reuse → đã thu hồi family |
| `FORBIDDEN` | 403 | Thành viên nhưng thiếu quyền |
| `CANNOT_MODIFY_OWNER` | 403 | Đổi role/xoá owner |
| `INVITATION_EMAIL_MISMATCH` | 403 | Email người chấp nhận ≠ email lời mời |
| `NOT_FOUND` | 404 | Không tồn tại hoặc không phải thành viên |
| `EMAIL_TAKEN` | 409 | Đăng ký trùng email |
| `ALREADY_MEMBER` | 409 | Mời/chấp nhận khi đã là thành viên |
| `INVITATION_PENDING_EXISTS` | 409 | Đã có lời mời đang chờ |
| `INVITATION_INVALID_STATE` | 409 | Lời mời không còn `PENDING` hoặc đã hết hạn |
| `OWNER_CANNOT_LEAVE` | 409 | Owner tự rời |
| `POSITION_CONFLICT` | 409 | `afterCardId`/`afterListId` không hợp lệ ở thời điểm xử lý |
| `ID_ALREADY_EXISTS` | 409 | `id` do client gửi đã tồn tại |
| `CHECKLIST_FULL` | 409 | *(v1.1)* Card đã có 100 mục checklist |
| `FILE_TOO_LARGE` | 413 | Vượt `UPLOAD_MAX_BYTES` |
| `UNSUPPORTED_FILE_TYPE` | 415 | MIME/đuôi file không trong whitelist |
| `ASSIGNEE_NOT_MEMBER` | 422 | Gán người ngoài workspace |
| `LABEL_BOARD_MISMATCH` | 422 | Gắn label của board khác |
| `LIST_BOARD_MISMATCH` | 422 | Di chuyển card sang list thuộc board khác |
| `TARGET_NOT_MEMBER` | 422 | Chuyển quyền cho người không phải thành viên |
| `RATE_LIMITED` | 429 | Vượt rate limit (kèm `Retry-After`) |
| `INTERNAL_ERROR` | 500 | Lỗi không lường trước |
| `UPLOAD_FAILED` | 502 | Cloudinary lỗi |
| `SERVICE_UNAVAILABLE` | 503 | DB không kết nối được (health) |
| `FEATURE_DISABLED` | 503 | Gọi tính năng chưa được cấu hình (đính kèm khi thiếu `CLOUDINARY_*`) |

Mã chỉ dùng trên URL redirect OAuth (không phải JSON): `OAUTH_FAILED`, `OAUTH_EMAIL_UNVERIFIED`, `OAUTH_DISABLED`; thông báo một lần trên `/auth/callback`: `notice=PASSWORD_DISABLED`. Mã chỉ dùng ở socket: `AUTH_TOKEN_EXPIRED`.

Prisma error mapping: `P2002` (unique) → code nghiệp vụ tương ứng hoặc `409 ID_ALREADY_EXISTS`; `P2025` (not found) → `404 NOT_FOUND`; `P2003` (FK) → `404 NOT_FOUND`.

### 10.4. Logging & quan sát

- Logger: `ConsoleLogger` của NestJS với `json: true` khi `NODE_ENV=production` (một dòng JSON mỗi log), dạng màu dễ đọc ở dev. Mức theo `LOG_LEVEL` (`error|warn|log|debug|verbose`).
- `RequestIdInterceptor`: lấy `X-Request-Id` từ request (nếu là UUID) hoặc sinh mới; gắn vào response header và mọi log của request.
- `LoggingInterceptor` ghi một dòng mỗi request: `requestId, method, path (route pattern, không có query), statusCode, durationMs, userId`.
- Log mức `warn` cho 4xx bảo mật (`REFRESH_TOKEN_REUSED`, `INVITATION_EMAIL_MISMATCH`, rate limit); `error` cho 5xx kèm stack.
- Socket: log `connect`/`disconnect` (userId, socketId, lý do), `board:join` bị từ chối.
- Listener lỗi: log `error` với tên event + `eventId`.
- Docker: log ra stdout, `docker compose logs` đọc được; rotate bằng `logging.options.max-size: 10m, max-file: 3`.
- `GET /health` cho Docker healthcheck và smoke test CD.

### 10.5. Validation

- Một nguồn: zod schema trong `packages/shared/src/schemas`, export cả schema và type (`export type CreateCardInput = z.infer<typeof createCardSchema>`).
- Backend: `ZodValidationPipe` + decorator `@ZodBody(schema)`, `@ZodQuery(schema)`, `@ZodParam(schema)`; Swagger nhận JSON Schema sinh bằng `z.toJSONSchema(schema)` (zod 4) qua `@ApiBody({ schema })`.
- Frontend: `zodFormResolver(schema)` (`lib/form.ts`); thông điệp lỗi field hiển thị theo ngôn ngữ hiện tại (map `issue.code` → khoá dịch trong `i18n/error-messages.ts`).
- Chuẩn hoá: email `trim().toLowerCase()`; tiêu đề `trim()` và không rỗng sau trim; `z.uuid()` cho mọi id.
- Giới hạn độ dài là hằng số trong `constants.ts` (`LIMITS.cardTitle = 200`, …) dùng chung cho zod và `maxLength` của input.
- Env: `apps/api/src/config/env.schema.ts` (zod) validate khi boot; frontend validate `import.meta.env` trong `src/lib/env.ts`.

### 10.6. Khác

- Trình duyệt hỗ trợ: 2 phiên bản mới nhất của Chrome, Edge, Firefox, Safari. Responsive tối thiểu 360 px (board cuộn ngang).
- Accessibility cơ bản: điều hướng bàn phím cho kéo thả (dnd-kit), `aria-label` cho nút icon, focus trap trong modal, tương phản màu label đạt AA với chữ.
- Ngôn ngữ UI: tiếng Việt và tiếng Anh, đổi bằng nút trên header và trang đăng nhập (US-I18N-01). Ngày giờ, số, kích thước file định dạng bằng `Intl` theo locale. Dữ liệu người dùng nhập không được dịch. i18n tự viết (ADR-21), không thêm thư viện.

---

## 11. Chiến lược test

### 11.1. Công cụ & cấu hình

- `apps/api`: Jest + `ts-jest`; unit test `src/**/*.spec.ts` (`pnpm --filter @taskflow/api test`), integration `test/**/*.e2e-spec.ts` (`pnpm --filter @taskflow/api test:e2e`, chạy `--runInBand`).
- `packages/shared`: Jest unit test cho hàm thuần.
- Integration dùng **PostgreSQL thật** (`DATABASE_URL` → DB `taskflow_test`): `globalSetup` chạy `prisma migrate reset --force --skip-seed` một lần; `beforeEach` `TRUNCATE ... RESTART IDENTITY CASCADE` mọi bảng.
- App test dựng bằng `Test.createTestingModule({ imports: [AppModule] })` + override provider: `CloudinaryService` → fake in-memory; `DueSoonScheduler` → không tự chạy interval (gọi `runOnce()` thủ công); `MailService` → fake.
- Helper `test/helpers`: `createUser()`, `loginAs(user)` → `{ accessToken, cookie }`, `createWorkspaceWithMembers({ owner, admins, members })`, `createBoardWithLists()`, `connectSocket(token)`, `waitForEvent(socket, name, timeoutMs = 2000)`.
- Frontend: không có test tự động trong phạm vi (giới hạn stack); bắt buộc `typecheck`, `lint`, `build` trong CI. Hàm thuần `apply-board-event.ts` và `computeAfterId.ts` được viết không phụ thuộc React để có thể chuyển sang `packages/shared` và test bằng Jest nếu muốn.
- Coverage: mục tiêu ≥ 70% dòng cho `apps/api/src/**/*.service.ts` và `packages/shared`; báo cáo trong CI từ Giai đoạn 1, **chặn CI** từ Giai đoạn 3.

### 11.2. Unit test

| Đối tượng | Nội dung kiểm tra |
|---|---|
| `shared/position.ts` | Wrapper quanh thư viện `fractional-indexing`: `(null, null)`; trước/sau/giữa; 1 000 lần chèn liên tiếp cùng một vị trí vẫn đúng thứ tự khi so sánh bằng `<` (khớp `COLLATE "C"`); ném lỗi khi `a >= b` |
| `shared/permissions.ts` | Bảng test từng ô của ma trận mục 3.2 (`it.each`), gồm các ô 🟡 |
| `shared/schemas/*` | Biên độ dài, email chuẩn hoá, uuid sai, `role: 'OWNER'` bị chặn ở invitation, `due` enum |
| `PasswordService` | hash → verify đúng/sai; format chuỗi; hai lần hash cùng mật khẩu khác nhau |
| `RefreshTokenService` | rotation tạo token mới cùng family; reuse ngoài grace → revoke family; reuse trong grace → không revoke; hết hạn → invalid (Prisma thay bằng DB test hoặc mock `PrismaService`) |
| `AuthService.handleGoogleProfile` | user mới; đã liên kết; `email_verified=false`; liên kết vào user có `emailVerifiedAt = null` → `passwordHash = null` + revoke mọi phiên + trả `notice=PASSWORD_DISABLED`; liên kết vào user đã xác minh → giữ nguyên mật khẩu và phiên |
| `CardsService.computeMovePosition` (hàm thuần tách riêng) | đầu list, cuối list, giữa, list rỗng, `afterCardId` là chính card đang kéo |
| `NotificationsListener` (hàm tính người nhận) | loại actor; loại người không còn là thành viên; không trùng người nhận |
| `AllExceptionsFilter` | ZodError → 400 + details; `AppError` → đúng code/status; Prisma `P2002`/`P2025`; lỗi lạ → 500 không lộ message |
| `cursor.ts` | encode/decode vòng; cursor rác → `400 VALIDATION_ERROR` |
| i18n (`apps/web/src/i18n`) | Kiểm tra lúc biên dịch: `en` có kiểu `Messages` suy ra từ `vi` → thiếu/thừa khoá là lỗi `tsc` trong CI |

### 11.3. Integration test (Supertest + Postgres)

| File | Kịch bản chính |
|---|---|
| `auth.e2e-spec.ts` | register → 201 + cookie flags đúng; register trùng → 409; login sai → 401; refresh rotation (cookie mới khác cookie cũ); dùng lại cookie cũ → 401 `REFRESH_TOKEN_REUSED` và cookie mới cũng chết; logout → refresh 401; rate limit login lần 11 → 429 |
| `access.e2e-spec.ts` | Người ngoài gọi **mọi** endpoint có id (workspace/board/list/card/label/comment/attachment) → 404 (test sinh tự động từ danh sách route); MEMBER gọi endpoint OWNER/ADMIN → 403 |
| `workspaces.e2e-spec.ts` | CRUD; xoá workspace cascade; đổi role; xoá thành viên gỡ assignments; owner không rời được; transfer ownership giữ đúng 1 owner |
| `invitations.e2e-spec.ts` | admin mời ADMIN → 403; mời trùng → 409; accept sai email → 403; accept → thành viên; accept lần 2 → 409; lời mời hết hạn → 409; revoke; register sau khi được mời → có notification |
| `boards-lists.e2e-spec.ts` | Board detail đúng thứ tự; tạo list thêm cuối; move list đầu/giữa/cuối; afterListId của board khác → 409; client `id` trùng → 409 |
| `cards.e2e-spec.ts` | Tạo card cuối list; move trong list và sang list khác; chỉ card bị move thay đổi `position`; `afterCardId` không thuộc list đích → 409; list board khác → 422; 50 move ngẫu nhiên → thứ tự từ API khớp mô hình kỳ vọng; assignee ngoài workspace → 422; label board khác → 422; idempotent PUT |
| `comments.e2e-spec.ts` | Phân trang 45 comment (20/20/5, không trùng, không sót); sửa bởi người khác → 403; admin xoá được |
| `attachments.e2e-spec.ts` | Upload ảnh (Cloudinary fake) → 201; file 11 MB → 413; `.exe` → 415; Cloudinary fake ném lỗi → 502 và không có bản ghi; xoá card → fake nhận lệnh `destroy` |
| `notifications.e2e-spec.ts` | Gán người → người đó có `CARD_ASSIGNED`; tự gán → không; comment → assignees + creator trừ tác giả; `runOnce()` scheduler hai lần → mỗi assignee đúng 1 `CARD_DUE_SOON`; read / read-all / unread-count |
| `search.e2e-spec.ts` | `q` khớp tiêu đề/mô tả không phân biệt hoa thường; lọc `assigneeId=me`, `labelId`, `due=overdue`; không trả card của workspace khác |
| `realtime.e2e-spec.ts` | App `listen(0)` + `socket.io-client`: không token → `connect_error UNAUTHORIZED`; token hết hạn → `AUTH_TOKEN_EXPIRED`; join board người ngoài → ack NOT_FOUND; A tạo card qua REST với `X-Client-Mutation-Id` → socket B nhận `card:created` có đúng `clientMutationId`; event **không** phát khi transaction lỗi; xoá B khỏi workspace → B nhận `workspace:access_revoked` và không nhận event tiếp theo của board; `notification:created` tới đúng `user:{id}` |
| `app-config.e2e-spec.ts` | `GET /config` phản ánh đúng env; `POST /auth/demo-login` → 404 khi `DEMO_MODE=false`, 200 + cookie khi `true`; upload khi thiếu `CLOUDINARY_*` → `503 FEATURE_DISABLED`; `PATCH /users/me { locale: 'en' }` lưu được, giá trị khác `vi`/`en` → 400 |
| `activities.e2e-spec.ts` *(GĐ3)* | Move card sang list khác → 1 activity `CARD_MOVED` có tên list cũ/mới; move trong cùng list → không có activity; đổi tiêu đề → `CARD_RENAMED` có `from`/`to`; xoá card → activity còn, `cardId = null`; transaction lỗi → không có activity; phân trang; `activity:created` tới room |

### 11.4. Kịch bản thử real-time bằng 2 trình duyệt (thủ công, trước mỗi release)

Chuẩn bị: Cửa sổ 1 (Chrome thường) đăng nhập `an@taskflow.test` (OWNER); Cửa sổ 2 (Chrome ẩn danh hoặc Firefox) đăng nhập `binh@taskflow.test` (MEMBER). Cả hai mở cùng board "Sprint 12". Mở DevTools → Network → WS ở cửa sổ 2.

| # | Thao tác (cửa sổ 1) | Kỳ vọng (cửa sổ 2) | Kỳ vọng (cửa sổ 1) |
|---|---|---|---|
| R1 | Tạo list "QA" | List xuất hiện cuối board ≤ 1s | Không nhân đôi list |
| R2 | Kéo card "Login page" từ "Todo" sang giữa 2 card của "Doing" | Card di chuyển tới đúng vị trí | Không giật/nhảy lại |
| R3 | Kéo list "Done" lên đầu | Thứ tự list đổi | — |
| R4 | Đổi tiêu đề card, gán Bình, thêm nhãn đỏ, đặt hạn ngày mai | Card cập nhật tiêu đề/avatar/nhãn/badge vàng; chuông của Bình +1 (`CARD_ASSIGNED`) | — |
| R5 | Cả hai mở modal cùng card; cửa sổ 1 comment | Comment hiện ở cửa sổ 2; bộ đếm comment tăng; chuông Bình +1 | — |
| R6 | Cửa sổ 2 tắt mạng (DevTools → Offline) 30s; cửa sổ 1 tạo 2 card, xoá 1 card; bật mạng lại | Hiện "Đang kết nối lại…", sau khi online dữ liệu khớp cửa sổ 1 | — |
| R7 | Cửa sổ 1 và 2 cùng kéo hai card khác nhau vào cùng một vị trí gần như đồng thời | Sau vài giây hai cửa sổ hiển thị **cùng một thứ tự** | Như cửa sổ 2 |
| R8 | Cửa sổ 1 xoá card mà cửa sổ 2 đang mở modal | Modal đóng + toast | — |
| R9 | Cửa sổ 1 (owner) xoá Bình khỏi workspace | Cửa sổ 2 bị chuyển về `/w` + toast, không còn thấy workspace | — |
| R10 | Cửa sổ 2 (MEMBER) cố xoá list qua DevTools `fetch` | API trả 403; không có event nào | — |
| R11 | Mở cùng board ở 2 tab của cùng user An, kéo card ở tab 1 | Tab 2 cập nhật (mutationId chỉ bỏ qua ở tab 1) | — |
| R12 | Cửa sổ 1 upload ảnh vào card | Cửa sổ 2 thấy bộ đếm đính kèm tăng, modal hiện thumbnail | — |
| R13 | Cửa sổ 1 đổi ngôn ngữ sang English ở menu người dùng khi đang xem board | Cửa sổ 2 (user khác) giữ ngôn ngữ của mình | Toàn bộ UI, ngày giờ, toast đổi ngay, không tải lại trang |

Kết quả ghi vào checklist trong PR release; quay GIF R2 + R5 cho README.

---

### 11.5. E2E trên trình duyệt (Playwright, v1.1)

Package `apps/e2e` (`@taskflow/e2e`), chỉ Chromium, chạy với bản build production của web và API thật + Postgres riêng. Kịch bản tối thiểu: đăng ký/đăng nhập/đăng xuất, demo login, tạo workspace + board + list + card, kéo thả (chuột và bàn phím) và tải lại vẫn đúng chỗ, chi tiết card (hạn, nhãn, người được gán, checklist, comment + mention), **hai người dùng hai context** (di chuyển card, presence, thông báo), đổi ngôn ngữ, dark mode, người ngoài nhận 404. Selector theo role/label, không theo class. Script đo p95 REST ở `scripts/bench.mjs`.

## 12. Hạ tầng

Hiện **chưa có VPS/domain** (Q4), nên production được **mô phỏng hoàn toàn bằng Docker**: một container "fake VPS" (Docker-in-Docker + OpenSSH) nhận deploy qua SSH y hệt một VPS thật. Pipeline CD, script deploy, compose file và image đều là bản dùng cho VPS thật; khi thuê VPS chỉ cần đổi secrets (mục 12.9).

| Môi trường | Chạy ở đâu | URL | Mục đích |
|---|---|---|---|
| `dev` | Máy dev: Postgres trong Docker, app chạy bằng `pnpm dev` | `http://localhost:5173` | Code hằng ngày, HMR |
| `local-prod` (demo) | Bất kỳ máy nào có Docker: `docker compose -f docker-compose.prod.yml --env-file .env.demo up -d` (kéo image public từ GHCR) | `https://localhost` | Nhà tuyển dụng chạy thử bằng 1 lệnh; quay GIF |
| `fake-vps` | Container `taskflow-fake-vps` trên máy dev hoặc GitHub runner; deploy bằng `scripts/deploy.sh` qua SSH | `https://localhost:8443` | Diễn tập CD qua SSH end-to-end |
| `vps` *(tương lai)* | VPS thật | `https://<DOMAIN>` | Demo công khai |

Ba môi trường sau cùng dùng **chung** `docker-compose.prod.yml` và **chung image**; chỉ khác file `.env`.

### 12.1. Biến môi trường

File `.env.example` ở gốc repo liệt kê tất cả (giá trị giả). Dev: API đọc `apps/api/.env`. `local-prod`: `.env.demo` (commit trong repo, **chỉ** giá trị demo không bí mật). `fake-vps`/`vps`: `/opt/taskflow/.env` trên máy chủ (tạo bởi `deploy.sh --env-file`, `chmod 600`).

**API (`apps/api`)**

| Biến | Bắt buộc | Mặc định / ví dụ | Mô tả |
|---|---|---|---|
| `NODE_ENV` | ✔ | `development` \| `test` \| `production` | |
| `PORT` | | `3000` | |
| `DATABASE_URL` | ✔ | `postgresql://taskflow:taskflow@localhost:5432/taskflow` | Compose prod tự ghép từ `POSTGRES_*` |
| `WEB_URL` | ✔ | `http://localhost:5173` / `https://localhost` / `https://localhost:8443` | Redirect OAuth, `inviteUrl` |
| `CORS_ORIGINS` | ✔ | giống `WEB_URL` | Danh sách, phân tách bằng dấu phẩy |
| `TRUST_PROXY` | | `0` (dev), `1` (sau Caddy) | Số hop proxy tin cậy |
| `JWT_ACCESS_SECRET` | ✔ | chuỗi ≥ 32 ký tự | ConfigModule **từ chối khởi động** nếu giá trị trùng secret mẫu trong `.env.demo` mà `WEB_URL` không phải `localhost` |
| `JWT_ACCESS_TTL` | | `15m` | |
| `REFRESH_TOKEN_TTL_DAYS` | | `7` | |
| `COOKIE_SECURE` | | `false` (dev), `true` (HTTPS) | |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` | | | Đủ cả 3 → bật Google OAuth; thiếu → `googleOAuthEnabled: false` |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | | | Đủ cả 3 → bật đính kèm; thiếu → `attachmentsEnabled: false`, upload trả `503 FEATURE_DISABLED` |
| `CLOUDINARY_FOLDER` | | `taskflow-dev` / `taskflow` | |
| `UPLOAD_MAX_BYTES` | | `10485760` | 10 MB (Q6) |
| `DUE_SOON_CHECK_INTERVAL_MS` | | `300000` | 5 phút |
| `DUE_SOON_WINDOW_HOURS` | | `24` | |
| `THROTTLE_REGISTER_PER_MIN` / `THROTTLE_LOGIN_PER_MIN` / `THROTTLE_REFRESH_PER_MIN` / `THROTTLE_DEMO_LOGIN_PER_MIN` / `THROTTLE_UPLOAD_PER_MIN` / `THROTTLE_INVITE_PER_MIN` | | `5` / `10` / `30` / `20` / `30` / `20` | Ghi đè ngưỡng rate limit (Q10) |
| `DEMO_MODE` | | `false` (`true` trong `.env.demo`) | Bật `POST /auth/demo-login` và nút demo |
| `DEMO_USER_EMAIL` | khi `DEMO_MODE` | `an@taskflow.test` | User mà demo-login đăng nhập vào |
| `SEED_DEMO_PASSWORD` | khi seed | | Mật khẩu chung cho các tài khoản demo (để thử đăng nhập bằng mật khẩu và vai trò khác) |
| `SWAGGER_ENABLED` | | `true` (dev, demo), `false` (vps) | |
| `LOG_LEVEL` | | `log` | |
| `MAIL_ENABLED`, `SMTP_HOST`, `SMTP_PORT`, `MAIL_FROM` | | `false`, `mailpit`, `1025` | *(Tuỳ chọn)* Nodemailer gửi vào Mailpit (dev) hoặc SMTP thật |
| `SMTP_USER`, `SMTP_PASS` | | | *(Tuỳ chọn)* đăng nhập SMTP thật; phải đặt đủ cả hai hoặc để trống cả hai |
| `REDIS_URL` | | | *(Điểm cộng)* bật cache + Socket.IO adapter khi có |

**Web (`apps/web`, build-time)** — chỉ còn hai biến, có mặc định nên image build một lần dùng mọi nơi:

| Biến | Mặc định | Mô tả |
|---|---|---|
| `VITE_API_BASE_URL` | `/api/v1` | |
| `VITE_SOCKET_URL` | `''` (cùng origin) | |

Mọi cờ tính năng khác lấy từ `GET /config` lúc chạy (ADR-22).

**Compose prod / deploy / CI**

| Biến | Nơi đặt | Mô tả |
|---|---|---|
| `DOMAIN` | `.env` máy chủ | `localhost` (local-prod, fake-vps) hoặc domain thật. Với `localhost`, Caddy tự cấp chứng chỉ bằng CA nội bộ |
| `HTTP_PORT`, `HTTPS_PORT` | `.env` máy chủ | Cổng publish của container `web` (mặc định `80`, `443`) |
| `IMAGE_PREFIX` | `.env` máy chủ | `ghcr.io/<github-owner>/taskflow` |
| `IMAGE_TAG` | do `deploy.sh` đặt | Git SHA (hoặc `latest` cho `.env.demo`) |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | `.env` máy chủ | |
| `DEPLOY_TARGET` | GitHub Variables | `fake-vps` (mặc định) hoặc `vps` |
| `VPS_HOST`, `VPS_USER`, `VPS_SSH_PORT`, `VPS_SSH_KEY`, `VPS_ENV_FILE`, `VPS_KNOWN_HOSTS` | GitHub Secrets | Chỉ cần khi `DEPLOY_TARGET=vps`. `VPS_KNOWN_HOSTS` = dòng `ssh-keyscan -p <port> <host>` đã kiểm tra tay; deploy dùng `StrictHostKeyChecking=yes` cho host thật |
| `PROD_DOMAIN` | GitHub Variables | Smoke test khi `DEPLOY_TARGET=vps` |

### 12.2. Docker compose dev (`docker-compose.yml`)

Dev chạy **DB trong Docker, app trên máy** (`pnpm dev`) để HMR nhanh.

```yaml
services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: taskflow
      POSTGRES_PASSWORD: taskflow
      POSTGRES_DB: taskflow
    ports: ["5432:5432"]
    volumes:
      - pgdata:/var/lib/postgresql/data
      - ./docker/postgres/init.sql:/docker-entrypoint-initdb.d/init.sql:ro   # CREATE DATABASE taskflow_test;
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U taskflow"]
      interval: 5s
  mailpit:                   # Điểm cộng (email)
    image: axllent/mailpit
    profiles: ["mail"]
    ports: ["8025:8025", "1025:1025"]
  redis:                     # Điểm cộng
    image: redis:7-alpine
    profiles: ["redis"]
    ports: ["6379:6379"]
volumes:
  pgdata:
```

Quy trình dev:

```bash
pnpm install
docker compose up -d
pnpm --filter @taskflow/api prisma migrate dev
pnpm --filter @taskflow/api db:seed
pnpm dev            # chạy song song shared (tsc --watch), api (nest start --watch), web (vite)
```

Vite dev server (`:5173`) proxy `/api` và `/socket.io` (`ws: true`) tới `:3000`, nên dev cũng là same-origin. Google OAuth ở dev dùng redirect URI `http://localhost:5173/api/v1/auth/google/callback` (Google cho phép `localhost`).

### 12.3. Docker compose prod (`docker-compose.prod.yml`) + Caddy

```yaml
x-logging: &logging
  driver: json-file
  options: { max-size: 10m, max-file: "3" }

services:
  web:                                   # Caddy: HTTPS + static SPA + reverse proxy
    image: ${IMAGE_PREFIX}-web:${IMAGE_TAG}
    restart: unless-stopped
    ports: ["${HTTP_PORT:-80}:80", "${HTTPS_PORT:-443}:443", "${HTTPS_PORT:-443}:443/udp"]
    environment:
      DOMAIN: ${DOMAIN}
    volumes: [caddy_data:/data, caddy_config:/config]
    depends_on:
      api: { condition: service_healthy }
    logging: *logging
  api:
    image: ${IMAGE_PREFIX}-api:${IMAGE_TAG}
    restart: unless-stopped
    env_file: .env
    environment:
      NODE_ENV: production
      DATABASE_URL: postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}
    expose: ["3000"]
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://localhost:3000/api/v1/health"]
      interval: 15s
      retries: 5
    depends_on:
      postgres: { condition: service_healthy }
    logging: *logging
  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB}
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER}"]
      interval: 5s
    logging: *logging
volumes: { pgdata: {}, caddy_data: {}, caddy_config: {} }
```

Postgres **không** publish cổng. Lần đầu chạy local-prod cần chạy migrate + seed (README ghi 3 lệnh):

```bash
docker compose -f docker-compose.prod.yml --env-file .env.demo up -d
docker compose -f docker-compose.prod.yml --env-file .env.demo run --rm api npx prisma migrate deploy
docker compose -f docker-compose.prod.yml --env-file .env.demo run --rm api node dist/prisma/seed.js
```

Giai đoạn 0 cấu hình build để `prisma/seed.ts` được biên dịch ra `dist/prisma/seed.js`; ở dev, script `db:seed` chạy cùng file đó qua `prisma db seed`.

`apps/web/Caddyfile`:

```caddyfile
{$DOMAIN} {
    encode zstd gzip
    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
        X-Content-Type-Options "nosniff"
        Referrer-Policy "strict-origin-when-cross-origin"
        Content-Security-Policy "default-src 'self'; img-src 'self' https://res.cloudinary.com https://lh3.googleusercontent.com data:; connect-src 'self'; style-src 'self' 'unsafe-inline'"
    }
    handle /api/* {
        reverse_proxy api:3000
    }
    handle /socket.io/* {
        reverse_proxy api:3000
    }
    handle {
        root * /srv
        try_files {path} /index.html
        header /assets/* Cache-Control "public, max-age=31536000, immutable"
        file_server
    }
}
```

Với `DOMAIN=localhost`, Caddy dùng CA nội bộ: trình duyệt cảnh báo chứng chỉ lần đầu. README hướng dẫn hai cách: chấp nhận cảnh báo, hoặc lấy root CA bằng `docker compose -f docker-compose.prod.yml cp web:/data/caddy/pki/authorities/local/root.crt ./caddy-root.crt` rồi import vào trust store của hệ điều hành.

### 12.4. Dockerfile multi-stage

**`apps/api/Dockerfile`** (build context = gốc repo):

1. `base`: `node:24-alpine`, `corepack enable`, cài `openssl` (Prisma).
2. `deps`: copy `pnpm-lock.yaml`, `pnpm-workspace.yaml`, các `package.json` → `pnpm fetch`.
3. `build`: copy source → `pnpm install --offline --frozen-lockfile` → build `@taskflow/shared` → `prisma generate` → build `@taskflow/api` (kèm `prisma/seed.ts`) → `pnpm deploy --filter @taskflow/api --prod /out` (gồm `prisma` CLI, `@prisma/client` đã generate, thư mục `prisma/`).
4. `runtime`: `node:24-alpine` + `openssl`, `USER node`, copy `/out`, `EXPOSE 3000`, `CMD ["node", "dist/main.js"]`. Image mục tiêu < 250 MB.

**`apps/web/Dockerfile`**:

1. `build`: giống trên, `pnpm --filter @taskflow/web build` → `dist/` (không cần build arg vì cờ tính năng lấy runtime).
2. `runtime`: `caddy:2-alpine`, copy `dist/` → `/srv`, `Caddyfile` → `/etc/caddy/Caddyfile`.

`.dockerignore`: `node_modules`, `**/dist`, `.git`, `.env*` (trừ `.env.demo`), `coverage`, `docs/assets`.

### 12.5. Fake VPS (`infra/fake-vps/`)

| File | Nội dung |
|---|---|
| `Dockerfile` | `FROM docker:27-dind`; `apk add openssh-server bash curl`; tạo user `deploy` thuộc group `docker`; `sshd_config`: `PasswordAuthentication no`, `PermitRootLogin no`, chỉ `deploy` được login; tạo `/opt/taskflow` thuộc `deploy` |
| `entrypoint.sh` | Ghi `DEPLOY_PUBLIC_KEY` vào `/home/deploy/.ssh/authorized_keys` (600), sinh host key nếu chưa có, chạy `dockerd-entrypoint.sh` nền, đợi `docker info` thành công, rồi `exec /usr/sbin/sshd -D -e` |
| `docker-compose.yml` | Service `fake-vps`: `build: .`, `container_name: taskflow-fake-vps`, `privileged: true`, `ports: ["2222:22", "8080:80", "8443:443"]`, `environment: DEPLOY_PUBLIC_KEY`, volumes `fakevps-docker:/var/lib/docker` (giữ image/DB giữa các lần chạy) và `fakevps-opt:/opt/taskflow` |
| `.env.fake-vps.example` | `.env` cho máy chủ ảo: `DOMAIN=localhost`, `HTTP_PORT=80`, `HTTPS_PORT=443`, `WEB_URL=https://localhost:8443`, `CORS_ORIGINS=https://localhost:8443`, `COOKIE_SECURE=true`, `TRUST_PROXY=1`, `DEMO_MODE=true`, secrets giả |
| `.env.ci` | Giống trên, dùng trong CD rehearsal |

Ghi chú: cổng 443 bên trong fake VPS được publish ra `8443` của máy host; Caddy so khớp site theo hostname (bỏ qua cổng) nên `DOMAIN=localhost` vẫn đúng. Google OAuth cho fake VPS cần thêm redirect URI `https://localhost:8443/api/v1/auth/google/callback` (tuỳ chọn).

Dùng trên máy dev:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/taskflow_fake_vps -N ""
DEPLOY_PUBLIC_KEY="$(cat ~/.ssh/taskflow_fake_vps.pub)" docker compose -f infra/fake-vps/docker-compose.yml up -d --build
scripts/deploy.sh --host localhost --port 2222 --user deploy --key ~/.ssh/taskflow_fake_vps \
  --tag "$(git rev-parse --short HEAD)" --env-file infra/fake-vps/.env.fake-vps --load-local --seed
# mở https://localhost:8443
```

### 12.6. Script deploy (`scripts/deploy.sh`)

Một script cho cả fake VPS và VPS thật. Tham số: `--host --port --user --key --tag` (bắt buộc), `--env-file` (chỉ cần lần đầu hoặc khi đổi cấu hình), `--load-local` (đẩy image build trên máy qua SSH thay vì pull GHCR — dùng khi chưa push), `--seed`, `--health-url` (mặc định `https://localhost/api/v1/health` gọi **từ trong máy chủ** bằng `curl -fsk`).

Các bước (dừng ngay khi lỗi, `set -euo pipefail`):

1. `scp docker-compose.prod.yml` → `/opt/taskflow/`; nếu có `--env-file`: `scp` → `/opt/taskflow/.env`, `chmod 600`.
2. Image: `--load-local` → `docker save ${IMAGE_PREFIX}-api:${TAG} ${IMAGE_PREFIX}-web:${TAG} | ssh … docker load`; ngược lại → remote `docker compose pull`.
3. Remote: lưu tag đang chạy vào `.previous_tag`; `export IMAGE_TAG=${TAG}`; `docker compose run --rm api npx prisma migrate deploy`; `docker compose up -d --remove-orphans`; nếu `--seed`: chạy seed.
4. Health check: tối đa 20 lần × 3s. Thất bại → **tự rollback**: `IMAGE_TAG=$(cat .previous_tag) docker compose up -d`, in log 100 dòng cuối của `api`, `exit 1`.
5. Thành công → ghi `.deployed_tag`, `docker image prune -f`.

`scripts/smoke.sh <base-url>` (chạy từ máy gọi): `GET /health`, `GET /config`, register user ngẫu nhiên, tạo workspace → board → 2 list → 2 card, move card, kiểm tra thứ tự từ `GET /boards/:boardId`, xoá workspace. Dùng `curl -k` khi base URL là `localhost`.

Migration phải **tương thích ngược** một phiên bản (chỉ thêm cột/bảng; xoá cột tách thành 2 lần deploy) để rollback image không cần rollback DB.

### 12.7. CI (`.github/workflows/ci.yml`)

Trigger: `pull_request` vào `main`, `push` lên `main`. Concurrency theo branch (huỷ run cũ).

| Job | Bước | Phụ thuộc |
|---|---|---|
| `quality` | checkout → setup pnpm + Node 24 (cache pnpm) → `pnpm install --frozen-lockfile` → `pnpm lint` → `pnpm typecheck` (gồm kiểm tra khoá i18n) → `pnpm build` | — |
| `test-api` | service `postgres:16-alpine` (DB `taskflow_test`) → install → build shared → `prisma migrate deploy` → `pnpm --filter @taskflow/api test --coverage` → `test:e2e` → upload coverage artifact | — |
| `test-e2e` | Postgres → API đã build (`:3000`) + `vite preview` (`:4173`) → Playwright (`apps/e2e`, 11.5) → upload report khi lỗi | — |
| `docker-build` | `docker/build-push-action` build `api` và `web` **không push**, cache `type=gha` | `quality` |

`test-api` có thêm service `redis:7-alpine` và `REDIS_URL_TEST` cho test nhiều instance. Workflow riêng `security.yml` (push/PR `main` + hằng tuần): `pnpm audit`, CodeQL, Trivy cho hai image.

`test-api` không cần Google/Cloudinary thật: Google không cấu hình (tính năng tắt), Cloudinary dùng fake provider.

### 12.8. CD (`.github/workflows/cd.yml`)

Trigger: `workflow_run` của `CI` (`types: [completed]`, `branches: [main]`, chỉ khi `conclusion == 'success'`) và `workflow_dispatch` với input `image_tag` (redeploy/rollback). Concurrency `deploy`, không huỷ run đang chạy.

| Job | Bước | Điều kiện |
|---|---|---|
| `publish` | Login GHCR bằng `GITHUB_TOKEN` (`permissions: packages: write`); build/push `${IMAGE_PREFIX}-api` và `-web` với tag `${sha}` và `latest`. Package để **public** (chỉnh một lần trong GitHub) để `.env.demo` kéo được không cần login | Bỏ qua khi `workflow_dispatch` có `image_tag` |
| `deploy-rehearsal` | Trên runner: sinh SSH key tạm → `docker compose -f infra/fake-vps/docker-compose.yml up -d --build` → đợi cổng 2222 → `scripts/deploy.sh --host localhost --port 2222 … --tag ${sha} --env-file infra/fake-vps/.env.ci --seed` (fake VPS **pull từ GHCR** như VPS thật) → `scripts/smoke.sh https://localhost:8443` → luôn upload log `docker compose logs` nếu fail → teardown | Luôn chạy |
| `deploy-vps` | Ghi `VPS_SSH_KEY` ra file → `scripts/deploy.sh --host ${VPS_HOST} …` → `scripts/smoke.sh https://${PROD_DOMAIN}`; dùng GitHub Environment `production` | `needs: deploy-rehearsal` và `vars.DEPLOY_TARGET == 'vps'` |

Ghi tag đã deploy và kết quả smoke vào `$GITHUB_STEP_SUMMARY`. Rollback: chạy `workflow_dispatch` với `image_tag` = SHA cũ.

### 12.9. Khi có VPS thật

1. VPS Ubuntu 24.04 LTS, ≥ 2 GB RAM. Tạo user `deploy` thuộc group `docker`, tắt SSH bằng mật khẩu, chỉ dùng key.
2. `ufw allow 22,80,443/tcp && ufw allow 443/udp && ufw enable`.
3. Cài Docker Engine + compose plugin theo tài liệu chính thức. `mkdir -p /opt/taskflow && chown deploy /opt/taskflow`.
4. DNS: bản ghi `A` của domain trỏ IP VPS (đợi lan truyền trước khi Caddy xin chứng chỉ Let's Encrypt).
5. Tạo file env thật (từ `.env.example`): secrets mạnh, `DOMAIN=<domain>`, `WEB_URL=https://<domain>`, `CORS_ORIGINS=https://<domain>`, `COOKIE_SECURE=true`, `TRUST_PROXY=1`, `SWAGGER_ENABLED` tuỳ ý, `DEMO_MODE` tuỳ ý; lưu nội dung vào secret `VPS_ENV_FILE`.
6. Google Cloud Console: thêm redirect URI `https://<domain>/api/v1/auth/google/callback`.
7. GitHub: thêm Secrets `VPS_*`, Variables `PROD_DOMAIN`, đặt `DEPLOY_TARGET=vps` → push `main`.
8. Backup: cron hằng ngày của user `deploy` chạy `/opt/taskflow/scripts/backup-db.sh --keep 7` (deploy tự chép script lên VPS). Khôi phục: `restore-db.sh --file <bản sao lưu> --yes-overwrite-database`, sau đó chạy `prisma migrate deploy`. Nên chép bản sao lưu ra ngoài VPS và thử khôi phục định kỳ.

---

## 13. Lộ trình

Không có deadline (Q8): mỗi giai đoạn kết thúc khi đạt **định nghĩa hoàn thành (DoD)**, không ước lượng thời gian. Mỗi giai đoạn kết thúc bằng một PR/tag (`v0.0`, `v0.1`, `v0.2`, `v1.0`). "Work package" (WP) là đơn vị giao cho một agent/dev; các WP cùng giai đoạn chạy song song được trừ khi ghi phụ thuộc.

### Giai đoạn 0 — Lead scaffold + contract

Mục tiêu: mọi agent sau có thể code song song mà không phải đoán contract.

| WP | Nội dung |
|---|---|
| 0.1 | Monorepo pnpm: `pnpm-workspace.yaml`, `tsconfig.base.json`, ESLint (gồm `react/jsx-no-literals`) + Prettier, scripts gốc (`dev`, `build`, `lint`, `typecheck`, `test`), `.editorconfig`, `.gitignore`, `.env.example`, `.env.demo` |
| 0.2 | `packages/shared`: **toàn bộ** zod request schema (mục 8), response DTO (gồm `AppConfigDto`, `ActivityDto`), `ErrorCode`, `constants.ts` (`LOCALES`, giới hạn độ dài, MIME whitelist), `permissions.ts` (+ unit test ma trận), `position.ts` bọc `fractional-indexing` (+ test), tên + type socket event (mục 9); build ESM + CJS |
| 0.3 | `apps/api` skeleton: ConfigModule (env zod, cờ tính năng suy ra từ env), PrismaModule, `schema.prisma` đủ 15 bảng (gồm `users.locale`) + migration đầu (kèm SQL sửa tay mục 7.4), AllExceptionsFilter, ZodValidationPipe + decorators, JwtAuthGuard global + `@Public()`, RequestId/Logging interceptors, helmet, cookie-parser, CORS, throttler (đọc `THROTTLE_*`), prefix `/api/v1`, Swagger, `GET /health`, `GET /config`, EventsModule (tên event + type), AccessService (đủ hàm `forX` + test), test helpers |
| 0.4 | `apps/web` skeleton: Vite + Tailwind + Router (đủ route mục 6.4 với trang placeholder), QueryClient, `api-client` (Bearer, `X-Client-Mutation-Id`, parse ApiError, refresh single-flight), `query-keys.ts`, `socket.ts`, `mutation-registry.ts`, **I18nProvider + `vi.ts`/`en.ts` + nút đổi ngôn ngữ**, đọc `GET /config` khi khởi động, UI kit tối thiểu |
| 0.5 | `docker-compose.yml` dev, `Dockerfile` api/web, `docker-compose.prod.yml`, Caddyfile, `ci.yml` (quality + test-api + docker-build) xanh |

**DoD Giai đoạn 0:**
- [ ] `pnpm install && docker compose up -d && pnpm dev` chạy được trên máy sạch theo README; web mở được, đổi được vi/en, `/api/v1/health` và `/api/v1/config` trả đúng, Swagger mở được.
- [ ] `prisma migrate dev` không sinh thêm migration sau migration đầu (đã xác minh SQL sửa tay không bị xoá).
- [ ] Mọi schema/DTO/event/error code trong tài liệu này tồn tại trong `@taskflow/shared` và được import thành công từ cả api lẫn web.
- [ ] Unit test `permissions`, `position`, `AccessService`, `AllExceptionsFilter` xanh.
- [ ] CI xanh trên PR; cả hai Docker image build được; `docker compose -f docker-compose.prod.yml` chạy được ở máy local với `DOMAIN=localhost`.

### Giai đoạn 1 — MVP

| WP | Nội dung | Phụ thuộc |
|---|---|---|
| 1.1 | Auth backend: register/login/refresh/logout, scrypt, rotation + reuse + grace, rate limit, Google OAuth (state cookie, linking + vô hiệu mật khẩu khi email chưa xác minh), demo-login, dọn token | GĐ0 |
| 1.2 | Auth frontend: Login/Register/OAuthCallback (`notice`, `error`), AuthProvider, RequireAuth, refresh khi boot, BroadcastChannel, lưu `locale` theo tài khoản | GĐ0 (mock API theo contract) |
| 1.3 | Workspaces/Members/Invitations backend + domain events | GĐ0 |
| 1.4 | Workspaces/Members/Invitations frontend (`/w`, settings, `/invite/:token`, `/invitations`) | 1.2 |
| 1.5 | Boards/Lists/Cards backend (CRUD + move + board detail) + events | GĐ0 |
| 1.6 | Board UI: render board, tạo/sửa/xoá list & card, dnd-kit (list + card, bàn phím, cảm ứng), optimistic + rollback | 1.2 |
| 1.7 | RealtimeModule (handshake, join/leave, RealtimeListener cho mọi event MVP, access_revoked) + `useBoardRealtime` + ConnectionIndicator | 1.5, 1.6 |
| 1.8 | Seed + tài khoản demo; integration test auth/access/workspaces/invitations/boards-lists/cards/realtime/app-config | song song từng WP |
| 1.9 | Deploy ảo: `infra/fake-vps`, `scripts/deploy.sh`, `scripts/smoke.sh`, `cd.yml` (publish + deploy-rehearsal; job `deploy-vps` viết sẵn nhưng tắt) | 0.5 |
| 1.10 | **Chủ dự án** tạo OAuth client Google (hướng dẫn bên dưới), điền 3 biến `GOOGLE_*` vào `apps/api/.env`; agent làm 1.1 code và test được Google flow bằng unit test (`handleGoogleProfile`) trước khi có credentials | — |

Hướng dẫn WP 1.10 (Google OAuth client, miễn phí):
1. Vào Google Cloud Console → tạo project `taskflow-dev`.
2. *APIs & Services → OAuth consent screen*: loại **External**, điền tên app và email hỗ trợ, scope `openid`, `email`, `profile`; ở chế độ **Testing**, thêm email Google của bạn vào *Test users*.
3. *Credentials → Create credentials → OAuth client ID*: loại **Web application**; *Authorized redirect URIs*: `http://localhost:5173/api/v1/auth/google/callback`, `https://localhost/api/v1/auth/google/callback`, `https://localhost:8443/api/v1/auth/google/callback`.
4. Copy *Client ID* và *Client secret* vào `apps/api/.env` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL=http://localhost:5173/api/v1/auth/google/callback`). Không commit file này.

**DoD Giai đoạn 1:**
- [ ] Mọi AC của US-AUTH-01..05, US-WS-01..06, US-WS-08, US-BOARD-01..05, US-RT-01..04, US-I18N-01 đạt (kiểm bằng integration test hoặc kịch bản thủ công mục 11.4 R1–R3, R6–R11, R13).
- [ ] Integration test của các file tương ứng ở 11.3 xanh trong CI; `access.e2e-spec.ts` phủ mọi route đã có.
- [ ] Đăng nhập Google chạy thật ở dev với OAuth client của WP 1.10.
- [ ] CD xanh: image lên GHCR, `deploy-rehearsal` deploy vào fake VPS qua SSH, smoke test qua `https://localhost:8443` đạt; cố tình deploy image hỏng → script tự rollback (kiểm thủ công một lần).
- [ ] Không có `console.error` / cảnh báo React trong luồng chính; không N+1 ở board detail (kiểm bằng log query Prisma ở dev); không còn chuỗi giao diện cứng.

### Giai đoạn 2 — V1

| WP | Nội dung | Phụ thuộc |
|---|---|---|
| 2.1 | Card detail backend: description, dueAt/completed, assignees, labels CRUD + card-labels | GĐ1 |
| 2.2 | CardModal frontend: mô tả, DueDatePicker, AssigneePicker, LabelPicker, badge trên CardItem | 2.1 (theo contract có thể song song) |
| 2.3 | Comments backend + frontend (phân trang cursor, sửa/xoá, real-time) | GĐ1 |
| 2.4 | Notifications: listener, DueSoonScheduler, API, NotificationBell + real-time, dựng câu chữ theo locale | 2.1, 2.3 |
| 2.5 | Attachments: CloudinaryService, upload/xoá, cleanup listener, `FEATURE_DISABLED` khi thiếu cấu hình, UI dropzone + progress | GĐ1 |
| 2.6 | Lọc board (client) + search API + WorkspaceSearchPage | 2.1 |
| 2.7 | Transfer ownership (BE + FE) | GĐ1 |
| 2.8 | Integration test: comments, attachments, notifications, search; mở rộng realtime | song song |
| 2.9 | **Chủ dự án** tạo tài khoản Cloudinary free (hướng dẫn bên dưới), điền 3 biến `CLOUDINARY_*`; WP 2.5 code và test bằng fake provider trước khi có tài khoản | — |

Hướng dẫn WP 2.9 (Cloudinary, gói free):
1. Đăng ký tài khoản Cloudinary.
2. Trong *Dashboard / API Keys*, lấy `Cloud name`, `API Key`, `API Secret`.
3. Điền vào `apps/api/.env`: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER=taskflow-dev`. Không commit file này; `.env.demo` để trống ba biến này (đính kèm tự tắt ở bản demo trừ khi người chạy tự điền).

**DoD Giai đoạn 2:**
- [ ] Mọi AC của US-CARD-01..05, US-SEARCH-01..02, US-NOTI-01..03, US-FILE-01..02, US-WS-07 đạt.
- [ ] Toàn bộ kịch bản 2 trình duyệt R1–R13 đạt trên `local-prod` (có Cloudinary thật) hoặc fake VPS.
- [ ] Seed cập nhật đủ nhãn/hạn/người được gán/comment mẫu.
- [ ] Upload/xoá đính kèm chạy thật với tài khoản Cloudinary của WP 2.9.
- [ ] Integration test 11.3 (trừ activities) xanh toàn bộ; CD xanh.

### Giai đoạn 3 — Hoàn thiện, điểm cộng

| WP | Nội dung |
|---|---|
| 3.1 | Swagger đầy đủ: mọi endpoint có summary, schema request/response, ví dụ lỗi, `bearerAuth` |
| 3.2 | Activity log: migration `activities`, ActivitiesModule (listener + API), `activity:created`, BoardActivityPanel + CardActivityTab (vi/en), `activities.e2e-spec.ts` |
| 3.3 | README: giới thiệu 30 giây, **chạy thử bằng 1 lệnh** (`.env.demo`), GIF/video (R2, R5, R13), ảnh chụp, ERD Mermaid, sơ đồ kiến trúc, sơ đồ CD + fake VPS, bảng "kỹ năng ↔ code" (mục 1.3), hướng dẫn chạy local, tóm tắt ADR |
| 3.4 | Nút demo login + seed demo phong phú (2 board, ~30 card, đủ vai trò OWNER/ADMIN/MEMBER) |
| 3.5 | Coverage ≥ 70% services + bật gate trong CI; rà `EXPLAIN ANALYZE` cho board detail, search, notifications, activities; thêm `pg_trgm` nếu search chậm |
| 3.6 | Polish UX: empty state, skeleton loading, toast lỗi theo code, phím tắt cơ bản, kiểm tra accessibility |
| 3.7 *(nếu còn thời gian)* | Redis: cache board detail (invalidate theo domain event) + `@socket.io/redis-adapter` |
| 3.8 *(nếu còn thời gian)* | Email: MailModule (Nodemailer → Mailpit) gửi lời mời + thông báo theo `users.locale` |

**DoD Giai đoạn 3 (= v1.0):**
- [ ] Nhà tuyển dụng có Docker: clone repo (hoặc chỉ tải `docker-compose.prod.yml` + `.env.demo`) → chạy 3 lệnh ở 12.3 → mở `https://localhost` → bấm "Dùng thử với tài khoản demo" → thấy board có dữ liệu, trong ≤ 5 phút. README có GIF cho người không muốn chạy.
- [ ] US-ACT-01 và US-DEMO-01 đạt; Swagger truy cập được ở local-prod, mọi endpoint có schema.
- [ ] CI có gate coverage; mọi workflow xanh; tag `v1.0` được deploy lên fake VPS bởi CD.
- [ ] Không còn TODO/FIXME mức chặn; mục 15.3 không còn câu hỏi phát sinh chưa có quyết định.

---

### Giai đoạn 4 — v1.1

| WP | Agent | Nội dung |
|---|---|---|
| 4.0 | Lead | Hợp đồng v1.1 (shared, schema, migration, event), token giao diện, codemod màu |
| 4.1 | backend-core | ChecklistModule, test mention + màu list, e2e, seed |
| 4.2 | realtime-notifications | Presence, `checklist:changed`, `MENTIONED`, MailModule, Redis adapter + cache |
| 4.3 | frontend-shell | UI kit mới + chuyển động, auth, workspace, `/account`, dark mode, tiêu đề tab, trang lỗi |
| 4.4 | frontend-board | Board, card, modal, checklist, mention, presence, notifications, search, animation |
| 4.5 | files-devops | Quét bảo mật CI, Dependabot npm, vá `effect`, sao lưu DB, compose Redis/Mailpit |
| 4.6 | qa-docs | Playwright, đo p95, README + ảnh/GIF mới |

**DoD Giai đoạn 4 (= v1.1):** các US ở 4.12 đạt; gate + e2e + Playwright xanh trên CI; không còn cảnh báo bảo mật mức high trong dependency production; README có ảnh giao diện mới.

---

## 14. Quyết định kỹ thuật (ADR)

| # | Quyết định | Thay vì | Lý do | Đánh đổi |
|---|---|---|---|---|
| ADR-01 | Monorepo pnpm (`apps/web`, `apps/api`, `packages/shared`) | Hai repo riêng | Chia sẻ schema/type/event một nguồn; một PR thay đổi contract cả hai phía; CI một chỗ | Cấu hình build shared (ESM+CJS) phức tạp hơn một chút |
| ADR-02 | Zod schema dùng chung làm validation BE + FE | `class-validator` DTO ở Nest | Một nguồn sự thật, type suy ra tự động; zod 4 sinh JSON Schema cho Swagger | Mất tích hợp sẵn của Swagger với class DTO; phải viết pipe/decorator riêng |
| ADR-03 | Access token trong bộ nhớ + refresh token httpOnly cookie | Lưu JWT ở `localStorage` | XSS không đọc được refresh token; access token sống ngắn | Mỗi lần tải trang phải gọi `/auth/refresh`; xử lý nhiều tab |
| ADR-04 | Refresh token opaque, lưu hash trong DB, rotation + reuse detection theo family | Refresh token là JWT không lưu trạng thái | Thu hồi được, phát hiện bị đánh cắp, logout thật sự | Thêm một query DB mỗi lần refresh |
| ADR-05 | Same-origin qua Caddy (`/`, `/api`, `/socket.io`) | Web và API ở hai subdomain + CORS | Cookie first-party, không vướng chặn cookie bên thứ ba, cấu hình CORS đơn giản, một chứng chỉ | Web và API phải deploy chung một domain |
| ADR-06 | `position` là fractional index dạng chuỗi (thư viện `fractional-indexing`, base62, cột `COLLATE "C"`), bọc trong `packages/shared/src/position.ts` | Số nguyên index / float / tự viết thuật toán | Mỗi lần kéo chỉ cập nhật 1 dòng; chuỗi không cạn độ chính xác như float nên không cần rebalance; thư viện nhỏ, đã được kiểm chứng → nhanh hơn và ít lỗi hơn tự viết (Q12) | Phải sửa tay migration cho collation; key dài dần nếu chèn liên tục một chỗ (chấp nhận được); phụ thuộc thêm một package nhỏ |
| ADR-07 | Client gửi `afterCardId`/`afterListId`, **server tính** position | Client gửi position | Server là nguồn sự thật; tránh client gửi key sai/trùng; xử lý được thay đổi đồng thời | Client vẫn tự tính position tạm để hiển thị optimistic (dùng chung `position.ts`) |
| ADR-08 | Cho phép client tự sinh UUID khi tạo list/card/comment | ID tạm phía client rồi thay thế | Không phải ánh xạ temp-id ↔ real-id; có thể kéo/sửa card ngay khi request tạo chưa xong; retry an toàn (409 nếu trùng) | Phải validate uuid và xử lý `ID_ALREADY_EXISTS` |
| ADR-09 | Domain event nội bộ bằng `@nestjs/event-emitter`, emit sau commit | Service gọi thẳng gateway / Transactional Outbox | Core tách khỏi Realtime/Notifications, dễ test; không cần thêm hạ tầng | Nếu process chết giữa commit và emit thì mất event → chấp nhận vì client refetch khi reconnect; outbox ngoài phạm vi |
| ADR-10 | Mọi thay đổi đi qua REST, socket chỉ để server đẩy | Gửi mutation qua socket | Một đường validate/phân quyền/test; Supertest test được hết | Thêm một vòng HTTP so với socket thuần (không đáng kể) |
| ADR-11 | `clientMutationId` để bỏ qua echo | `socket.broadcast` loại trừ socket gửi | REST request không gắn với socket; vẫn cập nhật các tab khác của cùng user | Client phải giữ registry mutationId |
| ADR-12 | Trả 404 cho người ngoài workspace | 403 | Không lộ sự tồn tại của tài nguyên (chống dò ID) | Debug khó hơn một chút; phân biệt 403 chỉ dành cho thành viên |
| ADR-13 | Denormalize `cards.board_id` | Luôn join qua `lists` | Board detail, search, kiểm tra quyền, scheduler query nhanh và đơn giản | Phải đảm bảo nhất quán khi move (không cho move khác board) |
| ADR-14 | Upload đi qua API (multer memory → Cloudinary stream) | Signed direct upload từ trình duyệt | Kiểm tra quyền/size/MIME tập trung ở server; một request; dễ test với fake | Tốn băng thông VPS; giới hạn 10 MB giữ RAM ổn |
| ADR-15 | Scheduler bằng `setInterval` trong provider + `UPDATE … RETURNING` để chống trùng | `@nestjs/schedule` / hàng đợi (BullMQ) | Không thêm thư viện/hạ tầng; idempotent nhờ `due_reminder_sent_at` | Độ chính xác ±5 phút; chạy nhiều instance vẫn an toàn nhưng tốn query |
| ADR-16 | Hash mật khẩu bằng `crypto.scrypt` built-in | bcrypt / argon2 | Không có native dependency (Docker alpine gọn), thuật toán memory-hard được OWASP khuyến nghị | Ít "quen mắt" hơn bcrypt; phải tự định dạng chuỗi hash |
| ADR-17 | Tải toàn bộ board một lần (`GET /boards/:boardId`) | Phân trang card theo list | Đơn giản, kéo thả cần toàn bộ dữ liệu; giới hạn 500 card/board | Board rất lớn sẽ chậm (ngoài giả định) |
| ADR-18 | 1 instance API, Socket.IO không adapter | Redis adapter ngay từ đầu | Đủ cho demo; giảm vận hành | Muốn scale ngang phải thêm Redis (đã để ở điểm cộng) |
| ADR-19 | Logger built-in của Nest ở chế độ JSON | pino / winston | Không thêm thư viện; đủ cho `docker logs` | Ít tính năng (không redact tự động) → phải tuân thủ quy tắc không log bí mật |
| ADR-20 | Lời mời phải khớp email người chấp nhận; token chỉ là bộ định vị | Ai có link cũng vào được | Rò rỉ link không làm lộ workspace | Người dùng nhiều email phải đăng nhập đúng tài khoản |
| ADR-21 | i18n tự viết: `I18nProvider` + `useT()` + từ điển TS `vi`/`en`, định dạng bằng `Intl` | `react-i18next` | Chỉ 2 ngôn ngữ, không cần plural phức tạp hay tải từ điển động; khoá được TypeScript kiểm tra; không thêm thư viện | Tự viết nội suy tham số đơn giản (`{name}`); không có công cụ trích khoá |
| ADR-22 | Cờ tính năng runtime qua `GET /config` | Biến `VITE_*` build-time | Một image web build một lần dùng cho local-prod, fake VPS, VPS thật; thiếu Cloudinary/Google vẫn chạy được (tính năng tự ẩn) | Thêm một request khi khởi động app (cache vĩnh viễn) |
| ADR-23 | Deploy ảo: container "fake VPS" (`docker:dind` + OpenSSH) nhận deploy qua SSH bằng cùng `scripts/deploy.sh` với VPS thật; CD diễn tập end-to-end trên GitHub runner | Thuê VPS ngay / chỉ chạy `docker compose up` trên runner | Chưa có VPS/domain nhưng vẫn chứng minh được toàn bộ đường CD (SSH, pull image, migrate, health check, rollback); khi có VPS chỉ đổi secrets | Không có demo công khai trên Internet; HTTPS dùng CA nội bộ của Caddy (trình duyệt cảnh báo); DinD cần `--privileged` |
| ADR-24 | Activity log ghi bởi listener domain event, dữ liệu snapshot trong `jsonb`, câu chữ dựng ở client | Ghi trong service Core / lưu câu đã dựng sẵn | Core không biết đến activity; chỉ ghi khi đã commit; đổi ngôn ngữ không cần dịch lại dữ liệu | Nếu process chết sau commit có thể thiếu một dòng lịch sử (chấp nhận, như ADR-09) |
| ADR-25 | Token màu ngữ nghĩa + `data-tone` bằng biến CSS | Class Tailwind thô + `dark:` ở từng chỗ | Một nơi đổi cả sáng/tối; màu list truyền xuống con không cần prop | Phải nhớ không dùng màu thô |
| ADR-26 | Animation tự viết (CSS + WAAPI, kỹ thuật FLIP) | Framer Motion / auto-animate | Không thêm thư viện vào bundle, đúng stack đã khoá | Tự lo trạng thái thoát (unmount) |
| ADR-27 | `checklist:changed` gửi cả checklist (≤ 100 mục) | Event riêng cho từng thao tác | Idempotent, client không phải ghép thứ tự; dữ liệu nhỏ | Tốn băng thông hơn một chút |
| ADR-28 | Mention lưu ở bảng nối, nội dung vẫn là plain text `@tên` | Cú pháp đặc biệt trong nội dung | Không cần parser, comment cũ vẫn đúng | Đổi tên hiển thị thì mention cũ không còn được tô nổi |
| ADR-29 | Presence tính từ socket đang ở trong room (`fetchSockets`) | Bảng/khoá Redis riêng | Không có trạng thái phải dọn; chạy đúng qua Redis adapter | Mỗi lần vào/rời phải đếm lại room |
| ADR-30 | Redis là tuỳ chọn (`REDIS_URL`): Socket.IO adapter + cache | Bắt buộc Redis | Chạy thử vẫn một lệnh, không thêm container | Hai cấu hình phải test. Pub/sub không bảo đảm gửi tới: nếu lệnh thu hồi quyền bị mất khi Redis sập, người đã bị xoá có thể còn nhận sự kiện của board đang mở trên instance khác tới lần quét kế tiếp (45 s); `board:join` và REST luôn kiểm tra database nên từ chối ngay |
| ADR-31 | Cache phần chung của board detail với số phiên bản trong khoá, tăng phiên bản sau commit, TTL ngắn; quyền và `myRole` **không** cache | Xoá khoá khi có thay đổi | Người đọc chậm không ghi đè dữ liệu cũ lên dữ liệu mới | Redis lỗi → đọc thẳng DB, chỉ log |
| ADR-32 | Playwright cho luồng chính (Chromium) | Chỉ kịch bản thủ công 11.4 | Bắt được lỗi chỉ thấy trên trình duyệt thật, gồm real-time hai người | CI lâu hơn vài phút |

---

## 15. Giả định & câu hỏi mở

### 15.1. Giả định (đang áp dụng trong tài liệu; đổi thì cập nhật các mục liên quan)

| # | Giả định | Ảnh hưởng tới |
|---|---|---|
| A1 | Các thư viện nhỏ sau **không** bị coi là "công nghệ lớn" và được dùng: `@nestjs/passport`, `passport-jwt`, `passport-google-oauth20`, `@nestjs/jwt`, `@nestjs/throttler` (rate limit), `helmet`, `cookie-parser`, `multer` (có sẵn trong `@nestjs/platform-express`), `cloudinary` SDK, `fractional-indexing`, `ts-jest`, ESLint, Prettier. Từ v1.1: `nodemailer` + container Mailpit, `ioredis` + `@socket.io/redis-adapter`, `@fontsource/be-vietnam-pro`, Playwright (dev). Fake VPS dùng image chính thức `docker:27-dind` + OpenSSH. | 6.2, 10, 11, 12 |
| A2 | Node.js 24 LTS, PostgreSQL 16, zod 4 (cần `z.toJSONSchema`), Prisma bản stable mới nhất tại Giai đoạn 0; phiên bản cụ thể chốt trong `package.json`. | Toàn bộ |
| A3 | Web và API chạy cùng một origin sau Caddy; một máy chủ (hiện là fake VPS), một instance API. | 6.1, 12 |
| A4 | Mọi thành viên workspace thấy mọi board; không có board riêng tư. | 3, 8 |
| A5 | Không làm email ở V1: lời mời hoạt động bằng thông báo in-app + link copy. | 5.4, US-WS-04 |
| A6 | Đăng ký bằng mật khẩu **không** xác minh email. Rủi ro "pre-account takeover" được chặn bằng: khi Google liên kết vào tài khoản có `emailVerifiedAt = null` thì **vô hiệu mật khẩu** và **thu hồi mọi phiên** (Q1). Người dùng mất đăng nhập bằng mật khẩu sẽ dùng Google (không có chức năng đặt lại mật khẩu). | US-AUTH-05 |
| A7 | Cộng tác chỉ trong phạm vi một workspace; `MEMBER` sửa được mọi card nhưng chỉ xoá card và sửa board do mình tạo; chỉ `OWNER`/`ADMIN` xoá list/board/label (Q3). | 3.2 |
| A8 | Hạn chót gồm ngày + giờ; "sắp đến hạn" = trong 24 giờ tới; job chạy mỗi 5 phút. | US-CARD-02, US-NOTI-03 |
| A9 | Token hết hạn giữa chừng không ngắt socket đang mở (quyền được kiểm khi join và khi bị xoá khỏi workspace). | 9.1 |
| A10 | Tạo board mới **không** broadcast real-time (không có room workspace); danh sách board refetch khi focus/điều hướng. | 9.4 |
| A11 | File đính kèm là URL public khó đoán trên Cloudinary (không signed URL). | 10.1 S12 |
| A12 | UI song ngữ vi/en, mặc định theo ngôn ngữ trình duyệt, lưu theo tài khoản; code, API, log tiếng Anh. | 4.10, 6.4, 10.6 |
| A13 | Frontend có test Vitest cho logic thuần và, từ v1.1, Playwright cho luồng chính; phần còn lại đảm bảo bằng typecheck (gồm khoá i18n), lint, kịch bản thủ công. | 11 |
| A14 | Seed dùng email miền `taskflow.test` (không gửi mail thật được), mật khẩu từ `SEED_DEMO_PASSWORD`. | 4.9, 12 |
| A15 | Lọc trên board làm ở client (dữ liệu board đã tải đủ); tìm kiếm workspace làm ở server bằng `ILIKE`. | 4.6, 8.8 |
| A16 | Khi đang bật bộ lọc trên board, kéo thả bị tắt. | US-SEARCH-01 |
| A17 | v1.0 **không** có demo công khai trên Internet: nhà tuyển dụng chạy local bằng Docker (`.env.demo`) hoặc xem GIF/video trong README. | 2.4, 12, 13 |
| A18 | Image trên GHCR để **public** (mã nguồn đã public trên GitHub, image không chứa bí mật). | 12.8 |
| A19 | Google OAuth và Cloudinary là tuỳ chọn khi chạy: thiếu cấu hình thì tính năng tự ẩn (`GET /config`), phần còn lại vẫn chạy đủ. | 8.8, 12.1 |

### 15.2. Quyết định đã chốt (2026-12-12)

| # | Câu hỏi | Quyết định | Người quyết | Lý do / mục bị ảnh hưởng |
|---|---|---|---|---|
| Q1 | Google trùng email với tài khoản mật khẩu chưa xác minh: xoá mật khẩu hay chỉ thu hồi phiên? | **Vô hiệu mật khẩu (`passwordHash = null`) + thu hồi mọi phiên**, hiện thông báo một lần | Architect (được giao) | Chỉ thu hồi phiên thì kẻ đăng ký trước vẫn đăng nhập lại được bằng mật khẩu đã đặt. Google đã chứng minh quyền sở hữu email nên tài khoản thuộc về người dùng Google. US-AUTH-05, 5.2, 11.2, A6 |
| Q2 | Chấp nhận lời mời có bắt buộc email khớp? | **Có** | Chủ dự án | ADR-20, US-WS-05 |
| Q3 | `MEMBER` có được xoá card / sửa board của người khác? | **Không**; chỉ thành viên cùng nhóm (workspace) mới sửa được nội dung của nhau | Chủ dự án | Giữ ma trận 3.2; đã ghi nguyên tắc ở 3.1. Xác nhận cách hiểu "nhóm" ở 15.3 |
| Q4 | Domain/VPS, GHCR public/private? | Chưa có → **deploy ảo bằng Docker** (fake VPS DinD + SSH); GHCR **public** | Chủ dự án + Architect | Mục 12 viết lại, ADR-23, A17, A18 |
| Q5 | Email trong V1? | **Không**. Điểm cộng GĐ3: Nodemailer → Mailpit | Architect (được giao) | Chưa có domain nên không gửi thư thật đáng tin (SPF/DKIM); lời mời đã chạy bằng in-app + link. 2.3, 12.2 |
| Q6 | Giới hạn upload, video? | **10 MB**, giữ whitelist ở US-FILE-01, **không** video | Architect (được giao) | Khớp giới hạn gói free của Cloudinary cho ảnh/raw; video nặng và ít giá trị cho demo. 2.4 |
| Q7 | Ngôn ngữ UI? | **Cả tiếng Việt và tiếng Anh**, đổi qua lại | Chủ dự án | F-I18N-1, US-I18N-01, ADR-21, `users.locale` |
| Q8 | Deadline? | **Không có** → bỏ ước lượng thời gian, giai đoạn kết thúc theo DoD | Chủ dự án | Mục 13 |
| Q9 | Reset dữ liệu demo mỗi ngày? | **Không** | Chủ dự án | Demo chạy local nên mỗi người có dữ liệu riêng. US-DEMO-01 |
| Q10 | Nới rate limit cho demo? | **Giữ ngưỡng**, cho ghi đè bằng env `THROTTLE_*`; thêm `POST /auth/demo-login` 20/phút/IP | Architect (được giao) | Demo chạy local nên không có chuyện nhiều người chung IP; env đủ linh hoạt khi lên VPS. 10.1 S8, 12.1 |
| Q11 | Activity log? | **Có, ở Điểm cộng**, ưu tiên đầu tiên của GĐ3 (trước Redis/email) | Architect (được giao) | Nhà tuyển dụng dễ thấy, thể hiện kiến trúc domain event; không đưa vào V1 để V1 gọn. US-ACT-01, 7.2, 8.9, 9.4, ADR-24 |
| Q3b | "Nhóm" ở Q3 là gì? | **Nhóm = workspace**; không có khái niệm nhóm con (team) | Chủ dự án | Giữ nguyên mô hình dữ liệu và ma trận 3.2; nhóm con (`teams`, `team_members`) thuộc ngoài phạm vi (2.4) |
| Q12 | `fractional-indexing` hay tự viết? | **Dùng thư viện**, bọc trong `position.ts` + unit test | Architect (đồng ý với chủ dự án) | Nhanh hơn, đã được kiểm chứng. ADR-06 |
| Q13 | Demo công khai trên Internet sau v1.0? | **Không**; chỉ chạy local + GIF/video | Chủ dự án | A17; mục 12.9 giữ làm hướng dẫn khi đổi ý |
| Q14 | Đã có tài khoản Cloudinary / Google Cloud OAuth client? | **Chưa** → chủ dự án tạo OAuth client trong GĐ1 (WP 1.10), tài khoản Cloudinary free trong GĐ2 (WP 2.9). Trước khi có, hai tính năng tự tắt (A19), không chặn việc code các phần khác | Chủ dự án | 13, 12.1 |

### 15.3. Câu hỏi còn mở

Không còn câu hỏi mở (2026-12-12). Câu hỏi mới phát sinh khi code được thêm vào đây với số tiếp theo (Q15, …) kèm mặc định đề xuất.

| # | Câu hỏi | Quyết định (Lead, 2026-12-12) | Lý do |
|---|---|---|---|
| Q15 | Chốt phiên bản cụ thể (A2) | NestJS **11** (không dùng 12), TypeScript **5.9**, ESLint **9**, Prisma **7.10** (generator `prisma-client`, CJS, `@prisma/adapter-pg`, `prisma.config.ts`), React 19, React Router 8, Vite 8, Tailwind 4, Jest 30 | Nest 12 chỉ có ESM → xung đột Jest/ts-jest (CJS); TS 7 chưa được ts-jest/typescript-eslint hỗ trợ; `eslint-plugin-react` (rule `jsx-no-literals`) chưa hỗ trợ ESLint 10 |
| Q16 | `RequestIdInterceptor`/`LoggingInterceptor` (6.2, 10.4) | Làm bằng **Express middleware** (`common/interceptors/request-id.middleware.ts`, `request-logger.middleware.ts`), đăng ký trong `app.setup.ts` | Guard chạy trước interceptor: request bị JwtAuthGuard từ chối vẫn phải có `requestId` và được log |
| Q17 | Dev compose tên file | Giữ `docker-compose.yml` như mục 12.2 | Thống nhất với lệnh `docker compose up -d` trong tài liệu |
| Q18 | Refresh/logout: Origin sai và token bị revoke không có successor | Origin thiếu/lạ → `403 FORBIDDEN`; token revoke bởi logout → `401 REFRESH_TOKEN_INVALID` | S4 không nêu mã lỗi; US-AUTH-04 AC2 yêu cầu INVALID sau logout |
| Q19 | Logout có thu hồi cả family? / form resolver / vị trí provider | Logout thu hồi **cả family**; web dùng `zodFormResolver` tự viết; AuthProvider/SocketProvider trong `AppRoot` | Chặn race logout ↔ refresh đang chạy (token C2 sống sót); không thêm dependency; AuthProvider cần router |
| Q20 | Login CSRF; callback khi tắt Google | Kiểm tra `Origin` (403 FORBIDDEN) cho **mọi** `POST /auth/*` (register, login, demo-login, refresh, logout); callback khi chưa cấu hình Google → `?error=OAUTH_DISABLED` | Chặn ép đăng nhập vào tài khoản kẻ tấn công/demo; mã lỗi đã có sẵn |
| Q21 | Image API < 250 MB (12.4) | Chấp nhận ~400 MB; build dùng `pnpm deploy --legacy` | Base `node:24-alpine` đã 244 MB; Prisma CLI (cần cho `migrate deploy`) ~60 MB |
| Q22 | Tin cậy của CD + host key VPS thật | CD chỉ chạy khi CI là `push` từ chính repo (không từ fork) hoặc `workflow_dispatch` trên `main`; thêm secret `VPS_KNOWN_HOSTS`, không TOFU | Fork có nhánh tên `main` có thể kích hoạt `workflow_run` và đẩy image độc; runner tạm thời không có known_hosts |
| Q23 | §10.2 "tối đa 4 query" cho board detail | Hiểu là **số lượng câu SQL cố định, không phụ thuộc số list/card** (không N+1); hiện ~7 câu do Prisma tách nested select | `relationJoins` đang tắt; mục tiêu thật là tránh N+1 |
| Q24 | Mapper `AttachmentDto` dùng chung | `cards/card.mappers.ts` (`toAttachmentDto`) là bản duy nhất; files-devops import khi làm WP 2.5 | Tránh 2 bản map URL thumbnail |
