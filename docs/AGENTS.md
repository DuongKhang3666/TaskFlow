# TaskFlow — Đội agent

> Cập nhật: 2026-12-12 · Claude Code 2.1.322 · Nguồn: [code.claude.com/docs/en/sub-agents](https://code.claude.com/docs/en/sub-agents)
> File agent: `.claude/agents/*.md`. Quy tắc chung: [CLAUDE.md](../CLAUDE.md). Phạm vi và contract: [PROJECT_SPEC.md](PROJECT_SPEC.md).

## 1. Mô hình làm việc

- **Lead = phiên chính** (không có file agent). Lead giữ contract (`packages/shared`, `prisma/schema.prisma` + migrations, `.env.example`, `events/domain-events.ts`), chia việc theo WP ở mục 13 của spec, gọi agent, nhờ `architect-reviewer` review, merge vào `main`, cập nhật `docs/PROGRESS.md`.
- **Subagent không gọi nhau**: không agent nào được cấp tool `Agent`, nên mọi việc giao và nhận đều đi qua Lead (tài liệu Claude Code cho phép subagent lồng nhau nếu có `Agent` trong `tools`; ở đây cố ý không cấp).
- **Mỗi agent viết code chạy trong worktree riêng** (`isolation: worktree`), tự đặt branch `<agent>/<wp>-<slug>`, commit theo Conventional Commits, không push, không merge. `architect-reviewer` không dùng worktree vì chỉ đọc branch.
- **Mỗi worktree một test DB** (`taskflow_test_<agent>`) để chạy e2e song song không giẫm dữ liệu của nhau.

## 2. Bảng tổng hợp

| #   | Agent                    | Nhiệm vụ chính                                                                                                                                                                        | Thư mục sở hữu                                                                                                                     | Model             | Effort   | Lý do chọn                                                                                                                                                       |
| --- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `architect-reviewer`     | Review mọi branch trước khi merge: đúng spec, đúng contract, bảo mật, phân quyền, chất lượng; chạy lint/typecheck/test/build. Không sửa code                                          | Không có (chỉ đọc)                                                                                                                 | `claude-opus-5-6` | `high`   | Là chốt chặn cuối cho bảo mật/phân quyền của cả đội; bỏ sót lỗi ở đây tốn hơn nhiều so với chi phí model mạnh                                                    |
| 2   | `backend-auth`           | Đăng ký/đăng nhập, JWT, refresh token rotation + reuse + grace, Google OAuth (state, liên kết, vô hiệu mật khẩu), demo-login, rate limit, guard toàn cục, `@CurrentUser`, `/users/me` | `apps/api/src/{auth,users}`, `common/guards`, `common/decorators/{current-user,public}.ts`                                         | `claude-opus-5-6` | `high`   | Mảng bảo mật rủi ro nhất (token, cookie, OAuth, timing attack); nhiều edge case phải đúng tuyệt đối                                                              |
| 3   | `backend-core`           | AccessService/RBAC, workspace, member, invitation, board, list, card (move fractional), label, comment, search, chuyển quyền owner                                                    | `apps/api/src/{access,workspaces,boards,lists,cards,labels,comments}`                                                              | `sonnet`          | `high`   | Khối lượng lớn nhưng spec mô tả rất chi tiết (ma trận quyền, thuật toán move, mẫu service); `high` vì dính RBAC và transaction; reviewer `opus` làm lưới an toàn |
| 4   | `realtime-notifications` | Socket.IO gateway (auth handshake, room, envelope), RealtimeListener, thu hồi quyền, notifications + DueSoonScheduler, activities (GĐ3), mail/Redis (tuỳ chọn)                        | `apps/api/src/{realtime,notifications,activities,mail}`                                                                            | `claude-opus-5-6` | `high`   | Đồng bộ, thứ tự event, race condition, reconnect, thu hồi quyền tức thì — lỗi khó tái hiện và khó test                                                           |
| 5   | `frontend-shell`         | Layout, routing + guard, trang auth, AuthProvider, api-client tự refresh (single-flight), danh sách workspace/board, settings + thành viên + lời mời, i18n provider, UI kit Tailwind  | `apps/web/src/{app,lib,components/ui,styles}`, `i18n/I18nProvider.tsx`, `features/{auth,workspaces,invitations}`                   | `sonnet`          | `medium` | Phần lớn là UI CRUD theo mẫu; phần khó duy nhất (refresh single-flight) đã có thuật toán trong spec — Lead nâng effort khi giao riêng việc này (xem mục 3)       |
| 6   | `frontend-board`         | Board dnd-kit, optimistic + rollback, card modal, comment, gán người, nhãn, hạn chót, lọc/tìm, `useBoardRealtime`, chuông thông báo, activity panel                                   | `apps/web/src/features/{boards,cards,comments,notifications,search,realtime,activities}`                                           | `claude-opus-5-6` | `high`   | Kéo thả + optimistic update + áp event socket (chống echo, LRU, so `updatedAt`) là phần dễ sai nhất của frontend                                                 |
| 7   | `files-devops`           | Upload Cloudinary (BE + component FE), Dockerfile, docker compose, Caddy, GitHub Actions CI/CD, fake VPS, `deploy.sh`/`smoke.sh`                                                      | `apps/api/src/attachments`, `apps/web/src/features/attachments`, Docker/compose/Caddy, `docker/`, `infra/`, `scripts/`, `.github/` | `sonnet`          | `medium` | Cấu hình theo khuôn mẫu đã viết sẵn ở mục 12 của spec; upload có quy tắc rõ ràng; reviewer kiểm phần bảo mật upload                                              |
| 8   | `qa-docs`                | Jest/Supertest + test DB + helpers, integration/unit test, seed demo, Swagger, coverage gate, README + ERD, kịch bản quay GIF                                                         | `apps/api/test`, `jest*.config.ts`, `prisma/seed.ts`, `README.md`, `docs/**` (trừ file của Lead)                                   | `sonnet`          | `medium` | Khối lượng lớn nhưng theo danh sách kịch bản có sẵn ở mục 11; văn bản tài liệu không cần model đắt nhất                                                          |

Tool được cấp (nguyên tắc tối thiểu):

| Agent                                                                      | tools                                           | Ghi chú                                                                                                       |
| -------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `architect-reviewer`                                                       | `Read, Grep, Glob, Bash`                        | `disallowedTools: Edit, Write, NotebookEdit`; Bash chỉ để `git diff/log/show` và chạy lint/test               |
| `backend-auth`, `realtime-notifications`, `frontend-board`, `files-devops` | `Read, Edit, Write, Grep, Glob, Bash, WebFetch` | `WebFetch` để tra tài liệu thư viện có API dễ nhầm (Passport, Socket.IO, dnd-kit, Cloudinary, GitHub Actions) |
| `backend-core`, `frontend-shell`, `qa-docs`                                | `Read, Edit, Write, Grep, Glob, Bash`           | Không cần truy cập web                                                                                        |

Không agent nào có `Agent` (không gọi được agent khác), `WebSearch`, MCP hay tool thao tác ngoài repo.

### Ghi chú về trường frontmatter (đã kiểm tra trong tài liệu, không đoán)

- Bắt buộc: `name`, `description`. Đang dùng thêm: `tools`, `disallowedTools`, `model`, `effort`, `isolation`, `color`.
- `model`: alias `sonnet` | `opus` | `haiku` | `fable`, full ID (vd. `claude-opus-5-6`) hoặc `inherit`. Các agent dùng Opus ghim `claude-opus-5-6` để biết chắc phiên bản đang chạy; khi có bản mới thì sửa ở frontmatter và bảng mục 1. Agent còn lại dùng alias `sonnet`.
- `effort`: `low` | `medium` | `high` | `xhigh` | `max` (mức khả dụng tuỳ model). Phiên bản Claude Code hiện tại **có hỗ trợ** trường này, nên mức effort đã ghi thẳng vào frontmatter. Biến môi trường `CLAUDE_CODE_EFFORT_LEVEL` sẽ ghi đè trường này nếu được đặt.
- `isolation: worktree`: agent chạy trong git worktree tạm; **cần repo git** (Lead chạy `git init` + commit đầu ở Giai đoạn 0 trước khi gọi agent viết code).
- Field sai tên bị bỏ qua im lặng → khi sửa frontmatter, chạy `claude --debug` để thấy cảnh báo.

## 3. Điều chỉnh model/effort theo từng lần gọi

Lead có thể ghi đè `model`/`effort` khi gọi một agent cho một việc cụ thể (tham số theo lần gọi, Claude Code ≥ 2.1.292):

| Trường hợp                                                                     | Ghi đè đề xuất                                                                    |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `frontend-shell` làm `api-client` + refresh single-flight + `BroadcastChannel` | `effort: high`                                                                    |
| `backend-core` làm `AccessService` hoặc thuật toán move                        | giữ `sonnet`, `effort: xhigh`; nếu review phát hiện lỗi phân quyền lần 2 → `opus` |
| `files-devops` sửa CD lỗi khó (DinD, SSH, rollback)                            | `effort: high`                                                                    |
| `qa-docs` viết `auth.e2e-spec.ts` / `realtime.e2e-spec.ts`                     | `effort: high`                                                                    |
| `qa-docs` chỉ sửa README, kịch bản GIF                                         | `effort: low`                                                                     |
| `architect-reviewer` review PR release (`v0.x`, `v1.0`) hoặc phần auth         | `effort: xhigh`                                                                   |

## 4. Thứ tự chạy theo giai đoạn

Ký hiệu: `∥` chạy song song; `→` chạy sau. Sau **mỗi** việc: agent báo cáo → `architect-reviewer` → (sửa) → Lead merge → Lead cập nhật PROGRESS.

### Giai đoạn 0 — Scaffold + contract

1. **Lead**: WP 0.1 (monorepo, lint, scripts, `.env.example`, `.env.demo`), 0.2 (`packages/shared` đầy đủ), 0.3 phần lõi (Config, Prisma + migration đầu + SQL sửa tay, filter, pipe, decorators, interceptors, EventsModule, health, `/config`), 0.4 phần lõi (Vite, router với trang placeholder, providers, `query-keys`, `socket`, `mutation-registry`). `git init` + commit đầu.
2. Sau đó song song: `backend-core` (AccessService + test) ∥ `backend-auth` (JwtAuthGuard toàn cục + `@Public()` + `@CurrentUser`) ∥ `frontend-shell` (api-client, I18nProvider + nút đổi ngôn ngữ, UI kit) ∥ `files-devops` (WP 0.5: compose dev, Dockerfile, compose prod, Caddyfile, `ci.yml`) ∥ `qa-docs` (jest config, globalSetup, test helpers).
3. `architect-reviewer` review toàn bộ `main` theo DoD Giai đoạn 0 → tag `v0.0`.

### Giai đoạn 1 — MVP

| Đợt | Việc chạy song song                                                                                                                               | Điều kiện                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 1A  | `backend-auth` (1.1) ∥ `backend-core` (1.3 rồi 1.5) ∥ `frontend-shell` (1.2 rồi 1.4) ∥ `files-devops` (1.9)                                       | GĐ0 xong                                           |
| 1B  | `frontend-board` (1.6) ∥ `realtime-notifications` (1.7 backend) ∥ `qa-docs` (1.8: seed + e2e cho phần đã merge)                                   | 1.6 cần 1.2 đã merge; 1.7 backend cần 1.5 đã merge |
| 1C  | `frontend-board` (1.7 frontend: `useBoardRealtime`, ConnectionIndicator) ∥ `qa-docs` (`realtime.e2e-spec.ts`, `access.e2e-spec.ts` phủ mọi route) | 1.6 và 1.7 backend đã merge                        |
| —   | **Chủ dự án**: WP 1.10 (tạo Google OAuth client)                                                                                                  | Bất kỳ lúc nào trong GĐ1                           |

### Giai đoạn 2 — V1

| Đợt | Việc chạy song song                                                                                                                                                           | Điều kiện                                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 2A  | `backend-core` (2.1, rồi 2.3 API, 2.7 API) ∥ `files-devops` (2.5 đính kèm BE + FE) ∥ `frontend-board` (2.2 card modal theo contract) ∥ `frontend-shell` (2.7 UI chuyển quyền) | GĐ1 xong                                     |
| 2B  | `realtime-notifications` (2.4 backend) ∥ `frontend-board` (2.3 UI comment, rồi 2.4 chuông thông báo) ∥ `backend-core` (2.6 search API)                                        | 2.4 cần 2.1 + 2.3 đã merge                   |
| 2C  | `frontend-board` (2.6 lọc + trang tìm kiếm) ∥ `qa-docs` (2.8: comments, attachments, notifications, search)                                                                   | 2.6 API đã merge                             |
| —   | **Chủ dự án**: WP 2.9 (tài khoản Cloudinary)                                                                                                                                  | Trước khi nghiệm thu 2.5 với Cloudinary thật |

### Giai đoạn 3 — Hoàn thiện

| Đợt                      | Việc chạy song song                                                                                                                                                                    | Điều kiện                                          |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 3A                       | `realtime-notifications` (3.2 activities backend) ∥ `qa-docs` (3.4 seed demo phong phú, 3.5 coverage gate) ∥ `frontend-shell` + `frontend-board` (3.6 polish, mỗi agent phần của mình) | GĐ2 xong; migration `activities` do Lead làm trước |
| 3B                       | `frontend-board` (3.2 UI activity) ∥ `backend-core` (3.5 `EXPLAIN ANALYZE`, đề xuất index cho Lead) ∥ `qa-docs` (`activities.e2e-spec.ts`)                                             | 3.2 backend đã merge                               |
| 3C                       | `qa-docs` (3.1 Swagger — **chạy một mình** vì sửa decorator trên controller của agent khác) → `qa-docs` (3.3 README, ERD, GIF)                                                         | Code đã đóng băng                                  |
| 3D _(nếu còn thời gian)_ | `realtime-notifications` (3.7 Redis, 3.8 email) ∥ `files-devops` (compose profile `redis`/`mail`)                                                                                      | —                                                  |

## 5. Cặp agent chạy song song

| Cặp                                         | Được chạy song song? | Lý do / điều kiện                                                                                                               |
| ------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `backend-auth` ∥ `backend-core`             | ✅                   | Thư mục tách biệt; chỉ cùng thêm dòng vào `app.module.ts`                                                                       |
| `backend-auth` ∥ `frontend-shell`           | ✅                   | FE code theo contract, mock API nếu BE chưa merge                                                                               |
| `backend-core` ∥ `frontend-board`           | ✅                   | Giao tiếp qua DTO/schema trong `packages/shared`                                                                                |
| `backend-core` ∥ `files-devops`             | ✅                   | `attachments` dùng `AccessService` đã có từ GĐ0                                                                                 |
| `realtime-notifications` ∥ `frontend-board` | ✅                   | Giao tiếp qua `packages/shared/src/socket`                                                                                      |
| `backend-core` ∥ `realtime-notifications`   | ⚠️                   | Chỉ khi payload domain event đã chốt trong `domain-events.ts`; core không import realtime                                       |
| `frontend-shell` ∥ `frontend-board`         | ⚠️                   | Cùng sửa `i18n/locales/{vi,en}.ts` và `router.tsx` — mỗi bên chỉ thêm khoá trong namespace của mình, Lead gỡ xung đột khi merge |
| `files-devops` ∥ bất kỳ                     | ✅                   | Hạ tầng và `attachments` tách biệt                                                                                              |
| `qa-docs` ∥ bất kỳ                          | ✅                   | Chỉ ghi `apps/api/test`, seed, docs — **trừ** WP 3.1 Swagger (❌ không chạy cùng agent backend nào)                             |
| `architect-reviewer` ∥ bất kỳ               | ✅                   | Chỉ đọc                                                                                                                         |
| Cùng một agent chạy 2 việc một lúc          | ❌                   | Hai worktree cùng sở hữu một thư mục → xung đột chắc chắn                                                                       |

Khuyến nghị: tối đa **4 agent viết code cùng lúc** để Lead còn review/merge kịp và giữ chi phí trong tầm kiểm soát.

## 6. Mẫu giao việc của Lead (gợi ý)

```
WP <id> — <tiêu đề>
Spec: §<mục liên quan> · AC: <US-xxx ACn>
Base: main @ <sha> · Branch: <agent>/<wp>-<slug>
Phụ thuộc đã merge: <…> · Có thể mock: <…>
Ngoài phạm vi lần này: <…>
Ghi đè effort (nếu có): <…>
```
