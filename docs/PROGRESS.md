# TaskFlow — Tiến độ

> Chỉ Lead cập nhật, ngay sau mỗi lần merge vào `main` (agent gửi sẵn mục nhật ký trong báo cáo). Mục mới nhất ở trên cùng.

## Trạng thái

| Giai đoạn | WP                                                                               | Agent                                      | Trạng thái                        |
| --------- | -------------------------------------------------------------------------------- | ------------------------------------------ | --------------------------------- |
| 0         | Thiết lập đội agent + quy tắc (`CLAUDE.md`, `.claude/agents/`, `docs/AGENTS.md`) | Lead                                       | done (chủ dự án duyệt 2026-12-12) |
| 0         | 0.1 Monorepo + tooling                                                           | Lead                                       | todo                              |
| 0         | 0.2 `packages/shared`                                                            | Lead                                       | todo                              |
| 0         | 0.3 API skeleton (+ AccessService, guard, test helpers)                          | Lead + backend-core, backend-auth, qa-docs | todo                              |
| 0         | 0.4 Web skeleton (+ api-client, i18n, UI kit)                                    | Lead + frontend-shell                      | todo                              |
| 0         | 0.5 Docker + CI                                                                  | files-devops                               | todo                              |

Trạng thái hợp lệ: `todo` · `in progress` · `review` · `done`.

## Nhật ký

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
