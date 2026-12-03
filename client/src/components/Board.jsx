import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { COLUMNS, TASK_COLUMN_LIMIT, TASK_PAGE_SIZE } from '../constants.js';
import Column from './Column.jsx';
import TaskModal from './TaskModal.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import SettingsModal from './SettingsModal.jsx';
import {
  CloseIcon,
  LogoMark,
  LogoutIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
} from './Icons.jsx';
import { formatLongDate, plainText } from '../utils.js';

/** Keep at most TASK_COLUMN_LIMIT cards for one column in local state. */
function capColumn(tasks, status) {
  let seen = 0;
  const capped = [];
  for (const task of tasks) {
    if (task.status === status) {
      seen += 1;
      if (seen > TASK_COLUMN_LIMIT) continue;
    }
    capped.push(task);
  }
  return capped;
}

export default function Board() {
  const { user, logout } = useAuth();
  const [tasks, setTasks] = useState([]);
  const [columnTotals, setColumnTotals] = useState({});
  const [loadingMore, setLoadingMore] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [pendingClear, setPendingClear] = useState(null);
  const [clearing, setClearing] = useState(false);
  const [dragId, setDragId] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const dragRef = useRef(null);
  const tasksRef = useRef(tasks);
  const totalsRef = useRef(columnTotals);
  const loadingMoreRef = useRef(loadingMore);

  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);

  useEffect(() => {
    totalsRef.current = columnTotals;
  }, [columnTotals]);

  useEffect(() => {
    loadingMoreRef.current = loadingMore;
  }, [loadingMore]);

  const notify = useCallback((message, type = 'success') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((current) => [...current, { id, message, type }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 3200);
  }, []);

  const loadTasks = useCallback(async () => {
    try {
      setLoadError('');
      const pages = await Promise.all(
        COLUMNS.map((column) =>
          api.listColumnTasks(column.id, 0, TASK_PAGE_SIZE)
        )
      );
      setTasks(pages.flatMap((page) => page.tasks));
      setColumnTotals(
        Object.fromEntries(
          COLUMNS.map((column, index) => [column.id, pages[index].total])
        )
      );
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMoreTasks = useCallback(
    async (status) => {
      const loaded = tasksRef.current.filter(
        (task) => task.status === status
      ).length;
      const total = totalsRef.current[status] ?? loaded;

      if (loaded >= TASK_COLUMN_LIMIT || loaded >= total) return;
      if (loadingMoreRef.current[status]) return;

      loadingMoreRef.current = { ...loadingMoreRef.current, [status]: true };
      setLoadingMore((current) => ({ ...current, [status]: true }));

      try {
        const page = await api.listColumnTasks(
          status,
          loaded,
          TASK_PAGE_SIZE
        );
        setTasks((current) => {
          const known = new Set(current.map((task) => task.id));
          const fresh = page.tasks.filter((task) => !known.has(task.id));
          return fresh.length > 0 ? [...current, ...fresh] : current;
        });
        setColumnTotals((current) => ({ ...current, [status]: page.total }));
      } catch (error) {
        notify(error.message, 'error');
      } finally {
        loadingMoreRef.current = { ...loadingMoreRef.current, [status]: false };
        setLoadingMore((current) => ({ ...current, [status]: false }));
      }
    },
    [notify]
  );

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  useEffect(() => {
    const handlePrompt = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    const handleInstalled = () => {
      setInstallPrompt(null);
      setIsStandalone(true);
    };

    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);
    setIsStandalone(
      window.matchMedia?.('(display-mode: standalone)').matches ||
        Boolean(window.navigator.standalone)
    );

    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    try {
      installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      setInstallPrompt(null);
      notify(
        choice?.outcome === 'accepted' ? 'Flowboard installed' : 'Install dismissed',
        choice?.outcome === 'accepted' ? 'success' : 'error'
      );
    } catch {
      setInstallPrompt(null);
      notify('The install prompt is no longer available. Use your browser menu instead.', 'error');
    }
  };

  const filteredTasks = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return tasks;
    return tasks.filter((task) =>
      `${task.title} ${plainText(task.description)}`
        .toLowerCase()
        .includes(term)
    );
  }, [tasks, query]);

  const grouped = useMemo(() => {
    const groups = Object.fromEntries(COLUMNS.map((column) => [column.id, []]));
    for (const task of filteredTasks) {
      const bucket = groups[task.status] || groups.todo;
      bucket.push(task);
    }
    return groups;
  }, [filteredTasks]);

  const loadedByStatus = useMemo(() => {
    const counts = Object.fromEntries(COLUMNS.map((column) => [column.id, 0]));
    for (const task of tasks) {
      if (counts[task.status] !== undefined) counts[task.status] += 1;
    }
    return counts;
  }, [tasks]);

  const totalTasks = COLUMNS.reduce(
    (sum, column) => sum + (columnTotals[column.id] ?? 0),
    0
  );
  const doneCount = columnTotals.done ?? 0;

  // -------------------------------------------------------------------------
  // Drag & drop
  // -------------------------------------------------------------------------

  const handleDragStart = (event, task) => {
    dragRef.current = task.id;
    setDragId(task.id);
    event.dataTransfer.effectAllowed = 'move';
    try {
      event.dataTransfer.setData('text/plain', String(task.id));
    } catch {
      /* some browsers restrict setData */
    }
  };

  const handleDragEnd = () => {
    dragRef.current = null;
    setDragId(null);
    setDropTarget(null);
  };

  const handleDragOver = (event, status) => {
    if (!dragRef.current) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';

    const body = event.currentTarget.querySelector('[data-card-list]');
    if (!body) return;

    const cards = [...body.querySelectorAll('[data-task-id]')];
    let index = cards.length;
    for (let i = 0; i < cards.length; i += 1) {
      const rect = cards[i].getBoundingClientRect();
      if (event.clientY < rect.top + rect.height / 2) {
        index = i;
        break;
      }
    }

    setDropTarget((current) =>
      current && current.status === status && current.index === index
        ? current
        : { status, index }
    );
  };

  const handleDragLeave = (event) => {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    setDropTarget(null);
  };

  const handleDrop = (event, status) => {
    event.preventDefault();

    const id =
      dragRef.current ?? Number(event.dataTransfer.getData('text/plain'));
    const targetIndex =
      dropTarget && dropTarget.status === status ? dropTarget.index : null;

    handleDragEnd();
    if (!id) return;

    const task = tasks.find((item) => item.id === id);
    if (!task) return;

    const columnTasks = tasks.filter((item) => item.status === status);
    const fromIndex = columnTasks.findIndex((item) => item.id === id);
    const remaining = columnTasks.filter((item) => item.id !== id);

    let insertIndex = targetIndex == null ? remaining.length : targetIndex;
    if (fromIndex !== -1 && fromIndex < insertIndex) insertIndex -= 1;
    insertIndex = Math.max(0, Math.min(insertIndex, remaining.length));

    if (task.status === status && fromIndex === insertIndex) return;

    if (task.status !== status) {
      setColumnTotals((current) => ({
        ...current,
        [task.status]: Math.max(0, (current[task.status] ?? 0) - 1),
        [status]: (current[status] ?? 0) + 1,
      }));
    }

    const ids = remaining.map((item) => item.id);
    ids.splice(insertIndex, 0, id);

    setTasks((previous) => {
      const dragged = previous.find((item) => item.id === id);
      if (!dragged) return previous;

      const rest = previous.filter((item) => item.id !== id);
      const updated = { ...dragged, status };
      const columnRest = rest.filter((item) => item.status === status);

      let insertAt;
      if (insertIndex < columnRest.length) {
        const beforeId = columnRest[insertIndex].id;
        insertAt = rest.findIndex((item) => item.id === beforeId);
      } else {
        const last = columnRest[columnRest.length - 1];
        insertAt = last
          ? rest.findIndex((item) => item.id === last.id) + 1
          : rest.length;
      }

      return capColumn(
        [...rest.slice(0, insertAt), updated, ...rest.slice(insertAt)],
        status
      );
    });

    api.reorderTasks(status, ids).catch((error) => {
      notify(error.message, 'error');
      loadTasks();
    });
  };

  // -------------------------------------------------------------------------
  // Create / edit / delete
  // -------------------------------------------------------------------------

  const openNewTask = (status) => setModal({ task: null, status });
  const openTask = (task) => setModal({ task, status: task.status });

  const handleSaved = (savedTask, created) => {
    const previous = tasksRef.current.find(
      (item) => item.id === savedTask.id
    );

    setTasks((current) => {
      if (created) return capColumn([savedTask, ...current], savedTask.status);

      if (previous && previous.status !== savedTask.status) {
        // Moved to another column; the server puts it at the top of that column.
        return capColumn(
          [savedTask, ...current.filter((item) => item.id !== savedTask.id)],
          savedTask.status
        );
      }
      return current.map((item) =>
        item.id === savedTask.id ? savedTask : item
      );
    });

    if (created) {
      setColumnTotals((current) => ({
        ...current,
        [savedTask.status]: (current[savedTask.status] ?? 0) + 1,
      }));
    } else if (previous && previous.status !== savedTask.status) {
      setColumnTotals((current) => ({
        ...current,
        [previous.status]: Math.max(0, (current[previous.status] ?? 0) - 1),
        [savedTask.status]: (current[savedTask.status] ?? 0) + 1,
      }));
    }

    setModal(null);
    notify(created ? 'Task created' : 'Task updated');
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await api.deleteTask(pendingDelete.id);
      setTasks((previous) =>
        previous.filter((item) => item.id !== pendingDelete.id)
      );
      setColumnTotals((current) => ({
        ...current,
        [pendingDelete.status]: Math.max(
          0,
          (current[pendingDelete.status] ?? 0) - 1
        ),
      }));
      setPendingDelete(null);
      notify('Task deleted');
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  const clearColumn = pendingClear
    ? COLUMNS.find((column) => column.id === pendingClear)
    : null;
  const clearCount = pendingClear ? (columnTotals[pendingClear] ?? 0) : 0;

  const handleClearColumn = async () => {
    if (!pendingClear) return;
    setClearing(true);
    try {
      const result = await api.deleteTasksByStatus(pendingClear);
      const removed = Number(result?.deleted ?? 0);
      setTasks((previous) =>
        previous.filter((item) => item.status !== pendingClear)
      );
      setColumnTotals((current) => ({ ...current, [pendingClear]: 0 }));
      setPendingClear(null);
      notify(
        removed > 0
          ? `${removed} task${removed === 1 ? '' : 's'} deleted`
          : 'Column is already empty'
      );
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setClearing(false);
    }
  };

  const isFiltering = query.trim().length > 0;
  const displayName = user.displayName || user.username;

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <LogoMark size={32} />
            <div className="brand-text">
              <span className="brand-name">Flowboard</span>
              <span className="brand-sub">Kanban to-do</span>
            </div>
          </div>

          <div className="topbar-actions">
            <div className="user-chip">
              <span className="avatar">{displayName.charAt(0).toUpperCase()}</span>
              <span className="user-name">{displayName}</span>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setSettingsOpen(true)}
              title="Settings"
              aria-label="Settings"
            >
              <SettingsIcon />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={logout}
              title="Sign out"
              aria-label="Sign out"
            >
              <LogoutIcon />
            </button>
          </div>
        </div>
      </header>

      <main className="board-wrap">
        <div className="board-head">
          <div>
            <p className="eyebrow">{formatLongDate()}</p>
            <h1>My board</h1>
            <p className="board-sub">
              {isFiltering
                ? `${filteredTasks.length} matching task${filteredTasks.length === 1 ? '' : 's'}`
                : `${totalTasks} task${totalTasks === 1 ? '' : 's'} · ${doneCount} done`}
            </p>
          </div>

          <div className="board-tools">
            <div className="search">
              <SearchIcon width={17} height={17} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search tasks"
                aria-label="Search tasks"
              />
              {query && (
                <button
                  type="button"
                  className="search-clear"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                >
                  <CloseIcon width={14} height={14} />
                </button>
              )}
            </div>
            <button
              type="button"
              className="btn primary"
              onClick={() => openNewTask('todo')}
            >
              <PlusIcon width={17} height={17} /> New task
            </button>
          </div>
        </div>

        {loading ? (
          <div className="board board-skeleton" aria-label="Loading tasks">
            {COLUMNS.map((column) => (
              <div className="skeleton-column" key={column.id}>
                <div className="skeleton-line short" />
                <div className="skeleton-card" />
                <div className="skeleton-card" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="board-error">
            <h2>Could not load your board</h2>
            <p>{loadError}</p>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setLoading(true);
                loadTasks();
              }}
            >
              Try again
            </button>
          </div>
        ) : (
          <div className="board">
            {COLUMNS.map((column) => {
              const loaded = loadedByStatus[column.id] ?? 0;
              const total = columnTotals[column.id] ?? loaded;
              const hasMore =
                !isFiltering &&
                loaded < TASK_COLUMN_LIMIT &&
                loaded < total;

              return (
                <Column
                  key={column.id}
                  column={column}
                  tasks={grouped[column.id]}
                  total={total}
                  hasMore={hasMore}
                  loadingMore={Boolean(loadingMore[column.id])}
                  onLoadMore={loadMoreTasks}
                  dragId={dragId}
                  dropTarget={dropTarget}
                  isFiltering={isFiltering}
                  onAdd={openNewTask}
                  onOpen={openTask}
                  onDelete={setPendingDelete}
                  onClear={column.id === 'done' ? setPendingClear : undefined}
                  onDragStart={handleDragStart}
                  onDragEnd={handleDragEnd}
                  onDragOver={handleDragOver}
                  onDrop={handleDrop}
                  onDragLeave={handleDragLeave}
                />
              );
            })}
          </div>
        )}
      </main>

      {modal && (
        <TaskModal
          task={modal.task}
          initialStatus={modal.status}
          onClose={() => setModal(null)}
          onSaved={handleSaved}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          onClose={() => setSettingsOpen(false)}
          onNotify={notify}
          installPrompt={installPrompt}
          onInstall={handleInstall}
          isStandalone={isStandalone}
        />
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="Delete this task?"
          message={`“${pendingDelete.title}” and its images and recordings will be permanently removed.`}
          busy={deleting}
          onConfirm={handleDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}

      {pendingClear && (
        <ConfirmDialog
          title={`Delete all tasks in ${clearColumn?.label ?? 'this column'}?`}
          message={`All ${clearCount} task${clearCount === 1 ? '' : 's'} in ${clearColumn?.label ?? 'this column'} will be permanently removed, including their images and recordings. This cannot be undone.`}
          confirmLabel={`Delete ${clearCount} task${clearCount === 1 ? '' : 's'}`}
          busy={clearing}
          onConfirm={handleClearColumn}
          onCancel={() => setPendingClear(null)}
        />
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast ${toast.type}`}>
            {toast.message}
          </div>
        ))}
      </div>
    </div>
  );
}
