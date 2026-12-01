import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { COLUMNS } from '../constants.js';
import RichTextEditor from './RichTextEditor.jsx';
import { CloseIcon, ImageIcon, MicIcon, StopIcon } from './Icons.jsx';

const MAX_RECORDING_SECONDS = 10 * 60;

const AUDIO_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

const AUDIO_EXTENSIONS = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac',
};

function isAudio(attachment) {
  return (attachment.mimetype || '').startsWith('audio/');
}

function pickAudioMimeType() {
  if (typeof MediaRecorder === 'undefined') return '';
  return (
    AUDIO_MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported?.(type)) ||
    ''
  );
}

function extensionFor(mimetype) {
  const base = (mimetype || '').split(';')[0].trim().toLowerCase();
  return AUDIO_EXTENSIONS[base] || 'webm';
}

function formatDuration(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function isSupportedFile(file) {
  if (file.type?.startsWith('image/') || file.type?.startsWith('audio/')) {
    return true;
  }
  return /\.(png|jpe?g|gif|webp|avif|bmp|webm|ogg|mp3|m4a|wav|aac|flac)$/i.test(
    file.name || ''
  );
}

export default function TaskModal({
  task,
  initialStatus = 'todo',
  onClose,
  onSaved,
}) {
  const isEdit = Boolean(task);
  const [title, setTitle] = useState(task?.title || '');
  const [description, setDescription] = useState(task?.description || '');
  const [status, setStatus] = useState(task?.status || initialStatus);
  const [attachments, setAttachments] = useState(task?.attachments || []);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [recordingState, setRecordingState] = useState('idle');
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [error, setError] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const titleRef = useRef(null);
  const fileRef = useRef(null);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const mountedRef = useRef(true);
  const secondsRef = useRef(0);

  const images = attachments.filter((item) => !isAudio(item));
  const recordings = attachments.filter(isAudio);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) window.clearInterval(timerRef.current);
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          /* already stopped */
        }
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  async function uploadFiles(fileList) {
    const files = [...fileList].filter(isSupportedFile);
    if (files.length === 0) {
      setError('Please choose an image or an audio recording.');
      return;
    }

    setError('');
    setUploading((count) => count + files.length);

    for (const file of files) {
      try {
        const attachment = await api.uploadAttachment(file);
        if (mountedRef.current) {
          setAttachments((current) => [...current, attachment]);
        }
      } catch (uploadError) {
        if (mountedRef.current) setError(uploadError.message);
      } finally {
        if (mountedRef.current) {
          setUploading((count) => Math.max(0, count - 1));
        }
      }
    }
  }

  function stopStream() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  function stopTimer() {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }

  async function finishRecording(mimetype) {
    stopTimer();
    stopStream();
    setRecordingState('idle');

    const chunks = chunksRef.current;
    chunksRef.current = [];
    if (!mountedRef.current) return;

    const type = mimetype || 'audio/webm';
    const blob = new Blob(chunks, { type });
    if (blob.size === 0) {
      setError('The recording was empty. Please try again.');
      return;
    }

    const stamp = new Date()
      .toISOString()
      .replace(/[:.]/g, '-')
      .slice(0, 19);
    const file = new File(
      [blob],
      `recording-${stamp}.${extensionFor(type)}`,
      { type }
    );

    setUploading((count) => count + 1);
    try {
      const attachment = await api.uploadAttachment(file);
      if (mountedRef.current) {
        setAttachments((current) => [...current, attachment]);
      }
    } catch (uploadError) {
      if (mountedRef.current) setError(uploadError.message);
    } finally {
      if (mountedRef.current) {
        setUploading((count) => Math.max(0, count - 1));
      }
    }
  }

  async function startRecording() {
    if (recordingState !== 'idle') return;

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError(
        'Recording is not supported in this browser. Try Chrome, Edge, Firefox or Safari over HTTPS or localhost.'
      );
      return;
    }

    setError('');
    setRecordingState('starting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      const mimeType = pickAudioMimeType();
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined
      );

      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data?.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        finishRecording(recorder.mimeType || mimeType);
      };

      recorderRef.current = recorder;
      recorder.start();
      secondsRef.current = 0;
      setRecordSeconds(0);
      setRecordingState('recording');

      timerRef.current = window.setInterval(() => {
        secondsRef.current += 1;
        if (secondsRef.current >= MAX_RECORDING_SECONDS) {
          stopRecording();
          return;
        }
        if (mountedRef.current) setRecordSeconds(secondsRef.current);
      }, 1000);
    } catch (recordError) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setRecordingState('idle');
      setError(
        recordError?.name === 'NotAllowedError'
          ? 'Microphone access was blocked. Allow the microphone in your browser and try again.'
          : 'Could not start recording. Check that a microphone is connected.'
      );
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      stopTimer();
      stopStream();
      setRecordingState('idle');
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmedTitle = title.trim();

    if (!trimmedTitle) {
      setError('Please give the task a title.');
      titleRef.current?.focus();
      return;
    }

    setSaving(true);
    setError('');

    const payload = {
      title: trimmedTitle,
      description,
      status,
      attachmentIds: attachments.map((attachment) => attachment.id),
    };

    try {
      const saved = isEdit
        ? await api.updateTask(task.id, payload)
        : await api.createTask(payload);
      onSaved(saved, !isEdit);
    } catch (saveError) {
      setError(saveError.message);
      setSaving(false);
    }
  }

  const busy = saving || uploading > 0;
  const isRecording = recordingState === 'recording';
  const isStarting = recordingState === 'starting';

  return (
    <div
      className="overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="task-modal-title">
        <header className="modal-head">
          <div>
            <span className="eyebrow">{isEdit ? 'Task' : 'New task'}</span>
            <h2 id="task-modal-title">{isEdit ? 'Edit task' : 'Create a task'}</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title="Close"
            aria-label="Close dialog"
          >
            <CloseIcon />
          </button>
        </header>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <label className="field">
              <span>Title</span>
              <input
                ref={titleRef}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="What needs to be done?"
                maxLength={200}
              />
            </label>

            <div className="field">
              <span>Description</span>
              <RichTextEditor value={description} onChange={setDescription} />
            </div>

            <div className="field">
              <span>Column</span>
              <div className="segmented" role="group" aria-label="Task status">
                {COLUMNS.map((column) => (
                  <button
                    key={column.id}
                    type="button"
                    className={status === column.id ? 'is-active' : ''}
                    onClick={() => setStatus(column.id)}
                    aria-pressed={status === column.id}
                  >
                    {column.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <span>Images &amp; voice notes</span>

              <div className={`recorder ${isRecording ? 'is-recording' : ''}`}>
                {isRecording ? (
                  <>
                    <span className="recording-dot" aria-hidden="true" />
                    <span className="recording-time" aria-live="polite">
                      {formatDuration(recordSeconds)}
                    </span>
                    <button
                      type="button"
                      className="btn danger"
                      onClick={stopRecording}
                    >
                      <StopIcon width={14} height={14} /> Stop &amp; attach
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={startRecording}
                    disabled={saving || isStarting}
                  >
                    <MicIcon width={17} height={17} />
                    {isStarting ? 'Starting microphone…' : 'Record voice note'}
                  </button>
                )}
                <span className="recorder-hint">
                  {isRecording
                    ? 'Recording… tap stop to attach it to this task.'
                    : 'Records up to 10 minutes. Your voice note is stored as an audio file.'}
                </span>
              </div>

              <div
                className={`upload-zone ${isDragOver ? 'is-over' : ''}`}
                role="button"
                tabIndex={0}
                onClick={() => fileRef.current?.click()}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    fileRef.current?.click();
                  }
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  setIsDragOver(true);
                }}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setIsDragOver(false);
                  uploadFiles(event.dataTransfer.files);
                }}
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*,audio/*"
                  multiple
                  hidden
                  onChange={(event) => {
                    uploadFiles(event.target.files);
                    event.target.value = '';
                  }}
                />
                <span className="upload-icon">
                  <ImageIcon width={20} height={20} />
                </span>
                <div>
                  <strong>
                    {uploading > 0
                      ? `Uploading ${uploading} file${uploading > 1 ? 's' : ''}…`
                      : 'Click or drop images or audio here'}
                  </strong>
                  <span>PNG, JPG, GIF, WebP · WebM, M4A, MP3, WAV · up to 25 MB each</span>
                </div>
              </div>

              {recordings.length > 0 && (
                <div className="audio-list">
                  {recordings.map((attachment) => (
                    <div className="audio-item" key={attachment.id}>
                      <span className="audio-icon">
                        <MicIcon width={16} height={16} />
                      </span>
                      <div className="audio-main">
                        <audio
                          controls
                          preload="metadata"
                          src={attachment.url}
                        />
                        <span className="audio-name">
                          {attachment.original_name || 'Voice note'}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="attachment-remove is-visible"
                        title="Remove recording"
                        aria-label="Remove recording"
                        onClick={() =>
                          setAttachments((current) =>
                            current.filter((item) => item.id !== attachment.id)
                          )
                        }
                      >
                        <CloseIcon width={13} height={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {images.length > 0 && (
                <div className="attachment-grid">
                  {images.map((attachment) => (
                    <div className="attachment" key={attachment.id}>
                      <a
                        href={attachment.url}
                        target="_blank"
                        rel="noreferrer"
                        title="Open full size"
                      >
                        <img
                          src={attachment.url}
                          alt={attachment.original_name || 'Task attachment'}
                        />
                      </a>
                      <button
                        type="button"
                        className="attachment-remove"
                        title="Remove image"
                        aria-label="Remove image"
                        onClick={() =>
                          setAttachments((current) =>
                            current.filter((item) => item.id !== attachment.id)
                          )
                        }
                      >
                        <CloseIcon width={13} height={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {error && (
              <div className="alert error" role="alert">
                {error}
              </div>
            )}
          </div>

          <footer className="modal-foot">
            <button type="button" className="btn ghost" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn primary"
              disabled={busy || isRecording || isStarting}
            >
              {saving
                ? 'Saving…'
                : uploading > 0
                  ? 'Uploading…'
                  : isEdit
                    ? 'Save changes'
                    : 'Create task'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
