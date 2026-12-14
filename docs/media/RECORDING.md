# Recording the README media

The README shows three GIFs (scenarios R2, R5 and R13 of the real-time checklist, spec section 11.4) and five
screenshots, all stored here. The current files were captured from the local dev stack (`pnpm dev`, seeded demo) in two
browser sessions on different origins (`localhost` and `[::1]`, so each keeps its own login) and assembled side by side
into GIFs. To re-record them by hand, follow the script below.

## Setup (all recordings)

1. Start the demo stack and seed it (see the README, "Run the demo"). The seed creates the workspace
   "TaskFlow Demo" with the board "Sprint 12 - Web" and these accounts (password: `SEED_DEMO_PASSWORD`, `Demo12345`
   in `.env.demo`):
   - window 1: `an@taskflow.test` (OWNER), normal Chrome window;
   - window 2: `binh@taskflow.test` (MEMBER), Chrome incognito window (or Firefox).
2. Open https://localhost in both, accept the Caddy certificate warning once, log in, open "Sprint 12 - Web" in both.
3. Put the windows side by side on one 1920x1080 screen, each 950 px wide, browser zoom 100 %, bookmarks bar and
   extensions hidden, notifications and other apps closed. Window 1 on the left.
4. Tooling: ScreenToGif (Windows) or Kap (macOS). Capture region 1900x800, 15 fps, no cursor trail, highlight clicks.
   Export as optimised GIF, width 1280, at most 4 MB (re-export at 12 fps or crop if larger). Re-run the seed before
   each take so the board starts from the same state.

## R2 - drag a card, other window follows (`docs/media/r2-drag-sync.gif`, 8-10 s)

1. Both windows show "Sprint 12 - Web"; the board is not scrolled.
2. Window 1: drag the card "Login page" from "Todo" and drop it between two cards of "Doing" (slow, about 1 s).
3. Hold 2 s. Window 2 shows the card moving to the same position without any flicker; window 1 does not jump back.

## R5 - live comment and notification (`docs/media/r5-comment-notification.gif`, 10-12 s)

1. Both windows open the same card modal (any card assigned to Binh).
2. Window 1: type a comment (for example "Ready for review") and press Send.
3. Hold 2 s. The comment appears in window 2, the comment counter on the card increases and the bell of Binh shows
   +1; open the bell in window 2 for 1 s.

## R13 - language switch (`docs/media/r13-language-switch.gif`, 8 s)

1. Window 1 has a card modal open, UI in Vietnamese; window 2 shows the same board in Vietnamese.
2. Window 1: close the modal (the header is behind its overlay), choose English in the header, reopen the card. All
   labels, dates and relative times are now in English.
3. Window 2 keeps its own language (Vietnamese). Show both for 2 s at the end.

## Screenshots (PNG, 1600 px wide, light theme, demo data)

| File                            | Content                                                          |
| ------------------------------- | ---------------------------------------------------------------- |
| `docs/media/board.png`          | Board "Sprint 12 - Web" with labels, due-date badges and avatars |
| `docs/media/card-modal.png`     | Card modal: description, labels, comments, attachments           |
| `docs/media/notifications.png`  | Bell dropdown with unread notifications                          |
| `docs/media/swagger.png`        | Swagger UI at `/api/docs` with one expanded endpoint             |
| `docs/media/ci-cd-pipeline.png` | GitHub Actions: green CI followed by the CD rehearsal            |

Keep personal data out of every capture: use only the seeded `@taskflow.test` accounts, and crop the browser
address bar if it shows anything but `https://localhost`.
