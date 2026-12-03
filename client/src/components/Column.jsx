import { Fragment, useEffect, useRef } from 'react';
import TaskCard from './TaskCard.jsx';
import { PlusIcon, TrashIcon } from './Icons.jsx';

export default function Column({
  column,
  tasks,
  total,
  hasMore,
  loadingMore,
  onLoadMore,
  dragId,
  dropTarget,
  isFiltering,
  onAdd,
  onOpen,
  onDelete,
  onClear,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  onDragLeave,
}) {
  const isActive = dropTarget?.status === column.id;
  const dropIndex = isActive ? dropTarget.index : -1;
  const bodyRef = useRef(null);

  // If the first batch does not fill the column, keep loading (up to the cap)
  // so the list is actually scrollable.
  useEffect(() => {
    const body = bodyRef.current;
    if (!body || !hasMore || loadingMore) return;
    if (body.scrollHeight <= body.clientHeight + 40) {
      onLoadMore(column.id);
    }
  }, [tasks.length, hasMore, loadingMore, column.id, onLoadMore]);

  const handleScroll = (event) => {
    const body = event.currentTarget;
    if (!hasMore || loadingMore) return;
    const distanceToBottom =
      body.scrollHeight - body.scrollTop - body.clientHeight;
    if (distanceToBottom < 120) onLoadMore(column.id);
  };

  return (
    <section
      className={`column column-${column.id} ${isActive ? 'is-drop-target' : ''}`}
      aria-label={column.label}
      onDragOver={(event) => onDragOver(event, column.id)}
      onDrop={(event) => onDrop(event, column.id)}
      onDragLeave={onDragLeave}
    >
      <header className="column-head">
        <span className="status-dot" aria-hidden="true" />
        <h2>{column.label}</h2>
        <span className="count">{isFiltering ? tasks.length : total}</span>
        <div className="column-head-actions">
          {onClear && total > 0 && (
            <button
              type="button"
              className="icon-btn small danger"
              title={`Delete all tasks in ${column.label}`}
              aria-label={`Delete all tasks in ${column.label}`}
              onClick={() => onClear(column.id)}
            >
              <TrashIcon width={15} height={15} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn small"
            title={`Add a task to ${column.label}`}
            aria-label={`Add a task to ${column.label}`}
            onClick={() => onAdd(column.id)}
          >
            <PlusIcon width={16} height={16} />
          </button>
        </div>
      </header>

      <div
        className="column-body"
        data-card-list
        ref={bodyRef}
        onScroll={handleScroll}
      >
        {tasks.map((task, index) => (
          <Fragment key={task.id}>
            {isActive && dropIndex === index && <div className="drop-line" />}
            <TaskCard
              task={task}
              draggable={!isFiltering}
              isDragging={dragId === task.id}
              onOpen={onOpen}
              onDelete={onDelete}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
            />
          </Fragment>
        ))}

        {isActive && dropIndex >= tasks.length && <div className="drop-line" />}

        {tasks.length === 0 && !isActive && (
          <div className="column-empty">
            <span className="empty-plus">
              <PlusIcon width={20} height={20} />
            </span>
            <p>{isFiltering ? 'No matching tasks' : 'No tasks yet'}</p>
            {!isFiltering && (
              <button type="button" onClick={() => onAdd(column.id)}>
                Add a task
              </button>
            )}
          </div>
        )}

        {!isFiltering && (loadingMore || hasMore || total > tasks.length) && (
          <div className="column-more" aria-live="polite">
            {loadingMore
              ? 'Loading more…'
              : hasMore
                ? 'Scroll for more'
                : `Showing first ${tasks.length} of ${total}`}
          </div>
        )}
      </div>

      <button type="button" className="column-add" onClick={() => onAdd(column.id)}>
        <PlusIcon width={16} height={16} /> Add task
      </button>
    </section>
  );
}
