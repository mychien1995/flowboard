import { ImageIcon, MicIcon, TrashIcon } from './Icons.jsx';
import { formatDate, plainText } from '../utils.js';

export default function TaskCard({
  task,
  draggable = true,
  isDragging = false,
  onOpen,
  onDelete,
  onDragStart,
  onDragEnd,
}) {
  const preview = plainText(task.description);
  const attachments = task.attachments || [];
  const images = attachments.filter(
    (attachment) => !(attachment.mimetype || '').startsWith('audio/')
  );
  const recordings = attachments.filter((attachment) =>
    (attachment.mimetype || '').startsWith('audio/')
  );

  return (
    <article
      className={`task-card ${isDragging ? 'is-dragging' : ''}`}
      data-task-id={task.id}
      draggable={draggable}
      onDragStart={(event) => onDragStart(event, task)}
      onDragEnd={onDragEnd}
      onClick={() => onOpen(task)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen(task);
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`Open task: ${task.title}`}
    >
      <div className="task-card-top">
        <h3>{task.title}</h3>
        <button
          type="button"
          className="card-delete"
          title="Delete task"
          aria-label={`Delete task: ${task.title}`}
          onClick={(event) => {
            event.stopPropagation();
            onDelete(task);
          }}
        >
          <TrashIcon width={15} height={15} />
        </button>
      </div>

      {preview && <p className="task-preview">{preview}</p>}

      {images.length > 0 && (
        <div className="task-thumbs">
          {images.slice(0, 3).map((attachment) => (
            <img
              key={attachment.id}
              src={attachment.url}
              alt={attachment.original_name || 'Task attachment'}
              loading="lazy"
            />
          ))}
          {images.length > 3 && (
            <span className="thumb-more">+{images.length - 3}</span>
          )}
        </div>
      )}

      <footer className="task-foot">
        <span className="task-date">{formatDate(task.created_at)}</span>
        <span className="task-meta">
          {images.length > 0 && (
            <span className="task-chip" title={`${images.length} image(s)`}>
              <ImageIcon width={13} height={13} /> {images.length}
            </span>
          )}
          {recordings.length > 0 && (
            <span
              className="task-chip"
              title={`${recordings.length} voice recording(s)`}
            >
              <MicIcon width={13} height={13} /> {recordings.length}
            </span>
          )}
        </span>
      </footer>
    </article>
  );
}
