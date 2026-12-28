import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';
import { SUPABASE_CONFIG } from './config.ts';
import {
  actAsButton,
  element,
  requireButton,
  requireDialog,
  requireElement,
  requireInput,
  requireSelect,
  requireTextArea
} from './dom.ts';
import { toAppError } from './errors.ts';
import { isDueInRange } from './dates.ts';
import { groupHistory, type HistoryPeriod } from './history.ts';
import { cardsFromCsv, cardsFromJson, generateId } from './import-cards.ts';
import { SAMPLE_KANBAN } from './sample-board.ts';
import { TicketSync } from './ticket-sync.ts';
import {
  CATEGORIES,
  COLUMNS,
  type Board,
  type GuestState,
  type Ticket,
  type TicketUpdates
} from './types.ts';

const DEFAULT_BOARD_ID = 'default-board';
const LAST_BOARD_STORAGE_KEY = 'kanban-last-board-id';
const GUEST_STATE_KEY = 'kanban-guest-state';
const TICKETS_PER_LOAD = 1000;

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export class KanbanBoard {
  tickets: Ticket[] = [];
  boards: Board[] = [];
  currentBoardId: string | null = null;
  currentTicketId: string | null = null;
  filterStartDate: string | null = null;
  filterEndDate: string | null = null;
  supabase: SupabaseClient | null = null;
  sync: TicketSync | null = null;
  user: User | null = null;
  isAuthorized = false;
  isGuest = false;
  guestTicketsByBoard: Record<string, Ticket[]> = {};
  loadedBoardId: string | null = null;
  openingBoards: Promise<void> | null = null;
  statusTimer: number | undefined;
  openedTicketForm = '';

  constructor() {
    void this.init();
  }

  looksLikeAnonKey(value: string | undefined | null): boolean {
    const key = String(value || '').replace(/\s/g, '');
    return (
      (key.startsWith('eyJ') && key.split('.').length === 3) ||
      key.startsWith('sb_publishable_')
    );
  }

  hasSupabaseConfig(): boolean {
    return (
      Boolean(SUPABASE_CONFIG.url) &&
      !SUPABASE_CONFIG.url.includes('YOUR_PROJECT_REF') &&
      this.looksLikeAnonKey(SUPABASE_CONFIG.anonKey)
    );
  }

  async init(): Promise<void> {
    this.setupEventListeners();
    this.loadTheme();
    this.showAuthCallbackError();

    if (!this.hasSupabaseConfig()) {
      if (SUPABASE_CONFIG.url && !SUPABASE_CONFIG.url.includes('YOUR_PROJECT_REF')) {
        this.showError(
          'Saved boards are misconfigured: the Supabase anon key is not a full anon or publishable key.'
        );
      }
      this.showLoginScreen();
      return;
    }

    const anonKey = SUPABASE_CONFIG.anonKey.replace(/\s/g, '');
    this.supabase = createClient(SUPABASE_CONFIG.url.trim(), anonKey, {
      auth: {
        detectSessionInUrl: true,
        persistSession: true,
        autoRefreshToken: true,
        flowType: 'pkce'
      }
    });
    this.sync = new TicketSync(this.supabase);

    this.supabase.auth.onAuthStateChange(async (event, session) => {
      if (this.isGuest && event !== 'SIGNED_IN') return;

      if (session && (event === 'INITIAL_SESSION' || event === 'SIGNED_IN')) {
        await this.handleAuthState(session);
        this.clearAuthParamsFromUrl();
        return;
      }

      if (!session && (event === 'INITIAL_SESSION' || event === 'SIGNED_OUT') && !this.isGuest) {
        this.showLoginScreen();
      }
    });
  }

  showAuthCallbackError(): void {
    const params = new URLSearchParams(window.location.search);
    const error = params.get('error');
    if (!error && !params.has('error_description')) return;
    // Anyone can put text in a link, so none of it is shown on the sign-in page.
    console.error('Sign-in failed:', error, params.get('error_description'));
    this.showError(
      error === 'access_denied'
        ? 'Google sign-in was canceled or refused. Please try again.'
        : 'Google sign-in did not finish. Please try again.'
    );
    this.clearAuthParamsFromUrl();
  }

  clearAuthParamsFromUrl(): void {
    if (!window.history.replaceState) return;
    const url = new URL(window.location.href);
    if (!url.search && !url.hash) return;
    url.search = '';
    url.hash = '';
    window.history.replaceState({}, document.title, url.pathname);
  }

  async handleAuthState(session: Session): Promise<void> {
    this.user = session.user;
    const userEmail = (this.user.email || '').trim().toLowerCase();

    if (!userEmail || (await sha256Hex(userEmail)) !== SUPABASE_CONFIG.allowedEmailHash) {
      await this.supabase?.auth.signOut();
      this.showLoginScreen();
      this.showError(
        userEmail
          ? `Signed in as ${userEmail}, which is not authorized to open saved boards. You can still try the sample board.`
          : 'This Google account is not authorized to open saved boards. You can still try the sample board.'
      );
      return;
    }

    this.isGuest = false;
    this.isAuthorized = true;
    this.showApp();
    // Supabase reports SIGNED_IN again each time the tab regains focus, and can report it
    // together with INITIAL_SESSION. The first run is enough for both.
    this.openingBoards ??= this.openSavedBoards().finally(() => {
      this.openingBoards = null;
    });
    await this.openingBoards;
  }

  async openSavedBoards(): Promise<void> {
    await this.loadBoards();
    await this.loadData();
    if (!this.isSignedIn()) return;
    this.renderBoardSelector();
    this.updateBoardTitle();
    this.renderBoard();
  }

  /** False once the user has logged out, also while a request from before that is still running. */
  isSignedIn(): boolean {
    return this.isAuthorized && !this.isGuest;
  }

  enterGuestMode(): void {
    this.isGuest = true;
    this.isAuthorized = true;
    this.user = null;
    this.loadGuestState();
    this.hideError();
    this.showApp();
    this.renderBoardSelector();
    this.updateBoardTitle();
    this.renderBoard();
    this.updateDataStatus('');
  }

  exitGuestMode(): void {
    this.saveGuestState();
    this.isGuest = false;
    this.isAuthorized = false;
    this.showLoginScreen();
  }

  loadGuestState(): void {
    let state: GuestState | null = null;
    try {
      const raw = localStorage.getItem(GUEST_STATE_KEY);
      if (raw) state = JSON.parse(raw) as GuestState;
    } catch {
      state = null;
    }

    if (!state?.boards?.length) {
      state = structuredClone(SAMPLE_KANBAN);
    }

    this.boards = state.boards;
    this.guestTicketsByBoard = state.ticketsByBoard || {};
    const savedId = state.currentBoardId;
    const savedExists = Boolean(savedId && this.boards.some((b) => b.id === savedId));
    this.currentBoardId = savedExists ? savedId : this.boards[0].id;
    this.tickets = this.guestTicketsByBoard[this.currentBoardId] || [];
    this.guestTicketsByBoard[this.currentBoardId] = this.tickets;
  }

  saveGuestState(): void {
    if (!this.isGuest) return;
    if (this.currentBoardId) {
      this.guestTicketsByBoard[this.currentBoardId] = this.tickets;
    }
    const state: GuestState = {
      currentBoardId: this.currentBoardId ?? this.boards[0]?.id ?? 'sample-project',
      boards: this.boards,
      ticketsByBoard: this.guestTicketsByBoard
    };
    try {
      localStorage.setItem(GUEST_STATE_KEY, JSON.stringify(state));
      this.hideError();
      this.updateDataStatus('Saved on this device', true);
    } catch (error) {
      console.error('Error saving the sample board:', error);
      this.showError('Could not save in this browser: ' + toAppError(error).message);
    }
  }

  saveTickets(changed: Ticket[]): void {
    if (this.isGuest) {
      this.saveGuestState();
      return;
    }
    this.sync?.queueSave(changed);
    void this.sendChanges();
  }

  async sendChanges(): Promise<void> {
    if (!this.sync) return;
    try {
      await this.sync.flush();
      if (!this.isSignedIn() || this.sync.hasPending) return;
      if (this.loadedBoardId !== this.currentBoardId) {
        // Loading failed before, so most cards are missing. Saving works again, so try once more.
        await this.loadData();
        this.renderBoard();
        return;
      }
      this.hideError();
      this.updateDataStatus('✓ Saved to Supabase', true);
    } catch (error) {
      console.error('Error saving data:', error);
      const appError = toAppError(error);
      const reason =
        appError.code === '42501' || appError.message.includes('permission')
          ? 'Permission denied. Please check that your email matches the authorized email and that RLS policies are set up correctly.'
          : 'Failed to save data: ' + appError.message;
      this.updateDataStatus('Not saved');
      this.showError(
        this.sync.hasPending ? `${reason} The next change you make will try again.` : reason
      );
    }
  }

  showLoginScreen(): void {
    requireElement('login-screen').style.display = 'flex';
    requireElement('app-container').style.display = 'none';
    this.isAuthorized = false;
    this.isGuest = false;
    this.user = null;
    // Leave nothing of the boards behind in the page for whoever uses it next.
    this.tickets = [];
    this.boards = [];
    this.currentBoardId = null;
    this.loadedBoardId = null;
    this.guestTicketsByBoard = {};
    this.renderBoard();
    this.renderBoardSelector();
    this.updateBoardTitle();
    this.openTicketModal();
    requireElement('history-content').replaceChildren();
    this.closeModal();
    this.closeHistoryModal();
    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) logoutBtn.textContent = 'Log out';
    const emailEl = document.getElementById('user-email');
    if (emailEl) emailEl.textContent = '';
  }

  showApp(): void {
    requireElement('login-screen').style.display = 'none';
    requireElement('app-container').style.display = 'flex';
    const emailEl = document.getElementById('user-email');
    const logoutBtn = document.getElementById('logout-btn');
    if (this.isGuest) {
      if (emailEl) emailEl.textContent = 'Sample board · this device only';
      if (logoutBtn) logoutBtn.textContent = 'Exit sample';
    } else if (this.user) {
      if (emailEl) emailEl.textContent = this.user.email ?? '';
      if (logoutBtn) logoutBtn.textContent = 'Log out';
    }
  }

  /** Shows the message on whichever screen is open. */
  showError(message: string): void {
    const errorEl = requireElement(this.isAuthorized ? 'app-error' : 'login-error');
    errorEl.textContent = message;
    errorEl.style.display = 'block';
  }

  hideError(): void {
    requireElement('app-error').style.display = 'none';
    requireElement('login-error').style.display = 'none';
  }

  setupEventListeners(): void {
    this.setupDragAndDrop();

    requireButton('google-login-btn').addEventListener('click', () => {
      void this.signInWithGoogle();
    });
    requireButton('guest-demo-btn').addEventListener('click', () => this.enterGuestMode());
    requireButton('logout-btn').addEventListener('click', () => {
      void this.signOut();
    });

    document.querySelectorAll<HTMLButtonElement>('.add-ticket-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        if (!this.isAuthorized) return;
        const column = (e.currentTarget as HTMLElement).getAttribute('data-column');
        this.openTicketModal(null, column);
      });
    });

    requireElement('close-modal').addEventListener('click', () => this.dismissModal());
    requireButton('cancel-ticket').addEventListener('click', () => this.dismissModal());
    requireDialog('ticket-modal').addEventListener('cancel', (e) => {
      e.preventDefault();
      this.dismissModal();
    });
    requireElement('ticket-form').addEventListener('submit', (e) => {
      e.preventDefault();
      this.saveTicket();
    });
    requireInput('ticket-title').addEventListener('input', () => this.showTitleError(false));
    requireButton('delete-ticket').addEventListener('click', () => this.deleteTicket());

    requireInput('filter-start-date').addEventListener('change', () => this.applyFilter());
    requireInput('filter-end-date').addEventListener('change', () => this.applyFilter());
    requireButton('clear-filter').addEventListener('click', () => this.clearFilter());

    requireButton('update-history-btn').addEventListener('click', () => {
      this.openHistoryModal();
    });
    requireElement('close-history-modal').addEventListener('click', () => this.closeHistoryModal());
    requireButton('close-history-btn').addEventListener('click', () => this.closeHistoryModal());
    requireSelect('history-view-mode').addEventListener('change', (e) => {
      this.renderHistory((e.target as HTMLSelectElement).value);
    });

    requireElement('history-modal').addEventListener('click', (e) => {
      if ((e.target as HTMLElement).id === 'history-modal') {
        this.closeHistoryModal();
      }
    });

    const toolsToggle = requireButton('tools-toggle');
    toolsToggle.addEventListener('click', () => {
      const isOpen = requireElement('header-tools').classList.toggle('open');
      toolsToggle.setAttribute('aria-expanded', String(isOpen));
    });

    const fileMenu = requireElement('file-menu') as HTMLDetailsElement;
    document.addEventListener('click', (e) => {
      const isSummary = (e.target as HTMLElement).closest('#file-menu summary');
      if (!isSummary) fileMenu.open = false;
    });
    fileMenu.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      fileMenu.open = false;
      fileMenu.querySelector('summary')?.focus();
    });

    requireButton('import-csv').addEventListener('click', () => {
      requireInput('csv-file-input').click();
    });
    requireInput('csv-file-input').addEventListener('change', (e) => this.importCSV(e));

    requireButton('export-json').addEventListener('click', () => this.exportJSON());
    requireButton('import-json').addEventListener('click', () => {
      requireInput('json-file-input').click();
    });
    requireInput('json-file-input').addEventListener('change', (e) => this.importJSON(e));

    requireSelect('theme-select').addEventListener('change', (e) => {
      this.setTheme((e.target as HTMLSelectElement).value);
    });

    requireSelect('board-select').addEventListener('change', (e) => {
      if (!this.isAuthorized) return;
      void this.switchBoard((e.target as HTMLSelectElement).value);
    });
    requireButton('new-board-btn').addEventListener('click', () => this.promptCreateBoard());
    requireButton('rename-board-btn').addEventListener('click', () => this.promptRenameBoard());
    requireButton('delete-board-btn').addEventListener('click', () => this.promptDeleteBoard());

    requireElement('ticket-modal').addEventListener('click', (e) => {
      if ((e.target as HTMLElement).id === 'ticket-modal') {
        this.dismissModal();
      }
    });
  }

  async signInWithGoogle(): Promise<void> {
    if (!this.hasSupabaseConfig() || !this.supabase) {
      this.showError('Saved boards are not configured on this copy. You can still try the sample board.');
      return;
    }
    try {
      const { error } = await this.supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/`
        }
      });
      if (error) throw error;
    } catch (error) {
      console.error('Error signing in:', error);
      this.showError('Failed to sign in: ' + toAppError(error).message);
    }
  }

  async signOut(): Promise<void> {
    if (this.isGuest) {
      this.exitGuestMode();
      return;
    }
    if (this.sync?.hasPending) {
      await this.sync.flush().catch((err) => console.error('Error saving before logout:', err));
      if (
        this.sync.hasPending &&
        !confirm('Your latest changes could not be saved. Log out and lose them?')
      ) {
        return;
      }
    }
    if (this.supabase) {
      await this.supabase.auth.signOut();
      this.sync = new TicketSync(this.supabase);
    }
    this.hideError();
    this.showLoginScreen();
  }

  getCurrentBoard(): Board | null {
    return this.boards.find((b) => b.id === this.currentBoardId) || null;
  }

  boardNameExists(name: string, excludeBoardId: string | null = null): boolean {
    const normalized = name.trim().toLowerCase();
    return this.boards.some(
      (b) => b.name.trim().toLowerCase() === normalized && b.id !== excludeBoardId
    );
  }

  slugifyBoardName(name: string | undefined): string {
    return (name || 'board')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'board';
  }

  updateBoardTitle(): void {
    const titleEl = document.getElementById('board-title');
    if (!titleEl) return;
    const board = this.getCurrentBoard();
    titleEl.textContent = board ? board.name : 'Kanban Task Tracker';
  }

  updateDeleteBoardButton(): void {
    const deleteBtn = document.getElementById('delete-board-btn') as HTMLButtonElement | null;
    if (!deleteBtn) return;
    const canDelete = this.boards.length > 1;
    deleteBtn.disabled = !canDelete;
    deleteBtn.title = canDelete
      ? 'Delete this board and all its cards'
      : 'Cannot delete the last board';
  }

  renderBoardSelector(): void {
    const select = document.getElementById('board-select') as HTMLSelectElement | null;
    if (!select) return;

    select.innerHTML = '';
    this.boards.forEach((board) => {
      const option = document.createElement('option');
      option.value = board.id;
      option.textContent = board.name;
      select.appendChild(option);
    });

    if (this.currentBoardId) {
      select.value = this.currentBoardId;
    }

    this.updateDeleteBoardButton();
  }

  async loadBoards(): Promise<void> {
    if (!this.isAuthorized) return;
    if (this.isGuest) return;
    if (!this.supabase) return;

    try {
      const { data, error } = await this.supabase
        .from('boards')
        .select('*')
        .order('created_at', { ascending: true });

      if (!this.isSignedIn()) return;
      if (error) {
        if (
          error.code === '42501' ||
          error.code === 'PGRST301' ||
          error.message?.toLowerCase().includes('permission denied') ||
          error.message?.includes('403')
        ) {
          this.showError(
            'Boards are not exposed to the Data API. In the SQL editor, GRANT SELECT/INSERT/UPDATE/DELETE on boards and tickets to authenticated.'
          );
          return;
        }
        if (error.code === 'PGRST116' || error.message?.includes('boards')) {
          this.showError('Boards table not found. Run scripts/database_schema.sql in the Supabase SQL editor.');
          return;
        }
        throw error;
      }

      this.boards = (data || []).map((board: {
        id: string;
        name: string;
        created_at: string;
        updated_at: string;
      }) => ({
        id: board.id,
        name: board.name,
        createdAt: board.created_at,
        updatedAt: board.updated_at
      }));

      if (this.boards.length === 0) {
        await this.createBoard('My Board', DEFAULT_BOARD_ID, true);
        return;
      }

      if (this.getCurrentBoard()) return;

      const savedBoardId = localStorage.getItem(LAST_BOARD_STORAGE_KEY);
      const savedExists = Boolean(savedBoardId && this.boards.some((b) => b.id === savedBoardId));
      this.currentBoardId = savedExists ? savedBoardId : this.boards[0].id;
    } catch (error) {
      console.error('Error loading boards:', error);
      this.showError('Failed to load boards: ' + toAppError(error).message);
    }
  }

  async switchBoard(boardId: string): Promise<void> {
    if (!boardId || boardId === this.currentBoardId) return;
    if (!this.boards.some((b) => b.id === boardId)) return;

    if (this.isGuest) {
      if (this.currentBoardId) {
        this.guestTicketsByBoard[this.currentBoardId] = this.tickets;
      }
      this.currentBoardId = boardId;
      this.tickets = this.guestTicketsByBoard[boardId] || [];
      this.guestTicketsByBoard[boardId] = this.tickets;
      this.saveGuestState();
      this.clearFilter(false);
      this.updateBoardTitle();
      this.renderBoardSelector();
      this.renderBoard();
      return;
    }

    this.currentBoardId = boardId;
    localStorage.setItem(LAST_BOARD_STORAGE_KEY, boardId);
    this.clearFilter(false);
    await this.loadData();
    if (this.currentBoardId !== boardId) return;
    this.updateBoardTitle();
    this.renderBoardSelector();
    this.renderBoard();
  }

  async createBoard(
    name: string,
    forcedId: string | null = null,
    silent = false
  ): Promise<void> {
    const trimmed = (name || '').trim();
    if (!trimmed) {
      if (!silent) alert('Please enter a board name.');
      return;
    }
    if (this.boardNameExists(trimmed)) {
      if (!silent) alert('A board with that name already exists.');
      return;
    }

    const board: Board = {
      id: forcedId || generateId(),
      name: trimmed,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    try {
      if (!this.isGuest) {
        if (!this.supabase) return;
        const { error } = await this.supabase.from('boards').insert({
          id: board.id,
          name: board.name
        });
        if (error) throw error;
      } else {
        this.guestTicketsByBoard[board.id] = [];
      }

      this.boards.push(board);
      this.boards.sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );

      this.currentBoardId = board.id;
      if (this.isGuest) {
        this.tickets = this.guestTicketsByBoard[board.id] || [];
        this.saveGuestState();
      } else {
        localStorage.setItem(LAST_BOARD_STORAGE_KEY, board.id);
        this.tickets = [];
      }
      this.loadedBoardId = board.id;
      this.clearFilter(false);
      this.renderBoardSelector();
      this.updateBoardTitle();
      this.renderBoard();
    } catch (error) {
      console.error('Error creating board:', error);
      this.showError('Failed to create board: ' + toAppError(error).message);
    }
  }

  promptCreateBoard(): void {
    if (!this.isAuthorized) return;
    const name = prompt('Name of the new board:');
    if (name === null) return;
    void this.createBoard(name);
  }

  async renameBoard(boardId: string, name: string): Promise<void> {
    const trimmed = (name || '').trim();
    if (!trimmed) {
      alert('Please enter a board name.');
      return;
    }
    if (this.boardNameExists(trimmed, boardId)) {
      alert('A board with that name already exists.');
      return;
    }

    try {
      if (!this.isGuest) {
        if (!this.supabase) return;
        const { error } = await this.supabase
          .from('boards')
          .update({ name: trimmed })
          .eq('id', boardId);
        if (error) throw error;
      }

      const board = this.boards.find((b) => b.id === boardId);
      if (board) {
        board.name = trimmed;
        board.updatedAt = new Date().toISOString();
      }

      this.renderBoardSelector();
      if (boardId === this.currentBoardId) {
        this.updateBoardTitle();
      }
      if (this.isGuest) this.saveGuestState();
    } catch (error) {
      console.error('Error renaming board:', error);
      this.showError('Failed to rename board: ' + toAppError(error).message);
    }
  }

  promptRenameBoard(): void {
    if (!this.isAuthorized || !this.currentBoardId) return;
    const board = this.getCurrentBoard();
    if (!board) return;
    const name = prompt('New name for this board:', board.name);
    if (name === null) return;
    void this.renameBoard(this.currentBoardId, name);
  }

  async deleteBoard(boardId: string): Promise<void> {
    if (this.boards.length <= 1) {
      alert('You cannot delete the last board.');
      return;
    }

    const board = this.boards.find((b) => b.id === boardId);
    if (!board) return;

    try {
      if (!this.isGuest) {
        if (!this.supabase) return;
        const { error } = await this.supabase
          .from('boards')
          .delete()
          .eq('id', boardId);
        if (error) throw error;
        this.sync?.forgetBoard(boardId);
      } else {
        delete this.guestTicketsByBoard[boardId];
      }

      this.boards = this.boards.filter((b) => b.id !== boardId);

      if (this.currentBoardId === boardId) {
        this.currentBoardId = this.boards[0].id;
        this.clearFilter(false);
        if (this.isGuest) {
          this.tickets = this.guestTicketsByBoard[this.currentBoardId] || [];
          this.guestTicketsByBoard[this.currentBoardId] = this.tickets;
          this.saveGuestState();
        } else {
          localStorage.setItem(LAST_BOARD_STORAGE_KEY, this.currentBoardId);
          await this.loadData();
        }
      } else if (this.isGuest) {
        this.saveGuestState();
      }

      this.renderBoardSelector();
      this.updateBoardTitle();
      this.renderBoard();
    } catch (error) {
      console.error('Error deleting board:', error);
      this.showError('Failed to delete board: ' + toAppError(error).message);
    }
  }

  promptDeleteBoard(): void {
    if (!this.isAuthorized || !this.currentBoardId) return;
    if (this.boards.length <= 1) {
      alert('You cannot delete the last board.');
      return;
    }

    const board = this.getCurrentBoard();
    if (!board) return;

    const confirmed = confirm(
      `Delete "${board.name}"?\n\nAll cards on this board will be permanently deleted. This cannot be undone.`
    );
    if (!confirmed) return;
    void this.deleteBoard(this.currentBoardId);
  }

  async loadData(): Promise<void> {
    const boardId = this.currentBoardId;
    const { supabase, sync } = this;
    if (!this.isSignedIn() || !boardId || !supabase || !sync) return;
    const isStale = () => !this.isSignedIn() || this.currentBoardId !== boardId;

    try {
      let loaded: Ticket[];
      let revision: number;
      do {
        // A failed save is already reported, and its changes are put back on top below.
        await sync.flush().catch(() => undefined);
        revision = sync.revision;
        loaded = await this.fetchTickets(supabase, boardId);
        if (isStale()) return;
      } while (sync.revision !== revision);

      this.tickets = sync.applyPending(boardId, loaded);
      this.loadedBoardId = boardId;
      if (!sync.hasPending) this.hideError();
      this.updateDataStatus('Data loaded from Supabase');
    } catch (error) {
      if (isStale()) return;
      console.error('Error loading data:', error);
      this.showError('Failed to load data: ' + toAppError(error).message);
      // Reloading the open board keeps what is there. Cards of another board must not stay.
      if (this.loadedBoardId !== boardId) this.tickets = [];
    }
  }

  async fetchTickets(supabase: SupabaseClient, boardId: string): Promise<Ticket[]> {
    const tickets: Ticket[] = [];
    // Supabase returns a limited number of rows per request.
    for (;;) {
      const { data, error } = await supabase
        .from('tickets')
        .select('*')
        .eq('board_id', boardId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(tickets.length, tickets.length + TICKETS_PER_LOAD - 1);
      if (error) throw error;

      for (const row of data) {
        tickets.push({
          id: row.id,
          boardId: row.board_id,
          title: row.title,
          description: row.description || '',
          category: row.category || 'Task',
          dueDate: row.due_date ? new Date(row.due_date).toISOString() : null,
          column: row.column_name || 'ideas',
          createdAt: row.created_at,
          updatedAt: row.updated_at
        });
      }
      if (data.length < TICKETS_PER_LOAD) return tickets;
    }
  }

  createTicket(
    title: string,
    description: string,
    category: string,
    dueDate: string | null,
    column: string
  ): void {
    const ticket: Ticket = {
      id: generateId(),
      boardId: this.currentBoardId,
      title: title || 'Untitled Ticket',
      description: description || '',
      category: category || 'Task',
      dueDate: dueDate || null,
      column: column || 'ideas',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this.tickets.push(ticket);
    this.saveTickets([ticket]);
  }

  updateTicket(id: string, updates: TicketUpdates): void {
    const ticket = this.tickets.find((t) => t.id === id);
    if (!ticket) return;
    Object.assign(ticket, updates, { updatedAt: new Date().toISOString() });
    this.saveTickets([ticket]);
  }

  deleteTicketById(id: string): void {
    this.tickets = this.tickets.filter((t) => t.id !== id);
    if (this.isGuest) {
      this.saveGuestState();
      return;
    }
    this.sync?.queueDelete(id);
    void this.sendChanges();
  }

  renderFilterSummary(): void {
    const { filterStartDate: start, filterEndDate: end } = this;
    const summary = requireElement('filter-summary');
    summary.hidden = !start && !end;
    requireButton('clear-filter').disabled = summary.hidden;
    if (summary.hidden) return;

    const shown = this.tickets.filter((t) => isDueInRange(t.dueDate, start, end)).length;
    summary.textContent =
      start && end && start > end
        ? 'The first date is after the second one, so no card can match.'
        : `Showing ${shown} of ${this.tickets.length} cards. Cards due on other days or without a due date are hidden.`;
  }

  renderBoard(): void {
    const isFiltered = Boolean(this.filterStartDate || this.filterEndDate);
    this.renderFilterSummary();
    const focusedId = document.activeElement?.closest<HTMLElement>('.ticket')?.dataset.ticketId;

    COLUMNS.forEach((column) => {
      const container = requireElement(`tickets-${column}`);
      container.innerHTML = '';

      const tickets = this.tickets.filter(
        (t) =>
          t.column === column && isDueInRange(t.dueDate, this.filterStartDate, this.filterEndDate)
      );

      tickets.forEach((ticket) => {
        const ticketElement = this.createTicketElement(ticket);
        container.appendChild(ticketElement);
      });

      const count = this.tickets.filter((t) => t.column === column).length;
      requireElement(`count-${column}`).textContent = isFiltered
        ? `${tickets.length} of ${count}`
        : String(count);

      if (tickets.length === 0) {
        const hint = isFiltered && count > 0
          ? 'No cards due in this range.'
          : 'No cards yet. Add one below or move one here.';
        container.append(element('p', 'empty-column', hint));
      }
    });

    // The cards were just replaced, so keyboard users would lose their place.
    if (focusedId) {
      document
        .querySelector<HTMLElement>(`[data-ticket-id="${CSS.escape(focusedId)}"] .ticket-title`)
        ?.focus();
    }
  }

  createTicketElement(ticket: Ticket): HTMLDivElement {
    const div = document.createElement('div');
    div.className = 'ticket';
    div.draggable = true;
    div.dataset.ticketId = ticket.id;

    const title = document.createElement('div');
    title.className = 'ticket-title';
    title.textContent = ticket.title;
    actAsButton(title);

    const meta = document.createElement('div');
    meta.className = 'ticket-meta';

    if (ticket.category) {
      meta.appendChild(this.createCategoryLabel(ticket.category));
    }

    if (ticket.dueDate) {
      const dueDate = document.createElement('span');
      dueDate.className = 'ticket-due-date';
      const date = new Date(ticket.dueDate);
      const isOverdue = date < new Date() && ticket.column !== 'done';
      dueDate.classList.toggle('overdue', isOverdue);
      dueDate.textContent = `${isOverdue ? 'Overdue:' : 'Due'} ${this.formatDateShort(date)}`;
      meta.appendChild(dueDate);
    }

    meta.appendChild(this.createMoveButtons(ticket));

    div.appendChild(title);
    div.appendChild(meta);

    div.addEventListener('click', () => {
      this.openTicketModal(ticket.id);
    });

    return div;
  }

  /** Dragging does not work on touch screens or from the keyboard. */
  createMoveButtons(ticket: Ticket): HTMLElement {
    const buttons = element('span', 'move-buttons');
    const index = COLUMNS.findIndex((column) => column === ticket.column);

    for (const [step, arrow] of [[-1, '←'], [1, '→']] as const) {
      const column = COLUMNS[index + step];
      if (!column) continue;
      const button = element('button', 'move-button', arrow) as HTMLButtonElement;
      button.type = 'button';
      button.dataset.step = String(step);
      button.title = `Move to ${document.querySelector(`[data-column="${column}"] h2`)?.textContent}`;
      button.setAttribute('aria-label', button.title);
      button.addEventListener('click', (e) => {
        e.stopPropagation();
        this.updateTicket(ticket.id, { column });
        this.renderBoard();
        // Keep the same arrow focused, so that a card can be moved on right away.
        const card = document.querySelector(`[data-ticket-id="${CSS.escape(ticket.id)}"]`);
        const next =
          card?.querySelector<HTMLElement>(`[data-step="${step}"]`) ??
          card?.querySelector<HTMLElement>('.ticket-title');
        next?.focus();
      });
      buttons.append(button);
    }
    return buttons;
  }

  formatDateShort(date: Date): string {
    const options: Intl.DateTimeFormatOptions = {
      month: 'short',
      day: 'numeric',
      year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'
    };
    return date.toLocaleDateString('en-US', options);
  }

  openTicketModal(ticketId: string | null = null, defaultColumn: string | null = null): void {
    const ticket = ticketId ? this.tickets.find((t) => t.id === ticketId) : null;
    if (ticketId && !ticket) return;

    const categorySelect = requireSelect('ticket-category');
    categorySelect.querySelector('[data-imported]')?.remove();
    requireDialog('ticket-modal').showModal();

    requireElement('modal-title').textContent = ticket ? 'Edit card' : 'New card';
    if (ticket) {
      this.currentTicketId = ticket.id;
      requireInput('ticket-title').value = ticket.title;
      requireTextArea('ticket-description').value = ticket.description || '';
      // An imported card can have a category of its own, which saving must not change.
      if (![...categorySelect.options].some((option) => option.value === ticket.category)) {
        const option = new Option(ticket.category, ticket.category);
        option.dataset.imported = '';
        categorySelect.add(option);
      }
      categorySelect.value = ticket.category;
      requireSelect('ticket-column').value = ticket.column;

      if (ticket.dueDate) {
        const date = new Date(ticket.dueDate);
        const localDateTime = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 16);
        requireInput('ticket-due-date').value = localDateTime;
      } else {
        requireInput('ticket-due-date').value = '';
      }

      requireButton('delete-ticket').style.display = 'block';
    } else {
      this.currentTicketId = null;
      requireInput('ticket-title').value = '';
      requireTextArea('ticket-description').value = '';
      requireSelect('ticket-category').value = 'Task';
      requireSelect('ticket-column').value = defaultColumn || 'ideas';
      requireInput('ticket-due-date').value = '';
      requireButton('delete-ticket').style.display = 'none';
      requireInput('ticket-title').focus();
    }

    this.showTitleError(false);
    requireElement('ticket-form').querySelector('.modal-body')!.scrollTop = 0;
    this.openedTicketForm = this.readTicketForm();
  }

  readTicketForm(): string {
    return JSON.stringify([
      requireInput('ticket-title').value,
      requireTextArea('ticket-description').value,
      requireSelect('ticket-category').value,
      requireSelect('ticket-column').value,
      requireInput('ticket-due-date').value
    ]);
  }

  showTitleError(show: boolean): void {
    requireElement('ticket-title-error').hidden = !show;
    requireInput('ticket-title').setAttribute('aria-invalid', String(show));
  }

  /** Closes the card without saving, after asking when that would lose something. */
  dismissModal(): void {
    if (this.readTicketForm() !== this.openedTicketForm && !confirm('Discard your changes to this card?')) {
      return;
    }
    this.closeModal();
  }

  closeModal(): void {
    requireDialog('ticket-modal').close();
    this.currentTicketId = null;
  }

  saveTicket(): void {
    if (!this.currentBoardId) {
      alert('No board selected.');
      return;
    }

    const title = requireInput('ticket-title').value.trim();
    const description = requireTextArea('ticket-description').value.trim();
    const category = requireSelect('ticket-category').value;
    const column = requireSelect('ticket-column').value;
    const dueDateInput = requireInput('ticket-due-date').value;
    const dueDate = dueDateInput ? new Date(dueDateInput).toISOString() : null;

    if (!title) {
      this.showTitleError(true);
      requireInput('ticket-title').focus();
      return;
    }

    if (this.currentTicketId) {
      this.updateTicket(this.currentTicketId, {
        title,
        description,
        category,
        column,
        dueDate
      });
    } else {
      this.createTicket(title, description, category, dueDate, column);
    }

    this.closeModal();
    this.renderBoard();
  }

  deleteTicket(): void {
    if (this.currentTicketId && confirm('Delete this card? This cannot be undone.')) {
      this.deleteTicketById(this.currentTicketId);
      this.closeModal();
      this.renderBoard();
    }
  }

  /** Runs once: the columns stay, and card events are handled by the board around them. */
  setupDragAndDrop(): void {
    const board = requireElement('kanban-board');

    board.addEventListener('dragstart', (e) => {
      // Dragging selected text has a text node as its target.
      const ticket = e.target instanceof Element && e.target.closest<HTMLElement>('.ticket');
      if (!ticket || !e.dataTransfer) return;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/html', ticket.outerHTML);
      e.dataTransfer.setData('ticket-id', ticket.dataset.ticketId || '');
      ticket.classList.add('dragging');
    });

    board.addEventListener('dragend', (e) => {
      if (e.target instanceof Element) e.target.closest('.ticket')?.classList.remove('dragging');
    });

    document.querySelectorAll<HTMLElement>('.tickets-container').forEach((container) => {
      container.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        container.classList.add('drag-over');
      });

      container.addEventListener('dragleave', () => {
        container.classList.remove('drag-over');
      });

      container.addEventListener('drop', (e) => {
        e.preventDefault();
        container.classList.remove('drag-over');

        const ticketId = e.dataTransfer?.getData('ticket-id');
        const column = container.closest('.column')?.getAttribute('data-column');
        if (!ticketId || !column) return;
        // Dropped where it was. Saving would put a finished card under today in the history.
        if (this.tickets.find((t) => t.id === ticketId)?.column === column) return;

        this.updateTicket(ticketId, { column });
        this.renderBoard();
      });
    });
  }

  applyFilter(): void {
    const startDate = requireInput('filter-start-date').value;
    const endDate = requireInput('filter-end-date').value;

    this.filterStartDate = startDate || null;
    this.filterEndDate = endDate || null;

    this.renderBoard();
  }

  clearFilter(rerender = true): void {
    requireInput('filter-start-date').value = '';
    requireInput('filter-end-date').value = '';
    this.filterStartDate = null;
    this.filterEndDate = null;
    if (rerender) {
      this.renderBoard();
    }
  }

  importCSV(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result;
      if (typeof text !== 'string') return;
      const cards = cardsFromCsv(text, this.currentBoardId, this.tickets);
      this.addImportedCards(cards);
      alert(`Imported ${cards.length} cards from CSV`);
      input.value = '';
    };
    reader.readAsText(file);
  }

  addImportedCards(cards: Ticket[]): void {
    if (cards.length === 0) return;
    this.tickets.push(...cards);
    this.saveTickets(cards);
    this.renderBoard();
  }

  exportJSON(): void {
    const board = this.getCurrentBoard();
    const exportPayload = {
      boardId: this.currentBoardId,
      boardName: board ? board.name : 'board',
      exportedAt: new Date().toISOString(),
      tickets: this.tickets
    };
    const dataStr = JSON.stringify(exportPayload, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${this.slugifyBoardName(board?.name)}-kanban.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  importJSON(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      input.value = '';
      try {
        const raw = e.target?.result;
        if (typeof raw !== 'string') return;
        const parsed: unknown = JSON.parse(raw);
        const cards = cardsFromJson(parsed, this.currentBoardId, this.tickets);
        if (!cards) {
          alert(
            'Invalid JSON format. Choose a file made with "Export this board".'
          );
          return;
        }
        this.addImportedCards(cards);
        alert(`Imported ${cards.length} cards into this board`);
      } catch (error) {
        alert('Error parsing JSON file: ' + toAppError(error).message);
      }
    };
    reader.readAsText(file);
  }

  updateDataStatus(message: string, isSuccess = false): void {
    const statusEl = document.getElementById('data-status');
    if (!statusEl) return;

    statusEl.textContent = message;

    window.clearTimeout(this.statusTimer);
    if (isSuccess) {
      this.statusTimer = window.setTimeout(() => {
        statusEl.textContent = this.isGuest ? '' : 'Connected to Supabase';
      }, 3000);
    }
  }

  openHistoryModal(): void {
    if (!this.isAuthorized) return;
    requireDialog('history-modal').showModal();
    this.renderHistory(requireSelect('history-view-mode').value);
  }

  closeHistoryModal(): void {
    requireDialog('history-modal').close();
  }

  renderHistory(viewMode: string): void {
    const contentEl = document.getElementById('history-content');
    if (!contentEl) return;

    const periods = groupHistory(this.tickets, viewMode);
    if (periods.length === 0) {
      contentEl.innerHTML =
        '<p style="text-align: center; color: var(--text-secondary); padding: 20px;">No completed cards yet. Cards appear here when they are in Done.</p>';
      return;
    }

    contentEl.replaceChildren(...periods.map((period) => this.renderHistoryPeriod(period)));
  }

  renderHistoryPeriod({ label, tickets }: HistoryPeriod): HTMLElement {
    const period = element('div', 'history-period');
    const list = element('div', 'history-tickets');
    list.append(...tickets.map((ticket) => this.renderHistoryTicket(ticket)));
    period.append(
      element('h3', '', label),
      list,
      element(
        'div',
        'history-count',
        `${tickets.length} card${tickets.length !== 1 ? 's' : ''} completed`
      )
    );
    return period;
  }

  renderHistoryTicket(ticket: Ticket): HTMLElement {
    const card = element('div', 'history-ticket');

    const text = element('div', 'history-text');
    const title = element('div', 'history-title', ticket.title);
    actAsButton(title);
    text.append(title);
    if (ticket.description) {
      const isLong = ticket.description.length > 100;
      text.append(
        element(
          'div',
          'history-description',
          ticket.description.substring(0, 100) + (isLong ? '...' : '')
        )
      );
    }

    const top = element('div', 'history-top');
    top.append(text, this.createCategoryLabel(ticket.category));

    const time = new Date(ticket.updatedAt).toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });
    card.append(top, element('div', 'history-time', `✓ Completed • ${time}`));

    card.addEventListener('click', () => this.openTicketFromHistory(ticket.id));
    return card;
  }

  createCategoryLabel(category: string): HTMLElement {
    const known = CATEGORIES.includes(category);
    return element('span', `ticket-label ${known ? category.toLowerCase() : ''}`.trim(), category);
  }

  openTicketFromHistory(ticketId: string): void {
    this.closeHistoryModal();
    setTimeout(() => {
      this.openTicketModal(ticketId);
    }, 100);
  }

  loadTheme(): void {
    const savedTheme = localStorage.getItem('kanban-theme') || 'classic';
    this.setTheme(savedTheme, false);
  }

  setTheme(theme: string, save = true): void {
    document.body.classList.toggle('dark-theme', theme === 'dark');
    requireSelect('theme-select').value = theme;

    if (save) {
      localStorage.setItem('kanban-theme', theme);
    }
  }
}
