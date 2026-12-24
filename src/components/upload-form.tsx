import { useServerFn } from '@tanstack/react-start';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { Uploader } from '@masvio/uploader';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { keepUploadAttemptAlive, reportUploadFailed, reportUploadFinished, startUploadAttempt } from '@/lib/upload-invitation.functions';
import { freeTrial } from '@/lib/pricing-catalog';
import { fileCountAllowed, PORTFOLIO_PERMISSION_REQUIRED, portfolioPermissionSchema, projectInfoSchema, type PortfolioPermission } from '@/lib/upload-invitations';

type Info = { weddingDate: string; projectName: string; editingPreferences: string; specialInstructions: string; editingStyle?: string };
type Phase = 'form' | 'starting' | 'uploading' | 'paused' | 'stalled' | 'confirming' | 'received' | 'awaiting' | 'kept_aside';
type Picked = { id: string; file: File; path: string };

const MASV_API = 'https://api.massive.app';
const refusals: Record<string, string> = {
  invalid: 'This upload link is not valid. Please use the link in your email.',
  expired: 'This upload link has expired. Reply to your upload instructions email for a new one.',
  completed: 'An upload for this order has already been completed, so this link cannot be used again.',
  revoked: 'This upload link has been replaced or cancelled. Please use the most recent email from us.',
  upload_in_progress: 'An upload for this order is already running in another window or device. Let it finish, or close it and try again in a few minutes.',
  awaiting_confirmation: 'Your last upload finished and is being confirmed. Please check again in a few minutes before starting another.',
  uploads_closed: 'Uploads are not available at the moment. Please try again later.',
  style_required: 'Choose an editing style.',
  permission_required: PORTFOLIO_PERMISSION_REQUIRED,
  trial_file_count: `Your free trial takes between ${freeTrial.photographs} and ${freeTrial.uploadLimit} photographs. Please change your selection.`,
  upload_unavailable: 'The upload could not be started. We have been told about it; please try again later or write to hello@orvellstudio.com.',
};

function size(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

/** The project information form and the upload itself. Files go straight from this browser to MASV. */
export function UploadForm({ token, orderReference, info, styleOptions = [], portfolioPermission: recordedPermission = null, awaitingConfirmation, onRecheck, packageName = '' }: { packageName?: string; token: string; orderReference: string; info: Info | null; styleOptions?: string[]; portfolioPermission?: PortfolioPermission | null; awaitingConfirmation: boolean; onRecheck: () => void }) {
  const start = useServerFn(startUploadAttempt);
  const keepAlive = useServerFn(keepUploadAttemptAlive);
  const finish = useServerFn(reportUploadFinished);
  const fail = useServerFn(reportUploadFailed);

  const [phase, setPhase] = useState<Phase>(awaitingConfirmation ? 'awaiting' : 'form');
  const [files, setFiles] = useState<Picked[]>([]);
  // Once an upload has started the answer is on the order, so a second try on this page shows it instead of asking.
  const [answered, setAnswered] = useState<PortfolioPermission | null>(null);
  const portfolioPermission = recordedPermission ?? answered;
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [progress, setProgress] = useState({ sent: 0, total: 0 });
  const uploader = useRef<Uploader | null>(null);
  const attempt = useRef<string | null>(null);
  const timers = useRef<number[]>([]);
  const busy = phase === 'starting' || phase === 'uploading' || phase === 'paused' || phase === 'stalled' || phase === 'confirming';
  const total = files.reduce((sum, item) => sum + item.file.size, 0);

  function stopTimers() {
    for (const timer of timers.current) window.clearInterval(timer);
    timers.current = [];
  }

  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  useEffect(() => () => {
    stopTimers();
    uploader.current?.terminate();
  }, []);

  function addFiles(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []).filter((file) => file.size > 0);
    event.target.value = '';
    if (picked.length) setError('');
    setFiles((current) => {
      const seen = new Set(current.map((item) => item.id));
      const next = [...current];
      for (const file of picked) {
        const relative = file.webkitRelativePath ?? '';
        const path = relative.includes('/') ? relative.slice(0, relative.lastIndexOf('/') + 1) : '';
        const id = `${path}${file.name}:${file.size}:${file.lastModified}`;
        if (!seen.has(id)) {
          seen.add(id);
          next.push({ id, file, path });
        }
      }
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = projectInfoSchema.safeParse({ weddingDate: form.get('weddingDate'), projectName: form.get('projectName'), editingPreferences: form.get('editingPreferences') ?? '', specialInstructions: form.get('specialInstructions') ?? '', editingStyle: form.get('editingStyle') ?? '' });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Please complete the project information.');
    if (styleOptions.length && !styleOptions.includes(parsed.data.editingStyle)) return setError(refusals['style_required'] ?? '');
    const consent = portfolioPermissionSchema.safeParse(form.get('portfolioPermission'));
    if (!portfolioPermission && !consent.success) return setError(PORTFOLIO_PERMISSION_REQUIRED);
    if (!files.length) return setError('Choose the photographs you want to upload.');
    if (!fileCountAllowed(packageName, files.length)) return setError(refusals['trial_file_count'] ?? '');
    setError('');
    setNotice('');
    setPhase('starting');
    try {
      const result = await start({ data: { token, info: parsed.data, ...(!portfolioPermission && consent.success ? { portfolioPermission: consent.data } : {}), fileCount: files.length, totalBytes: total } });
      if (!result.ok) {
        setError(refusals[result.reason] ?? refusals['upload_unavailable'] ?? '');
        return setPhase('form');
      }
      if (!portfolioPermission && consent.success) setAnswered(consent.data);
      const { Uploader: MasvUploader } = await import('@masvio/uploader');
      const instance = new MasvUploader(result.packageId, result.packageToken, MASV_API);
      uploader.current = instance;
      attempt.current = result.attemptId;
      const events = MasvUploader.UploaderEvents;
      instance.on(events.Finished, () => void confirm(result.attemptId));
      instance.on(events.Stalled, () => { setPhase('stalled'); setNotice('The upload has stopped making progress. Check your connection, then resume or start again.'); });
      instance.on(events.Retry, () => setNotice('The connection dropped for a moment. The upload is retrying by itself.'));
      instance.on(events.FileUnreadable, () => setNotice('One or more files could not be read from your device. The upload cannot complete with them; start again without those files.'));
      setProgress({ sent: 0, total });
      setPhase('uploading');
      timers.current.push(window.setInterval(() => {
        const stats = instance.getPerformanceStats();
        setProgress({ sent: stats.transferred, total: stats.total || total });
      }, 1000));
      timers.current.push(window.setInterval(() => void keepAlive({ data: { token, attemptId: result.attemptId } }).catch(() => undefined), 60_000));
      await instance.addFiles(...files);
    } catch {
      setError(refusals['upload_unavailable'] ?? '');
      setPhase('form');
    }
  }

  async function confirm(attemptId: string) {
    stopTimers();
    setNotice('');
    setProgress((current) => ({ sent: current.total, total: current.total }));
    setPhase('confirming');
    try {
      const { status } = await finish({ data: { token, attemptId } });
      setPhase(status === 'received' ? 'received' : status === 'kept_aside' ? 'kept_aside' : 'awaiting');
    } catch {
      setPhase('awaiting');
    }
  }

  function pause() {
    uploader.current?.pause();
    setPhase('paused');
  }

  function resume() {
    setNotice('');
    uploader.current?.start();
    setPhase('uploading');
  }

  async function startAgain() {
    stopTimers();
    uploader.current?.cancel();
    uploader.current?.terminate();
    uploader.current = null;
    const attemptId = attempt.current;
    attempt.current = null;
    setPhase('form');
    setNotice('That upload was stopped. Nothing was marked as received; you can start again whenever you are ready.');
    if (attemptId) await fail({ data: { token, attemptId, reason: 'cancelled' } }).catch(() => undefined);
  }

  if (phase === 'received') {
    return <div className="form-success" role="status"><h2>We have received your photographs.</h2><p className="section-copy">Your upload for order {orderReference} is complete and has been confirmed. We have sent you an email to confirm it. You can close this page.</p></div>;
  }
  if (phase === 'kept_aside') {
    return <div className="form-success" role="status"><h2>Your upload finished.</h2><p className="section-copy">It arrived outside this link’s allowance, so we will review it and write to you about order {orderReference}. You do not need to upload again.</p></div>;
  }
  if (phase === 'awaiting') {
    return (
      <div className="form-success" role="status">
        <h2>Your upload finished and is being confirmed.</h2>
        <p className="section-copy">We are waiting for confirmation that every file for order {orderReference} arrived. This usually takes a few minutes. You will receive an email once it is confirmed, and you can check again here.</p>
        <Button type="button" variant="outline" className="studio-button mt-6" onClick={onRecheck}>Check Again</Button>
      </div>
    );
  }

  const percent = progress.total > 0 ? Math.min(100, Math.floor((progress.sent / progress.total) * 100)) : 0;
  return (
    <form className="contact-form" onSubmit={handleSubmit} noValidate>
      <fieldset disabled={busy} className="contents">
        <div className="form-field"><label htmlFor="weddingDate">Wedding date</label><input id="weddingDate" name="weddingDate" type="date" required defaultValue={info?.weddingDate ?? ''} /></div>
        <div className="form-field"><label htmlFor="projectName">Project name</label><input id="projectName" name="projectName" maxLength={120} required placeholder="For example, the couple’s names" defaultValue={info?.projectName ?? ''} /></div>
        {styleOptions.length > 0 && (
          <div className="form-field form-wide"><label htmlFor="editingStyle">Editing style</label>
            <select id="editingStyle" name="editingStyle" required defaultValue={info?.editingStyle && styleOptions.includes(info.editingStyle) ? info.editingStyle : ''}>
              <option value="" disabled>Choose a style</option>
              {styleOptions.map((style) => <option key={style} value={style}>{style}</option>)}
            </select>
          </div>
        )}
        <div className="form-field form-wide"><label htmlFor="editingPreferences">Editing preferences (optional)</label><textarea id="editingPreferences" name="editingPreferences" maxLength={5000} defaultValue={info?.editingPreferences ?? ''} /></div>
        <div className="form-field form-wide"><label htmlFor="specialInstructions">Special editing instructions (optional)</label><textarea id="specialInstructions" name="specialInstructions" maxLength={5000} defaultValue={info?.specialInstructions ?? ''} /></div>
        {portfolioPermission ? (
          <div className="form-wide">
            <p className="text-xs">Portfolio &amp; Marketing Permission</p>
            <p className="section-copy mt-2">You answered {portfolioPermission === 'yes' ? 'YES, I give permission' : 'NO, I do not give permission'} for this order. To change your answer, write to hello@orvellstudio.com.</p>
          </div>
        ) : (
          <fieldset className="form-wide" aria-describedby="portfolioPermissionHelp">
            <legend className="text-xs">Portfolio &amp; Marketing Permission (Required)</legend>
            <p id="portfolioPermissionHelp" className="section-copy mt-2">Would you allow ORVELL Studio to use selected photographs from this project for our website, portfolio, social media and marketing purposes?</p>
            <div className="mt-3 flex flex-col gap-3 text-sm">
              <label className="flex items-center gap-3"><input type="radio" name="portfolioPermission" value="yes" className="size-4 shrink-0 accent-(--olive)" onChange={() => setError('')} />YES, I give permission.</label>
              <label className="flex items-center gap-3"><input type="radio" name="portfolioPermission" value="no" className="size-4 shrink-0 accent-(--olive)" onChange={() => setError('')} />NO, I do not give permission.</label>
            </div>
            <p className="privacy-note mt-3">Your answer does not affect your order, service, price or turnaround time.</p>
          </fieldset>
        )}
        <div className="form-field"><label htmlFor="uploadFiles">Add photographs</label><input id="uploadFiles" type="file" multiple onChange={addFiles} /></div>
        <div className="form-field"><label htmlFor="uploadFolder">Or add a whole folder</label><input id="uploadFolder" type="file" multiple onChange={addFiles} {...{ webkitdirectory: '' }} /></div>
        <div className="form-wide">
          <p className="text-xs">Want us to match a style? (optional)</p>
          <p className="section-copy mt-2">Put a few edited photographs you love in a folder named <strong>Reference</strong>, then add it with “Or add a whole folder”. We use them only as a guide to the style: they are not edited or delivered. Please include only photographs you are allowed to share.</p>
        </div>
      </fieldset>
      <div className="form-wide">
        {files.length > 0
          ? <p className="section-copy">{files.length.toLocaleString('en-GB')} {files.length === 1 ? 'file' : 'files'} selected, {size(total)} in total.{!busy && <> <button type="button" className="underline" onClick={() => setFiles([])}>Clear selection</button></>}</p>
          : <p className="privacy-note">Your photographs are sent directly from this device to MASV, our secure file transfer service. Order {orderReference} is attached automatically. Please keep your own backup copies.</p>}
      </div>
      {busy && phase !== 'starting' && (
        <div className="form-wide" role="status" aria-live="polite">
          <Progress value={percent} aria-label="Upload progress" />
          <p className="section-copy mt-3">{phase === 'confirming' ? 'Upload finished. Confirming that every file arrived…' : phase === 'paused' ? `Paused at ${percent}%.` : `${percent}% uploaded (${size(progress.sent)} of ${size(progress.total)}). Please keep this page open.`}</p>
        </div>
      )}
      {notice && <p className="form-wide section-copy" role="status">{notice}</p>}
      {error && <p className="form-wide text-sm text-destructive" role="alert">{error}</p>}
      <div className="form-wide flex flex-wrap gap-3">
        {!busy && <Button type="submit" className="studio-button">Start Upload</Button>}
        {phase === 'starting' && <Button type="button" className="studio-button" disabled>Preparing…</Button>}
        {phase === 'uploading' && <Button type="button" variant="outline" className="studio-button" onClick={pause}>Pause</Button>}
        {(phase === 'paused' || phase === 'stalled') && <Button type="button" className="studio-button" onClick={resume}>Resume</Button>}
        {(phase === 'uploading' || phase === 'paused' || phase === 'stalled') && <Button type="button" variant="outline" className="studio-button" onClick={() => void startAgain()}>Stop and Start Again</Button>}
      </div>
    </form>
  );
}
