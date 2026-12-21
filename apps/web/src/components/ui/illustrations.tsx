import type { ListColor } from '@taskflow/shared';
import type { ReactNode } from 'react';

/**
 * Small drawings for empty and error states, made of the product's own parts: list bars and cards.
 * Decorative (`aria-hidden`) and token-colored, so they follow the theme.
 */
function Drawing({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 240 150"
      width={240}
      height={150}
      aria-hidden="true"
      focusable="false"
      className="h-auto max-w-full"
    >
      {children}
    </svg>
  );
}

function Bar({ x, y, width = 64 }: { x: number; y: number; width?: number }) {
  return <rect x={x} y={y} width={width} height={16} rx={4} className="fill-tone" />;
}

function Card({
  x,
  y,
  height = 30,
  text = 36,
}: {
  x: number;
  y: number;
  height?: number;
  text?: number;
}) {
  return (
    <>
      <rect x={x} y={y} width={64} height={height} rx={5} className="fill-tone-soft" />
      <rect x={x + 9} y={y + 10} width={text} height={4} rx={2} className="fill-tone" />
      {height > 34 ? (
        <circle cx={x + 52} cy={y + height - 11} r={5} className="fill-tone-deep" />
      ) : null}
    </>
  );
}

function List({ tone, children }: { tone: ListColor; children: ReactNode }) {
  return <g data-tone={tone}>{children}</g>;
}

function Slot({ x, y, height = 30 }: { x: number; y: number; height?: number }) {
  return (
    <rect
      x={x + 0.75}
      y={y + 0.75}
      width={62.5}
      height={height - 1.5}
      rx={5}
      fill="none"
      strokeWidth={1.5}
      strokeDasharray="4 4"
      className="stroke-tone"
    />
  );
}

/** Nothing here yet: three lists, the last one waiting for its first card. */
export function EmptyBoardIllustration() {
  return (
    <Drawing>
      <List tone="BLUE">
        <Bar x={12} y={12} />
        <Card x={12} y={34} height={44} />
        <Card x={12} y={84} text={28} />
      </List>
      <List tone="PURPLE">
        <Bar x={88} y={12} />
        <Card x={88} y={34} text={42} />
      </List>
      <List tone="ORANGE">
        <Bar x={164} y={12} />
        <Slot x={164} y={34} height={44} />
        <path
          d="M196 49v14M189 56h14"
          strokeWidth={2.5}
          strokeLinecap="round"
          className="stroke-tone"
        />
      </List>
    </Drawing>
  );
}

/** No invitations: a card halfway into an envelope. */
export function InvitationIllustration() {
  return (
    <Drawing>
      <List tone="PINK">
        <g transform="rotate(-4 120 60)">
          <rect x={76} y={12} width={88} height={86} rx={7} className="fill-tone-soft" />
          <path d="M76 19a7 7 0 0 1 7-7h74a7 7 0 0 1 7 7v11H76Z" className="fill-tone" />
          <rect x={88} y={42} width={48} height={5} rx={2.5} className="fill-tone" />
        </g>
      </List>
      <g strokeWidth={2.5} strokeLinejoin="round" className="fill-surface stroke-ink">
        <path d="M56 66v64a8 8 0 0 0 8 8h112a8 8 0 0 0 8-8V66l-64 42Z" />
        <path d="m59 135 45-37M181 135l-45-37" fill="none" strokeLinecap="round" />
      </g>
    </Drawing>
  );
}

/** Page not found: the card fell out of its slot. */
export function LostCardIllustration() {
  return (
    <Drawing>
      <List tone="PURPLE">
        <Bar x={12} y={6} />
        <Card x={12} y={28} />
        <Card x={12} y={64} text={28} />
      </List>
      <List tone="ORANGE">
        <Bar x={88} y={6} />
        <Slot x={88} y={28} height={44} />
        <Card x={88} y={78} text={24} />
      </List>
      <List tone="GREEN">
        <Bar x={164} y={6} />
        <Card x={164} y={28} text={42} />
      </List>
      <List tone="ORANGE">
        <g transform="rotate(17 178 112)">
          <rect
            x={144}
            y={88}
            width={66}
            height={44}
            rx={5}
            strokeWidth={2}
            className="fill-tone-soft stroke-tone"
          />
          <rect x={154} y={99} width={34} height={4} rx={2} className="fill-tone" />
          <circle cx={197} cy={120} r={5} className="fill-tone-deep" />
        </g>
      </List>
    </Drawing>
  );
}

/** Something broke: the middle list slipped off its place. */
export function BrokenBoardIllustration() {
  return (
    <Drawing>
      <List tone="BLUE">
        <Bar x={12} y={12} />
        <Card x={12} y={34} />
        <Card x={12} y={70} text={28} />
      </List>
      <List tone="PINK">
        <g transform="rotate(11 120 60)">
          <Bar x={90} y={18} />
          <Card x={90} y={40} height={44} />
          <Card x={90} y={90} text={24} />
        </g>
      </List>
      <List tone="GREEN">
        <Bar x={172} y={12} width={56} />
        <rect x={172} y={34} width={56} height={30} rx={5} className="fill-tone-soft" />
        <rect x={181} y={44} width={30} height={4} rx={2} className="fill-tone" />
      </List>
    </Drawing>
  );
}
