# Recording the README media

All pictures of the app in this folder are produced by a Playwright script from the production build and the demo seed,
so they can be redone after any UI change. No personal data: only the seeded `@taskflow.test` accounts.

## Record

Requirements: Python 3 with Pillow (`pip install pillow`), Chromium of Playwright
(`pnpm --filter @taskflow/e2e exec playwright install chromium`), a throw-away database.

```bash
pnpm build
docker compose exec postgres createdb -U taskflow taskflow_e2e_media   # once
E2E_DATABASE_URL=postgresql://taskflow:taskflow@localhost:5432/taskflow_e2e_media \
  pnpm --filter @taskflow/e2e media
python apps/e2e/media/assemble.py
```

The seed runs at every start, so each take begins from the same board. `E2E_API_PORT` and `E2E_WEB_PORT` move the two
servers when the default ports are taken. Look at every file before committing it.

| File                          | Content                                            |
| ----------------------------- | -------------------------------------------------- |
| `r2-drag-sync.gif`            | An drags a card, Binh's board follows              |
| `r5-comment-notification.gif` | Checklist tick and mention, seen and notified live |
| `drag-and-drop.gif`           | A card and a list dragged                          |
| `r13-language-switch.gif`     | An switches to English, Binh stays in Vietnamese   |
| `board.png`, `board-dark.png` | Board "Sprint 12 - Web" in both themes             |
| `card-modal.png`              | Card dialog with checklist                         |
| `notifications.png`           | Notification panel                                 |
| `login.png`                   | Sign-in page                                       |
| `phone.png`                   | Board and card at 390 px                           |

The pointer in the GIFs is drawn by the script (headless screenshots have none). The script is
[`apps/e2e/media/readme.media.ts`](../../apps/e2e/media/readme.media.ts).

## Taken by hand

`swagger.png` (Swagger UI at `/api/docs` with one endpoint expanded) and `ci-cd-pipeline.png` (GitHub Actions: CI
followed by the CD rehearsal) are not made by the script.
