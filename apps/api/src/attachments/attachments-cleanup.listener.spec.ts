import { AttachmentsCleanupListener } from './attachments-cleanup.listener';
import type { CloudinaryService } from './cloudinary.service';

const FILES = [
  { publicId: 'a', resourceType: 'image' as const },
  { publicId: 'b', resourceType: 'raw' as const },
];

function setup(enabled = true) {
  const cloudinary = { enabled, destroy: jest.fn().mockResolvedValue(undefined) };
  const listener = new AttachmentsCleanupListener(cloudinary as unknown as CloudinaryService);
  return { listener, cloudinary };
}

describe('AttachmentsCleanupListener', () => {
  it('destroys every snapshot file for card, list, board and workspace deletions', async () => {
    const { listener, cloudinary } = setup();
    await listener.onCardDeleted({ attachments: FILES } as never);
    await listener.onListDeleted({ attachments: FILES } as never);
    await listener.onBoardDeleted({ attachments: FILES } as never);
    await listener.onWorkspaceDeleted({ attachments: FILES } as never);
    expect(cloudinary.destroy).toHaveBeenCalledTimes(8);
    expect(cloudinary.destroy).toHaveBeenCalledWith('b', 'raw');
  });

  it('keeps going and never throws when some destroys fail', async () => {
    const { listener, cloudinary } = setup();
    cloudinary.destroy.mockRejectedValueOnce(new Error('nope'));
    await expect(listener.onCardDeleted({ attachments: FILES } as never)).resolves.toBeUndefined();
    expect(cloudinary.destroy).toHaveBeenCalledTimes(2);
  });

  it('does nothing without files or without Cloudinary configuration', async () => {
    const empty = setup();
    await empty.listener.onCardDeleted({ attachments: [] } as never);
    const disabled = setup(false);
    await disabled.listener.onCardDeleted({ attachments: FILES } as never);
    expect(empty.cloudinary.destroy).not.toHaveBeenCalled();
    expect(disabled.cloudinary.destroy).not.toHaveBeenCalled();
  });
});
