# TaskFlow — Tiến độ

> Chỉ Lead cập nhật, ngay sau mỗi lần merge vào `main` (agent gửi sẵn mục nhật ký trong báo cáo). Mục mới nhất ở trên cùng.

## Trạng thái

| Giai đoạn | WP                                                                               | Agent                                      | Trạng thái                                   |
| --------- | -------------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------- |
| 0         | Thiết lập đội agent + quy tắc (`CLAUDE.md`, `.claude/agents/`, `docs/AGENTS.md`) | Lead                                       | done                                         |
| 0         | 0.1 Monorepo + tooling                                                           | Lead                                       | done                                         |
| 0         | 0.2 `packages/shared`                                                            | Lead                                       | done                                         |
| 0         | 0.3 API skeleton (+ AccessService, guard, test helpers)                          | Lead + backend-core, backend-auth, qa-docs | in progress (còn test helpers e2e — qa-docs) |
| 0         | 0.4 Web skeleton (+ api-client, i18n, UI kit)                                    | Lead + frontend-shell                      | done                                         |
| 0         | 0.5 Docker + CI                                                                  | files-devops                               | review — đang sửa theo review                |
| 1         | 1.1 Auth backend                                                                 | backend-auth                               | done (hardening 1.1b in progress)            |
| 1         | 1.2 Auth frontend                                                                | frontend-shell                             | done                                         |
| 1         | 1.3 Workspaces/Members/Invitations backend                                       | backend-core                               | done                                         |
| 1         | 1.4 Workspaces frontend                                                          | frontend-shell                             | in progress                                  |
| 1         | 1.5 Boards/Lists/Cards backend                                                   | backend-core                               | in progress                                  |
| 1         | 1.6 Board UI + dnd                                                               | frontend-board                             | in progress                                  |
| 1         | 1.7 Real-time (backend + frontend)                                               | realtime-notifications, frontend-board     | todo                                         |
| 1         | 1.8 Seed + integration test                                                      | qa-docs                                    | in progress (e2e infra + auth/workspaces)    |
| 1         | 1.9 Fake VPS + deploy + CD                                                       | files-devops                               | review — đang sửa theo review                |
| 1         | 1.10 Google OAuth client                                                         | Chủ dự án                                  | todo (việc thủ công)                         |
| 2         | 2.1–2.8 V1                                                                       | nhiều agent                                | todo                                         |
| 2         | 2.9 Tài khoản Cloudinary                                                         | Chủ dự án                                  | todo (việc thủ công)                         |
| 3         | 3.1–3.8 Hoàn thiện                                                               | nhiều agent                                | todo                                         |

Trạng thái hợp lệ: `todo` · `in progress` · `review` · `done`.

## Nhật ký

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
