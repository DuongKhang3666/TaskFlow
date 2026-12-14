import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Skeleton } from './Skeleton';

describe('Skeleton shape', () => {
  it('is rounded-md by default', () => {
    const html = renderToStaticMarkup(<Skeleton className="h-4" />);
    expect(html).toContain('rounded-md');
    expect(html).not.toContain('rounded-full');
  });

  it('swaps rounded-md for rounded-full when shape is circle', () => {
    const html = renderToStaticMarkup(<Skeleton shape="circle" className="size-8" />);
    expect(html).toContain('rounded-full');
    expect(html).not.toContain('rounded-md');
  });
});
