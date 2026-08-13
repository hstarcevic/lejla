import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

const { mockHook, mockGetPhotos } = vi.hoisted(() => ({
  mockHook: {
    entries: [] as Array<{ id: string; date: string; title: string; description: string; photos?: string[]; hasPhoto?: boolean }>,
    isLoading: false,
    isSyncing: false,
    addEntry: vi.fn(async () => {}),
    updateEntry: vi.fn(async () => {}),
    deleteEntry: vi.fn(async () => {}),
    refresh: vi.fn(async () => {}),
  },
  mockGetPhotos: vi.fn(async (): Promise<string[]> => []),
}));

vi.mock('../hooks/useLocalStorage', () => ({
  useTimeline: () => mockHook,
}));

vi.mock('../utils/storage', () => ({
  generateId: () => 'mock-id-123',
  storage: { getTimelineEntryPhotos: mockGetPhotos },
}));

vi.mock('framer-motion', () => ({
  motion: {
    div: React.forwardRef(({ children, initial, animate, exit, transition, whileHover, whileTap, ...props }: React.PropsWithChildren<Record<string, unknown>>, ref: React.Ref<HTMLDivElement>) =>
      <div ref={ref} {...props}>{children}</div>
    ),
    form: ({ children, onSubmit, className }: React.PropsWithChildren<{ onSubmit?: React.FormEventHandler; className?: string }>) =>
      <form onSubmit={onSubmit} className={className}>{children}</form>,
    span: ({ children, className }: React.PropsWithChildren<{ className?: string }>) =>
      <span className={className}>{children}</span>,
  },
  AnimatePresence: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));

import Timeline, { compressPhoto } from './Timeline';
import ToastContainer from '../components/Toast';

beforeEach(() => {
  vi.clearAllMocks();
  mockHook.entries = [];
  mockHook.isLoading = false;
  mockHook.isSyncing = false;
});

describe('Timeline', () => {
  it('renders empty state', () => {
    render(<Timeline />);
    expect(screen.getByText('Još nema uspomena')).toBeInTheDocument();
    expect(screen.getByText('Dodaj prvu uspomenu')).toBeInTheDocument();
  });

  it('renders loading state', () => {
    mockHook.isLoading = true;
    render(<Timeline />);
    const skeletons = document.querySelectorAll('.animate-pulse');
    expect(skeletons.length).toBeGreaterThan(0);
  });

  it('renders entries', () => {
    mockHook.entries = [
      { id: '1', date: '2024-06-15', title: 'First Date', description: 'Amazing day' },
      { id: '2', date: '2024-07-20', title: 'Beach Trip', description: '' },
    ];
    render(<Timeline />);
    expect(screen.getByText('First Date')).toBeInTheDocument();
    expect(screen.getByText('Beach Trip')).toBeInTheDocument();
    expect(screen.getByText('Amazing day')).toBeInTheDocument();
  });

  it('opens add form on Dodaj click', async () => {
    const user = userEvent.setup();
    render(<Timeline />);

    await user.click(screen.getByText('Dodaj'));
    expect(screen.getByPlaceholderText('Prvi dejt, Prvi poljubac...')).toBeInTheDocument();
    expect(document.querySelector('input[type="date"]')).toBeInTheDocument();
  });

  it('submits new entry', async () => {
    const user = userEvent.setup();
    render(<Timeline />);

    await user.click(screen.getByText('Dodaj'));

    // Find date input by type
    const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement;
    await user.type(dateInput, '2024-03-15');

    const titleInput = screen.getByPlaceholderText('Prvi dejt, Prvi poljubac...');
    await user.type(titleInput, 'Our Anniversary');

    // Click submit button
    const form = titleInput.closest('form')!;
    const submitBtn = form.querySelector('button[type="submit"]')!;
    await user.click(submitBtn);

    expect(mockHook.addEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'mock-id-123',
        title: 'Our Anniversary',
        date: '2024-03-15',
      })
    );
  });

  it('shows syncing indicator', () => {
    mockHook.isSyncing = true;
    render(<Timeline />);
    const header = screen.getByText('Naša priča').parentElement;
    expect(header?.querySelector('.animate-pulse')).toBeInTheDocument();
  });

  it('renders a swipeable carousel with dots for multi-photo entries', () => {
    mockHook.entries = [
      { id: '1', date: '2024-06-15', title: 'Trip', description: '', hasPhoto: true, photos: ['url-a', 'url-b', 'url-c'] },
    ];
    render(<Timeline />);

    expect(screen.getAllByRole('img')).toHaveLength(3);
    expect(screen.getAllByLabelText(/^Slika \d+$/)).toHaveLength(3);
  });

  it('renders a single photo without carousel dots', () => {
    mockHook.entries = [
      { id: '1', date: '2024-06-15', title: 'Trip', description: '', hasPhoto: true, photos: ['url-a'] },
    ];
    render(<Timeline />);

    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.queryByLabelText(/^Slika \d+$/)).not.toBeInTheDocument();
  });

  it('photo file input accepts multiple files', async () => {
    const user = userEvent.setup();
    render(<Timeline />);
    await user.click(screen.getByText('Dodaj'));

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toHaveAttribute('multiple');
  });

  it('editing an entry loads its photos so saving preserves them', async () => {
    const user = userEvent.setup();
    mockGetPhotos.mockResolvedValue(['existing-url']);
    mockHook.entries = [
      { id: 'e1', date: '2024-06-15', title: 'Keep my photo', description: '', hasPhoto: true },
    ];
    render(<Timeline />);

    const buttons = document.querySelectorAll('.flex.gap-1 button');
    await user.click(buttons[0]); // edit button

    // Wait for the fetched photo to appear as a form thumbnail
    await screen.findByLabelText('Ukloni sliku 1');

    const titleInput = screen.getByPlaceholderText('Prvi dejt, Prvi poljubac...');
    const form = titleInput.closest('form')!;
    await user.click(form.querySelector('button[type="submit"]')!);

    expect(mockHook.updateEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'e1', photos: ['existing-url'] })
    );
  });

  it('disables saving while an edited entry\'s photos are still loading', async () => {
    const user = userEvent.setup();
    let resolvePhotos!: (v: string[]) => void;
    mockGetPhotos.mockReturnValue(new Promise<string[]>((r) => { resolvePhotos = r; }));
    mockHook.entries = [
      { id: 'e1', date: '2024-06-15', title: 'Slow photos', description: '', hasPhoto: true },
    ];
    render(<Timeline />);

    const buttons = document.querySelectorAll('.flex.gap-1 button');
    await user.click(buttons[0]); // edit button

    const titleInput = screen.getByPlaceholderText('Prvi dejt, Prvi poljubac...');
    const form = titleInput.closest('form')!;
    const submitBtn = form.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submitBtn).toBeDisabled();

    resolvePhotos(['url-1']);
    await waitFor(() => expect(submitBtn).not.toBeDisabled());
  });

  it('removing a thumbnail in the edit form drops that photo', async () => {
    const user = userEvent.setup();
    mockGetPhotos.mockResolvedValue(['url-1', 'url-2']);
    mockHook.entries = [
      { id: 'e1', date: '2024-06-15', title: 'Two photos', description: '', hasPhoto: true },
    ];
    render(<Timeline />);

    const buttons = document.querySelectorAll('.flex.gap-1 button');
    await user.click(buttons[0]); // edit button

    await user.click(await screen.findByLabelText('Ukloni sliku 1'));

    const titleInput = screen.getByPlaceholderText('Prvi dejt, Prvi poljubac...');
    const form = titleInput.closest('form')!;
    await user.click(form.querySelector('button[type="submit"]')!);

    expect(mockHook.updateEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'e1', photos: ['url-2'] })
    );
  });

  it('keeps saving disabled and shows an error toast when photo loading fails', async () => {
    const user = userEvent.setup();
    mockGetPhotos.mockRejectedValue(new Error('network down'));
    mockHook.entries = [
      { id: 'e1', date: '2024-06-15', title: 'Flaky net', description: '', hasPhoto: true },
    ];
    render(<><Timeline /><ToastContainer /></>);

    const buttons = document.querySelectorAll('.flex.gap-1 button');
    await user.click(buttons[0]); // edit button

    await screen.findByText('Nije uspjelo učitati slike.');

    const titleInput = screen.getByPlaceholderText('Prvi dejt, Prvi poljubac...');
    const form = titleInput.closest('form')!;
    expect(form.querySelector('button[type="submit"]')).toBeDisabled();
  });

  it('ignores a late photo fetch after the edit form was closed', async () => {
    const user = userEvent.setup();
    let resolvePhotos!: (v: string[]) => void;
    mockGetPhotos.mockReturnValue(new Promise<string[]>((r) => { resolvePhotos = r; }));
    mockHook.entries = [
      { id: 'e1', date: '2024-06-15', title: 'Racy', description: '', hasPhoto: true },
    ];
    render(<Timeline />);

    const buttons = document.querySelectorAll('.flex.gap-1 button');
    await user.click(buttons[0]); // edit button — photo fetch now pending

    // Cancel the edit, then open a blank add form
    const titleInput = screen.getByPlaceholderText('Prvi dejt, Prvi poljubac...');
    const form = titleInput.closest('form')!;
    await user.click(form.querySelector('button[type="button"]')!);
    await user.click(screen.getByText('Dodaj'));

    await act(async () => {
      resolvePhotos(['stale-url']);
      await new Promise((r) => setTimeout(r, 0));
    });

    // The stale fetch must not inject photos into the new blank form
    expect(screen.queryByLabelText('Ukloni sliku 1')).not.toBeInTheDocument();
  });

  it('updates the carousel when an entry\'s photos change', () => {
    const entry = { id: '1', date: '2024-06-15', title: 'Trip', description: '', hasPhoto: true };
    mockHook.entries = [{ ...entry, photos: ['url-a'] }];
    const { rerender } = render(<Timeline />);
    expect(screen.getAllByRole('img')).toHaveLength(1);

    mockHook.entries = [{ ...entry, photos: ['url-a', 'url-b'] }];
    rerender(<Timeline />);
    expect(screen.getAllByRole('img')).toHaveLength(2);
  });

  it('compressPhoto resolves null for images that fail to decode', async () => {
    const origImage = window.Image;
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    class FailingImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        setTimeout(() => this.onerror?.(), 0);
      }
    }
    window.Image = FailingImage as unknown as typeof Image;
    URL.createObjectURL = vi.fn(() => 'blob:test');
    URL.revokeObjectURL = vi.fn();

    try {
      const result = await compressPhoto(new File(['x'], 'broken.heic', { type: 'image/heic' }));
      expect(result).toBeNull();
      expect(URL.revokeObjectURL).toHaveBeenCalled();
    } finally {
      window.Image = origImage;
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it('calls deleteEntry when delete button clicked', async () => {
    const user = userEvent.setup();
    mockHook.entries = [
      { id: 'del-1', date: '2024-06-15', title: 'To Delete', description: '' },
    ];
    render(<Timeline />);

    // Find all buttons inside the entry, delete is the second icon button
    const buttons = document.querySelectorAll('.flex.gap-1 button');
    expect(buttons.length).toBeGreaterThanOrEqual(2);
    await user.click(buttons[1]); // delete button

    // Confirm the deletion in the dialog
    await user.click(screen.getByText('Da'));

    expect(mockHook.deleteEntry).toHaveBeenCalledWith('del-1');
  });
});
