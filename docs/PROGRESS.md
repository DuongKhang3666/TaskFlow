# TaskFlow — Tiến độ

> Chỉ Lead cập nhật, ngay sau mỗi lần merge vào `main` (agent gửi sẵn mục nhật ký trong báo cáo). Mục mới nhất ở trên cùng.

## Trạng thái

| Giai đoạn | WP                                                                               | Agent                                      | Trạng thái                    |
| --------- | -------------------------------------------------------------------------------- | ------------------------------------------ | ----------------------------- |
| 0         | Thiết lập đội agent + quy tắc (`CLAUDE.md`, `.claude/agents/`, `docs/AGENTS.md`) | Lead                                       | done                          |
| 0         | 0.1 Monorepo + tooling                                                           | Lead                                       | done                          |
| 0         | 0.2 `packages/shared`                                                            | Lead                                       | done                          |
| 0         | 0.3 API skeleton (+ AccessService, guard, test helpers)                          | Lead + backend-core, backend-auth, qa-docs | done                          |
| 0         | 0.4 Web skeleton (+ api-client, i18n, UI kit)                                    | Lead + frontend-shell                      | done                          |
| 0         | 0.5 Docker + CI                                                                  | files-devops                               | done                          |
| 1         | 1.1 Auth backend                                                                 | backend-auth                               | done                          |
| 1         | 1.2 Auth frontend                                                                | frontend-shell                             | done                          |
| 1         | 1.3 Workspaces/Members/Invitations backend                                       | backend-core                               | done                          |
| 1         | 1.4 Workspaces frontend                                                          | frontend-shell                             | done                          |
| 1         | 1.5 Boards/Lists/Cards backend                                                   | backend-core                               | done                          |
| 1         | 1.6 Board UI + dnd                                                               | frontend-board                             | done                          |
| 1         | 1.7 Real-time (backend + frontend)                                               | realtime-notifications, frontend-board     | done                          |
| 1         | 1.8 Seed + integration test                                                      | qa-docs                                    | done                          |
| 1         | 1.9 Fake VPS + deploy + CD                                                       | files-devops                               | done (CI/CD xanh trên GitHub) |
| 1         | 1.10 Google OAuth client                                                         | Chủ dự án                                  | done (chờ thử đăng nhập thật) |
| 2         | 2.1 Card detail backend (assignees, labels)                                      | backend-core                               | done                          |
| 2         | 2.2 CardModal frontend                                                           | frontend-board                             | done                          |
| 2         | 2.3 Comments (backend + frontend)                                                | backend-core, frontend-board               | done                          |
| 2         | 2.4 Notifications (backend + frontend)                                           | realtime-notifications, frontend-board     | done                          |
| 2         | 2.5 Attachments                                                                  | files-devops                               | done                          |
| 2         | 2.6 Lọc board + search                                                           | backend-core, frontend-board               | done                          |
| 2         | 2.7 Transfer ownership                                                           | backend-core, frontend-shell               | done                          |
| 2         | 2.8 Integration test GĐ2                                                         | qa-docs                                    | done                          |
| 2         | 2.9 Tài khoản Cloudinary                                                         | Chủ dự án                                  | done                          |
| 3         | 3.1–3.6 Hoàn thiện (3.7 Redis, 3.8 Mail: chuyển sang 4.2)                        | nhiều agent                                | done (`v1.0`)                 |
| 4         | 4.0 Hợp đồng v1.1, token giao diện                                               | Lead                                       | done                          |
| 4         | 4.1 Checklist, mention, màu list, seed                                           | backend-core                               | done                          |
| 4         | 4.2 Presence, mail, Redis                                                        | realtime-notifications                     | done                          |
| 4         | 4.3 Giao diện khung, auth, workspace, dark mode                                  | frontend-shell                             | done                          |
| 4         | 4.4 Giao diện board, card, checklist, animation                                  | frontend-board                             | done                          |
| 4         | 4.5 Quét bảo mật, sao lưu, compose                                               | files-devops                               | done                          |
| 4         | 4.6 Playwright, p95, README                                                      | qa-docs                                    | done                          |

Trạng thái hợp lệ: `todo` · `in progress` · `review` · `done`.

## Nhật ký

### 2026-12-22 — Giai đoạn 4 (v1.1), đợt 2: 4.2, 4.4, 4.6 (Lead)

- **4.2 (realtime-notifications, merge 16c2224):** `checklist:changed`, `presence:updated`, thông báo MENTIONED, email tuỳ chọn, Redis tuỳ chọn (Socket.IO adapter, cache board, quét phòng 45 s, client tự kết nối lại sau sự cố). Review đã sửa: access token bị phát qua Redis pub/sub; người bị xoá vẫn nhận sự kiện sau khi Redis hồi phục.
- **4.4 (frontend-board, merge 23b74a4):** board và cửa sổ card theo mẫu đã duyệt (sáng/tối, 390 px), checklist, nhắc tên, người đang xem, chuyển động, phím tắt, màu list. Review đã sửa: checklist không kéo được bằng cảm ứng; trùng tên thì báo nhầm người; cùng 9 điểm nhỏ. Web 257 test.
- **4.6 (qa-docs):** `apps/e2e` (35 test Playwright: hai người dùng, mất mạng rồi có lại, bàn phím, vai trò, dark mode, reduced motion, 390 px, axe), `scripts/bench.mjs`, `docs/PERFORMANCE.md`, README + ảnh/GIF mới.
- **GitHub:** CI (có Playwright) và Security xanh ngay lần chạy đầu. CodeQL báo 3 điểm: regex trong `origin.guard.ts` chậm khi header có rất nhiều dấu `/` (đã sửa); 2 cảnh báo cookie là báo nhầm (`httpOnly` luôn bật, `Secure` theo `COOKIE_SECURE`, đều có test).
- **R6:** test ngắt mạng phải tự cắt WebSocket (`setOffline` không đóng socket đang mở); đã thử tắt phần tải bù thì test trượt đúng như mong đợi.
- **Lead:** nút tài khoản lấy tên từ nội dung (WCAG 2.5.3); CI build web ở chế độ production cho Playwright; thêm test R1, R6.
- **Kiểm tra trên main sau 4.2:** API 1042, shared 109, e2e 865 (có Redis).
- **Follow-up:** thử trên điện thoại thật, Firefox, Safari, trình đọc màn hình; `pg` cảnh báo truy vấn chồng nhau phát ra từ bên trong Prisma (chỉ cần xử lý khi lên pg 9); chưa đo hiệu năng trên máy 2 vCPU.

### 2026-12-22 — Giai đoạn 4 (v1.1), đợt 1: 4.0, 4.1, 4.3, 4.5 (Lead)

- **4.0 Hợp đồng (Lead, 61e2aca):** spec 1.3; migration `20261222000000_v1_1` (màu list, checklist, mention, `email_notifications`); schema, DTO, event và mã lỗi mới trong shared; token màu + font Be Vietnam Pro; mẫu giao diện đã duyệt ở `docs/design/`.
- **4.1 (backend-core, merge 8876cc7):** 4 route checklist (tối đa 100 mục, khoá dòng card), mention trong bình luận (chỉ người mới được nhắc phải là thành viên), seed có checklist/mention/màu. Review: APPROVE. Sau merge: unit API 961, e2e 834/834.
- **4.3 (frontend-shell, merge 7e310bf):** UI kit mới, đăng nhập/đăng ký theo mẫu, workspace, thành viên, lời mời, `/account`, trang lỗi, dark mode không nháy (`/theme.js`), tiêu đề tab. Sửa lỗi đăng nhập demo không vào thẳng workspace demo. Review đã sửa: trả focus khi đóng dialog, `?next=/login` gây trang trắng. Web 195 test.
- **4.5 (files-devops, merge 25cd1c9):** `security.yml` (audit, CodeQL, Trivy), job Playwright, Redis trong CI, Dependabot npm, vá `effect` + `mysql2`, `backup-db.sh` / `restore-db.sh`, profile Redis/Mailpit. Review chặn được lỗi `caddy validate` ghi khoá CA vào image web trước khi merge.
- **Lead:** `SMTP_USER`/`SMTP_PASS` (tuỳ chọn, đi theo cặp); giới hạn 20 lời mời/phút/user (`THROTTLE_INVITE_PER_MIN`); UUID được đổi về chữ thường ngay ở schema.
- **Follow-up:** một test bình luận (body trống → 400) từng đỏ một lần rồi xanh khi chạy lại, chưa rõ nguyên nhân.

### 2026-12-15 — Round H: Giai đoạn 3 xong (`v1.0`) (Lead)

- **3.1 Swagger (qa-docs, merge qa-docs/3.1-3.5-swagger-coverage):** ~65 endpoint có summary, schema thành công (sinh từ zod shared qua `z.toJSONSchema`), ví dụ lỗi theo mã, `bearerAuth` qua `@ApiSecured()`. Helper ở `common/swagger/api-docs.ts` (Lead sở hữu). `swagger.e2e-spec.ts` chặn route mới thiếu tài liệu. Lead bổ sung VALIDATION_ERROR cho route upload.
- **3.3 README (qa-docs, merge qa-docs/3.3-readme-fix 8f55a32):** README tiếng Anh: demo 1 lệnh (đã chạy thật từ image GHCR), sơ đồ kiến trúc, ERD, CD + fake VPS, bảng kỹ năng ↔ code, ADR, bảo mật. `docs/media/RECORDING.md` hướng dẫn quay GIF R2/R5/R13.
- **3.4 seed:** đủ 2 board / 30 card / 4 vai trò; thêm 123 dòng activity.
- **3.5:** coverage service API ~98,5% statements / 92,5% branches, shared ~95%; ngưỡng 70% bật trong CI (`test:cov`). `EXPLAIN ANALYZE` trên 200k card: search ILIKE ~80 ms → ~3 ms nhờ index `pg_trgm` (migration `20261215000000_cards_search_trgm`).
- **3.6 follow-ups:** frontend-board (skeleton theo UI kit, `cardCount` cho LIST_DELETED, ~100 test Vitest mới), frontend-shell (retry socket chỉ khi token đổi và reset khi đổi phiên, trang lỗi trung tính, `errorPage.*`, Skeleton `shape="circle"`, demo vào workspace cũ nhất).
- **3.2 follow-ups (realtime-notifications):** dùng `ActivityDataByType` từ shared; P2003 trên actor → ghi `actorId=null`; DueSoonScheduler chạy lượt đầu 5 s sau khi boot.
- **Kiểm tra:** gate xanh, e2e 781/781, web 150 test, CI/CD xanh.
- **Follow-up:** quay GIF/ảnh (chủ dự án); thêm LICENSE (chờ chủ dự án); đăng nhập Google thật; GHCR public; e2e tất định cho nhánh P2003 của activity; tìm open handle khi chạy coverage (`--detectOpenHandles`); 3.7 Redis, 3.8 Mail (tuỳ chọn).

### 2026-12-14 — Round G (GĐ3): WP 3.2 nhật ký hoạt động, 3.4 demo login, 3.6 polish (Lead)

- **Contract (Lead):** model `Activity` + enum `ActivityType` (17 loại), migration `20261214000000_activities`; `ActivityDataByType` trong shared (df14b23); `DomainEvents.emitAsync`; spec §5.6 ghi rõ `activity:created`/`notification:created` không áp dụng quy tắc bỏ echo (32f4407); CI chạy test web (987f576).
- **realtime-notifications** `realtime-notifications/3.2-activities` (merge 12813ad): ActivitiesListener ghi activity từ 14 domain event sau commit (retry `cardId=null` khi P2003), `GET /boards/:boardId/activities`, `GET /cards/:cardId/activities` (cursor 20, mới nhất trước), socket `activity:created`.
- **frontend-board** `frontend-board/3.2-activity-ui-polish` (merge 3398b7f): panel "Hoạt động" ở board, tab "Bình luận | Hoạt động" trong modal card, câu vi/en cho 17 loại, cập nhật live; skeleton/empty state board, list, modal; phím `/`; sửa ghim card mới khi lọc và lỗi "Xem thêm" (GĐ2).
- **frontend-shell** `frontend-shell/3.4-3.6-demo-polish`: demo login vào thẳng workspace demo, Vitest + 44 test web, skeleton UI kit, trang 404/500, focus khi đổi trang, xoá PlaceholderPage, kết nối lại socket một lần sau UNAUTHORIZED.
- **qa-docs** `qa-docs/3.2-activities-e2e-fix`: helper e2e bỏ qua `activity.created`/`activity:created` mặc định (giữ kiểm tra cô lập notification), `activities.e2e-spec.ts` (16 test, gồm "mutation lỗi → không có activity"), 2 route vào access matrix. **e2e 773/773.**
- **Lead fix:** thời gian tương đối không còn hiện "sau 9 giây nữa" cho sự kiện vừa tạo (0fa3444). Đã thử 2 người dùng trên trình duyệt: panel hoạt động cập nhật live.
- **Follow-up:** skeleton của activity/card/comment chuyển sang `components/ui/Skeleton` (reduced motion); spec Vitest cho `activities-cache`, `activity-text`, `boardFilterKey`; bỏ `activity-data.ts` cục bộ ở API, dùng type shared; tiêu đề vi trang lỗi trung tính hơn; socket chỉ retry khi token thật sự đổi; `LIST_DELETED.cardCount` chưa hiển thị.

### 2026-12-14 — Round F: Giai đoạn 2 xong (`v0.2`) (Lead)

Merge `frontend-board/2.6-filters-search`; Lead `83fb30c` thêm tab "Tìm kiếm" vào điều hướng workspace. Gate xanh, e2e 750/750; CI + CD của bản Round E (`5843495`) xanh, deploy-rehearsal chạy lại được sau khi sửa `multer`.

- **2.6 web (frontend-board):** thanh lọc board (từ khoá, nhãn, người được giao gồm Tôi/Chưa gán, hạn overdue/next24h/next7d/none, hoàn thành; state trên URL; "x/y card"; đang lọc thì tắt kéo card, kéo list vẫn được). Trang `/w/:workspaceId/search` (debounce, ≥ 2 ký tự, lọc theo board/người/nhãn/hạn/hoàn thành, kết quả kèm board · list, 20/trang, mở modal card). Kèm 3 follow-up review (refetch chỉ thread comment, panel chuông đóng khi mất focus, tab Chưa đọc ẩn mục đã đọc).
- **Kiểm thử thật (Lead):**
  - Upload Cloudinary thật qua API: ảnh (`image`) tải được từ CDN, file text (`raw`), xoá file và xoá workspace dọn asset.
  - Trình duyệt (user A) + API (user B, 2 tài khoản test tạm, đã xoá): B comment, giao card cho A, tạo + gắn nhãn, upload ảnh, chuyển card sang list khác → A thấy tất cả ngay không reload; chuông 2 thông báo đúng câu tiếng Việt. Không có lỗi console (trừ 401 lúc chưa đăng nhập).
- **Follow-up (không chặn):** pin card mới tạo khi URL có id lạ (so sánh filter theo key ổn định); lỗi "Xem thêm" ở trang tìm kiếm cần hiển thị; xoá `PlaceholderPage` + key i18n thừa; web chưa có test runner (đề xuất Vitest ở GĐ3); contract `commentCount`/`attachmentCount` tuyệt đối; pg_trgm cho search (WP 3.5). Đăng nhập Google thật vẫn chờ chủ dự án thử.
- **Contract:** không đổi.

### 2026-12-14 — Round E (GĐ2) xong: WP 2.3/2.4 web, 2.6 API, 2.8 e2e (Lead)

Merge vào `main`: `backend-core/2.6-search`, `qa-docs/2.8-phase2-e2e`, `frontend-board/2.3-2.4-comments-bell-v2` (`e7c34e8`); Lead `0317ef6` thêm `multer` làm dependency trực tiếp của api. Gate xanh, e2e **750/750** (17 suite).

- **2.6 API (backend-core):** `GET /workspaces/:workspaceId/search/cards` (q ILIKE tên/mô tả, escape wildcard; lọc boardId, assigneeId uuid|me, labelId, due overdue|next24h|next7d|none, completed; cursor updatedAt,id; 20/50). Một `$queryRaw` tham số hoá. Gán người/nhãn giờ bump `cards.updated_at`; bỏ `Promise.all` trên tx.
- **2.8 (qa-docs):** e2e labels, card details, comments, attachments (Cloudinary giả), notifications + DueSoonScheduler, socket GĐ2, search; ma trận access phủ mọi route mới. Không tìm ra bug. Seed đã đủ nhãn/hạn/người được giao/comment/thông báo.
- **2.3 + 2.4 web (frontend-board):** comment trong modal card (mới nhất trước, 20/trang, tạo optimistic bằng client id, sửa của mình, xoá theo quyền, "(đã sửa)", realtime + badge số comment); chuông thông báo ở header (badge chưa đọc realtime, tab Tất cả/Chưa đọc, đánh dấu đã đọc + điều hướng, đánh dấu tất cả, "card không còn tồn tại"). Kèm các sửa review của 2.2 (CSS.escape, RESYNC_CODES, DueDatePicker react-hook-form, khôi phục nhãn đúng vị trí).
- **Sự cố:** CD của bản Round D (`22b4b70`) hỏng ở deploy-rehearsal vì `Cannot find module 'multer'`; deploy.sh tự rollback đúng. Đã sửa ở `0317ef6`.
- **Follow-up:** web: comment event khi thread đang tải chỉ nên refetch thread; panel chuông đóng khi focus ra ngoài; tab "Chưa đọc" bỏ mục vừa đọc. Contract đề xuất (reviewer đồng ý): `commentCount`/`attachmentCount` tuyệt đối trong payload `comment:*`/`attachment:*`. GĐ3: EXPLAIN + pg_trgm cho search. Còn lại của GĐ2: UI lọc board + WorkspaceSearchPage (2.6), chạy kịch bản 2 trình duyệt R1–R13, upload Cloudinary thật.
- **Contract:** không đổi.

### 2026-12-13 — Round D (GĐ2) xong: WP 2.1, 2.2, 2.3 BE, 2.4 BE, 2.5, 2.7 (Lead)

Merge vào `main`: `14c772e` (2.7 web), `2a194e8` (2.1 + 2.3 BE), `b596f44` (2.5), merge 2.4, merge 2.2; Lead: `7d39af3` gắn `CardAttachments` vào modal, `545ce40` `DomainEvents.emitAsync` (scheduler dùng nó), `209a4fc` spec §5.8 `resource_type` image/raw. Gate + e2e 508/508 xanh.

- **2.1 + 2.3 BE (backend-core, `backend-core/2.1-card-details-comments-impl`):** labels CRUD (`POST /boards/:id/labels`, `PATCH/DELETE /labels/:id`, xoá chỉ OWNER/ADMIN), `PUT/DELETE /cards/:id/assignees/:userId` (422 `ASSIGNEE_NOT_MEMBER`), `PUT/DELETE /cards/:id/labels/:labelId` (422 `LABEL_BOARD_MISMATCH`), comments (list cursor 20/50, tạo, sửa chỉ tác giả, xoá theo quyền). Link idempotent, không emit khi no-op. 2.7 backend đã có sẵn, đúng spec.
- **2.4 BE (realtime-notifications):** NotificationsModule (CARD_ASSIGNED, COMMENT_ADDED, WORKSPACE_INVITED, CARD_DUE_SOON; không báo cho actor, chỉ thành viên hiện tại), DueSoonScheduler claim nguyên tử, API `GET /notifications`, `/unread-count`, `PATCH /:id/read`, `POST /read-all`. RealtimeListener phát mọi sự kiện GĐ2 (§9.4), `notification:created` tới `user:{id}`.
- **2.5 (files-devops, `files-devops/2.5-attachments-wt`):** upload qua API (multer memory, 413/415/502/503, 30/phút/user, guard trước multer), xoá theo quyền, cleanup listener khi xoá card/list/board/workspace; web `CardAttachments` (dropzone, progress, thumbnail). Lệch spec có chủ đích: `resource_type` image/raw thay cho auto (đã sửa spec).
- **2.2 (frontend-board):** route modal `/b/:boardId/c/:cardId`, mô tả, hạn + hoàn thành, AssigneePicker, LabelPicker (tạo/sửa/xoá), badge trên CardItem, optimistic + rollback, realtime cho nhãn/người được giao.
- **2.7 web (frontend-shell, `frontend-shell/2.7-transfer-ownership-ui`):** nút chuyển quyền owner + xác nhận; handshake socket `UNAUTHORIZED` là kết thúc (không lặp reconnect).
- **Follow-up:** web: `focusCardOpener` cần `CSS.escape`; thêm `ASSIGNEE_NOT_MEMBER`/`LABEL_BOARD_MISMATCH` vào `RESYNC_CODES`; DueDatePicker dùng react-hook-form; socket nên thử reconnect khi có token mới; resync board sau khi chuyển quyền. API: `Promise.all` trên `tx` → await tuần tự; link không bump `cards.updated_at`; scheduler chạy 1 lượt sau boot; (tuỳ chọn) unique index WORKSPACE_INVITED. Contract đề xuất chưa quyết: `createLabelSchema.id?`, `LabelDto.updatedAt`, NotificationDto discriminated. qa-docs dùng các draft e2e trong scratchpad cho WP 2.8. Chưa thử trên trình duyệt; chưa upload Cloudinary thật.
- **Contract:** `DomainEvents.emitAsync` (thêm, không phá vỡ).

### 2026-12-13 — Round C xong: WP 1.7 realtime, WP 1.8 seed + e2e, WP 1.9b smoke (Lead)

- `main` (63bce89): gate xanh; e2e 10 suite / 508 test xanh (Postgres thật + socket.io-client thật). Lead thử trình duyệt: board seed hiện "Trực tiếp"; user khác tạo card + đổi tên board qua API → hiện ngay không reload; xoá thành viên → bị đưa về `/w` + toast.
- **WP 1.7 backend** (realtime-notifications): nhánh `1.7-realtime-backend` (review APPROVE), `1.7b-review-followups`, `1.7c-missing-payload-ack`. Gateway `/socket.io`, handshake `AUTH_TOKEN_EXPIRED`/`UNAUTHORIZED`, `board:join` qua AccessService (NOT_FOUND đồng nhất), map đủ bảng 9.4 + envelope, thu hồi quyền rời room trước khi phát `workspace:access_revoked`, chống race join↔revoke (revision theo user), chống spam (RATE_LIMITED, ngắt khi vượt 10×), socket.io ghim 4.8.3.
- **WP 1.7 frontend** (frontend-board): `frontend-board/1.7-realtime-ui` (review CHANGES REQUESTED → đã sửa: resync không bị mất khi GET bị huỷ, offline hiện "Đang kết nối lại…", dọn cache theo prefix). `useBoardRealtime` (join trước GET, re-join + refetch khi reconnect, backoff cho ack tạm), reducer thuần `apply-board-event.ts`, tombstone 60 s, `ConnectionIndicator`. Lead mount `useWorkspaceRealtime()` trong AppLayout.
- **WP 1.8** (qa-docs): seed demo (`pnpm api db:seed`; 4 user `@taskflow.test`, mật khẩu `SEED_DEMO_PASSWORD`; 2 board, 30 card); e2e `boards-lists`, `cards` (50 move ngẫu nhiên, SQL board detail với dữ liệu con thật), ma trận access đủ route, `realtime.e2e-spec.ts` (69 test).
- **WP 1.9b** (files-devops): `smoke.sh` gửi `Origin`; smoke đầy đủ chạy được → đã xoá repo variable `SMOKE_HEALTH_ONLY`.
- **Lead:** contract `SocketAckError` thêm `RATE_LIMITED`/`INTERNAL_ERROR` (spec 9.2); `RealtimeIoAdapter` trong `configureApp`; sửa `db:seed` (Prisma 7 chạy seed không qua shell).
- **Còn mở:** đề xuất `RATE_LIMITED` trong `SOCKET_AUTH_ERROR_CODES` (giới hạn socket theo user/IP); frontend-shell cân nhắc coi `UNAUTHORIZED` handshake là lỗi cuối; replay event trong lúc GET thay vì refetch; cảnh báo pg "client.query() when already executing" trong e2e; chưa thử đăng nhập Google thật; GHCR public (chủ dự án).
- **Tiếp theo:** Giai đoạn 2 (WP 2.1 card details, 2.2 card modal, 2.3 comments, 2.4 notifications, 2.5 attachments — Cloudinary đã cấu hình).

### 2026-12-12 — Push GitHub lần đầu + CI/CD thật (Lead)

- Quét toàn bộ lịch sử git trước khi push: không có secret thật. Push `main` lên `origin`. Repo variable `SMOKE_HEALTH_ONLY=true` (vì `scripts/smoke.sh` chưa gửi `Origin` → full smoke sẽ 403; files-devops sửa ở round sau rồi bỏ biến này).
- CI run 48985455724 xanh (lint/typecheck/build, unit + e2e Postgres, build 2 image). CD run 48985715941 xanh: publish `ghcr.io/duongkhang3666/taskflow-{api,web}`, deploy rehearsal vào fake VPS đạt; `deploy-vps` bỏ qua (chưa có VPS).
- Google OAuth (WP 1.10): biến `GOOGLE_*` đúng, API redirect đúng, nhưng Google trả `redirect_uri_mismatch` → chủ dự án cần thêm 3 Authorized redirect URI (spec §13). Chưa thử được đăng nhập Google thật.
- Việc chủ dự án: đặt 2 package GHCR thành public (GitHub không có API cho việc này).

### 2026-12-12 — Kết thúc phiên (sau round B) — Lead

- **Trạng thái `main` (de69b7b):** `pnpm lint && pnpm typecheck && pnpm test && pnpm build` xanh; `pnpm api test:e2e` 270 pass, 1 todo (Postgres thật). Lead đã thử trên trình duyệt (API thật + Vite): đăng nhập, tải lại giữ phiên, đăng xuất, trang workspace, board 3 list, kéo card sang list khác (lưu sau reload), thêm card bằng Enter.
- **Đang dở / bước tiếp theo (round C, chưa bắt đầu theo yêu cầu chủ dự án):** WP 1.7 realtime (backend realtime-notifications → frontend-board `useBoardRealtime` + ConnectionIndicator); WP 1.8 seed demo + e2e boards-lists/cards + thêm route board/list/card vào `access.e2e-spec.ts`; sau đó Giai đoạn 2.
- **Nợ kỹ thuật ghi lại:** web chưa có unit test (module thuần `board-cache`, `mutation-chains`… nên có test trước WP 1.7); gộp icon/`colors.ts` của board với UI kit/`lib/board-colors.ts`; đổi plural của board sang `usePlural()`; thông điệp lỗi mật khẩu đang dò regex schema; refresh token cleanup nên chuyển vào scheduler 5.7.
- **Việc thủ công của chủ dự án:** WP 1.10 Google OAuth client; WP 2.9 Cloudinary; push lên GitHub (chưa push), sau lần publish đầu đặt GHCR `taskflow-api`/`taskflow-web` public, repo variable `SMOKE_HEALTH_ONLY=true` tới khi đủ API; khi có VPS thật: secrets `VPS_*` + `VPS_KNOWN_HOSTS`, `DEPLOY_TARGET`, `PROD_DOMAIN`, Environment `production`.

### 2026-12-12 — WP 1.6 Board UI + dnd (frontend-board)

- Branch `frontend-board/1.6-board-ui` (6 commit, cuối 708d5d9) · merge: de69b7b. Review: 1 vòng CHANGES REQUESTED (3 race trong cache optimistic) → đã sửa.
- Đã làm: trang `/b/:boardId` (lazy, skeleton, 404), đổi tên/màu/xoá board theo quyền, thêm/đổi tên/xoá list (xác nhận hiện số card), thêm nhanh card bằng Enter (id client), đổi tên/xoá card (`canWithOwnership`), dnd-kit kéo list + card (chuột, cảm ứng 200 ms, bàn phím, thông báo i18n). Mutation optimistic theo 5.5: request xếp hàng theo entity + phụ thuộc, rollback theo entity, commit chỉ thay thế (không hồi sinh entity đã xoá), resync khi 409/422/lỗi mạng, focus sang phần tử bên cạnh sau khi xoá. `positionAfter` + `compareByPosition`.
- Dependency: `@dnd-kit/{core,sortable,utilities}` (chỉ trong chunk BoardPage). JS ban đầu ~179 KB gzip.

### 2026-12-12 — WP 1.4 Workspaces/Members/Invitations UI (frontend-shell)

- Branch `frontend-shell/1.4-workspaces-ui` (2 commit, cuối 769730d) · merge: 4f62173. Review: 1 vòng (select đổi role đổi ngay khi bấm phím mũi tên → nay có hộp thoại xác nhận).
- Đã làm: `/w`, `/w/:id` (danh sách + tạo board), `/w/:id/settings` (sửa, thành viên, lời mời + link, rời/xoá gõ tên), `/invite/:token`, `/invitations`; `usePlural()` trong I18nProvider; `lib/board-colors.ts`; `logout(next?)`. AC: US-WS-01..06, 08 (client), US-I18N-01.

### 2026-12-12 — WP 1.1b Auth hardening (backend-auth)

- Branch `backend-auth/1.1b-auth-hardening` (5 commit, cuối a33cd9f) · merge: 145e98d. Review: 1 vòng (khoá theo hàng token có thể rỗng → đổi sang khoá dòng `users`).
- Logout thu hồi cả family (Q19); mọi thao tác ghi refresh token khoá `users … FOR NO KEY UPDATE` (đã kiểm race trên Postgres thật); login mật khẩu kiểm lại `password_hash` dưới khoá; Origin 403 cho mọi `POST /auth/*` (Q20); test timing không phụ thuộc đồng hồ.

### 2026-12-12 — WP 1.5 Boards/Lists/Cards backend + follow-up 1.3 (backend-core)

- Branch `backend-core/1.5-boards-lists-cards` (6 commit, cuối a049392) · merge: 3a26d5d. Review: APPROVE.
- 14 route mục 8.5/8.6 (MVP), move chỉ ghi đúng dòng được kéo, 409 `POSITION_CONFLICT`, 422 `LIST_BOARD_MISMATCH`, board detail số query cố định (Q23), event sau commit, không phát khi no-op. Sửa 2 race của 1.3 + kiểm `userId` uuid.

### 2026-12-12 — WP 0.3 test helpers + WP 1.8a e2e (qa-docs)

- Branch `qa-docs/1.8a-e2e-infra-auth-workspaces` · merge: 41060aa. Hạ tầng e2e (globalSetup từ chối DB không chứa "test", resetDb từ catalog, factories, wrapper luôn gửi Origin) + e2e health, config, auth, workspaces, members, invitations, access (ma trận bảng). Phát hiện lỗi logout không thu hồi family → đã sửa ở 1.1b; Lead bật lại các test liên quan (1622904).

### 2026-12-12 — WP 0.5 Docker + CI, WP 1.9 fake VPS + CD (files-devops)

- Branch `files-devops/0.5-docker-ci-cd` (9 commit, cuối 696539c) · merge: bf35cfa. Review: 1 vòng (2 blocker: thiếu bit thực thi; CD có thể bị fork kích hoạt → nay chỉ tin push từ repo/dispatch trên main, action ghim SHA, host key strict).
- Dockerfile api (~402 MB, Q21)/web (94 MB), Caddyfile, compose prod, ci.yml, cd.yml, fake VPS (DinD + SSH), `deploy.sh` (rollback image + config), `smoke.sh`, dependabot. Đã thử local-prod HTTPS và fake VPS (deploy, rollback 2 kiểu); **chưa chạy trên GitHub Actions**.
- Lead: lỗi log `req.path` thô ở filter (có thể lộ token lời mời) → log route pattern (0f1eca1).

### 2026-12-12 — WP 0.4 (phần shell) + WP 1.2 Auth frontend (frontend-shell)

- Branch: `frontend-shell/1.2-shell-auth` (6 commit, cuối ea32f27) · merge: 253a723
- Review: 3 vòng. Vòng 1–2 CHANGES REQUESTED (race logout ↔ refresh đang chạy làm phiên sống lại; timer socket sống qua logout). Đã sửa: session epoch + `waitForPendingRefresh` (tối đa 3 s) + `withAuthRetry` kiểm epoch; `errorElement` ở route con để provider không bị unmount; socket theo `user.id`; backoff khi server ngắt; logout `keepalive`; bỏ `X-Client-Mutation-Id` cho `/auth/*`. Lead kiểm diff vòng 3.
- Đã làm: `api-client` (Bearer, refresh single-flight, `REFRESH_TOKEN_ROTATED` thử lại sau 500 ms, BroadcastChannel `tf-auth`), AuthProvider/RequireAuth/GuestOnly, Login/Register/OAuthCallback (`notice`, `error`), nút demo theo `/config`, I18nProvider đầy đủ + lưu `locale` theo tài khoản, SocketProvider (auth là hàm, refresh khi handshake lỗi), UI kit (Button, Input, Modal, Dropdown, Toaster, Spinner, Avatar…), `zodFormResolver`, AppLayout.
- Lead đã thử thật qua trình duyệt (API thật + Vite proxy): đăng nhập → `/w`, tải lại giữ phiên (refresh khi boot), đăng xuất → `/login`, refresh sau đó 401. `/socket.io` 404 là bình thường (chưa có gateway — WP 1.7).
- Việc còn lại: thông điệp lỗi mật khẩu đang dò regex của schema (cần id ổn định trong shared — Lead làm sau).
- Thay đổi contract: không (spec: Q19).

### 2026-12-12 — Lead

- Spec Q22: CD chỉ tin `push` từ chính repo hoặc `workflow_dispatch` trên `main`; secret mới `VPS_KNOWN_HOSTS`.

### 2026-12-12 — WP 0.3 (JwtAuthGuard) + WP 1.1 Auth backend (backend-auth)

- Branch: `backend-auth/1.1-auth-core` (5 commit, cuối 25aa2e6) · merge: f5dd52a
- Review: architect-reviewer APPROVE (không blocker). Follow-up giao ở 1.1b: logout thu hồi cả family (Q19), race `revokeFamily`, kiểm tra Origin cho mọi `POST /auth/*` (Q20), test timing không phụ thuộc đồng hồ.
- Đã làm: JwtAuthGuard global + `@Public()`/`@CurrentUser()`; register/login/refresh/logout/demo-login; scrypt (S1); refresh token opaque lưu sha256, rotation trong transaction với claim có điều kiện, reuse → thu hồi family, grace 10s → `REFRESH_TOKEN_ROTATED`; cookie `tf_refresh` đúng cờ; kiểm tra Origin cho refresh/logout (403); rate limit theo `THROTTLE_*`; Google OAuth (state cookie `tf_oauth_state`, liên kết + vô hiệu mật khẩu + thu hồi phiên khi email chưa xác minh, `OAUTH_DISABLED` khi chưa cấu hình); dọn refresh token hết hạn lúc boot + mỗi 24h; `GET/PATCH /users/me`.
- Endpoint mới: `POST /auth/{register,login,demo-login,refresh,logout}`, `GET /auth/google`, `GET /auth/google/callback`, `GET/PATCH /users/me`.
- Event: `user.registered` (via `PASSWORD` | `GOOGLE`) sau commit.
- Test: 132 unit test api lúc merge. E2E chờ qa-docs (1.8a).
- Việc còn lại: test Google thật sau WP 1.10; realtime dùng `AccessTokenService.verify()` cho handshake.
- Thay đổi contract: không (spec: Q18).

### 2026-12-12 — WP 0.3 (AccessService) + WP 1.3 Workspaces/Members/Invitations backend (backend-core)

- Branch: `backend-core/1.3-access-workspaces` (4 commit, cuối b918e21) · merge: e0c083f
- Review: architect-reviewer APPROVE. 2 race nhỏ trong `members.service.ts` (remove, transfer) + kiểm tra `userId` UUID trong AccessService giao kèm WP 1.5.
- Đã làm: AccessService (`forWorkspace/forBoard/forList/forCard/...`, 1 query mỗi hàm, `$queryRaw` tham số hoá, non-member = 404 giống id không tồn tại, `assert`/`assertWithOwnership` dùng `can` của shared); CRUD workspace; danh sách/đổi vai trò/xoá/rời thành viên; chuyển quyền sở hữu (US-WS-07); lời mời (token 32 byte, lưu sha256, preview che email, accept/decline compare-and-set, hết hạn lười).
- Endpoint mới: 15 route của mục 8.4.
- Event: `workspace.updated/deleted`, `workspace.member_added/member_role_changed/member_removed/ownership_transferred`, `invitation.created` — tất cả emit sau commit.
- Test: 290 unit test mới (api 323).
- Việc còn lại: e2e (qa-docs); câu hỏi `inviteUrl` trong `invitation.created` để dành cho WP 3.8 (mail, tuỳ chọn).
- Thay đổi contract: không.

### 2026-12-12 — Hạ tầng Lead sau đợt 1A

- `chore: exclude agent worktrees from lint and format` (`.claude/**` trong ESLint ignores + `.prettierignore`).
- Spec: Q18 (Origin 403 cho refresh/logout; token bị revoke không successor → INVALID), Q19 (logout thu hồi cả family; `zodFormResolver`; provider trong `AppRoot`), Q20 (Origin cho mọi `POST /auth/*`; callback `OAUTH_DISABLED`), Q21 (image API ~400 MB, `pnpm deploy --legacy`).
- `.env.demo`/`.env.example`: thêm `API_ENV_FILE`; `.gitignore`: bỏ ignore `infra/fake-vps/.env.fake-vps.example`, `.env.ci`.

### 2026-12-12 — WP 0.1 / 0.2 / phần lõi 0.3 + 0.4 — scaffold (Lead)

- Branch: `main` · commit `chore: scaffold` (commit đầu tiên của repo)
- Đã làm:
  - Monorepo pnpm (`apps/api`, `apps/web`, `packages/shared`), `tsconfig.base.json`, ESLint 9 flat config (gồm `react/jsx-no-literals`, `no-console`, `no-explicit-any`), Prettier, `.editorconfig`, `.gitattributes` (LF), `.env.example`, `.env.demo`, `docker-compose.yml` dev + `docker/postgres/init.sql`.
  - `@taskflow/shared`: constants (enum, `LIMITS`, MIME whitelist, header), `ErrorCode` + HTTP status, `can()/canWithOwnership()`, `position.ts` (bọc `fractional-indexing`, `positionAfter`), toàn bộ zod request schema mục 8, response DTO schema (+ type), socket contract (`SOCKET_EVENTS`, envelope, `ServerToClientEvents`, `ClientToServerEvents`). Build ESM + CJS + types. 109 unit test.
  - API: Prisma 7 schema đủ 15 bảng + migration `init` (kèm SQL sửa tay mục 7.4, đã xác minh `migrate dev` không sinh migration xoá), ConfigModule (zod env, cờ tính năng, chặn secret demo ngoài localhost), PrismaService (adapter-pg), `AppError`, `AllExceptionsFilter` (Zod/AppError/Prisma/Nest/throttler/body-parser), `ZodValidationPipe` + `@ZodBody/@ZodQuery/@ZodParam` (tự sinh Swagger), `@Mutation()`, cursor, middleware request-id + log, helmet, cookie-parser, CORS, body 100kb, prefix `/api/v1`, Swagger `/api/docs`, `ThrottlerModule`, EventsModule (`DOMAIN_EVENTS` + payload type + `DomainEvents.emit` có kiểu), `GET /health`, `GET /config`, `@Public()`. 33 unit test.
  - Web: Vite 8 + React 19 + Tailwind 4 + React Router 8 (đủ route mục 6.4, trang placeholder), QueryClient, `query-keys`, `socket.ts`, `mutation-registry`, `ApiError`, `env.ts`, I18nProvider tối thiểu + `vi.ts`/`en.ts` (khoá kiểm bằng TypeScript) + nút đổi ngôn ngữ.
- Endpoint mới: `GET /api/v1/health`, `GET /api/v1/config`, Swagger `/api/docs`.
- Quyết định: Q15–Q17 trong spec 15.3 (phiên bản; request-id/logging bằng middleware; tên compose dev).
- Việc còn lại GĐ0: AccessService (backend-core), JwtAuthGuard (backend-auth), api-client + UI kit + i18n đầy đủ (frontend-shell), WP 0.5 Docker/CI (files-devops), jest e2e + helpers (qa-docs).
- Thay đổi contract: tạo mới toàn bộ.

### 2026-12-12 — Thiết lập đội agent (Lead)

- Đã làm: `CLAUDE.md` (quy tắc chung), 8 subagent trong `.claude/agents/`, `docs/AGENTS.md` (bảng agent, thứ tự chạy, cặp song song), file này.
- Endpoint/event mới: không (chưa viết code ứng dụng).
- Chủ dự án đã duyệt bảng model/effort. Giai đoạn 0 làm ở phiên mới.
- Repo GitHub: https://github.com/DuongKhang3666/TaskFlow (đang trống, chưa có commit nào).
- Việc còn lại: `git init`, thêm remote `origin`, commit đầu trên `main` trước khi gọi agent có `isolation: worktree`.
- Thay đổi contract: không.

<!-- Mẫu mục nhật ký:
### YYYY-MM-DD — WP x.y <tiêu đề> (<agent>)
- Branch: <branch> · merge: <sha>
- Đã làm: …
- Endpoint/event mới: …
- Việc còn lại: …
- Thay đổi contract: …
-->
