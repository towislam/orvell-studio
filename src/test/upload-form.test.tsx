import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The page's own behaviour, with the server and MASV's uploader replaced by stand-ins: what the customer
// sees must follow the server's answer, never the uploader's own "finished" signal.
const server = vi.hoisted(() => ({ start: vi.fn(), keepAlive: vi.fn(), finish: vi.fn(), fail: vi.fn() }));
const masv = vi.hoisted(() => ({ handlers: {} as Record<string, () => void>, created: [] as unknown[][], added: 0 }));

vi.mock('@/lib/upload-invitation.functions', () => ({ startUploadAttempt: server.start, keepUploadAttemptAlive: server.keepAlive, reportUploadFinished: server.finish, reportUploadFailed: server.fail }));
vi.mock('@tanstack/react-start', () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock('@masvio/uploader', () => ({
  Uploader: class {
    static UploaderEvents = { Finished: 'upload:finish', Stalled: 'upload:stalled', Retry: 'upload:retry', FileUnreadable: 'upload:file_unreadable' };
    constructor(...args: unknown[]) { masv.created.push(args); }
    on(name: string, handler: () => void) { masv.handlers[name] = handler; }
    async addFiles(...files: unknown[]) { masv.added = files.length; }
    getPerformanceStats() { return { transferred: 0, total: 10 }; }
    pause() {}
    start() {}
    cancel() {}
    terminate() {}
  },
}));

import { UploadForm } from '@/components/upload-form';

function setup() {
  render(<UploadForm token={'t'.repeat(43)} orderReference="ORV-2026-0007" info={null} awaitingConfirmation={false} onRecheck={() => undefined} />);
  fireEvent.change(screen.getByLabelText('Wedding date'), { target: { value: '2027-06-12' } });
  fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Clarke & Shaw' } });
  fireEvent.change(screen.getByLabelText('Editing preferences'), { target: { value: 'Warm and natural' } });
}
const addPhoto = () => fireEvent.change(screen.getByLabelText('Add photographs'), { target: { files: [new File(['raw-bytes'], 'IMG_0001.CR3')] } });
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Start Upload' }));

beforeEach(() => {
  for (const fn of Object.values(server)) fn.mockReset();
  masv.handlers = {};
  masv.created = [];
  masv.added = 0;
  server.fail.mockResolvedValue({ ok: true });
});
afterEach(cleanup);

describe('customer upload page', () => {
  it('does not start without photographs or project information', async () => {
    setup();
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose the photographs you want to upload.');
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: '' } });
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a project name.');
    expect(server.start).not.toHaveBeenCalled();
  });

  it('sends the project information with the link and shows the reason when the server refuses', async () => {
    server.start.mockResolvedValue({ ok: false, reason: 'expired' });
    setup();
    addPhoto();
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('This upload link has expired.');
    expect(server.start).toHaveBeenCalledWith({ data: { token: 't'.repeat(43), info: { weddingDate: '2027-06-12', projectName: 'Clarke & Shaw', editingPreferences: 'Warm and natural', specialInstructions: '', editingStyle: '' }, fileCount: 1, totalBytes: 9 } });
    expect(masv.created).toEqual([]);
  });

  it('says "received" only when the server confirms it, not when the uploader finishes', async () => {
    server.start.mockResolvedValue({ ok: true, attemptId: 'attempt-1', packageId: 'PKG1', packageToken: 'package-token' });
    server.finish.mockResolvedValue({ status: 'awaiting_confirmation' });
    setup();
    addPhoto();
    submit();
    await waitFor(() => expect(masv.added).toBe(1));
    expect(masv.created[0]).toEqual(['PKG1', 'package-token', 'https://api.massive.app']);
    masv.handlers['upload:finish']?.();
    expect(await screen.findByText('Your upload finished and is being confirmed.')).toBeInTheDocument();
    expect(screen.queryByText('We have received your photographs.')).not.toBeInTheDocument();
    expect(server.finish).toHaveBeenCalledWith({ data: { token: 't'.repeat(43), attemptId: 'attempt-1' } });
  });

  it('shows "received" once the server has MASV\'s confirmation', async () => {
    server.start.mockResolvedValue({ ok: true, attemptId: 'attempt-1', packageId: 'PKG1', packageToken: 'package-token' });
    server.finish.mockResolvedValue({ status: 'received' });
    setup();
    addPhoto();
    submit();
    await waitFor(() => expect(masv.added).toBe(1));
    masv.handlers['upload:finish']?.();
    expect(await screen.findByText('We have received your photographs.')).toBeInTheDocument();
  });

  it('lets a stalled upload be stopped and started again without anything being marked received', async () => {
    server.start.mockResolvedValue({ ok: true, attemptId: 'attempt-1', packageId: 'PKG1', packageToken: 'package-token' });
    setup();
    addPhoto();
    submit();
    await waitFor(() => expect(masv.added).toBe(1));
    masv.handlers['upload:stalled']?.();
    fireEvent.click(await screen.findByRole('button', { name: 'Stop and Start Again' }));
    expect(await screen.findByRole('button', { name: 'Start Upload' })).toBeInTheDocument();
    await waitFor(() => expect(server.fail).toHaveBeenCalledWith({ data: { token: 't'.repeat(43), attemptId: 'attempt-1', reason: 'cancelled' } }));
    expect(server.finish).not.toHaveBeenCalled();
  });

  it('offers the portal form styles and does not start until one is chosen', async () => {
    server.start.mockResolvedValue({ ok: false, reason: 'expired' });
    render(<UploadForm token={'t'.repeat(43)} orderReference="ORV-2026-0007" info={null} styleOptions={['Soft Film', 'Dark Cinematic']} awaitingConfirmation={false} onRecheck={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Wedding date'), { target: { value: '2027-06-12' } });
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Clarke & Shaw' } });
    fireEvent.change(screen.getByLabelText('Editing preferences'), { target: { value: 'Warm and natural' } });
    addPhoto();
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose an editing style.');
    expect(server.start).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Editing style'), { target: { value: 'Soft Film' } });
    submit();
    await waitFor(() => expect(server.start).toHaveBeenCalledTimes(1));
    expect(server.start.mock.calls[0]?.[0]).toMatchObject({ data: { info: { editingStyle: 'Soft Film' } } });
  });
});
