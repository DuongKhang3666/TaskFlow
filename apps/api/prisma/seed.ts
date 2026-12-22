/**
 * Demo seed (spec 4.9 US-DEMO-01, A14). Owner: qa-docs.
 * Compiled to dist/prisma/seed.js so the same file runs in dev (`pnpm api db:seed`)
 * and in the Docker image (`node dist/prisma/seed.js`).
 *
 * Idempotent: every run deletes the previous demo data (users `*@taskflow.test` and the
 * "TaskFlow Demo" workspace they belong to) and recreates it. Nothing else is touched.
 * Refuses to run with NODE_ENV=production unless DEMO_MODE=true.
 * Seed texts are intentionally not translated (spec 4.9 AC4).
 */
import { existsSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { generateKeyAfter, LIMITS, type ListColor, nextListColor } from '@taskflow/shared';
import { PasswordService } from '../src/auth/password.service';
import {
  type ActivityType,
  type BoardColor,
  type LabelColor,
  type Prisma,
  PrismaClient,
  type WorkspaceRole,
} from '../src/generated/prisma/client';

const DEMO_DOMAIN = '@taskflow.test';
const WORKSPACE_NAME = 'TaskFlow Demo';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type UserKey = 'an' | 'binh' | 'chi' | 'dung';

interface DemoUser {
  key: UserKey;
  name: string;
  role: WorkspaceRole;
  locale: 'vi' | 'en';
}

const USERS: DemoUser[] = [
  { key: 'an', name: 'Nguyen Van An', role: 'OWNER', locale: 'vi' },
  { key: 'binh', name: 'Tran Thi Binh', role: 'MEMBER', locale: 'vi' },
  { key: 'chi', name: 'Chi Le', role: 'ADMIN', locale: 'en' },
  { key: 'dung', name: 'Dung Pham', role: 'MEMBER', locale: 'en' },
];

interface CardSeed {
  list: string;
  title: string;
  by: UserKey;
  description?: string;
  labels?: string[];
  assignees?: UserKey[];
  /** Due date relative to the seed time, in hours (negative = overdue). */
  dueInHours?: number;
  done?: boolean;
  /** `[title, done]`, in display order. */
  checklist?: [string, boolean][];
  /** `[author, body, mentioned]`; the body names every mentioned user as `@<name>`. */
  comments?: [UserKey, string, UserKey[]?][];
}

interface BoardSeed {
  title: string;
  color: BoardColor;
  by: UserKey;
  labels: [string, LabelColor][];
  lists: string[];
  cards: CardSeed[];
}

const BOARDS: BoardSeed[] = [
  {
    title: 'Sprint 12 - Web',
    color: 'BLUE',
    by: 'an',
    labels: [
      ['Bug', 'RED'],
      ['Feature', 'GREEN'],
      ['Design', 'PURPLE'],
      ['Urgent', 'ORANGE'],
      ['Docs', 'SKY'],
      ['Tech debt', 'GRAY'],
    ],
    lists: ['Backlog', 'Todo', 'Doing', 'Review', 'Done'],
    cards: [
      { list: 'Backlog', title: 'Dark mode', by: 'an', labels: ['Feature', 'Design'] },
      { list: 'Backlog', title: 'Keyboard shortcuts cheat sheet', by: 'chi', labels: ['Docs'] },
      {
        list: 'Backlog',
        title: 'Migrate to React Router data APIs',
        by: 'an',
        labels: ['Tech debt'],
        description: 'Move route loaders out of components. Not urgent, but blocks the SSR spike.',
      },
      {
        list: 'Backlog',
        title: 'Export board as CSV',
        by: 'binh',
        labels: ['Feature'],
        dueInHours: 21 * 24,
      },
      {
        list: 'Todo',
        title: 'Login page',
        by: 'an',
        labels: ['Feature', 'Design'],
        assignees: ['binh'],
        dueInHours: 3 * 24,
        description: 'Email + password form, Google button, link to the registration page.',
        checklist: [
          ['Email and password fields', true],
          ['Google sign-in button', false],
          ['Link to the registration page', false],
          ['Error messages in both languages', false],
        ],
      },
      {
        list: 'Todo',
        title: 'Fix avatar upload on Safari',
        by: 'chi',
        labels: ['Bug'],
        assignees: ['dung'],
        dueInHours: -2 * 24,
        comments: [
          ['dung', 'Reproduced on Safari 17: the file input never fires change.'],
          ['chi', '@Dung Pham probably the accept attribute. Try without the wildcard.', ['dung']],
        ],
      },
      {
        list: 'Todo',
        title: 'Empty state for boards',
        by: 'binh',
        labels: ['Design'],
        assignees: ['binh', 'chi'],
      },
      {
        list: 'Todo',
        title: 'Rate limit message in the login form',
        by: 'an',
        labels: ['Feature'],
        dueInHours: 6,
      },
      {
        list: 'Doing',
        title: 'Card detail modal',
        by: 'an',
        labels: ['Feature', 'Urgent'],
        assignees: ['an', 'binh'],
        dueInHours: 20,
        description: 'Title, description, due date, labels, assignees, comments, attachments.',
        checklist: [
          ['Header with title and list name', true],
          ['Description editor', true],
          ['Due date picker', true],
          ['Labels and assignees', false],
          ['Comments tab', false],
        ],
        comments: [
          ['an', 'Layout is in Figma, I added the link to the board description.'],
          ['binh', 'Started with the header and the description editor.'],
          [
            'an',
            '@Tran Thi Binh remember the modal must stay open when the language changes.',
            ['binh'],
          ],
        ],
      },
      {
        list: 'Doing',
        title: 'Realtime reconnect banner',
        by: 'chi',
        labels: ['Feature'],
        assignees: ['dung'],
        dueInHours: 5 * 24,
        comments: [['dung', 'Refetching the board after reconnect works, banner copy is missing.']],
      },
      {
        list: 'Doing',
        title: 'Cloudinary signed uploads',
        by: 'an',
        labels: ['Tech debt'],
        assignees: ['chi'],
        dueInHours: -24,
      },
      {
        list: 'Review',
        title: 'Drag and drop between lists',
        by: 'an',
        labels: ['Feature'],
        assignees: ['binh'],
        dueInHours: 2 * 24,
        description: 'dnd-kit with optimistic update and rollback on 409.',
        checklist: [
          ['Mouse and touch sensors', true],
          ['Keyboard sensor', true],
          ['Rollback on POSITION_CONFLICT', true],
        ],
        comments: [
          ['chi', 'Touch sensor delay feels right at 200 ms.'],
          ['an', 'Approved, waiting for the e2e run.'],
        ],
      },
      {
        list: 'Review',
        title: 'Notification bell badge',
        by: 'dung',
        labels: ['Feature', 'Design'],
        assignees: ['dung', 'an'],
      },
      {
        list: 'Done',
        title: 'Project scaffold and CI',
        by: 'an',
        labels: ['Tech debt'],
        assignees: ['an'],
        done: true,
        dueInHours: -10 * 24,
        checklist: [
          ['pnpm workspace', true],
          ['Lint, typecheck and test jobs', true],
        ],
      },
      {
        list: 'Done',
        title: 'Auth with refresh token rotation',
        by: 'an',
        labels: ['Feature'],
        assignees: ['an', 'chi'],
        done: true,
        dueInHours: -7 * 24,
        comments: [['chi', 'Reuse detection verified with the e2e suite.']],
      },
      {
        list: 'Done',
        title: 'Workspace invitations',
        by: 'chi',
        labels: ['Feature'],
        assignees: ['chi'],
        done: true,
        dueInHours: -5 * 24,
      },
      {
        list: 'Done',
        title: 'Fix 500 on duplicate label',
        by: 'binh',
        labels: ['Bug'],
        assignees: ['binh'],
        done: true,
      },
      {
        list: 'Done',
        title: 'README first draft',
        by: 'an',
        labels: ['Docs'],
        done: true,
        description: 'Pitch, architecture diagram and the one-command demo.',
      },
    ],
  },
  {
    title: 'Marketing Q4',
    color: 'PURPLE',
    by: 'chi',
    labels: [
      ['Social', 'SKY'],
      ['Blog', 'BLUE'],
      ['Email', 'YELLOW'],
      ['Launch', 'RED'],
      ['Budget', 'GREEN'],
    ],
    lists: ['Ideas', 'Planned', 'In progress', 'Published'],
    cards: [
      { list: 'Ideas', title: 'Customer story video', by: 'chi', labels: ['Social'] },
      { list: 'Ideas', title: 'Webinar: planning with boards', by: 'dung', labels: ['Launch'] },
      {
        list: 'Ideas',
        title: 'Referral programme',
        by: 'an',
        labels: ['Budget'],
        description: 'Give one month free for every accepted invitation.',
      },
      {
        list: 'Planned',
        title: 'Black Friday campaign',
        by: 'chi',
        labels: ['Launch', 'Email'],
        assignees: ['chi', 'dung'],
        dueInHours: 10 * 24,
        description: 'Landing page, three emails and a social countdown.',
        checklist: [
          ['Landing page copy', true],
          ['Email 1: teaser', false],
          ['Email 2: offer', false],
          ['Email 3: last call', false],
          ['Social countdown', false],
        ],
        comments: [
          ['chi', 'Budget approved. @Nguyen Van An can you confirm the launch date?', ['an']],
          ['dung', 'I will draft the email sequence this week.'],
        ],
      },
      {
        list: 'Planned',
        title: 'Newsletter December',
        by: 'dung',
        labels: ['Email'],
        assignees: ['dung'],
        dueInHours: 30,
      },
      {
        list: 'Planned',
        title: 'Ad budget review',
        by: 'an',
        labels: ['Budget'],
        assignees: ['an'],
        dueInHours: -3 * 24,
      },
      {
        list: 'In progress',
        title: 'Blog: how we built TaskFlow',
        by: 'chi',
        labels: ['Blog'],
        assignees: ['chi', 'binh'],
        dueInHours: 4 * 24,
        checklist: [
          ['Outline', true],
          ['Real-time section', false],
          ['Screenshots', false],
        ],
        comments: [['binh', '@Chi Le I can write the real-time section.', ['chi']]],
      },
      {
        list: 'In progress',
        title: 'Product Hunt assets',
        by: 'dung',
        labels: ['Launch', 'Social'],
        assignees: ['dung'],
        dueInHours: 18,
      },
      {
        list: 'In progress',
        title: 'Update screenshots',
        by: 'binh',
        labels: ['Launch'],
        assignees: ['binh'],
      },
      {
        list: 'Published',
        title: 'Announcement post',
        by: 'chi',
        labels: ['Blog', 'Social'],
        assignees: ['chi'],
        done: true,
        dueInHours: -12 * 24,
      },
      {
        list: 'Published',
        title: 'Welcome email',
        by: 'dung',
        labels: ['Email'],
        assignees: ['dung'],
        done: true,
        dueInHours: -8 * 24,
        comments: [['an', 'Open rate 62%, nice.']],
      },
      {
        list: 'Published',
        title: 'Logo refresh',
        by: 'an',
        labels: ['Launch'],
        done: true,
      },
    ],
  },
];

/** A notification the demo users would have received while the seeded activity happened. */
interface NotificationSeed {
  to: UserKey;
  type: 'CARD_ASSIGNED' | 'COMMENT_ADDED' | 'MENTIONED';
  actor: UserKey;
  boardId: string;
  boardTitle: string;
  cardId: string;
  cardTitle: string;
  commentId?: string;
  commentBody?: string;
  createdAt: Date;
}

/** An activity-log row; `createdAt` is assigned in order once every row is known. */
interface ActivitySeed {
  boardId: string;
  cardId: string | null;
  actor: UserKey;
  type: ActivityType;
  data: Prisma.InputJsonObject;
}

/** Activity rows are spread over the last days, one every ACTIVITY_STEP_MINUTES. */
const ACTIVITY_STEP_MINUTES = 7;

/** Per user: how many notifications are kept, and how many of them stay unread (the newest). */
const NOTIFICATIONS_PER_USER = 5;
const UNREAD_PER_USER = 3;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

async function main(): Promise<void> {
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }
  if (process.env.NODE_ENV === 'production' && process.env.DEMO_MODE !== 'true') {
    throw new Error('Refusing to seed demo data: NODE_ENV=production requires DEMO_MODE=true');
  }
  const connectionString = requireEnv('DATABASE_URL');
  const password = requireEnv('SEED_DEMO_PASSWORD');
  const demoOwnerEmail = (process.env.DEMO_USER_EMAIL ?? `an${DEMO_DOMAIN}`).toLowerCase();
  if (!demoOwnerEmail.endsWith(DEMO_DOMAIN)) {
    throw new Error(`DEMO_USER_EMAIL must end with ${DEMO_DOMAIN} to be seeded and reset safely`);
  }

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    const passwordHash = await new PasswordService().hash(password);
    const now = Date.now();
    const email = (key: UserKey): string =>
      key === 'an' ? demoOwnerEmail : `${key}${DEMO_DOMAIN}`;

    const counts = await prisma.$transaction(
      async (tx) => {
        // Reset: workspaces the demo users belong to first (their boards cascade), then the users.
        await tx.workspace.deleteMany({
          where: {
            name: WORKSPACE_NAME,
            members: { some: { user: { email: { endsWith: DEMO_DOMAIN } } } },
          },
        });
        await tx.user.deleteMany({ where: { email: { endsWith: DEMO_DOMAIN } } });

        const ids = {} as Record<UserKey, string>;
        for (const user of USERS) {
          const created = await tx.user.create({
            data: {
              email: email(user.key),
              name: user.name,
              passwordHash,
              locale: user.locale,
              emailVerifiedAt: new Date(now),
            },
            select: { id: true },
          });
          ids[user.key] = created.id;
        }

        const workspace = await tx.workspace.create({
          data: {
            name: WORKSPACE_NAME,
            description: 'Demo data for TaskFlow. Safe to reset by running the seed again.',
            members: {
              create: USERS.map((user) => ({ userId: ids[user.key], role: user.role })),
            },
          },
          select: { id: true },
        });

        const counts = {
          boards: 0,
          lists: 0,
          cards: 0,
          labels: 0,
          checklistItems: 0,
          comments: 0,
          mentions: 0,
          notifications: 0,
          activities: 0,
        };
        const notificationSeeds: NotificationSeed[] = [];
        const activitySeeds: ActivitySeed[] = [];
        const userName = (key: UserKey): string => USERS.find((u) => u.key === key)?.name ?? key;
        for (const boardSeed of BOARDS) {
          const board = await tx.board.create({
            data: {
              workspaceId: workspace.id,
              title: boardSeed.title,
              color: boardSeed.color,
              createdById: ids[boardSeed.by],
            },
            select: { id: true },
          });
          counts.boards += 1;

          const labelIds = new Map<string, string>();
          const labelColors = new Map<string, LabelColor>();
          for (const [name, color] of boardSeed.labels) {
            const label = await tx.label.create({
              data: { boardId: board.id, name, color },
              select: { id: true },
            });
            labelIds.set(name, label.id);
            labelColors.set(name, color);
            counts.labels += 1;
          }

          const listIds = new Map<string, string>();
          let listPosition: string | null = null;
          let listColor: ListColor | null = null;
          for (const title of boardSeed.lists) {
            listPosition = generateKeyAfter(listPosition);
            listColor = nextListColor(listColor);
            const list = await tx.list.create({
              data: { boardId: board.id, title, color: listColor, position: listPosition },
              select: { id: true },
            });
            listIds.set(title, list.id);
            activitySeeds.push({
              boardId: board.id,
              cardId: null,
              actor: boardSeed.by,
              type: 'LIST_CREATED',
              data: { listId: list.id, listTitle: title },
            });
            counts.lists += 1;
          }

          const lastPosition = new Map<string, string>();
          for (const card of boardSeed.cards) {
            const listId = listIds.get(card.list);
            if (!listId) {
              throw new Error(`Unknown list "${card.list}" on board "${boardSeed.title}"`);
            }
            const position = generateKeyAfter(lastPosition.get(listId) ?? null);
            lastPosition.set(listId, position);
            const dueAt =
              card.dueInHours === undefined ? null : new Date(now + card.dueInHours * HOUR);
            const created = await tx.card.create({
              data: {
                boardId: board.id,
                listId,
                title: card.title,
                description: card.description ?? null,
                position,
                dueAt,
                completedAt: card.done ? new Date(now - 2 * DAY) : null,
                createdById: ids[card.by],
                assignees: {
                  create: (card.assignees ?? []).map((key) => ({
                    userId: ids[key],
                    assignedById: ids[card.by],
                  })),
                },
                labels: {
                  create: (card.labels ?? []).map((name) => {
                    const labelId = labelIds.get(name);
                    if (!labelId) {
                      throw new Error(`Unknown label "${name}" on board "${boardSeed.title}"`);
                    }
                    return { labelId };
                  }),
                },
              },
              select: { id: true },
            });
            counts.cards += 1;
            if (card.checklist) {
              if (card.checklist.length > LIMITS.checklistItems) {
                throw new Error(`Too many checklist items on card "${card.title}"`);
              }
              let itemPosition: string | null = null;
              const items = card.checklist.map(([title, done]) => {
                itemPosition = generateKeyAfter(itemPosition);
                return { cardId: created.id, title, done, position: itemPosition };
              });
              await tx.checklistItem.createMany({ data: items });
              counts.checklistItems += items.length;
            }
            const log = (
              actor: UserKey,
              type: ActivityType,
              data: Prisma.InputJsonObject,
            ): void => {
              activitySeeds.push({ boardId: board.id, cardId: created.id, actor, type, data });
            };
            log(card.by, 'CARD_CREATED', {
              cardTitle: card.title,
              listId,
              listTitle: card.list,
            });
            for (const assignee of card.assignees ?? []) {
              log(card.by, 'CARD_ASSIGNEE_ADDED', {
                cardTitle: card.title,
                assigneeId: ids[assignee],
                assigneeName: userName(assignee),
              });
            }
            for (const name of card.labels ?? []) {
              log(card.by, 'CARD_LABEL_ADDED', {
                cardTitle: card.title,
                labelId: labelIds.get(name) ?? '',
                labelName: name,
                labelColor: labelColors.get(name) ?? 'GRAY',
              });
            }
            if (card.done) {
              log(card.assignees?.[0] ?? card.by, 'CARD_COMPLETED', { cardTitle: card.title });
            }
            const about = {
              boardId: board.id,
              boardTitle: boardSeed.title,
              cardId: created.id,
              cardTitle: card.title,
            };
            (card.assignees ?? []).forEach((assignee, index) => {
              if (assignee !== card.by) {
                notificationSeeds.push({
                  ...about,
                  to: assignee,
                  type: 'CARD_ASSIGNED',
                  actor: card.by,
                  createdAt: new Date(now - (6 * 60 + index) * 60_000),
                });
              }
            });

            // Comments are spaced one hour apart so their order is stable.
            let minutesAgo = (card.comments?.length ?? 0) * 60;
            for (const [author, body, mentioned = []] of card.comments ?? []) {
              for (const key of mentioned) {
                if (!body.includes(`@${userName(key)}`)) {
                  throw new Error(`Comment on "${card.title}" does not name @${userName(key)}`);
                }
              }
              const commentCreatedAt = new Date(now - minutesAgo * 60_000);
              const comment = await tx.comment.create({
                data: {
                  cardId: created.id,
                  authorId: ids[author],
                  body,
                  createdAt: commentCreatedAt,
                  // Equal to createdAt, or the UI marks every seeded comment "(edited)".
                  updatedAt: commentCreatedAt,
                  mentions: { create: mentioned.map((key) => ({ userId: ids[key] })) },
                },
                select: { id: true },
              });
              counts.mentions += mentioned.length;
              // Mentioned people get MENTIONED instead of COMMENT_ADDED (US-CARD-07 AC3).
              for (const recipient of new Set([...(card.assignees ?? []), card.by, ...mentioned])) {
                if (recipient !== author) {
                  notificationSeeds.push({
                    ...about,
                    to: recipient,
                    type: mentioned.includes(recipient) ? 'MENTIONED' : 'COMMENT_ADDED',
                    actor: author,
                    commentId: comment.id,
                    commentBody: body,
                    createdAt: commentCreatedAt,
                  });
                }
              }
              log(author, 'COMMENT_ADDED', { cardTitle: card.title, commentId: comment.id });
              minutesAgo -= 60;
              counts.comments += 1;
            }
          }
        }

        // Notifications: the newest NOTIFICATIONS_PER_USER of each user, the latest UNREAD_PER_USER
        // unread, so the bell shows a badge and an "earlier" part right after the first login.
        for (const user of USERS) {
          const own = notificationSeeds
            .filter((seed) => seed.to === user.key)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
            .slice(0, NOTIFICATIONS_PER_USER);
          for (const [index, seed] of own.entries()) {
            await tx.notification.create({
              data: {
                userId: ids[user.key],
                type: seed.type,
                actorId: ids[seed.actor],
                workspaceId: workspace.id,
                boardId: seed.boardId,
                cardId: seed.cardId,
                data:
                  seed.type === 'CARD_ASSIGNED'
                    ? { cardTitle: seed.cardTitle, boardTitle: seed.boardTitle }
                    : {
                        cardTitle: seed.cardTitle,
                        boardTitle: seed.boardTitle,
                        commentId: seed.commentId ?? '',
                        commentExcerpt: (seed.commentBody ?? '').slice(0, 140),
                      },
                readAt: index < UNREAD_PER_USER ? null : new Date(now - DAY),
                createdAt: seed.createdAt,
              },
            });
            counts.notifications += 1;
          }
        }
        // Activity log: oldest first, ending a few minutes ago, so the board feed is stable.
        const firstActivityAt = now - activitySeeds.length * ACTIVITY_STEP_MINUTES * 60_000;
        await tx.activity.createMany({
          data: activitySeeds.map((seed, index) => ({
            workspaceId: workspace.id,
            boardId: seed.boardId,
            cardId: seed.cardId,
            actorId: ids[seed.actor],
            type: seed.type,
            data: seed.data,
            createdAt: new Date(firstActivityAt + index * ACTIVITY_STEP_MINUTES * 60_000),
          })),
        });
        counts.activities = activitySeeds.length;
        return { users: USERS.length, ...counts };
      },
      { timeout: 60_000, maxWait: 10_000 },
    );

    console.log(
      `Seed done: workspace "${WORKSPACE_NAME}" with ${counts.users} users, ${counts.boards} boards, ` +
        `${counts.lists} lists, ${counts.cards} cards, ${counts.labels} labels, ${counts.checklistItems} checklist items, ${counts.comments} comments, ${counts.mentions} mentions, ${counts.notifications} notifications, ${counts.activities} activities.`,
    );
    console.log(
      `Sign in as ${email('an')} (OWNER), ${email('chi')} (ADMIN), ${email('binh')} or ${email('dung')} (MEMBER) with SEED_DEMO_PASSWORD.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
